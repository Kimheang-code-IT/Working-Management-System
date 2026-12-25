import { formatDateTime, formatDay } from "@/lib/formatters";
import { labelOf } from "@/lib/labels";
import type { ReportColumn } from "@/lib/api/types";

/** Report files made in the browser. The real API creates these on the server. */

type Table = { title: string; columns: ReportColumn[]; rows: Record<string, string | number | null>[]; summary: { label: string; value: string | number }[] };

function show(value: string | number | null, type: ReportColumn["type"]): string {
  if (value === null || value === "") return "";
  if (type === "status") return labelOf(String(value));
  if (type === "date") return formatDay(String(value));
  if (type === "datetime") return formatDateTime(String(value));
  return type === "percent" ? `${value}%` : String(value);
}

const encoder = new TextEncoder();
const join = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
};

// ── Excel ──────────────────────────────────────────────────────────────────

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Uint8Array) => (data.reduce((c, byte) => CRC[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
const le = (...fields: [size: 2 | 4, value: number][]) => new Uint8Array(fields.flatMap(([size, value]) => Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff)));

/** An uncompressed zip, which is all an .xlsx container needs. */
function zip(files: [name: string, text: string][]): Uint8Array<ArrayBuffer> {
  const [local, central]: [Uint8Array[], Uint8Array[]] = [[], []];
  let offset = 0;
  for (const [name, content] of files) {
    const [path, data] = [encoder.encode(name), encoder.encode(content)];
    const common = le([2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, path.length], [2, 0]);
    local.push(le([4, 0x04034b50]), common, path, data);
    central.push(le([4, 0x02014b50], [2, 20]), common, le([2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path);
    offset += 4 + common.length + path.length + data.length;
  }
  const directory = join(central);
  return join([...local, directory, le([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, directory.length], [4, offset], [2, 0])]);
}

 
const xml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

export function toExcel(table: Table): Blob {
  // Text cells are inline strings, so a value such as "=1+1" is never run as a formula.
  const cell = (value: string | number, bold = false) => typeof value === "number" ? `<c><v>${value}</v></c>` : `<c t="inlineStr"${bold ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  const row = (cells: string[]) => `<row>${cells.join("")}</row>`;
  const sheet = [
    row(table.columns.map((c) => cell(c.label, true))),
    ...table.rows.map((r) => row(table.columns.map((c) => (typeof r[c.key] === "number" ? cell(r[c.key] as number) : cell(show(r[c.key], c.type)))))),
    row([]), ...table.summary.map((s) => row([cell(s.label, true), cell(s.value)])),
  ].join("");
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pkg = "http://schemas.openxmlformats.org/package/2006";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const bytes = zip([
    ["[Content_Types].xml", `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`],
    ["_rels/.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${xml(table.title.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${head}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", `${head}<worksheet xmlns="${main}"><cols>${table.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.type === "text" ? 26 : 16}" customWidth="1"/>`).join("")}</cols><sheetData>${sheet}</sheetData></worksheet>`],
  ]);
  return new Blob([bytes], { type: `${type}.sheet` });
}

// ── PDF ────────────────────────────────────────────────────────────────────

/** Pages are drawn as pictures, so Khmer text looks right without embedding a font. */
export async function toPdf(table: Table, subtitle: string): Promise<Blob> {
  const [width, height, margin, line, scale] = [842, 595, 36, 20, 2];
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This browser can't create the PDF.");
  g.scale(scale, scale);
  const weights = table.columns.map((c) => (c.type === "text" ? 2 : 1.3));
  const unit = (width - margin * 2) / weights.reduce((a, b) => a + b, 0);
  const font = (size: number, bold = false) => (g.font = `${bold ? "600 " : ""}${size}px "Noto Sans Khmer", "Khmer UI", "Leelawadee UI", system-ui, sans-serif`);
  const put = (value: string, x: number, y: number, max: number) => {
    let shown = value;
    while (shown && g.measureText(shown).width > max) shown = shown.length > 2 ? `${shown.slice(0, -2)}…` : "";
    g.fillText(shown, x, y);
  };
  const perPage = Math.floor((height - margin * 2 - 76) / line);
  const count = Math.max(1, Math.ceil(table.rows.length / perPage));
  const pages: Uint8Array[] = [];
  for (let page = 0; page < count; page++) {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, width, height);
    g.fillStyle = "#111";
    font(16, true);
    g.fillText(table.title, margin, margin + 12);
    font(9);
    g.fillStyle = "#555";
    g.fillText([subtitle, ...table.summary.map((s) => `${s.label}: ${s.value}`)].join("   ·   "), margin, margin + 30);
    g.fillText(`${page + 1} / ${count}`, width - margin - 30, height - 18);
    const drawRow = (values: string[], y: number, bold: boolean) => {
      font(9, bold);
      g.fillStyle = bold ? "#555" : "#111";
      let x = margin;
      values.forEach((value, i) => {
        put(value, x, y, weights[i] * unit - 8);
        x += weights[i] * unit;
      });
      g.fillStyle = "#ddd";
      g.fillRect(margin, y + 6, width - margin * 2, 0.5);
    };
    drawRow(table.columns.map((c) => c.label), margin + 56, true);
    table.rows.slice(page * perPage, (page + 1) * perPage).forEach((r, i) => drawRow(table.columns.map((c) => show(r[c.key], c.type)), margin + 56 + line * (i + 1), false));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("This browser can't create the PDF.");
    pages.push(new Uint8Array(await blob.arrayBuffer()));
  }

  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let at = 0;
  const add = (part: Uint8Array) => {
    parts.push(part);
    at += part.length;
  };
  const object = (id: number, dict: string, stream?: Uint8Array) => {
    offsets[id] = at;
    add(encoder.encode(`${id} 0 obj\n${dict}\n`));
    if (stream) {
      add(encoder.encode("stream\n"));
      add(stream);
      add(encoder.encode("\nendstream\n"));
    }
    add(encoder.encode("endobj\n"));
  };
  add(encoder.encode("%PDF-1.4\n"));
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  pages.forEach((image, i) => {
    const id = 3 + i * 3;
    const draw = encoder.encode(`${width} 0 0 ${height} 0 0 cm /P Do`);
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${draw.length} >>`, draw);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>`, image);
  });
  const size = 3 + count * 3;
  const xref = at;
  add(encoder.encode(`xref\n0 ${size}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));
  return new Blob([join(parts)], { type: "application/pdf" });
}
