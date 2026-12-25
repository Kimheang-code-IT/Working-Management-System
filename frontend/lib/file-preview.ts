import { fileExtension } from "@/lib/formatters";

/**
 * Reads files in the browser so they can be shown without a server or another
 * library. Office files are zip archives of XML; only their text and tables
 * are read. Files are untrusted, so sizes are limited while unpacking.
 */

export type PreviewKind =
  | "pdf" | "image" | "video" | "audio" | "table" | "json" | "text" | "excel" | "word" | "slides" | "none";

const KINDS: Record<Exclude<PreviewKind, "none">, string[]> = {
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "avif"],
  video: ["mp4", "webm", "mov"],
  audio: ["mp3", "wav", "ogg", "m4a"],
  table: ["csv", "tsv"],
  json: ["json"],
  text: ["txt", "md", "log", "xml", "yaml", "yml", "html", "htm", "css", "js", "ts", "tsx", "jsx", "py", "sql", "ini", "rtf"],
  excel: ["xlsx", "xlsm"],
  word: ["docx"],
  slides: ["pptx"],
};

export function previewKind(file: { name: string; mimeType: string }): PreviewKind {
  const ext = fileExtension(file.name);
  for (const [kind, extensions] of Object.entries(KINDS)) {
    if (extensions.includes(ext)) return kind as PreviewKind;
  }
  if (ext) return "none";
  const mime = file.mimeType;
  if (mime === "application/pdf") return "pdf";
  if (mime === "application/json") return "json";
  const family = mime.split("/")[0];
  return family === "image" || family === "video" || family === "audio" || family === "text" ? family : "none";
}

export const MAX_ROWS = 500;
export const MAX_COLUMNS = 50;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_PART_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;
const MAX_BLOCKS = 3000;
const MAX_SLIDES = 200;

export type Grid = { rows: string[][]; cut: boolean };
export type WordBlock = { type: "heading" | "paragraph" | "item"; text: string } | { type: "table"; rows: string[][] };

// ── Text ────────────────────────────────────────────────────────────────────

export function decodeText(bytes: Uint8Array): { text: string; cut: boolean } {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  return {
    text: new TextDecoder(utf16 ?? "utf-8").decode(bytes.subarray(0, MAX_TEXT_BYTES)),
    cut: bytes.length > MAX_TEXT_BYTES,
  };
}

/** Indented JSON, or the text unchanged when it isn't valid JSON. */
export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function parseDelimited(text: string, name = ""): Grid {
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const count = (mark: string) => firstLine.split(mark).length;
  const separator = /\.tsv$/i.test(name) ? "\t" : [",", ";", "\t"].reduce((best, mark) => (count(mark) > count(best) ? mark : best));

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    rows.push([...row, cell]);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endRow();
      if (rows.length > MAX_ROWS) break;
    } else cell += char;
  }
  if (cell || row.length) endRow();
  return limitGrid(rows);
}

function limitGrid(rows: string[][]): Grid {
  return {
    rows: rows.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLUMNS)),
    cut: rows.length > MAX_ROWS || rows.some((row) => row.length > MAX_COLUMNS),
  };
}

// ── Zip ─────────────────────────────────────────────────────────────────────

type ReadPart = (path: string) => Promise<Document | null>;

/** Opens a zip archive; the returned function reads one XML file from it. */
function openArchive(bytes: Uint8Array): ReadPart {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This file is damaged or isn't the type its name says.");

  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && view.getUint32(at, true) === 0x02014b50; left--) {
    const nameLength = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  let total = 0;
  return async (path) => {
    const entry = entries.get(path);
    if (!entry) return null;
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const packed = bytes.slice(start, start + entry.size);
    let stream = new Response(packed).body as ReadableStream<Uint8Array>;
    if (entry.method === 8) {
      stream = stream.pipeThrough(new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
    } else if (entry.method !== 0) throw new Error("This file is packed in a way the preview can't read.");

    // Counted while unpacking: the sizes written in the file can't be trusted.
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let xml = "";
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.length;
      total += part.value.length;
      if (size > MAX_PART_BYTES || total > MAX_TOTAL_BYTES) {
        await reader.cancel();
        throw new Error("This file is too large to preview. Download it to open it.");
      }
      xml += decoder.decode(part.value, { stream: true });
    }
    return new DOMParser().parseFromString(xml + decoder.decode(), "application/xml");
  };
}

const all = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS("*", name));
const attribute = (node: Element, name: string) =>
  Array.from(node.attributes).find((item) => item.localName === name)?.value ?? null;

/** Relationship id → path of the file it points to. */
async function linksOf(read: ReadPart, folder: string, file: string): Promise<Map<string, string>> {
  const doc = await read(`${folder}/_rels/${file}.rels`);
  return new Map(
    (doc ? all(doc, "Relationship") : []).map((link) => {
      const target = link.getAttribute("Target") ?? "";
      return [link.getAttribute("Id") ?? "", target.startsWith("/") ? target.slice(1) : `${folder}/${target}`];
    }),
  );
}

// ── Excel ───────────────────────────────────────────────────────────────────

export type Workbook = { sheets: string[]; readSheet: (index: number) => Promise<Grid> };
type NumberStyle = "date" | "percent" | null;

function numberStyle(id: number, code: string): NumberStyle {
  if (id === 9 || id === 10) return "percent";
  if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return "date";
  const plain = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  return plain.includes("%") ? "percent" : /[ymdhs]/i.test(plain) ? "date" : null;
}

function formatNumber(raw: string, style: NumberStyle, days1904: boolean): string {
  const value = Number(raw);
  if (!raw || !Number.isFinite(value)) return raw;
  if (style === "percent") return `${Number((value * 100).toPrecision(12))}%`;
  if (style === "date" && value >= 0 && value < 2_958_466) {
    // Excel counts days from 30 Dec 1899; 25,569 of them reach 1 Jan 1970.
    const stamp = new Date(Math.round((value + (days1904 ? 1462 : 0) - 25_569) * 86_400) * 1000).toISOString();
    const time = stamp.slice(11, 16);
    if (value < 1) return time;
    return Number.isInteger(value) ? stamp.slice(0, 10) : `${stamp.slice(0, 10)} ${time}`;
  }
  return String(Number(value.toPrecision(15)));
}

export async function openWorkbook(bytes: Uint8Array): Promise<Workbook> {
  const read = openArchive(bytes);
  const book = await read("xl/workbook.xml");
  if (!book) throw new Error("This doesn't look like an Excel file.");
  const [links, strings, styles] = [await linksOf(read, "xl", "workbook.xml"), await read("xl/sharedStrings.xml"), await read("xl/styles.xml")];

  const textOf = (node: Element) =>
    all(node, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent ?? "").join("");
  const shared = strings ? all(strings, "si").map(textOf) : [];
  const codes = new Map(
    (styles ? all(styles, "numFmt") : []).map((format) => [Number(format.getAttribute("numFmtId")), format.getAttribute("formatCode") ?? ""]),
  );
  const cellStyles = (styles ? all(styles, "cellXfs") : []).flatMap((group) => all(group, "xf")).map((xf) => {
    const id = Number(xf.getAttribute("numFmtId"));
    return numberStyle(id, codes.get(id) ?? "");
  });
  const days1904 = all(book, "workbookPr").some((item) => /^(1|true)$/.test(item.getAttribute("date1904") ?? ""));
  const sheets = all(book, "sheet").filter((sheet) => !/hidden/i.test(sheet.getAttribute("state") ?? ""));

  return {
    sheets: sheets.map((sheet) => sheet.getAttribute("name") ?? "Sheet"),
    async readSheet(index) {
      const doc = await read(links.get(sheets[index] ? (attribute(sheets[index], "id") ?? "") : "") ?? "");
      const rows: string[][] = [];
      let cut = false;
      if (!doc) return { rows, cut };
      for (const row of all(doc, "row")) {
        const rowIndex = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
        if (rowIndex >= MAX_ROWS) {
          cut = true;
          break;
        }
        while (rows.length <= rowIndex) rows.push([]);
        const cells = rows[rowIndex];
        for (const cell of all(row, "c")) {
          const letters = /^[A-Z]+/.exec(cell.getAttribute("r") ?? "")?.[0];
          const column = letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
          if (column >= MAX_COLUMNS) {
            cut = true;
            continue;
          }
          while (cells.length <= column) cells.push("");
          const type = cell.getAttribute("t");
          const raw = all(cell, "v")[0]?.textContent ?? "";
          cells[column] =
            type === "s" ? (shared[Number(raw)] ?? "")
            : type === "inlineStr" ? textOf(cell)
            : type === "b" ? (raw === "1" ? "TRUE" : "FALSE")
            : type === "str" || type === "e" || type === "d" ? raw
            : formatNumber(raw, cellStyles[Number(cell.getAttribute("s") ?? 0)] ?? null, days1904);
        }
      }
      return { rows, cut };
    },
  };
}

// ── Word and PowerPoint ─────────────────────────────────────────────────────

/** Text of one paragraph, with its tabs and line breaks. */
function paragraphText(paragraph: Element): string {
  return all(paragraph, "*")
    .map((node) =>
      node.localName === "t" ? (node.textContent ?? "")
      : node.localName === "br" ? "\n"
      : node.localName === "tab" && node.parentElement?.localName === "r" ? "\t"
      : "",
    )
    .join("");
}

export async function readWord(bytes: Uint8Array): Promise<{ blocks: WordBlock[]; cut: boolean }> {
  const doc = await openArchive(bytes)("word/document.xml");
  const body = doc && all(doc, "body")[0];
  if (!body) throw new Error("This doesn't look like a Word file.");
  const blocks: WordBlock[] = [];
  const visit = (parent: Element) => {
    for (const node of Array.from(parent.children)) {
      if (blocks.length > MAX_BLOCKS) return;
      if (node.localName === "p") {
        const text = paragraphText(node);
        if (!text.trim()) continue;
        const style = all(node, "pStyle")[0];
        const styleName = (style && attribute(style, "val")) ?? "";
        const heading = /^(heading|title)/i.test(styleName);
        blocks.push({ type: heading ? "heading" : all(node, "numPr").length || /^list(?!paragraph)/i.test(styleName) ? "item" : "paragraph", text });
      } else if (node.localName === "tbl") {
        const rows = Array.from(node.children).filter((row) => row.localName === "tr").slice(0, MAX_ROWS);
        blocks.push({
          type: "table",
          rows: rows.map((row) =>
            Array.from(row.children).filter((cell) => cell.localName === "tc").map((cell) => all(cell, "p").map(paragraphText).join("\n")),
          ),
        });
      } else if (node.localName === "sdt" || node.localName === "sdtContent") visit(node);
    }
  };
  visit(body);
  return { blocks: blocks.slice(0, MAX_BLOCKS), cut: blocks.length > MAX_BLOCKS };
}

export async function readSlides(bytes: Uint8Array): Promise<{ slides: string[][]; cut: boolean }> {
  const read = openArchive(bytes);
  const deck = await read("ppt/presentation.xml");
  if (!deck) throw new Error("This doesn't look like a PowerPoint file.");
  const links = await linksOf(read, "ppt", "presentation.xml");
  const ids = all(deck, "sldId").map((slide) =>
    // Two attributes are called "id"; the relationship one has a prefix.
    Array.from(slide.attributes).find((item) => item.localName === "id" && item.prefix)?.value ?? "",
  );
  const slides: string[][] = [];
  for (const id of ids.slice(0, MAX_SLIDES)) {
    const slide = await read(links.get(id) ?? "");
    slides.push(slide ? all(slide, "p").map(paragraphText).filter((text) => text.trim()) : []);
  }
  return { slides, cut: ids.length > MAX_SLIDES };
}
