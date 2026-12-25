// @vitest-environment jsdom
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { decodeText, MAX_ROWS, openWorkbook, parseDelimited, prettyJson, previewKind, readSlides, readWord } from "@/lib/file-preview";

/** A small zip archive, packed the way Office packs its files. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}

const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const rels = (target: string) => `<Relationships><Relationship Id="rId1" Target="${target}"/></Relationships>`;

describe("file preview", () => {
  it("picks the viewer from the file name", () => {
    const kind = (name: string, mimeType = "") => previewKind({ name, mimeType });
    expect([kind("a.PDF"), kind("a.jpg"), kind("a.xlsx"), kind("a.docx"), kind("a.json"), kind("a.csv")]).toEqual([
      "pdf", "image", "excel", "word", "json", "table",
    ]);
    // Browsers call .ts files video, and .xls is an older format we can't read.
    expect(kind("a.ts", "video/mp2t")).toBe("text");
    expect(kind("a.xls", "application/vnd.ms-excel")).toBe("none");
    expect(kind("scan", "image/png")).toBe("image");
  });

  it("reads quoted CSV cells and other separators", () => {
    expect(parseDelimited('a,b\r\n"x, ""y""","two\nlines"\r\n').rows).toEqual([["a", "b"], ['x, "y"', "two\nlines"]]);
    expect(parseDelimited("a;b\n1;2").rows).toEqual([["a", "b"], ["1", "2"]]);
    const long = parseDelimited("1\n".repeat(MAX_ROWS + 5));
    expect([long.rows.length, long.cut]).toEqual([MAX_ROWS, true]);
  });

  it("indents JSON, keeps broken JSON, and reads UTF-16", () => {
    expect(prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJson("{oops")).toBe("{oops");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0])).text).toBe("A");
  });

  it("reads Excel text, numbers, dates and percentages", async () => {
    const book = await openWorkbook(
      zip({
        "xl/workbook.xml": `<workbook ${R}><sheets><sheet name="ទិន្នន័យ" r:id="rId1"/><sheet name="Secret" state="hidden" r:id="rId9"/></sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml"),
        "xl/sharedStrings.xml": "<sst><si><r><t>Hel</t></r><r><t>lo</t></r></si></sst>",
        "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/></cellXfs></styleSheet>',
        "xl/worksheets/sheet1.xml":
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>0.30000000000000004</v></c></row>' +
          '<row r="3"><c r="A3" s="1"><v>46299</v></c><c r="B3" s="2"><v>0.125</v></c><c r="C3" t="b"><v>1</v></c></row></sheetData></worksheet>',
      }),
    );
    expect(book.sheets).toEqual(["ទិន្នន័យ"]);
    expect((await book.readSheet(0)).rows).toEqual([["Hello", "", "0.3"], [], ["2026-10-04", "12.5%", "TRUE"]]);
  });

  it("reads Word headings, lists and tables", async () => {
    const { blocks } = await readWord(
      zip({
        "word/document.xml":
          '<w:document xmlns:w="w"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>' +
          "<w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>One</w:t></w:r></w:p><w:p/>" +
          "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
      }),
    );
    expect(blocks).toEqual([
      { type: "heading", text: "Title" },
      { type: "item", text: "One" },
      { type: "table", rows: [["A", "B"]] },
    ]);
  });

  it("reads the text on each PowerPoint slide", async () => {
    const { slides } = await readSlides(
      zip({
        "ppt/presentation.xml": `<p:presentation xmlns:p="p" ${R}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
        "ppt/_rels/presentation.xml.rels": rels("slides/slide1.xml"),
        "ppt/slides/slide1.xml": '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Hello</a:t></a:r></a:p><a:p/></p:sld>',
      }),
    );
    expect(slides).toEqual([["Hello"]]);
  });

  it("refuses damaged files and files that unpack to a huge size", async () => {
    await expect(openWorkbook(new Uint8Array(100))).rejects.toThrow("damaged");
    await expect(readWord(zip({ "word/document.xml": " ".repeat(21 * 1024 * 1024) }))).rejects.toThrow("too large");
  });
});
