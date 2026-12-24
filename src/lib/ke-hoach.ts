/** Kế hoạch sản xuất theo ca: đọc file Excel kế hoạch (ngay trên trình duyệt, không gửi file lên máy chủ) và ghép số kế hoạch với số line báo, số kho đã nhận.
 * Hàm thuần, chạy được cả trên trình duyệt lẫn Node (cần DecompressionStream). Mẫu file: bảng CA 2 ngày 15/12/2026. */

export type PlanCell = { line: number; qty: number; red: boolean };
export type PlanItem = { sku: string; name: string; qc: number | null; total: number | null; cells: PlanCell[] };
export type PlanLine = { no: number; label: string | null; flagged: boolean };
export type WarnCode = "MISSING_QC" | "FRACTIONAL_PALLET" | "DUPLICATE_CELL" | "SKU_NUMERIC" | "BAD_CELL" | "BAD_ROW" | "HIDDEN_ROW" | "SHEET_DATE" | "UNKNOWN_SKU" | "ALREADY_PUBLISHED" | "LATE_UPLOAD" | "GIFT_NO_RUN";
export type Warning = { key: string; code: WarnCode; message: string };
export type PlanGift = { name: string; combo: string | null; cells: { line: number; qty: number }[] };
export type ParsedPlan = { day: string; no: 1 | 2; lines: PlanLine[]; items: PlanItem[]; warnings: Warning[]; gifts: PlanGift[] };
export type PlanErrorCode = "BAD_FILE" | "NO_LINE_HEADER" | "NO_DATE" | "NO_SHIFT" | "BAD_SHIFT" | "NO_ITEMS" | "NEGATIVE_QTY" | "BAD_QTY";
export class PlanError extends Error {
  constructor(public code: PlanErrorCode, message: string) { super(message); this.name = "PlanError"; }
}

// ---------- Đọc xlsx tối thiểu: ô, chữ đỏ, nền vàng của trang tính đầu tiên ----------
type Cell = { v: string | number | null; s: number };
export type Sheet = { name: string; names: string[]; hidden: Set<number>; rows: Map<number, Map<number, Cell>>; red: boolean[]; yellow: boolean[]; merges: { r1: number; c1: number; r2: number; c2: number }[] };
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const de = (s: string) => (s.indexOf("&") < 0 ? s : s.replace(/&(#[xX]?[0-9a-fA-F]+|\w+);/g, (m, c: string) =>
  c[0] === "#" ? String.fromCodePoint(c[1] === "x" || c[1] === "X" ? parseInt(c.slice(2), 16) : +c.slice(1)) : (ENT[c] ?? m)));
const texts = (xml: string) => { let t = ""; for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)) t += m[1]; return de(t); };
export const colIndex = (L: string) => { let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const attr = (s: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(s)?.[1];

async function unzip(bytes: Uint8Array): Promise<Map<string, () => Promise<string>>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new PlanError("BAD_FILE", "File không phải Excel .xlsx.");
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const out = new Map<string, () => Promise<string>>(), td = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new PlanError("BAD_FILE", "File Excel bị hỏng.");
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = td.decode(bytes.subarray(p + 46, p + 46 + nl));
    out.set(name, async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = bytes.slice(start, start + csize);
      if (method === 0) return td.decode(raw);
      if (method !== 8) throw new PlanError("BAD_FILE", "Kiểu nén của file Excel không hỗ trợ.");
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
const isRed = (hex?: string) => { if (!hex || hex.length < 6) return false; const h = hex.slice(-6); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return r >= 0xc0 && g <= 0x40 && b <= 0x40; };
const isYellow = (hex?: string) => { if (!hex || hex.length < 6) return false; const h = hex.slice(-6); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return r >= 0xe0 && g >= 0xe0 && b <= 0x40; };
// Bảng màu mặc định của Excel: chỉ số 10 = đỏ, 13 = vàng (màu theo theme bỏ qua).
const INDEXED: Record<string, string> = { "2": "FF0000", "10": "FF0000", "5": "FFFF00", "13": "FFFF00" };
const colorOf = (tag?: string) => (tag ? attr(tag, "rgb") ?? INDEXED[attr(tag, "indexed") ?? ""] : undefined);

/** Đọc một trang tính: trang tên `pick` nếu có, không thì trang đang mở khi lưu file (activeTab); trang ẩn bỏ qua. */
export async function readSheet(buf: ArrayBuffer | Uint8Array, pick?: string): Promise<Sheet> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new PlanError("BAD_FILE", "File không phải Excel .xlsx.");
  const z = await unzip(bytes);
  const get = async (name: string) => (z.has(name) ? z.get(name)!() : "");
  const wb = await get("xl/workbook.xml"), rels = await get("xl/_rels/workbook.xml.rels");
  const tabs = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]), visible = tabs.filter((t) => !/state="(hidden|veryHidden)"/.test(t));
  const nameOf = (t: string) => de(attr(t, "name") ?? "").trim();
  const active = tabs[+(attr(/<workbookView\b[^>]*>/.exec(wb)?.[0] ?? "", "activeTab") ?? 0)];
  const chosen = (pick !== undefined ? visible.find((t) => nameOf(t) === pick.trim()) : undefined) ?? (active && visible.includes(active) ? active : visible[0]);
  const rid = attr(chosen ?? "", "r:id");
  let target = rid ? attr(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*>`).exec(rels)?.[0] ?? "", "Target") : undefined;
  if (target) target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
  const sheetName = target && z.has(target) ? target : [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new PlanError("BAD_FILE", "Không tìm thấy trang tính trong file.");
  const sst = [...(await get("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const st = await get("xl/styles.xml");
  const fonts = [...(/<fonts\b[\s\S]*?<\/fonts>/.exec(st)?.[0] ?? "").matchAll(/<font\b(?:\/>|[\s\S]*?<\/font>)/g)].map((m) => isRed(colorOf(/<color\b[^>]*>/.exec(m[0])?.[0])));
  const fills = [...(/<fills\b[\s\S]*?<\/fills>/.exec(st)?.[0] ?? "").matchAll(/<fill\b(?:\/>|[\s\S]*?<\/fill>)/g)].map((m) => isYellow(colorOf(/<fgColor\b[^>]*>/.exec(m[0])?.[0])));
  const xfs = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(st)?.[0] ?? "").matchAll(/<xf\b[^>]*>/g)].map((m) => [+(attr(m[0], "fontId") ?? 0), +(attr(m[0], "fillId") ?? 0)]);
  const sheet: Sheet = { name: chosen ? nameOf(chosen) : "", names: visible.map(nameOf), hidden: new Set(), rows: new Map(), red: xfs.map(([f]) => !!fonts[f]), yellow: xfs.map(([, f]) => !!fills[f]), merges: [] };
  const xml = await get(sheetName);
  // Dòng bị ẩn (thường do bộ lọc bỏ các mã không chạy).
  for (const m of xml.matchAll(/<row\b[^>]*>/g)) if (/\bhidden="(1|true)"/.test(m[0])) sheet.hidden.add(+(attr(m[0], "r") ?? 0));
  for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, L, R, a, inner] = m, t = attr(a, "t") ?? "n", s = +(attr(a, "s") ?? 0);
    let v: string | number | null = null;
    if (inner !== undefined) {
      const raw = /<v>([^<]*)<\/v>/.exec(inner)?.[1];
      if (t === "s") v = raw === undefined ? null : (sst[+raw] ?? null);
      else if (t === "inlineStr") v = texts(inner);
      else if (t === "str" || t === "e") v = raw === undefined ? null : de(raw);
      else if (raw !== undefined && raw !== "") v = t === "b" ? raw : Number(raw);
    }
    let row = sheet.rows.get(+R); if (!row) sheet.rows.set(+R, (row = new Map()));
    row.set(colIndex(L), { v, s });
  }
  for (const m of xml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) sheet.merges.push({ r1: +m[2], c1: colIndex(m[1]), r2: +m[4], c2: colIndex(m[3]) });
  return sheet;
}

// ---------- Đọc bảng kế hoạch ----------
const norm = (v: unknown) => (typeof v === "string" ? v.normalize("NFC").replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");
/** Số thùng trong ô: số; chuỗi "1,152" / "1.152" / "1152"; "-" hoặc trống = không có. */
export function cellQty(v: string | number | null): number | null | "bad" {
  if (v === null) return null;
  if (typeof v === "number") return v;
  const s = v.trim();
  if (s === "" || /^[-–—]+$/.test(s)) return null;
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  if (/^-?\d+$/.test(s)) return Number(s);
  return "bad";
}
/** Mã hàng: 6-40 ký tự chữ/số/._-, có ít nhất một chữ số (nhãn line như "GA", "CAPPY/ MINO" không khớp). */
const SKU_RE = /^(?=.*\d)[0-9A-Za-z][0-9A-Za-z._-]{5,39}$/;
/** Số gần nguyên do công thức (491.99999999999994) coi là số nguyên. */
const snap = (q: number) => (Math.abs(q - Math.round(q)) < 1e-6 ? Math.round(q) : q);
const dateOf = (serial: number) => new Date(Math.round((serial - 25569) * 864e5)).toISOString().slice(0, 10);

export type ParsedBook = { sheet: string; sheets: string[]; plans: ParsedPlan[] };

/**
 * Đọc file kế hoạch. Một trang có thể chứa một ca ("CA 2" + dãy line 1..n) hoặc cả hai ca cạnh nhau như file nhà máy
 * (trang "KH dd.mm": CA 1 ở cột G:U, CA 2 ở cột V:AJ, cùng cột mã/tên/QC). Trả về mỗi ca một kế hoạch.
 * File nhiều trang: đọc trang `sheet` nếu có, không thì trang đang mở khi lưu.
 */
export async function parsePlans(buf: ArrayBuffer | Uint8Array, sheet?: string): Promise<ParsedBook> {
  const sh = await readSheet(buf, sheet);
  const rowNos = [...sh.rows.keys()].sort((a, b) => a - b);
  const cellsOf = (r: number) => [...(sh.rows.get(r) ?? new Map<number, Cell>()).entries()].sort((a, b) => a[0] - b[0]);
  const where = sh.names.length > 1 ? ` (trang "${sh.name}")` : "";
  // Dòng tiêu đề: trong 15 dòng đầu, dòng có dãy số line 1, 2, 3… (tối thiểu 5 số liên tiếp). Mỗi dãy là một ca.
  let head = -1, groups: Map<number, number>[] = [];
  for (const r of rowNos.slice(0, 15)) {
    const found: Map<number, number>[] = []; let cur = new Map<number, number>(), want = 1;
    for (const [c, cell] of cellsOf(r)) {
      const q = cellQty(cell.v);
      if (q === 1 && want > 1) { if (cur.size >= 5) found.push(cur); cur = new Map(); want = 1; }
      if (q === want) { cur.set(c, want); want++; }
    }
    if (cur.size >= 5) found.push(cur);
    if (found.length) { head = r; groups = found.slice(0, 2); break; }
  }
  if (head < 0) throw new PlanError("NO_LINE_HEADER", `Không tìm thấy dòng tiêu đề có số line 1, 2, 3… trong 15 dòng đầu${where}.`);
  const span = (g: Map<number, number>) => [Math.min(...g.keys()), Math.max(...g.keys())] as const;
  // Ô "CA n" phía trên dãy line: gán cho dãy có cột nằm dưới ô đó (kể cả ô gộp ngang).
  const caCells = rowNos.filter((r) => r < head).flatMap((r) => cellsOf(r).map(([c, cell]) => {
    const m = /\bCA\s*(\d)\b/i.exec(norm(cell.v)); if (!m) return null;
    const mg = sh.merges.find((x) => x.r1 === r && x.c1 === c);
    return { no: +m[1], c1: c, c2: mg ? mg.c2 : c };
  }).filter((x): x is { no: number; c1: number; c2: number } => !!x));
  const shifts = groups.map((g, i) => {
    const [a, b] = span(g);
    const hit = caCells.find((x) => x.c1 <= b && x.c2 >= a) ?? (groups.length === 1 ? caCells[0] : undefined);
    return hit ? hit.no : groups.length === 2 ? i + 1 : null;
  });
  if (shifts.some((x) => x === null)) throw new PlanError("NO_SHIFT", `Không tìm thấy ô ghi ca (ví dụ "CA 2") phía trên dãy số line${where}.`);
  const bad = shifts.find((x) => x !== 1 && x !== 2);
  if (bad !== undefined) throw new PlanError("BAD_SHIFT", `File ghi CA ${bad}; nhà máy chỉ có ca 1 (7h-19h) và ca 2 (19h-7h sáng hôm sau).`);
  if (shifts.length === 2 && shifts[0] === shifts[1]) throw new PlanError("BAD_SHIFT", `Hai bảng trong cùng trang đều ghi CA ${shifts[0]}${where}.`);

  const above = rowNos.filter((r) => r <= head).flatMap((r) => cellsOf(r).map(([, c]) => norm(c.v)));
  const dm = above.map((t) => /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t)).find(Boolean);
  // Ô ngày kiểu Date của Excel lưu dạng số ngày (45000-60000 ≈ năm 2023-2064)
  const serial = rowNos.filter((r) => r <= head).flatMap((r) => cellsOf(r).map(([, c]) => c.v)).find((v): v is number => typeof v === "number" && v >= 45000 && v < 60000);
  let day: string;
  if (dm && +dm[1] >= 1 && +dm[1] <= 31 && +dm[2] >= 1 && +dm[2] <= 12) day = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  else if (serial !== undefined) day = dateOf(serial);
  else throw new PlanError("NO_DATE", `Không tìm thấy ngày dạng dd/mm/yyyy ở dòng tiêu đề (ví dụ "Ngày 15/12/2026")${where}.`);

  const heads = cellsOf(head).map(([c, cell]) => [c, norm(cell.v).toUpperCase()] as const);
  const find = (re: RegExp) => heads.find(([, t]) => re.test(t))?.[0];
  const firstLine = span(groups[0])[0];
  const skuCol = find(/^M[ÃA] ?(SP|HÀNG|HANG|SẢN PHẨM)/) ?? 0, nameCol = skuCol + 1;
  const qcCol = find(/^QC/), totalCol = heads.find(([c, t]) => /^T[ỔO]NG/.test(t) && c > firstLine)?.[0];
  const allLineCols = groups.flatMap((g) => [...g.keys()]);

  type Acc = { lines: PlanLine[]; items: Map<string, PlanItem>; warnings: Map<string, Warning>; gifts: PlanGift[] };
  const acc: Acc[] = groups.map((g) => ({
    lines: [...g.entries()].sort((a, b) => a[1] - b[1]).map(([c, no]) => ({ no, label: null, flagged: sh.yellow[sh.rows.get(head)!.get(c)!.s] ?? false })),
    items: new Map(), warnings: new Map(), gifts: [],
  }));
  const warnAt = (a: Acc, code: WarnCode, sku: string, line: number | "", message: string) => { const key = `${code}:${sku}:${line}`; if (!a.warnings.has(key)) a.warnings.set(key, { key, code, message }); };
  const warnAll = (code: WarnCode, sku: string, line: number | "", message: string) => acc.forEach((a) => warnAt(a, code, sku, line, message));
  // Tên trang "KH 16.12" mà tiêu đề ghi ngày khác: có thể đã chép trang cũ mà quên sửa ngày.
  const nm = /(\d{1,2})[./-](\d{1,2})/.exec(sh.name);
  if (nm && (+nm[1] !== +day.slice(8) || +nm[2] !== +day.slice(5, 7)))
    warnAll("SHEET_DATE", "", "", `Trang "${sh.name}" nhưng tiêu đề ghi ngày ${day.slice(8)}/${day.slice(5, 7)}/${day.slice(0, 4)}. Kiểm tra lại ngày trước khi phát hành.`);

  // Ô gộp theo chiều dọc ở cột mã/tên/QC/Tổng: các dòng dưới lấy giá trị của ô đầu (không áp cho cột line để khỏi cộng trùng).
  const fixed = new Set([skuCol, nameCol, qcCol, totalCol].filter((c): c is number => c !== undefined));
  const at = (r: number, c: number): Cell | undefined => {
    const own = sh.rows.get(r)?.get(c);
    if ((own && own.v !== null && own.v !== "") || !fixed.has(c)) return own;
    const m = sh.merges.find((x) => r > x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2);
    return m ? sh.rows.get(m.r1)?.get(m.c1) : own;
  };
  let seen = 0, labelRow = -1;
  for (const r of rowNos.filter((x) => x > head)) {
    const row = sh.rows.get(r)!, sv = at(r, skuCol)?.v ?? null;
    let sku = typeof sv === "string" ? sv.trim() : "";
    const numeric = typeof sv === "number" && Number.isInteger(sv) && sv >= 1e5;
    if (numeric) sku = String(sv);
    if (!SKU_RE.test(sku)) {
      // Dòng nhãn line (GA, PIO, ĐS…) dưới bảng: lấy nhãn rồi dừng, bên dưới là các bảng tính phụ.
      if (seen) {
        const txt = allLineCols.map((c) => norm(row.get(c)?.v ?? null)).filter((t) => t && cellQty(t) === "bad");
        if (txt.length * 3 >= allLineCols.length) {
          groups.forEach((g, i) => { for (const [c, no] of g) { const t = norm(row.get(c)?.v ?? null); if (t && cellQty(t) === "bad") acc[i].lines.find((l) => l.no === no)!.label = t.slice(0, 40); } });
          labelRow = r;
          break;
        }
      }
      groups.forEach((g, i) => {
        const nums = [...g.entries()].filter(([c]) => { const q = cellQty(row.get(c)?.v ?? null); return typeof q === "number" && q > 0; }).map(([, no]) => no);
        if (nums.length) warnAt(acc[i], "BAD_ROW", "", r, `Dòng ${r} có số thùng ở line ${nums.join(", ")} nhưng không đọc được mã hàng${sku ? ` ("${sku.slice(0, 40)}")` : ""}. Dòng này bị bỏ qua, sửa file rồi tải lại nếu cần.`);
      });
      continue;
    }
    seen++;
    // QC pallet 0 hoặc 1 là ô chưa điền (file nhà máy để 1 cho mã chưa có QC): coi như thiếu.
    const qcRaw = qcCol === undefined ? null : cellQty(at(r, qcCol)?.v ?? null), totRaw = totalCol === undefined ? null : cellQty(at(r, totalCol)?.v ?? null);
    const qc = typeof qcRaw === "number" && qcRaw > 1 ? Math.round(qcRaw) : null, total = typeof totRaw === "number" && totRaw >= 0 ? Math.round(totRaw) : null;
    groups.forEach((g, i) => {
      const a = acc[i], got: PlanCell[] = [];
      for (const [c, no] of g) {
        const cell = row.get(c); if (!cell) continue;
        const raw = cellQty(cell.v), q = typeof raw === "number" ? snap(raw) : raw;
        if (q === null || q === 0) continue;
        if (q === "bad") { warnAt(a, "BAD_CELL", sku, no, `Ô line ${no} của mã ${sku} (dòng ${r}) không phải số: "${norm(cell.v).slice(0, 30)}". Ô này bị bỏ qua.`); continue; }
        if (q < 0) throw new PlanError("NEGATIVE_QTY", `Số thùng âm ở mã ${sku}, ca ${shifts[i]} line ${no} (dòng ${r}).`);
        if (!Number.isInteger(q)) throw new PlanError("BAD_QTY", `Số thùng phải là số nguyên: mã ${sku}, ca ${shifts[i]} line ${no} (dòng ${r}) đang là ${q}.`);
        got.push({ line: no, qty: q, red: sh.red[cell.s] ?? false });
      }
      // Dòng không chạy line nào (thường là dòng bị lọc ẩn, có khi trùng mã với dòng đang chạy) không tạo mã trong kế hoạch.
      if (!got.length) return;
      if (numeric) warnAt(a, "SKU_NUMERIC", sku, "", `Mã ${sku} ở dòng ${r} là ô số nên có thể đã mất số 0 ở đầu. Sửa ô thành dạng chữ trong file rồi tải lại nếu mã sai.`);
      if (sh.hidden.has(r)) warnAt(a, "HIDDEN_ROW", sku, "", `Mã ${sku} ở dòng ${r} đang bị ẩn (bộ lọc) nhưng có số thùng ở line ${got.map((x) => x.line).join(", ")}. Vẫn tính vào kế hoạch.`);
      let it = a.items.get(sku.toUpperCase());
      if (!it) a.items.set(sku.toUpperCase(), (it = { sku, name: norm(at(r, nameCol)?.v ?? null).slice(0, 200), qc, total, cells: [] }));
      else if (it.qc === null) it.qc = qc;
      for (const x of got) {
        const ex = it.cells.find((y) => y.line === x.line);
        if (ex) { ex.qty += x.qty; ex.red ||= x.red; warnAt(a, "DUPLICATE_CELL", sku, x.line, `Mã ${sku} có nhiều dòng cùng chạy line ${x.line}; đã cộng dồn thành ${ex.qty} thùng.`); }
        else it.cells.push(x);
      }
    });
  }
  // Quà khuyến mãi dưới dòng nhãn line. Hai kiểu ghi:
  //  (1) khối có tiêu đề "Quà khuyến mãi" ở cột tên: mỗi dòng một món quà, số quà nằm thẳng ở cột line của từng ca (không có cột tổng, combo);
  //  (2) không tiêu đề: tên quà ở cột tên, cột kế tiếp là tổng số quà và bằng tổng các ô line, cột sau nữa là combo (có thể gộp nhiều dòng).
  // Dòng định mức, ghi chú, bảng tính phụ không khớp nên không bị lấy nhầm.
  const giftRow = (r: number) => {
    const row = sh.rows.get(r)!;
    return groups.map((g) => [...g.entries()].flatMap(([c, no]) => { const q = cellQty(row.get(c)?.v ?? null); return typeof q === "number" && snap(q) > 0 ? [{ line: no, qty: Math.round(q) }] : []; }).sort((a, b) => a.line - b.line));
  };
  const comboOfRow = (r: number) => {
    const row = sh.rows.get(r)!, mg = sh.merges.find((x) => r >= x.r1 && r <= x.r2 && x.c1 <= nameCol + 2 && x.c2 >= nameCol + 2);
    const combo = norm((mg ? sh.rows.get(mg.r1)?.get(mg.c1) : row.get(nameCol + 2))?.v ?? null) || null;
    return combo && cellQty(combo) === "bad" ? combo.slice(0, 100) : null;
  };
  const addGift = (r: number, name: string, per: { line: number; qty: number }[][]) => per.forEach((cells, i) => { if (cells.length) acc[i].gifts.push({ name: name.slice(0, 100), combo: comboOfRow(r), cells }); });
  const after = (labelRow > 0 ? labelRow : rowNos.filter((x) => x > head).filter((x) => { const v = sh.rows.get(x)?.get(skuCol)?.v; return typeof v === "string" ? SKU_RE.test(v.trim()) : typeof v === "number" && v >= 1e5; }).pop() ?? head);
  const lateRows = rowNos.filter((x) => x > after && !sh.hidden.has(x));
  const usedGift = new Set<number>();
  const hdr = lateRows.find((r) => /^quà\s*(khuyến\s*mãi|tặng|km)\b|^khuyến\s*mãi\b/i.test(norm(sh.rows.get(r)?.get(nameCol)?.v ?? null)));
  if (hdr !== undefined) {
    let blank = 0;
    for (const r of lateRows.filter((x) => x > hdr).slice(0, 40)) {
      const name = norm(sh.rows.get(r)?.get(nameCol)?.v ?? null);
      if (!name) { if (++blank >= 3) break; continue; }
      blank = 0;
      if (SKU_RE.test(name) || cellQty(name) !== "bad") continue;
      usedGift.add(r);
      addGift(r, name, giftRow(r));
    }
  }
  if (labelRow > 0) for (const r of lateRows) {
    if (usedGift.has(r)) continue;
    const row = sh.rows.get(r)!, name = norm(row.get(nameCol)?.v ?? null), tot = cellQty(row.get(nameCol + 1)?.v ?? null);
    if (!name || SKU_RE.test(name) || cellQty(name) !== "bad" || typeof tot !== "number" || tot <= 0) continue;
    const per = giftRow(r), sum = per.flat().reduce((x, y) => x + y.qty, 0);
    if (!sum || Math.abs(sum - tot) > 0.5) continue;
    addGift(r, name, per);
  }
  // Quà ghi ở line không có mã nào chạy trong ca đó: thường là ghi nhầm cột.
  acc.forEach((a, i) => {
    const run = new Set([...a.items.values()].flatMap((it) => it.cells.map((c) => c.line)));
    for (const g of a.gifts) for (const c of g.cells) if (!run.has(c.line))
      warnAt(a, "GIFT_NO_RUN", g.name, c.line, `Quà "${g.name}" (${c.qty}) ghi ở line ${c.line} ca ${shifts[i]} nhưng line này không có mã nào chạy trong ca. Kiểm tra lại cột của ô quà.`);
  });
  if (!seen) throw new PlanError("NO_ITEMS", `Không có dòng mã hàng nào dưới dòng tiêu đề${where}.`);
  // Hai ca cùng trang: tổng ngày tính lại từ số các ô (cột Tổng trong file có thể không cộng đủ các line của ca 2).
  if (groups.length > 1) {
    const day2 = new Map<string, number>();
    for (const a of acc) for (const it of a.items.values()) day2.set(it.sku.toUpperCase(), (day2.get(it.sku.toUpperCase()) ?? 0) + it.cells.reduce((s, c) => s + c.qty, 0));
    for (const a of acc) for (const it of a.items.values()) it.total = day2.get(it.sku.toUpperCase()) ?? it.total;
  }
  const plans = acc.map((a, i): ParsedPlan => {
    for (const it of a.items.values()) {
      it.cells.sort((x, y) => x.line - y.line);
      for (const w of qcWarnings(it)) warnAt(a, w.code, it.sku, w.line, w.message);
    }
    return { day, no: shifts[i] === 1 ? 1 : 2, lines: a.lines, items: [...a.items.values()], warnings: [...a.warnings.values()], gifts: a.gifts };
  }).sort((x, y) => x.no - y.no);
  if (plans.every((p) => !p.items.length)) throw new PlanError("NO_ITEMS", `Trang${where ? ` "${sh.name}"` : ""} không có ô số thùng nào ở các line.`);
  return { sheet: sh.name, sheets: sh.names, plans };
}

/** Cảnh báo QC pallet của một mã: thiếu QC, hoặc số thùng của line không chia hết cho QC (pallet lẻ). Dùng khi đọc file và khi sửa trên app. */
export function qcWarnings(it: { sku: string; qc: number | null; cells: { line: number; qty: number }[] }): { code: "MISSING_QC" | "FRACTIONAL_PALLET"; line: number | ""; message: string }[] {
  if (it.qc === null) return [{ code: "MISSING_QC", line: "", message: `Mã ${it.sku} chưa có QC pallet (thùng/pallet; file để trống, 0 hoặc 1), không tính được số pallet. Line ${it.cells.map((c) => c.line).join(", ")}.` }];
  const qc = it.qc;
  return it.cells.filter((c) => c.qty % qc).map((c) => ({ code: "FRACTIONAL_PALLET" as const, line: c.line, message: `Line ${c.line} mã ${it.sku}: ${c.qty} thùng / ${qc} = ${Math.round((c.qty / qc) * 10) / 10} pallet, có pallet lẻ.` }));
}
/** Cảnh báo cho bản kế hoạch dựng tay trên app (cùng khóa với cảnh báo khi đọc file). */
export function editWarnings(items: { sku: string; qc: number | null; cells: { line: number; qty: number }[] }[]): Warning[] {
  return items.flatMap((it) => qcWarnings(it).map((w) => ({ key: `${w.code}:${it.sku}:${w.line}`, code: w.code, message: w.message })));
}

/** Đọc ca đầu tiên trong file (file một ca). */
export async function parsePlan(buf: ArrayBuffer | Uint8Array, sheet?: string): Promise<ParsedPlan> {
  return (await parsePlans(buf, sheet)).plans[0];
}

/** Tổng thùng và pallet (thùng / QC pallet) của kế hoạch; ô của mã thiếu QC không tính pallet. */
export function planTotals(items: { qc: number | null; cells: { qty: number }[] }[]) {
  let qty = 0, pallets = 0, noQc = 0;
  for (const it of items) for (const c of it.cells) { qty += c.qty; if (it.qc) pallets += c.qty / it.qc; else noQc++; }
  return { qty, pallets: Math.round(pallets * 10) / 10, cellsWithoutQc: noQc };
}

// ---------- Ghép kế hoạch với thực tế ----------
export type ShownCell = PlanCell & { changed: boolean };
export type PlanView = {
  id: number; day: string; no: 1 | 2; version: number; status: "DRAFT" | "PUBLISHED" | "SUPERSEDED"; file: string | null; lines: PlanLine[]; warnings: Warning[]; gifts?: PlanGift[];
  uploaded_by: string; uploaded_at: string; published_by: string | null; published_at: string | null;
  items: { sku: string; name: string; known: boolean; qc: number | null; total: number | null; cells: ShownCell[] }[];
};
export type StopReason = "MAY_HU" | "NGUYEN_LIEU" | "DIEN" | "CHAT_LUONG" | "KHAC";
export const STOP_REASONS: Record<StopReason, string> = { MAY_HU: "Máy hư hỏng", NGUYEN_LIEU: "Thiếu nguyên liệu", DIEN: "Mất điện / khí nén", CHAT_LUONG: "Lỗi chất lượng", KHAC: "Khác" };
export type LineStop = {
  id: number; line: number; day: string; no: 1 | 2; reason: StopReason; note: string | null; stopped_by: string; stopped_at: string;
  resumed_by: string | null; resumed_at: string | null; resume_note: string | null;
};
export type BoardData = {
  can: { manage: boolean; report: boolean; stop: boolean }; day: string; no: 1 | 2; starts_at: string; ends_at: string; now: string; elapsed_min: number; plan: PlanView | null;
  drafts: { id: number; version: number; uploaded_at: string }[];
  reported: { sku: string; line: number; qty: number }[]; received: { sku: string; qty: number }[];
  hours: { line: number; hours: number | string }[]; down: { line: number; min: number }[]; stops: LineStop[]; open: LineStop[];
};

// ---------- Ca nhà máy: ca 1 07–19h, ca 2 19h–07h sáng hôm sau (khớp fn_plan_window, db/031) ----------
const HOUR = 3600e3, SHIFT_HOURS = 12;
const p2 = (n: number) => String(n).padStart(2, "0");
const ymdT = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; };
/** Mốc giờ VN (ms, coi giờ VN như UTC) bắt đầu và kết thúc ca. */
export function planWindow(day: string, no: 1 | 2) {
  const d0 = Date.parse(day + "T00:00:00Z");
  return no === 1 ? { start: d0 + 7 * HOUR, end: d0 + 19 * HOUR } : { start: d0 + 19 * HOUR, end: d0 + 31 * HOUR };
}
/** Ca nhà máy đang chạy ở thời điểm now (giờ VN coi như UTC). Trước 7h sáng thuộc ca 2 hôm trước. */
export function currentPlanShift(now: number): { day: string; no: 1 | 2 } {
  const h = new Date(now).getUTCHours();
  if (h >= 7 && h < 19) return { day: ymdT(now), no: 1 };
  return { day: ymdT(h < 7 ? now - 24 * HOUR : now), no: 2 };
}
export const SHIFT_LABEL: Record<1 | 2, string> = { 1: "7h-19h", 2: "19h-7h sáng hôm sau" };
/** Giờ chạy của line trong ca: kế hoạch (mặc định 12 giờ), đã dừng, đã chạy = thời gian đã qua − dừng (phút). */
export function lineTime(board: Pick<BoardData, "hours" | "down" | "elapsed_min" | "open">, line: number) {
  const h = board.hours.find((x) => x.line === line), down = board.down.find((x) => x.line === line)?.min ?? 0;
  const planned = h ? Number(h.hours) : SHIFT_HOURS;
  return { plannedMin: Math.round(planned * 60), custom: !!h, downMin: down, runMin: Math.min(Math.max(board.elapsed_min - down, 0), Math.round(planned * 60)), stopped: board.open.find((s) => s.line === line) ?? null };
}
export const hmin = (m: number) => `${Math.floor(m / 60)}h${p2(Math.round(m % 60))}`;
export type BoardRow = {
  sku: string; name: string; known: boolean; qc: number | null; total: number | null; cells: ShownCell[];
  planned: number; reported: number; received: number; remaining: number; incoming: number; pct: number | null;
  pallets: number | null; palletsRemaining: number | null; byLine: Map<number, number>;
};
const r1 = (n: number) => Math.round(n * 10) / 10;
/** Đã ra = tổng line báo; đã nhận = kho cất hàng nhà máy trong ca; còn phải nhận = kế hoạch − đã nhận; đang về = đã ra − đã nhận. */
export function buildBoard(plan: PlanView | null, reported: BoardData["reported"], received: BoardData["received"]) {
  const rep = new Map<string, Map<number, number>>(), rec = new Map<string, number>();
  for (const x of reported) { let m = rep.get(x.sku); if (!m) rep.set(x.sku, (m = new Map())); m.set(x.line, (m.get(x.line) ?? 0) + x.qty); }
  for (const x of received) rec.set(x.sku, (rec.get(x.sku) ?? 0) + x.qty);
  const rows: BoardRow[] = (plan?.items ?? []).map((it) => {
    const planned = it.cells.reduce((s, c) => s + c.qty, 0), byLine = rep.get(it.sku) ?? new Map<number, number>();
    const reportedQ = [...byLine.values()].reduce((s, q) => s + q, 0), receivedQ = rec.get(it.sku) ?? 0;
    const remaining = Math.max(planned - receivedQ, 0);
    return {
      sku: it.sku, name: it.name, known: it.known, qc: it.qc, total: it.total, cells: it.cells, planned, reported: reportedQ, received: receivedQ, remaining,
      incoming: Math.max(reportedQ - receivedQ, 0), pct: planned ? receivedQ / planned : null, byLine,
      pallets: it.qc ? r1(planned / it.qc) : null, palletsRemaining: it.qc ? r1(remaining / it.qc) : null,
    };
  });
  const inPlan = new Set(rows.map((r) => r.sku));
  const extra = [...new Set([...rep.keys(), ...rec.keys()])].filter((s) => !inPlan.has(s)).sort()
    .map((sku) => ({ sku, reported: [...(rep.get(sku)?.values() ?? [])].reduce((s, q) => s + q, 0), received: rec.get(sku) ?? 0 }));
  const sum = (f: (r: BoardRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const t = planTotals(rows);
  return {
    rows, extra, totals: {
      planned: t.qty, pallets: t.pallets, cellsWithoutQc: t.cellsWithoutQc, reported: sum((r) => r.reported), received: sum((r) => r.received),
      remaining: sum((r) => r.remaining), palletsRemaining: r1(sum((r) => (r.qc ? r.remaining / r.qc : 0))),
    },
  };
}
/** Tổng thùng / pallet theo line (cho thẻ line trên điện thoại). */
export function lineTotals(plan: PlanView) {
  const m = new Map<number, { qty: number; pallets: number; skus: { sku: string; name: string; qty: number; pallets: number | null; changed: boolean }[] }>();
  for (const l of plan.lines) m.set(l.no, { qty: 0, pallets: 0, skus: [] });
  for (const it of plan.items) for (const c of it.cells) {
    let x = m.get(c.line); if (!x) m.set(c.line, (x = { qty: 0, pallets: 0, skus: [] }));
    x.qty += c.qty; if (it.qc) x.pallets += c.qty / it.qc;
    x.skus.push({ sku: it.sku, name: it.name, qty: c.qty, pallets: it.qc ? r1(c.qty / it.qc) : null, changed: c.changed });
  }
  for (const x of m.values()) x.pallets = r1(x.pallets);
  return m;
}

// ---------- Combo quà ----------
export type Gift = { name: string; qty: number | null };
export type ComboRow = { sku: string; combo: boolean; gifts: Gift[]; note: string | null; name?: string | null; set_by?: string; set_at?: string };
export type ComboInfo = { gifts: Gift[]; note: string | null; source: "catalog" | "name" | "file" };
const COMBO_WORDS = /\+|quà|tặng|kèm|combo/i;
/** Quà đoán từ tên mã trong file: các phần sau dấu "+", bỏ ngoặc và chữ "quà" đứng đầu; chỉ ghi "quà" thì chưa rõ loại. */
export function giftsFromName(name: string): Gift[] {
  if (!COMBO_WORDS.test(name)) return [];
  const named = name.split("+").slice(1).map((p) => p.replace(/[()]/g, " ").replace(/^\s*quà\s+/i, "").replace(/\s+/g, " ").trim()).filter((p) => p && !/^quà$/i.test(p));
  return named.length ? named.map((n) => ({ name: n, qty: null })) : [{ name: "Quà (chưa khai báo loại)", qty: null }];
}
/** Thông tin combo của một mã: danh mục quà nếu đã khai báo, không thì đoán theo tên; null = không phải combo. */
export function comboOf(sku: string, name: string, catalog: Map<string, ComboRow>): ComboInfo | null {
  const c = catalog.get(sku);
  if (c) return c.combo ? { gifts: c.gifts, note: c.note, source: "catalog" } : null;
  const g = giftsFromName(name);
  return g.length ? { gifts: g, note: null, source: "name" } : null;
}
/** Các line đang chạy combo trong ca: line → [{mã, tên, thùng, quà, số quà cần}].
 * Line có quà ghi trong file kế hoạch thì lấy theo file (đúng số quà của ca); line khác lấy theo danh mục combo hoặc đoán từ tên mã. */
export function comboLines(plan: PlanView, catalog: Map<string, ComboRow>) {
  type Row = { sku: string; name: string; qty: number | null; info: ComboInfo; need: { name: string; qty: number | null }[] };
  const m = new Map<number, Row[]>();
  const fileLines = new Set((plan.gifts ?? []).flatMap((g) => g.cells.map((c) => c.line)));
  for (const g of plan.gifts ?? []) for (const c of g.cells) {
    const arr = m.get(c.line) ?? []; m.set(c.line, arr);
    // Quà không ghi combo (khối "Quà khuyến mãi"): gắn với mã combo đang chạy trên line đó trong ca, nếu có.
    const host = g.combo ? undefined : plan.items.find((it) => it.cells.some((x) => x.line === c.line) && comboOf(it.sku, it.name, catalog));
    const key = g.combo ?? host?.name ?? "", ex = arr.find((x) => x.info.source === "file" && x.name === (key || "Quà theo kế hoạch"));
    if (ex) { ex.info.gifts.push({ name: g.name, qty: null }); ex.need.push({ name: g.name, qty: c.qty }); }
    else arr.push({ sku: host?.sku ?? "", name: key || "Quà theo kế hoạch", qty: host?.cells.find((x) => x.line === c.line)?.qty ?? null, info: { gifts: [{ name: g.name, qty: null }], note: null, source: "file" }, need: [{ name: g.name, qty: c.qty }] });
  }
  for (const it of plan.items) {
    const info = comboOf(it.sku, it.name, catalog);
    if (!info) continue;
    for (const c of it.cells) {
      if (fileLines.has(c.line)) continue;
      const arr = m.get(c.line) ?? []; m.set(c.line, arr);
      arr.push({ sku: it.sku, name: it.name, qty: c.qty, info, need: info.gifts.map((g) => ({ name: g.name, qty: g.qty === null ? null : Math.ceil(g.qty * c.qty) })) });
    }
  }
  return new Map([...m.entries()].sort((a, b) => a[0] - b[0]));
}
