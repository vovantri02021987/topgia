// Kiểm thử bộ đọc file kế hoạch sản xuất (src/lib/ke-hoach.ts) trên file mẫu dựng lại từ bảng CA 2 ngày 15/12/2026, và phần ghép kế hoạch với thực tế.
// Chạy: npm run test:ke-hoach. Không cần database.
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { buildBoard, cellQty, editWarnings, comboLines, comboOf, giftsFromName, type ComboRow, currentPlanShift, hmin, lineTime, lineTotals, parsePlan, parsePlans, PlanError, planTotals, planWindow, type PlanView } from "../src/lib/ke-hoach";
import { zip } from "../src/lib/xlsx";
let n = 0;

// ---------- Dựng file xlsx mẫu (có chữ đỏ, nền vàng, ô gộp "CA 2") ----------
type V = string | number | null | { f: string; v: number } | { rich: string[] } | { s: number; v: string | number };
const col = (i: number): string => (i < 26 ? "" : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const RED = 1, YELLOW = 2;
function cellXml(v: V, ref: string, style = 0): string {
  if (v === null || v === "") return "";
  if (typeof v === "object" && "s" in v) return cellXml(v.v, ref, v.s);
  const s = style ? ` s="${style}"` : "";
  if (typeof v === "number") return `<c r="${ref}"${s}><v>${v}</v></c>`;
  if (typeof v === "string") return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  if ("f" in v) return `<c r="${ref}"${s}><f>${v.f}</f><v>${v.v}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is>${v.rich.map((t) => `<r><t>${esc(t)}</t></r>`).join("")}</is></c>`;
}
function book(rows: V[][], merges = "", compress = false, hiddenFirst = false): Uint8Array {
  const NS = "http://schemas.openxmlformats.org", R = `${NS}/officeDocument/2006/relationships`, T = "application/vnd.openxmlformats-officedocument.spreadsheetml", H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const sheet = `${H}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cellXml(v, col(c) + (i + 1))).join("")}</row>`).join("")}</sheetData>${merges}</worksheet>`;
  const files: [string, string][] = [
    ["[Content_Types].xml", `${H}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${T}.worksheet+xml"/></Types>`],
    ["_rels/.rels", `${H}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${H}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}">${hiddenFirst ? '<bookViews><workbookView activeTab="1"/></bookViews>' : ""}<sheets>${hiddenFirst ? '<sheet name="Cũ" sheetId="9" state="hidden" r:id="rId9"/>' : ""}<sheet name="CA2" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${H}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId9" Type="${R}/worksheet" Target="worksheets/sheet0.xml"/></Relationships>`],
    ["xl/worksheets/sheet0.xml", `${H}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>bản cũ</t></is></c></row></sheetData></worksheet>`],
    ["xl/styles.xml", `${H}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFF0000"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf fontId="1" fillId="2"/></cellStyleXfs><cellXfs count="3"><xf fontId="0" fillId="0"/><xf fontId="1" fillId="0" applyFont="1"/><xf fontId="0" fillId="2" applyFill="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", sheet],
  ];
  if (!compress) return zip(files);
  // Excel thật nén deflate: dựng zip nén để kiểm tra đường giải nén.
  const enc = new TextEncoder(), parts: Buffer[] = [], dir: Buffer[] = []; let off = 0;
  for (const [name, text] of files) {
    const nm = Buffer.from(enc.encode(name)), raw = Buffer.from(enc.encode(text)), data = deflateRawSync(raw);
    const loc = Buffer.alloc(30); loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(0x800, 6); loc.writeUInt16LE(8, 8); loc.writeUInt32LE(data.length, 18); loc.writeUInt32LE(raw.length, 22); loc.writeUInt16LE(nm.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x800, 8); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nm.length, 28); cd.writeUInt32LE(off, 42);
    parts.push(loc, nm, data); dir.push(cd, nm); off += 30 + nm.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, d, end]));
}

// Bảng CA 2 ngày 15/12/2026: [mã, tên, QC pallet, tổng, {line: số thùng}], "r" = chữ đỏ
const DATA: [string, string, number | null, number, Record<number, number | `${number}r`>][] = [
  ["02010102001", "1 thùng 16 gói giấy ăn 3 màu", 200, 800, { 1: 400 }], ["02010102008", "1 thùng 30 gói giấy ăn 3 màu", 96, 2304, { 1: 1152 }],
  ["02010102002", "1 thùng 46 gói giấy ăn 3 màu", 50, 600, { 1: 300 }], ["02010101001", "1 bịch 10 gói giấy ăn đa sắc", 140, 420, {}],
  ["02010101008", "1 thùng 20 gói giấy ăn đa sắc", 100, 800, {}], ["02010101011", "1 thùng 30 gói giấy ăn đa sắc", 80, 960, {}],
  ["0201010100105", "1 thùng 30 gói giấy ăn Tết 2027", 96, 3072, { 15: 1536 }], ["0201010100106", "1 thùng 40 gói giấy ăn Tết 2027", 72, 576, { 15: "576r" }],
  ["02010106005", "1 thùng 16 gói giấy ăn sắc hạ", 125, 750, { 14: 375 }], ["02010106014", "1 thùng 20 gói giấy ăn sắc hạ", 100, 1000, { 14: 500 }],
  ["02010106008", "1 thùng 30 gói giấy ăn sắc hạ (cấp thùng 40 đa sắc)", 80, 3400, { 3: "1800r", 14: 800 }], ["0209020100025", "1 thùng 20 gói giấy ăn Giagia 4 lớp", 160, 960, { 2: 480 }],
  ["0209020100024", "1 thùng 30 gói giấy ăn Giagia 4 lớp", 120, 2160, { 2: 1080 }], ["02010101009", "1 thùng 6 bịch giấy vệ sinh rút đáy đa sắc", 70, 4340, {}],
  ["02010101012", "1 thùng 10 bịch giấy vệ sinh rút đáy đa sắc", 40, 400, {}], ["02010101013", "1 thùng 12 bịch giấy vệ sinh rút đáy đa sắc", 28, 3920, { 9: "1064r", 10: "1064r", 12: "1064r" }],
  ["02010104001", "1 thùng 6 bịch giấy vệ sinh rút đáy tiểu hạ", 96, 19584, { 8: 3072, 11: 2880, 13: 2400 }], ["02010113001", "1 thùng 4 bịch khăn giấy rút đáy đa năng PIO", 132, 2772, { 4: "1452r", 6: 660 }],
  ["02010113003", "1 thùng 5 bịch khăn giấy rút đáy đa năng PIO", 132, 7788, { 4: "2244r", 6: 2772 }], ["0201011500011", "1 thùng 4 bịch giấy vệ sinh rút đáy Cappy (thùng 5 mino+quà)", null, 2000, { 7: 1000 }],
  ["02010115002", "1 thùng 10 bịch giấy vệ sinh rút đáy Cappy", 60, 3600, { 7: 1800 }], ["02010116001", "1 thùng 5 bịch giấy vệ sinh rút đáy Mino", 96, 1728, { 5: 864 }],
  ["02010116002", "1 thùng 10 bịch giấy vệ sinh rút đáy Mino", 60, 2760, { 5: 1380 }],
];
const LABELS = ["GA", "GA", "GAĐ", "PIO", "CAPPY/ MINO", "PIO", "CAPPY/ MINO", "TH", "ĐS", "ĐS", "TH", "ĐS", "TH", "GA", "GA"], YEL = [3, 4, 9, 10, 12, 15];
const L = Array.from({ length: 15 }, (_, i) => i + 1);
function ca2Rows(o: { head?: V[]; caText?: string; extra?: V[][]; cell?: (sku: string, line: number) => V | undefined } = {}): V[][] {
  const top: V[] = [null, null, null, o.caText ?? "CA 2"];
  const head: V[] = o.head ?? ["MÃ SP", "Ngày 15/12/2026", "QC PALLET", ...L.map((l) => (YEL.includes(l) ? { s: YELLOW, v: l } : l)), "Tổng"];
  const body = DATA.map(([sku, name, qc, total, cells]): V[] => [sku, name, qc, ...L.map((l) => {
    const x = o.cell?.(sku, l); if (x !== undefined) return x;
    const v = cells[l]; if (v === undefined) return "-";
    return typeof v === "string" ? { s: RED, v: Number(v.slice(0, -1)) } : v;
  }), total]);
  return [top, head, ...body, ...(o.extra ?? []), [null, null, null, ...LABELS, 1]];
}
const MERGE = '<mergeCells count="1"><mergeCell ref="D1:R1"/></mergeCells>';

// ---------- Đọc file CA 2 ----------
for (const compress of [false, true]) {
  const p = await parsePlan(book(ca2Rows(), MERGE, compress));
  assert.deepEqual([p.day, p.no, p.items.length, p.lines.length], ["2026-12-15", 2, 18, 15], "ngày, ca, số mã có chạy line (mã không chạy bị bỏ), số line"); n++;
  const all = p.items.flatMap((i) => i.cells);
  assert.equal(all.reduce((s, c) => s + c.qty, 0), 32715, "tổng thùng của ca"); n++;
  assert.equal(p.items.reduce((s, i) => s + (i.total ?? 0), 0), 59774, "file một ca: cột Tổng lưu nguyên"); n++;
  assert.deepEqual(p.lines.filter((l) => l.flagged).map((l) => l.no), YEL, "line tô vàng"); n++;
  assert.deepEqual([p.lines[2].label, p.lines[4].label, p.lines[7].label], ["GAĐ", "CAPPY/ MINO", "TH"], "nhãn line"); n++;
  assert.equal(all.filter((c) => c.red).length, 7, "7 ô chữ đỏ"); n++;
  assert.deepEqual(planTotals(p.items), { qty: 32715, pallets: 413.5, cellsWithoutQc: 1 }, "413,5 pallet, 1 ô thiếu QC"); n++;
  assert.deepEqual(p.warnings.map((w) => w.key), ["FRACTIONAL_PALLET:02010106008:3", "MISSING_QC:0201011500011:"], "đúng 2 cảnh báo"); n++;
  assert.equal(p.items[0].sku, "02010102001", "giữ số 0 đầu mã"); n++;
}
assert.equal((await parsePlan(book(ca2Rows({ caText: "CA 1" })))).no, 1); n++;

// ---------- Ô đặc biệt ----------
const odd = await parsePlan(book(ca2Rows({ cell: (sku, l) => sku === "02010102008" && l === 1 ? { rich: ["1,", "152"] } : sku === "02010102001" && l === 1 ? { f: "200*2", v: 400 } : sku === "02010102002" && l === 1 ? "1.152" : sku === "02010101001" && l === 2 ? "  " : undefined })));
assert.deepEqual(["02010102001", "02010102008", "02010102002"].map((k) => odd.items.find((i) => i.sku === k)!.cells.map((c) => c.qty)), [[400], [1152], [1152]], "công thức, rich text, chuỗi có dấu nghìn"); n++;
assert.ok(!odd.items.some((i) => i.sku === "02010101001"), "ô trống bỏ qua, mã không chạy line nào không vào kế hoạch"); n++;
assert.deepEqual([cellQty("1,152"), cellQty("1.152"), cellQty("-"), cellQty(""), cellQty("12"), cellQty("abc"), cellQty(5)], [1152, 1152, null, null, 12, "bad", 5]); n++;
const dup = await parsePlan(book(ca2Rows({ extra: [["02010102001", "1 thùng 16 gói (dòng 2)", 200, 100, ...L.slice(1).map(() => "-"), 0]] })));
assert.deepEqual([dup.items.length, dup.items[0].cells], [18, [{ line: 1, qty: 500, red: false }]], "mã lặp: cộng dồn cùng line"); n++;
assert.ok(dup.warnings.some((w) => w.key === "DUPLICATE_CELL:02010102001:1")); n++;
const numSku = await parsePlan(book(ca2Rows({ extra: [[2010102999, "Mã ô số", 100, 100, 100, ...L.slice(1).map(() => "-"), 100]] })));
assert.ok(numSku.items.some((i) => i.sku === "2010102999") && numSku.warnings.some((w) => w.key === "SKU_NUMERIC:2010102999:"), "mã ô số giữ dạng chữ, có cảnh báo"); n++;
const badCell = await parsePlan(book(ca2Rows({ cell: (sku, l) => (sku === "02010102001" && l === 2 ? "abc" : undefined) })));
assert.ok(badCell.warnings.some((w) => w.key === "BAD_CELL:02010102001:2")); n++;

// Mã/tên/QC gộp ô theo chiều dọc qua 2 dòng: dòng dưới vẫn thuộc mã đó
const merged = await parsePlan(book(ca2Rows({ extra: [[null, null, null, ...L.map((l) => (l === 2 ? 600 : "-")), null]] }), '<mergeCells count="3"><mergeCell ref="D1:R1"/><mergeCell ref="A25:A26"/><mergeCell ref="C25:C26"/></mergeCells>'));
assert.deepEqual(merged.items.find((i) => i.sku === "02010116002")!.cells.map((c) => [c.line, c.qty]), [[2, 600], [5, 1380]], "ô mã gộp dọc: dòng dưới lấy mã của ô gộp"); n++;
const lost = await parsePlan(book(ca2Rows({ extra: [["GA", "dòng thiếu mã", 100, ...L.map((l) => (l === 2 ? 600 : "-")), null]] })));
assert.ok(lost.warnings.some((w) => w.code === "BAD_ROW" && w.message.includes("line 2")), "dòng có số thùng nhưng không có mã: cảnh báo, không bỏ im lặng"); n++;
const fl = await parsePlan(book(ca2Rows({ cell: (sku, l) => (sku === "02010102001" && l === 1 ? { f: "4.1*120", v: 4.1 * 120 } : undefined) })));
assert.equal(fl.items[0].cells[0].qty, 492, "công thức ra số gần nguyên được làm tròn"); n++;
assert.equal((await parsePlan(book(ca2Rows({ head: ["MÃ SP", 46371, "QC PALLET", ...L, "Tổng"] })))).day, "2026-12-15", "ô ngày kiểu Date của Excel"); n++;
assert.equal((await parsePlan(book(ca2Rows(), MERGE, false, true))).items.length, 18, "bỏ trang tính ẩn, đọc trang đang mở"); n++;

// ---------- File sai ----------
const code = async (b: Uint8Array) => { try { await parsePlan(b); return "OK"; } catch (e) { return e instanceof PlanError ? e.code : String(e); } };
assert.equal(await code(book(ca2Rows({ head: ["MÃ SP", "Ngày 15/12/2026", "QC PALLET", "a", "b", "c", "Tổng"] }))), "NO_LINE_HEADER"); n++;
assert.equal(await code(book(ca2Rows({ head: ["MÃ SP", "Ngày", "QC PALLET", ...L, "Tổng"] }))), "NO_DATE"); n++;
assert.equal(await code(book(ca2Rows({ caText: "KẾ HOẠCH" }))), "NO_SHIFT"); n++;
assert.equal(await code(book(ca2Rows({ caText: "CA 3" }))), "BAD_SHIFT"); n++;
assert.equal(await code(book(ca2Rows({ cell: (sku, l) => (sku === "02010102001" && l === 1 ? -5 : undefined) }))), "NEGATIVE_QTY"); n++;
assert.equal(await code(book(ca2Rows({ cell: (sku, l) => (sku === "02010102001" && l === 1 ? 10.5 : undefined) }))), "BAD_QTY"); n++;
assert.equal(await code(new TextEncoder().encode("không phải xlsx")), "BAD_FILE"); n++;
assert.equal(await code(book([[null, null, null, "CA 2"], ["MÃ SP", "Ngày 15/12/2026", "QC", ...L, "Tổng"]])), "NO_ITEMS"); n++;

// ---------- Ghép kế hoạch với thực tế ----------
const p = await parsePlan(book(ca2Rows()));
const view: PlanView = { id: 1, day: p.day, no: p.no, version: 1, status: "PUBLISHED", file: "ca2.xlsx", lines: p.lines, warnings: [], uploaded_by: "KH", uploaded_at: "", published_by: "KH", published_at: "",
  items: p.items.map((i) => ({ ...i, known: true, cells: i.cells.map((c) => ({ ...c, changed: c.red })) })) };
const b = buildBoard(view, [{ sku: "02010106008", line: 3, qty: 800 }, { sku: "02010106008", line: 14, qty: 400 }, { sku: "ZZ-NGOAI", line: 1, qty: 50 }], [{ sku: "02010106008", qty: 960 }, { sku: "ZZ-KHAC", qty: 10 }]);
const r = b.rows.find((x) => x.sku === "02010106008")!;
assert.deepEqual([r.planned, r.reported, r.received, r.remaining, r.incoming, r.pallets, r.palletsRemaining, r.byLine.get(3)], [2600, 1200, 960, 1640, 240, 32.5, 20.5, 800]); n++;
assert.deepEqual(b.extra, [{ sku: "ZZ-KHAC", reported: 0, received: 10 }, { sku: "ZZ-NGOAI", reported: 50, received: 0 }], "mã có báo/nhận nhưng không có trong kế hoạch"); n++;
assert.deepEqual([b.totals.planned, b.totals.pallets, b.totals.received, b.totals.remaining], [32715, 413.5, 960, 32715 - 960]); n++;
const lt = lineTotals(view);
assert.deepEqual([lt.get(3)!.qty, lt.get(3)!.pallets, lt.get(3)!.skus[0].changed, lt.get(7)!.pallets], [1800, 22.5, true, 30], "thẻ line: line 3 có 22,5 pallet, số đỏ"); n++;
assert.deepEqual(buildBoard(null, [], []).rows, []); n++;
// ---------- File nhà máy: nhiều trang "KH dd.mm", CA 1 và CA 2 cạnh nhau ----------
type Pg = { name: string; rows: V[][]; merges?: string; hiddenRows?: number[]; hidden?: boolean };
function bookN(pages: Pg[], active: number): Uint8Array {
  const NS = "http://schemas.openxmlformats.org", R = `${NS}/officeDocument/2006/relationships`, H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ws = (p: Pg) => `${H}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${p.rows.map((r, i) => `<row r="${i + 1}"${p.hiddenRows?.includes(i + 1) ? ' hidden="1"' : ""}>${r.map((v, c) => cellXml(v, col(c) + (i + 1))).join("")}</row>`).join("")}</sheetData>${p.merges ?? ""}</worksheet>`;
  const base = zipFiles(book([["x"]]));
  return zip([
    ...base.filter(([n]) => !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/)/.test(n)),
    ["xl/workbook.xml", `${H}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}"><bookViews><workbookView activeTab="${active}"/></bookViews><sheets>${pages.map((p, i) => `<sheet name="${esc(p.name)}" sheetId="${i + 1}"${p.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${H}<Relationships xmlns="${NS}/package/2006/relationships">${pages.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rS" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ...pages.map((p, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, ws(p)]),
  ]);
}
// Tách lại các tệp từ zip không nén do book() dựng (chỉ để dùng lại styles.xml, [Content_Types].xml).
function zipFiles(z: Uint8Array): [string, string][] {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength), td = new TextDecoder(), out: [string, string][] = []; let p = 0;
  while (v.getUint32(p, true) === 0x04034b50) {
    const cs = v.getUint32(p + 18, true), nl = v.getUint16(p + 26, true), xl = v.getUint16(p + 28, true);
    out.push([td.decode(z.subarray(p + 30, p + 30 + nl)), td.decode(z.subarray(p + 30 + nl + xl, p + 30 + nl + xl + cs))]); p += 30 + nl + xl + cs;
  }
  return out;
}
const blank = (n: number) => Array.from({ length: n }, () => null as V);
// Cột: A mã, B tên, C SL, D loại thùng, E sản lượng, F QC PALLET, G:U ca 1 line 1..15, V:AJ ca 2 line 1..15, AK Tổng (công thức chỉ cộng G:AG như file thật)
const line2 = (c1: Record<number, V>, c2: Record<number, V>) => [...L.map((l) => c1[l] ?? null), ...L.map((l) => c2[l] ?? null)];
const kh = (date: string, rows: [string, string, V, Record<number, V>, Record<number, V>][], tail: V[][] = []): V[][] => [
  ["#REF!"], [...blank(6), "CA 1", ...blank(14), "CA 2"],
  ["MÃ SP", `Ngày ${date}`, "SL", "LOẠI THÙNG", "sản lượng", "QC PALLET", ...L, ...L.map((l) => (l === 15 ? { s: YELLOW, v: l } : l)), "Tổng", "LỆCH"],
  ...rows.map(([sku, name, qc, c1, c2]): V[] => [sku, name, 16, 200, 106.67, qc, ...line2(c1, c2), 0, 0]),
  [...blank(6), ...LABELS, ...LABELS.map((t) => t.replace("CAPPY/ MINO", "CAPPY/MINO")), 1], [], ...tail,
];
const KHM = '<mergeCells count="2"><mergeCell ref="G2:U2"/><mergeCell ref="V2:AJ2"/></mergeCells>';
const day17 = kh("17/12/2026", [
  ["02010102008", "1 thùng 30 gói giấy ăn 3 màu", 96, { 1: 1152, 15: 480 }, { 1: 1152, 15: 480 }],
  ["02010102010", "1 thùng 36 gói (lọc ẩn)", 70, {}, {}],
  ["02010113003", "GVS 5 BỊCH PIO + QUÀ (dòng cũ trùng mã)", 1, {}, {}],
  ["02010101013", "1 thùng 12 bịch đa sắc", 28, { 11: { s: RED, v: 1064 }, 12: 896 }, { 11: 1064, 12: 1064 }],
  ["02010113003", "1 thùng 5 bịch khăn giấy PIO", 132, { 4: 2904, 5: 1584 }, { 4: 2904, 5: 1584 }],
  ["0201011500011", "Cappy thùng 5 mino + quà", 1, { 7: 700 }, { 7: 700 }],
  ["02010106005", "1 thùng 16 gói sắc hạ", 125, { 3: 500 }, {}],
], [[null, "1 thùng 30 gói (bảng tính pallet phụ)", null, null, null, null, 12, ...blank(14), 12]]);
const fac = bookN([
  { name: "0.DANH MỤC", rows: [["x"]], hidden: true },
  { name: "KH 16.12 ", rows: kh("16/12/2026", [["02010102001", "1 thùng 16 gói", 200, { 1: 400 }, { 1: 400 }]]), merges: KHM },
  { name: "KH 17.12 ", rows: day17, merges: KHM, hiddenRows: [5, 6] },
  { name: "KH 18.12", rows: kh("17/12/2026", [["02010102001", "1 thùng 16 gói", 200, { 1: 400 }, {}]]), merges: KHM },
  { name: "tuần", rows: [["Tuần 51"]] },
], 2);
const fb = await parsePlans(fac);
assert.deepEqual([fb.sheet, fb.sheets, fb.plans.map((p) => [p.day, p.no])], ["KH 17.12", ["KH 16.12", "KH 17.12", "KH 18.12", "tuần"], [["2026-12-17", 1], ["2026-12-17", 2]]], "đọc trang đang mở, bỏ trang ẩn, ra 2 ca"); n++;
const [f1p, f2p] = fb.plans;
const cells = (p: typeof f1p) => p.items.map((i) => `${i.sku}:${i.qc}:${i.cells.map((c) => `${c.line}=${c.qty}${c.red ? "r" : ""}`).join(",")}`);
assert.deepEqual(cells(f1p), ["02010102008:96:1=1152,15=480", "02010101013:28:11=1064r,12=896", "02010113003:132:4=2904,5=1584", "0201011500011:null:7=700", "02010106005:125:3=500"],
  "ca 1: dòng lọc ẩn không chạy bị bỏ, dòng cũ trùng mã không lấy QC 1, QC 1 coi như thiếu"); n++;
assert.deepEqual(cells(f2p), ["02010102008:96:1=1152,15=480", "02010101013:28:11=1064,12=1064", "02010113003:132:4=2904,5=1584", "0201011500011:null:7=700"], "ca 2 đọc cột V:AJ"); n++;
assert.deepEqual(f1p.items.map((i) => i.total), [3264, 4088, 8976, 1400, 500], "tổng ngày = ca 1 + ca 2 (không theo cột Tổng của file)"); n++;
assert.deepEqual([f1p.lines[6].label, f2p.lines[6].label, f1p.lines[14].flagged, f2p.lines[14].flagged], ["CAPPY/ MINO", "CAPPY/MINO", false, true], "nhãn và line tô vàng theo từng ca"); n++;
assert.deepEqual([f1p.warnings.map((w) => w.code), f2p.warnings.map((w) => w.code)], [["MISSING_QC"], ["MISSING_QC"]], "dừng ở dòng nhãn line, bảng phụ bên dưới không báo lỗi"); n++;
const f16 = await parsePlans(fac, "KH 16.12");
assert.deepEqual([f16.sheet, f16.plans.map((p) => p.items[0].cells[0].qty)], ["KH 16.12", [400, 400]], "chọn trang khác"); n++;
const f18 = await parsePlans(fac, "KH 18.12");
assert.deepEqual([f18.plans[0].warnings.map((w) => w.key), f18.plans[1].items.length], [["SHEET_DATE::"], 0], "tên trang khác ngày tiêu đề: cảnh báo; ca không có số thùng: 0 mã"); n++;
assert.equal(await parsePlans(fac, "tuần").then(() => "OK", (e) => e.code), "NO_LINE_HEADER"); n++;
const hid = await parsePlans(bookN([{ name: "KH 17.12", rows: day17, merges: KHM, hiddenRows: [4] }], 0));
assert.ok(hid.plans[0].warnings.some((w) => w.key === "HIDDEN_ROW:02010102008:"), "dòng ẩn có số thùng: vẫn tính, có cảnh báo"); n++;
const noCa = kh("17/12/2026", [["02010102001", "x", 200, { 1: 400 }, { 1: 400 }]]); noCa[1] = [];
assert.deepEqual((await parsePlans(bookN([{ name: "KH 17.12", rows: noCa }], 0))).plans.map((p) => p.no), [1, 2], "không có ô CA: dãy trước là ca 1, dãy sau là ca 2"); n++;

// Ca nhà máy: ca 1 07–19h, ca 2 19h–07h sáng hôm sau
const T = (x: string) => Date.parse(x + "Z"), iso = (t: number) => new Date(t).toISOString().slice(0, 16);
assert.deepEqual([planWindow("2026-12-16", 1), planWindow("2026-12-16", 2)].map((w) => [iso(w.start), iso(w.end)]),
  [["2026-12-16T07:00", "2026-12-16T19:00"], ["2026-12-16T19:00", "2026-12-17T07:00"]]); n++;
assert.deepEqual(["2026-12-16T06:59", "2026-12-16T07:00", "2026-12-16T18:59", "2026-12-16T19:00", "2026-12-17T03:00"].map((x) => currentPlanShift(T(x))),
  [{ day: "2026-12-15", no: 2 }, { day: "2026-12-16", no: 1 }, { day: "2026-12-16", no: 1 }, { day: "2026-12-16", no: 2 }, { day: "2026-12-16", no: 2 }], "trước 7h sáng thuộc ca 2 hôm trước"); n++;
const lt2 = { hours: [{ line: 3, hours: "9.50" }], down: [{ line: 3, min: 35 }], elapsed_min: 300, open: [] };
assert.deepEqual([lineTime(lt2, 3), lineTime(lt2, 1)].map((t) => [t.plannedMin, t.custom, t.downMin, t.runMin]), [[570, true, 35, 265], [720, false, 0, 300]], "giờ chạy = đã qua − dừng, không vượt giờ chạy kế hoạch; mặc định cả ca 12 giờ"); n++;
assert.equal(lineTime({ ...lt2, elapsed_min: 700 }, 3).runMin, 570, "line chạy 9,5 giờ: đã chạy không vượt 9h30"); n++;
assert.deepEqual([hmin(265), hmin(720), hmin(5)], ["4h25", "12h00", "0h05"]); n++;
// Quà khuyến mãi ghi dưới dòng nhãn line: tên quà, tổng = tổng các ô line, combo (ô gộp); dòng định mức / tổng không khớp bị bỏ
const giftRows: V[][] = [
  [null, "định mức cho phép", null, null, null, null, ...line2({ 1: 1800, 8: 2400 }, {})],
  [null, "Ly thủy tinh tre 380ml", 2900, "6TH + Bình giữ nhiệt", null, null, ...line2({ 8: 2000, 13: 900 }, {})],
  [null, "Lì xì", 2900, null, null, null, ...line2({ 8: 2000, 13: 900 }, {})],
  [null, "5 PIO + TH MINI", 672, "5 PIO + QUÀ", null, null, ...line2({ 7: 124 }, {})],
  [null, "Khăn ướt", 300, "6TH + khăn", null, null, ...line2({ 8: 100 }, { 8: 200 })],
];
const gk = await parsePlans(bookN([{ name: "KH 18.12", rows: kh("18/12/2026", [["02010104001", "1 thùng 6 bịch tiểu hạ", 132, { 8: 2496, 13: 2496 }, { 8: 2496 }]], giftRows),
  merges: '<mergeCells count="3"><mergeCell ref="G2:U2"/><mergeCell ref="V2:AJ2"/><mergeCell ref="D8:D9"/></mergeCells>' }], 0));
assert.deepEqual(gk.plans.map((p) => p.gifts.map((g) => `${g.name}|${g.combo}|${g.cells.map((c) => `${c.line}=${c.qty}`).join(",")}`)),
  [["Ly thủy tinh tre 380ml|6TH + Bình giữ nhiệt|8=2000,13=900", "Lì xì|6TH + Bình giữ nhiệt|8=2000,13=900", "Khăn ướt|6TH + khăn|8=100"], ["Khăn ướt|6TH + khăn|8=200"]],
  "đọc quà theo line từng ca, combo lấy từ ô gộp; bỏ dòng định mức và dòng tổng không khớp"); n++;
const gview = { ...gk.plans[0], id: 1, version: 1, status: "DRAFT", file: null, uploaded_by: "", uploaded_at: "", published_by: null, published_at: null,
  items: gk.plans[0].items.map((i) => ({ ...i, known: true, cells: i.cells.map((c) => ({ ...c, changed: false })) })) } as PlanView;
const gl = comboLines(gview, new Map([["02010104001", { sku: "02010104001", combo: true, gifts: [{ name: "Lồng đèn", qty: 1 }], note: null }]]));
assert.deepEqual([...gl.entries()].map(([l, xs]) => [l, xs.map((x) => `${x.info.source}:${x.name}:${x.need.map((g) => `${g.qty} ${g.name}`).join("+")}`)]),
  [[8, ["file:6TH + Bình giữ nhiệt:2000 Ly thủy tinh tre 380ml+2000 Lì xì", "file:6TH + khăn:100 Khăn ướt"]], [13, ["file:6TH + Bình giữ nhiệt:900 Ly thủy tinh tre 380ml+900 Lì xì"]]],
  "line có quà trong file: lấy theo file, không cộng thêm quà theo danh mục"); n++;
// Khối "Quà khuyến mãi" có tiêu đề (file 24-25/12): tên quà ở cột B, số quà nằm thẳng ở cột line của từng ca, không có cột tổng / combo.
const giftRows2: V[][] = [
  [null, "định mức cho phép", null, null, null, null, ...line2({ 1: 1800 }, {})],
  [], [null, "Quà khuyến mãi"], [],
  [null, "Bình chill", null, null, null, null, ...line2({ 5: 1400, 6: 1400 }, { 7: 1400 })],
  [null, "Gấu dê", null, null, null, null, ...line2({ 3: 1620 }, {})],
  [null, "Khăn ướt (không chạy ca này)", null, null, null, null, ...line2({}, {})],
];
const gk2 = await parsePlans(bookN([{ name: "KH 25.12 ", rows: kh("25/12/2026", [
  ["0201011500011", "GVS 5 BỊCH MINO + bình đá 1l", 60, { 5: 490, 7: 490 }, { 5: 490, 7: 490 }], ["0201010100125", "1 thùng 20 gói", 60, { 3: 1530 }, { 3: 1530 }]], giftRows2), merges: KHM }], 0), "KH 25.12");
assert.deepEqual(gk2.plans.map((p) => p.gifts.map((g) => `${g.name}|${g.combo}|${g.cells.map((c) => `${c.line}=${c.qty}`).join(",")}`)),
  [["Bình chill|null|5=1400,6=1400", "Gấu dê|null|3=1620"], ["Bình chill|null|7=1400"]], "đọc quà theo line từng ca; dòng quà không có số ở ca nào thì bỏ"); n++;
assert.deepEqual(gk2.plans.map((p) => p.warnings.filter((w) => w.code === "GIFT_NO_RUN").map((w) => w.key)), [["GIFT_NO_RUN:Bình chill:6"], []], "quà ghi ở line không chạy mã nào: cảnh báo, ca còn lại không cảnh báo"); n++;
const gv2 = { ...gk2.plans[0], id: 1, version: 1, status: "DRAFT", file: null, uploaded_by: "", uploaded_at: "", published_by: null, published_at: null,
  items: gk2.plans[0].items.map((i) => ({ ...i, known: true, cells: i.cells.map((c) => ({ ...c, changed: false })) })) } as PlanView;
assert.deepEqual([...comboLines(gv2, new Map()).entries()].map(([l, xs]) => [l, xs.map((x) => `${x.sku}|${x.qty}|${x.need.map((g) => `${g.qty} ${g.name}`).join("+")}`)]),
  [[3, ["|null|1620 Gấu dê"]], [5, ["0201011500011|490|1400 Bình chill"]], [6, ["|null|1400 Bình chill"]], [7, ["0201011500011|490|null bình đá 1l"]]] as never,
  "quà không ghi combo gắn với mã combo chạy trên line đó (tên có dấu +); line không có mã combo thì để nguyên; line 7 không có quà trong file nên vẫn đoán theo tên mã"); n++;
assert.equal(day17.length > 0 && (await parsePlans(fac)).plans[0].gifts.length, 0, "file không có khối quà: không có quà"); n++;
// Cảnh báo cho kế hoạch sửa trên app: cùng khóa và lời nhắc với khi đọc file
assert.deepEqual(editWarnings([{ sku: "A1", qc: null, cells: [{ line: 3, qty: 10 }, { line: 5, qty: 20 }] }, { sku: "B2", qc: 30, cells: [{ line: 1, qty: 700 }, { line: 2, qty: 600 }] }]).map((w) => w.key),
  ["MISSING_QC:A1:", "FRACTIONAL_PALLET:B2:1"], "mã thiếu QC và pallet lẻ"); n++;
// Combo quà: đoán quà theo tên mã, danh mục ghi đè, line chạy combo và số quà cần
assert.deepEqual(["1 thùng 20 gói giấy ăn Tết 2027 + quà gấu bông (lẻ)", "1 thùng 20 gói Tết + bao lì xì + set trang trí", "GVS 5 BỊCH PIO + QUÀ", "1 thùng 4 bịch Cappy (thùng 5 mino+quà)", "GVS 6 BỊCH TIỂU HẠ+ LỒNG ĐÈN", "1 thùng 6 bịch Cappy"]
  .map((x) => giftsFromName(x).map((g) => g.name)), [["gấu bông lẻ"], ["bao lì xì", "set trang trí"], ["Quà (chưa khai báo loại)"], ["Quà (chưa khai báo loại)"], ["LỒNG ĐÈN"], []]); n++;
const cat = new Map<string, ComboRow>([["C1", { sku: "C1", combo: true, gifts: [{ name: "Bình đá", qty: 2 }], note: null }], ["C2", { sku: "C2", combo: false, gifts: [], note: null }]]);
assert.equal(comboOf("C2", "GVS + QUÀ", cat), null, "khai báo không phải combo: tắt nhận diện theo tên"); n++;
assert.equal(comboOf("C1", "GVS 5 bịch", cat)?.source, "catalog"); n++;
const cpv = { lines: [{ no: 1, label: null, flagged: false }, { no: 2, label: null, flagged: false }, { no: 3, label: null, flagged: false }],
  items: [{ sku: "C1", name: "GVS 5 bịch", cells: [{ line: 3, qty: 700 }] }, { sku: "C3", name: "GVS + lồng đèn", cells: [{ line: 1, qty: 10 }, { line: 3, qty: 5 }] }, { sku: "P", name: "GVS", cells: [{ line: 2, qty: 9 }] }] } as unknown as PlanView;
const cls = comboLines(cpv, cat);
assert.deepEqual([...cls.entries()].map(([l, xs]) => [l, xs.map((x) => [x.sku, x.qty, x.need.map((g) => [g.name, g.qty])])]),
  [[1, [["C3", 10, [["lồng đèn", null]]]]], [3, [["C1", 700, [["Bình đá", 1400]]], ["C3", 5, [["lồng đèn", null]]]]]], "line 2 không chạy combo; số quà = số quà/thùng × thùng"); n++;
console.log(`ĐẠT ${n} kiểm tra kế hoạch sản xuất (đọc file)`);
// Ghi file mẫu ra đĩa để thử tay trên giao diện: KH_FIXTURE_OUT=/tmp/ca2.xlsx npm run test:ke-hoach
if (process.env.KH_FIXTURE_OUT) { (await import("node:fs")).writeFileSync(process.env.KH_FIXTURE_OUT, book(ca2Rows(), MERGE, true)); console.log("Đã ghi", process.env.KH_FIXTURE_OUT); }
