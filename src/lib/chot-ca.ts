/** Tính số liệu chốt ca TMĐT từ các đơn đọc được trong file JST "Quản lý phiếu phát hàng" (hàm thuần, không I/O).
 * Mọi mốc thời gian là giờ Việt Nam biểu diễn như mili-giây UTC giả, để so sánh thẳng với chuỗi thời gian của JST. */
export const H = 3600e3;
export const KDPP_HOURS = 12;
export const KDPP_SHOPS = ["KD online - FANI", "Kênh MT"];
/** [mã đơn nội bộ, trạng thái, tình trạng vận chuyển, ĐVVC, cửa hàng KDPP hoặc "", ngày tạo, ngày xuất kho, số lượng] */
export type Order = [string, string, string, string, string, string, string, number];
export type Shift = { start: number; end: number };
export type Kdpp = { id: string; created: number; due: number; left: number; status: string; carrier: string; qty: number; shop: string };
export type Result = {
  shift: Shift; handed: number; notScanned: number; notShipped: number; total: number; rate: number | null;
  kdpp: Kdpp[]; kdppOverdue: string[]; kdppSoon: number;
  carriers: [string, { notScanned: number; notShipped: number; handed: number }][];
  statuses: [string, { n: number; over12h: number }][];
};

const pad = (n: number) => String(n).padStart(2, "0");
export const tVN = (s?: string | null) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null;
};
export const nowVN = () => Date.now() + 7 * H;
export const ymd = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const hm = (t: number) => { const d = new Date(t); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`; };
export const iso = (t: number) => { const d = new Date(t); return `${ymd(t)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
export const dur = (ms: number) => { const a = Math.abs(ms), h = Math.floor(a / H), m = Math.floor((a % H) / 60000); return `${ms < 0 ? "quá " : ""}${h} giờ ${pad(m)} phút`; };

/** Khung ca: ngày thường ca 1 07–16h, ca 2 16–24h; ngày sale ca 1 07–19h, ca 2 19h–07h sáng hôm sau. Khớp fn_shift_window (db/029). */
export function shiftWindow(day: string, no: 1 | 2, sale: boolean): Shift {
  const d0 = tVN(day + " 00:00:00") ?? 0;
  const [a, b] = sale ? (no === 1 ? [7, 19] : [19, 31]) : (no === 1 ? [7, 16] : [16, 24]);
  return { start: d0 + a * H, end: d0 + b * H };
}
/** Ca đang chạy ở thời điểm now (giờ VN). Trước 7h sáng thuộc ca 2 của hôm trước. */
export function currentShift(now: number, sale: boolean): { day: string; no: 1 | 2 } {
  const h = new Date(now).getUTCHours();
  if (h >= 7 && h < (sale ? 19 : 16)) return { day: ymd(now), no: 1 };
  return { day: ymd(h < 7 ? now - 24 * H : now), no: 2 };
}

const NOT_HANDED = new Set(["", "Chờ ĐVVC lấy hàng"]);
const isCancel = (st: string) => /hủy|huỷ/i.test(st);
/** Tỷ lệ bàn giao = đơn ĐVVC đã lấy có ngày xuất kho trong ca ÷ (số đó + đơn đã xuất chưa được ĐVVC lấy + đơn chưa xuất tạo trước giờ kết ca). Đơn hủy không tính. */
export function compute(orders: Order[], S: Shift, now: number): Result {
  let handed = 0, notScanned = 0, notShipped = 0;
  const kd: Kdpp[] = [], dv = new Map<string, { notScanned: number; notShipped: number; handed: number }>(), st = new Map<string, { n: number; over12h: number }>();
  const row = (k: string) => { k = k || "(chưa có ĐVVC)"; let r = dv.get(k); if (!r) dv.set(k, (r = { notScanned: 0, notShipped: 0, handed: 0 })); return r; };
  for (const [id, s, vc, carrier, shop, created, shipped, qty] of orders) {
    const tc = tVN(created), ts = tVN(shipped);
    if (tc === null || tc >= S.end || isCancel(s)) continue;
    if (s === "Đã phát hàng") {
      if (!NOT_HANDED.has(vc)) { if (ts !== null && ts >= S.start && ts < S.end) { handed++; row(carrier).handed++; } continue; }
      if (ts !== null && ts >= S.end) continue;
      notScanned++; row(carrier).notScanned++;
      if (shop) kd.push({ id, created: tc, due: 0, left: 0, status: vc || "Đã xuất kho, chưa có tình trạng", carrier, qty, shop });
    } else {
      notShipped++; row(carrier).notShipped++;
      const r = st.get(s) ?? { n: 0, over12h: 0 }; r.n++; if (now - tc > KDPP_HOURS * H) r.over12h++; st.set(s, r);
      if (shop) kd.push({ id, created: tc, due: 0, left: 0, status: s, carrier, qty, shop });
    }
  }
  for (const k of kd) { k.due = k.created + KDPP_HOURS * H; k.left = k.due - now; }
  kd.sort((a, b) => a.due - b.due);
  const total = handed + notScanned + notShipped;
  return {
    shift: S, handed, notScanned, notShipped, total, rate: total ? handed / total : null, kdpp: kd,
    kdppOverdue: kd.filter((k) => k.left < 0).map((k) => k.id), kdppSoon: kd.filter((k) => k.left >= 0 && k.left < 2 * H).length,
    carriers: [...dv.entries()].sort((a, b) => b[1].notScanned + b[1].notShipped - (a[1].notScanned + a[1].notShipped)),
    statuses: [...st.entries()].sort((a, b) => b[1].n - a[1].n),
  };
}
