/** Kế hoạch sản xuất theo ca: đọc file Excel kế hoạch (ngay trên trình duyệt, không gửi file lên máy chủ) và ghép số kế hoạch với số line báo, số kho đã nhận.
 * Hàm thuần, chạy được cả trên trình duyệt lẫn Node (cần DecompressionStream). Mẫu file: bảng CA 2 ngày 15/12/2026. */

export type PlanCell = { line: number; qty: number; red: boolean };
export type PlanItem = { sku: string; name: string; qc: number | null; total: number | null; cells: PlanCell[] };
export type PlanLine = { no: number; label: string | null; flagged: boolean };
export type WarnCode = "MISSING_QC" | "FRACTIONAL_PALLET" | "DUPLICATE_CELL" | "SKU_NUMERIC" | "BAD_CELL" | "BAD_ROW" | "UNKNOWN_SKU" | "ALREADY_PUBLISHED" | "LATE_UPLOAD";
export type Warning = { key: string; code: WarnCode; message: string };
export type ParsedPlan = { day: string; no: 1 | 2; lines: PlanLine[]; items: PlanItem[]; warnings: Warning[] };
export type PlanErrorCode = "BAD_FILE" | "NO_LINE_HEADER" | "NO_DATE" | "NO_SHIFT" | "BAD_SHIFT" | "NO_ITEMS" | "NEGATIVE_QTY" | "BAD_QTY";
export class PlanError extends Error {
  constructor(public code: PlanErrorCode, message: string) { super(message); this.name = "PlanError"; }
}

// ---------- Đọc xlsx tối thiểu: ô, chữ đỏ, nền vàng của trang tính đầu tiên ----------
type Cell = { v: string | number | null; s: number };
export type Sheet = { rows: Map<number, Map<number, Cell>>; red: boolean[]; yellow: boolean[]; merges: { r1: number; c1: number; r2: number; c2: number }[] };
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

export async function readSheet(buf: ArrayBuffer | Uint8Array): Promise<Sheet> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new PlanError("BAD_FILE", "File không phải Excel .xlsx.");
  const z = await unzip(bytes);
  const get = async (name: string) => (z.has(name) ? z.get(name)!() : "");
  const wb = await get("xl/workbook.xml"), rels = await get("xl/_rels/workbook.xml.rels");
  // Trang tính đang mở khi lưu file (activeTab), bỏ qua trang bị ẩn.
  const tabs = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]), visible = tabs.filter((t) => !/state="(hidden|veryHidden)"/.test(t));
  const active = tabs[+(attr(/<workbookView\b[^>]*>/.exec(wb)?.[0] ?? "", "activeTab") ?? 0)];
  const rid = attr((active && visible.includes(active) ? active : visible[0]) ?? "", "r:id");
  let target = rid ? attr(new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*>`).exec(rels)?.[0] ?? "", "Target") : undefined;
  if (target) target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
  const sheetName = target && z.has(target) ? target : [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!sheetName) throw new PlanError("BAD_FILE", "Không tìm thấy trang tính trong file.");
  const sst = [...(await get("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const st = await get("xl/styles.xml");
  const fonts = [...(/<fonts\b[\s\S]*?<\/fonts>/.exec(st)?.[0] ?? "").matchAll(/<font\b(?:\/>|[\s\S]*?<\/font>)/g)].map((m) => isRed(colorOf(/<color\b[^>]*>/.exec(m[0])?.[0])));
  const fills = [...(/<fills\b[\s\S]*?<\/fills>/.exec(st)?.[0] ?? "").matchAll(/<fill\b(?:\/>|[\s\S]*?<\/fill>)/g)].map((m) => isYellow(colorOf(/<fgColor\b[^>]*>/.exec(m[0])?.[0])));
  const xfs = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(st)?.[0] ?? "").matchAll(/<xf\b[^>]*>/g)].map((m) => [+(attr(m[0], "fontId") ?? 0), +(attr(m[0], "fillId") ?? 0)]);
  const sheet: Sheet = { rows: new Map(), red: xfs.map(([f]) => !!fonts[f]), yellow: xfs.map(([, f]) => !!fills[f]), merges: [] };
  const xml = await get(sheetName);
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

export async function parsePlan(buf: ArrayBuffer | Uint8Array): Promise<ParsedPlan> {
  const sh = await readSheet(buf);
  const rowNos = [...sh.rows.keys()].sort((a, b) => a - b);
  const cellsOf = (r: number) => [...(sh.rows.get(r) ?? new Map<number, Cell>()).entries()].sort((a, b) => a[0] - b[0]);
  // Dòng tiêu đề: trong 15 dòng đầu, dòng có dãy số line 1, 2, 3… (tối thiểu 5 số liên tiếp)
  let head = -1; const lineCol = new Map<number, number>();
  for (const r of rowNos.slice(0, 15)) {
    const found = new Map<number, number>(); let want = 1;
    for (const [c, cell] of cellsOf(r)) { const q = cellQty(cell.v); if (q === want) { found.set(c, want); want++; } }
    if (found.size >= 5) { head = r; for (const [c, k] of found) lineCol.set(c, k); break; }
  }
  if (head < 0) throw new PlanError("NO_LINE_HEADER", "Không tìm thấy dòng tiêu đề có số line 1, 2, 3… trong 15 dòng đầu của file.");
  const above = rowNos.filter((r) => r <= head).flatMap((r) => cellsOf(r).map(([, c]) => norm(c.v)));
  const ca = above.map((t) => /\bCA\s*(\d)\b/i.exec(t)).find(Boolean);
  if (!ca) throw new PlanError("NO_SHIFT", 'Không tìm thấy ô ghi ca (ví dụ "CA 2") phía trên dãy số line.');
  if (ca[1] !== "1" && ca[1] !== "2") throw new PlanError("BAD_SHIFT", `File ghi CA ${ca[1]}; nhà máy chỉ có ca 1 (7h-19h) và ca 2 (19h-7h sáng hôm sau).`);
  const dm = above.map((t) => /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t)).find(Boolean);
  // Ô ngày kiểu Date của Excel lưu dạng số ngày (45000-60000 ≈ năm 2023-2064)
  const serial = rowNos.filter((r) => r <= head).flatMap((r) => cellsOf(r).map(([, c]) => c.v)).find((v): v is number => typeof v === "number" && v >= 45000 && v < 60000);
  let day: string;
  if (dm && +dm[1] >= 1 && +dm[1] <= 31 && +dm[2] >= 1 && +dm[2] <= 12) day = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  else if (serial !== undefined) day = dateOf(serial);
  else throw new PlanError("NO_DATE", 'Không tìm thấy ngày dạng dd/mm/yyyy ở dòng tiêu đề (ví dụ "Ngày 15/12/2026").');
  const heads = cellsOf(head).map(([c, cell]) => [c, norm(cell.v).toUpperCase()] as const);
  const find = (re: RegExp) => heads.find(([, t]) => re.test(t))?.[0];
  const firstLine = Math.min(...lineCol.keys());
  const skuCol = find(/^M[ÃA] ?(SP|HÀNG|HANG|SẢN PHẨM)/) ?? 0, nameCol = skuCol + 1;
  const qcCol = find(/^QC/), totalCol = heads.find(([c, t]) => /^T[ỔO]NG/.test(t) && c > firstLine)?.[0];
  const lines: PlanLine[] = [...lineCol.entries()].sort((a, b) => a[1] - b[1]).map(([c, no]) => ({ no, label: null, flagged: sh.yellow[sh.rows.get(head)!.get(c)!.s] ?? false }));
  const items = new Map<string, PlanItem>(), warnings = new Map<string, Warning>();
  const warn = (code: WarnCode, sku: string, line: number | "", message: string) => { const key = `${code}:${sku}:${line}`; if (!warnings.has(key)) warnings.set(key, { key, code, message }); };
  let labels = false;
  // Ô gộp theo chiều dọc ở cột mã/tên/QC/Tổng: các dòng dưới lấy giá trị của ô đầu (không áp cho cột line để khỏi cộng trùng).
  const fixed = new Set([skuCol, nameCol, qcCol, totalCol].filter((c): c is number => c !== undefined));
  const at = (r: number, c: number): Cell | undefined => {
    const own = sh.rows.get(r)?.get(c);
    if ((own && own.v !== null && own.v !== "") || !fixed.has(c)) return own;
    const m = sh.merges.find((x) => r > x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2);
    return m ? sh.rows.get(m.r1)?.get(m.c1) : own;
  };
  for (const r of rowNos.filter((x) => x > head)) {
    const row = sh.rows.get(r)!, sv = at(r, skuCol)?.v ?? null;
    let sku = typeof sv === "string" ? sv.trim() : "";
    if (typeof sv === "number" && Number.isInteger(sv) && sv >= 1e5) {
      sku = String(sv);
      warn("SKU_NUMERIC", sku, "", `Mã ${sku} ở dòng ${r} là ô số nên có thể đã mất số 0 ở đầu. Sửa ô thành dạng chữ trong file rồi tải lại nếu mã sai.`);
    }
    if (!SKU_RE.test(sku)) {
      if (items.size && !labels) {
        const txt = [...lineCol.entries()].map(([c, no]) => [no, norm(row.get(c)?.v ?? null)] as const).filter(([, t]) => t && cellQty(t) === "bad");
        if (txt.length * 3 >= lineCol.size) { labels = true; for (const [no, t] of txt) lines.find((l) => l.no === no)!.label = t.slice(0, 40); continue; }
      }
      const nums = [...lineCol.entries()].filter(([c]) => { const q = cellQty(row.get(c)?.v ?? null); return typeof q === "number" && q > 0; }).map(([, no]) => no);
      if (!labels && nums.length) warn("BAD_ROW", "", r, `Dòng ${r} có số thùng ở line ${nums.join(", ")} nhưng không đọc được mã hàng${sku ? ` ("${sku.slice(0, 40)}")` : ""}. Dòng này bị bỏ qua, sửa file rồi tải lại nếu cần.`);
      continue;
    }
    const qcRaw = qcCol === undefined ? null : cellQty(at(r, qcCol)?.v ?? null), totRaw = totalCol === undefined ? null : cellQty(at(r, totalCol)?.v ?? null);
    const qc = typeof qcRaw === "number" && qcRaw > 0 ? Math.round(qcRaw) : null, total = typeof totRaw === "number" && totRaw >= 0 ? Math.round(totRaw) : null;
    let it = items.get(sku.toUpperCase());
    if (!it) items.set(sku.toUpperCase(), (it = { sku, name: norm(at(r, nameCol)?.v ?? null).slice(0, 200), qc, total, cells: [] }));
    else if (it.qc === null) it.qc = qc;
    for (const [c, no] of lineCol) {
      const cell = row.get(c); if (!cell) continue;
      const raw = cellQty(cell.v), q = typeof raw === "number" ? snap(raw) : raw;
      if (q === null || q === 0) continue;
      if (q === "bad") { warn("BAD_CELL", sku, no, `Ô line ${no} của mã ${sku} (dòng ${r}) không phải số: "${norm(cell.v).slice(0, 30)}". Ô này bị bỏ qua.`); continue; }
      if (q < 0) throw new PlanError("NEGATIVE_QTY", `Số thùng âm ở mã ${sku}, line ${no} (dòng ${r}).`);
      if (!Number.isInteger(q)) throw new PlanError("BAD_QTY", `Số thùng phải là số nguyên: mã ${sku}, line ${no} (dòng ${r}) đang là ${q}.`);
      const red = sh.red[cell.s] ?? false, ex = it.cells.find((x) => x.line === no);
      if (ex) { ex.qty += q; ex.red ||= red; warn("DUPLICATE_CELL", sku, no, `Mã ${sku} có nhiều dòng cùng chạy line ${no}; đã cộng dồn thành ${ex.qty} thùng.`); }
      else it.cells.push({ line: no, qty: q, red });
    }
  }
  if (!items.size) throw new PlanError("NO_ITEMS", "Không có dòng mã hàng nào dưới dòng tiêu đề.");
  for (const it of items.values()) {
    it.cells.sort((a, b) => a.line - b.line);
    if (!it.cells.length) continue;
    if (it.qc === null) warn("MISSING_QC", it.sku, "", `Mã ${it.sku} chưa có QC pallet (thùng/pallet), không tính được số pallet. Line ${it.cells.map((c) => c.line).join(", ")}.`);
    else for (const c of it.cells) if (c.qty % it.qc) warn("FRACTIONAL_PALLET", it.sku, c.line, `Line ${c.line} mã ${it.sku}: ${c.qty} thùng / ${it.qc} = ${Math.round((c.qty / it.qc) * 10) / 10} pallet, có pallet lẻ.`);
  }
  return { day, no: ca[1] === "1" ? 1 : 2, lines, items: [...items.values()], warnings: [...warnings.values()] };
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
  id: number; day: string; no: 1 | 2; version: number; status: "DRAFT" | "PUBLISHED" | "SUPERSEDED"; file: string | null; lines: PlanLine[]; warnings: Warning[];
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
