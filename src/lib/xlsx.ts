/** Ghi file .xlsx tối thiểu (zip không nén) ngay trên trình duyệt, không cần thư viện. */
export type Sheet = { name: string; widths: number[]; rows: (string | number | null)[][] };
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const col = (i: number): string => (i < 26 ? "" : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const NS = "http://schemas.openxmlformats.org", HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
/** Dòng đầu của mỗi sheet là tiêu đề: in đậm, cố định khi cuộn. Chuỗi luôn ghi dạng chữ nên không bị hiểu thành công thức. */
function sheetXml(s: Sheet) {
  const cell = (v: string | number | null, r: number, c: number) => {
    const at = `r="${col(c)}${r + 1}"${r ? "" : ' s="1"'}`;
    return v === null || v === "" ? "" : typeof v === "number" ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  return `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${s.rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join("")}</row>`).join("")}</sheetData></worksheet>`;
}
function files(sheets: Sheet[]): [string, string][] {
  const R = `${NS}/officeDocument/2006/relationships`, T = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const rels = (list: [string, string][]) => `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${R}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
  return [
    ["[Content_Types].xml", `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", rels([...sheets.map((_, i): [string, string] => ["worksheet", `worksheets/sheet${i + 1}.xml`]), ["styles", "styles.xml"]])],
    ["xl/styles.xml", `${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
}
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const xlsx = (sheets: Sheet[]) => zip(files(sheets));
/** Đóng gói các file văn bản thành zip không nén (đủ cho xlsx). */
export function zip(list: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], dir: Uint8Array[] = [];
  const rec = (fields: [number, 2 | 4][], tail: Uint8Array) => {
    const out = new Uint8Array(fields.reduce((n, f) => n + f[1], 0) + tail.length), v = new DataView(out.buffer);
    let at = 0; for (const [x, size] of fields) { if (size === 2) v.setUint16(at, x, true); else v.setUint32(at, x, true); at += size; }
    out.set(tail, at); return out;
  };
  let offset = 0;
  for (const [name, text] of list) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    // 0x21 = ngày 01/01/1980, cờ 0x800 = tên UTF-8
    const common: [number, 2 | 4][] = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]];
    const local = rec([[0x04034b50, 4], ...common], n);
    dir.push(rec([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]], n));
    parts.push(local, data); offset += local.length + data.length;
  }
  const size = dir.reduce((s, d) => s + d.length, 0);
  const all = [...parts, ...dir, rec([[0x06054b50, 4], [0, 2], [0, 2], [list.length, 2], [list.length, 2], [size, 4], [offset, 4], [0, 2]], new Uint8Array())];
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
  let at = 0; for (const a of all) { out.set(a, at); at += a.length; }
  return out;
}
export function downloadXlsx(name: string, sheets: Sheet[]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([xlsx(sheets)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
