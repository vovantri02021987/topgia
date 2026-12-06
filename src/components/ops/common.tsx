"use client";
import { useEffect, useRef, useState } from "react";
import { dmy, fmt, rpc } from "@/components/api";
import { useWh } from "@/components/Wh";
import { WhMap, type Lane } from "@/components/WhMap";
import { asWh, WAREHOUSES, type Wh } from "@/lib/const";
import { useHost } from "./host";
export type Item = { depth: number; bin: string; sku: string; name: string; lot: string; mfg: string | null; exp: string | null; perPallet: number | null; uom: string; qty: number | null };
export type LaneItems = { wh: Wh; code: string; zone: string; depth: number; sku: string | null; skuName: string | null; locked: string | null; pending: boolean; pillars: number[]; items: Item[];
  can: { qty: boolean; count: boolean; move: boolean; receive: boolean; assign: boolean; lock: boolean; edit: boolean; release: boolean } };
export const two = (n: number) => String(n).padStart(2, "0");
export const ZONE: Record<string, string> = { PL: "Khu nhặt hàng", PW: "Khu lưu trữ", QT: "Khu hàng hoàn (biệt trữ)" };
/** Số tồn tính bằng thùng/kiện. */
export const UNIT = "thùng/kiện";
export const qtyText = (i: Item) => (i.qty === null ? "" : `${fmt(i.qty)} ${UNIT}${i.perPallet && i.qty >= i.perPallet ? ` (${fmt(Math.floor(i.qty / i.perPallet))} pallet nguyên + ${fmt(i.qty % i.perPallet)} lẻ)` : ""}`);
export const isInt = (v: string) => v === "" || /^\d+$/.test(v);
/** Tổng = pallet nguyên × quy cách xếp pallet + thùng/kiện lẻ; null khi có pallet mà chưa biết quy cách. */
export const totalQty = (pallets: string, loose: string, per: number | null | undefined) => (+pallets && !per ? null : (+pallets || 0) * (per ?? 0) + (+loose || 0));
/** Lỗi nhập số lượng, "" nếu hợp lệ. per: null = mã chưa có quy cách, undefined = chưa tra ra mã. */
export function qtyError(pallets: string, loose: string, per: number | null | undefined) {
  if (![pallets, loose].every(isInt) || !(+pallets || +loose)) return "Nhập số pallet nguyên hoặc số thùng/kiện lẻ (số nguyên, lớn hơn 0)";
  if (+pallets && per === null) return "Mã này chưa có quy cách xếp pallet, nhập tổng số vào ô Số thùng/kiện lẻ";
  return "";
}
export function QtyFields({ id = "", pallets, loose, per, onPallets, onLoose }: { id?: string; pallets: string; loose: string; per: number | null | undefined; onPallets: (v: string) => void; onLoose: (v: string) => void }) {
  const ok = isInt(pallets) && isInt(loose), total = ok ? totalQty(pallets, loose, per) : null;
  const how = !ok ? "Chỉ nhập số nguyên" : per ? `${fmt(+pallets || 0)} pallet × ${fmt(per)} + ${fmt(+loose || 0)} lẻ`
    : per === null ? "Mã này chưa có quy cách xếp pallet: nhập tổng số vào ô thùng/kiện lẻ." : +pallets ? "Chọn mã hàng để tính theo quy cách pallet" : "";
  return (<>
    <div className="two"><div><label className="lb" htmlFor={id + "pallets"}>Số pallet nguyên</label><input id={id + "pallets"} inputMode="numeric" value={pallets} disabled={per === null && !pallets} onChange={(e) => onPallets(e.target.value)} /></div>
      <div><label className="lb" htmlFor={id + "loose"}>Số thùng/kiện lẻ</label><input id={id + "loose"} inputMode="numeric" value={loose} onChange={(e) => onLoose(e.target.value)} /></div></div>
    <div className="total" aria-live="polite"><span className="lb">Tổng số lượng</span><output id={id + "total"}>{total === null ? "Chưa tính được" : `${fmt(total)} ${UNIT}`}</output>{how && <span className="m">{how}</span>}</div></>);
}

/** Tem ghi "MÃ_KHO:MÃ_HÀNG" thì theo kho in trên tem; gõ tay không có mã kho thì theo kho đang chọn. */
export function useTag() {
  const { wh } = useWh(), host = useHost();
  return (raw: string): { wh: Wh; code: string } => {
    const m = raw.trim().toUpperCase().match(/^([^:]+):(.*)$/);
    if (m && asWh(m[1]) !== m[1]) throw new Error(`Tem của kho ${m[1]} chưa được khai báo`);
    if (m && host && m[1] !== wh) throw new Error(`Tem của kho ${m[1]}, hãy đổi kho ở đầu trang`);
    return m ? { wh: m[1] as Wh, code: m[2] } : { wh, code: raw.trim().toUpperCase() };
  };
}
export const loadLane = async (wh: Wh, code: string): Promise<LaneItems> => ({ ...(await rpc<Omit<LaneItems, "wh">>("lane.items", { wh, lane: code })), wh });
/** Mở sẵn hàng được truyền qua đường dẫn (từ sơ đồ hoặc màn hình khác). */
export function useInitial(initial: string | undefined, open: (raw: string) => void) {
  const done = useRef(false);
  useEffect(() => { if (initial && !done.current) { done.current = true; open(initial); } });
}
/** Khóa ô chọn kho khi đang làm dở một hàng. */
export function useLockWh(active: boolean) {
  const { lock } = useWh();
  useEffect(() => { lock(active); return () => lock(false); }, [active, lock]);
}
/** Gửi lại cùng nội dung (mất mạng, bấm đúp) giữ nguyên mã yêu cầu; nội dung đổi thì cấp mã mới. */
export function useRequestId() {
  const r = useRef({ key: "", id: "" });
  return { of(payload: unknown) { const key = JSON.stringify(payload); if (r.current.key !== key) r.current = { key, id: crypto.randomUUID() }; return r.current.id; }, clear() { r.current = { key: "", id: "" }; } };
}
/** Bản đồ nhỏ "bạn đang ở đâu". Không tải được thì ẩn, không chặn thao tác. */
export function Where({ wh, lane, open = true }: { wh: Wh; lane: string; open?: boolean }) {
  const [lanes, setLanes] = useState<Lane[]>(), host = useHost();
  useEffect(() => { if (host) return; let live = true; rpc<Lane[]>("map", { wh }).then((d) => live && setLanes(d)).catch(() => {}); return () => { live = false; }; }, [wh, host]);
  const found = lanes?.find((l) => l.code === lane);
  if (!found?.bins.some((b) => b.x !== null)) return null;
  return <details className="card where" open={open}><summary>Xem hàng {lane} trên sơ đồ</summary><WhMap wh={wh} lanes={lanes!} selected={lane} mini /></details>;
}
export function LaneHead({ l, title }: { l: { wh: Wh; code: string; zone: string; depth: number; sku: string | null; skuName: string | null; locked?: string | null }; title?: string }) {
  return (<div className="card">{title && <div className="m">{title}</div>}<div className="n">{l.code}</div>
    <div className="m">{WAREHOUSES[l.wh].name} · {ZONE[l.zone]} · {l.depth} vị trí pallet (01 sát lối đi){l.sku ? ` · Hàng dành cho ${l.sku} – ${l.skuName}` : ""}</div>
    {l.locked && <p className="msg bad">Hàng đang khóa: {l.locked}</p>}</div>);
}
/** Số lô không bắt buộc. */
export const lotText = (lot: string) => (lot ? `Lô ${lot}` : "Không ghi lô");
export const ItemText = ({ i }: { i: Item }) => <span><b>Vị trí {two(i.depth)} · {i.sku}</b><br /><span className="m">{i.name}<br />{lotText(i.lot)}{i.mfg ? ` · NSX ${dmy(i.mfg)}` : ""}</span>{i.qty !== null && <><br /><b>{qtyText(i)}</b></>}</span>;
/** Lý do không bỏ được hàng vào hàng này, "" nếu được. Máy chủ vẫn kiểm tra lại khi lưu. */
export function laneBlock(l: LaneItems, sku: string | undefined, from?: string) {
  if (l.locked && l.code !== from) return `Hàng ${l.code} đang khóa (${l.locked}). Chọn hàng khác.`;
  if (l.pending) return `Hàng ${l.code} đang có phiếu đếm chờ duyệt. Chọn hàng khác.`;
  if (l.zone !== "PL" || !sku) return "";
  if (l.sku && l.sku !== sku) return `Hàng ${l.code} chỉ để hàng ${l.skuName} (${l.sku}). Chọn hàng khác.`;
  const other = l.items.find((i) => i.sku !== sku);
  return other ? `Hàng ${l.code} đang có hàng khác: ${other.name} (${other.sku}). Chọn hàng khác.` : "";
}
/** Vị trí pallet ghi trong mã đã chọn (hàng-NN), 0 nếu chỉ chọn cả hàng. */
export const depthIn = (code: string, lane: string) => (code !== lane && code.startsWith(lane + "-") ? +code.slice(-2) : 0);
/** Gợi ý vị trí pallet khi nhận hàng: vị trí đã chứa đúng mã + lô, nếu không thì vị trí trống trong cùng nhất (cất từ trong ra). */
export function suggestDepth(l: LaneItems, sku: string, lot: string) {
  const same = l.items.find((i) => i.sku === sku && i.lot === lot);
  if (same) return same.depth;
  for (let d = l.depth; d >= 1; d--) if (!l.items.some((i) => i.depth === d)) return d;
  return 1;
}
export function DepthSelect({ lane, value, set }: { lane: LaneItems; value: number; set: (n: number) => void }) {
  return (<><label className="lb" htmlFor="todepth">Đặt vào vị trí pallet số (01 sát lối đi)</label><select id="todepth" value={value} onChange={(e) => set(+e.target.value)}>{Array.from({ length: lane.depth }, (_, i) => i + 1).map((d) => {
    const has = lane.items.filter((x) => x.depth === d);
    return <option key={d} value={d}>{two(d)}{has.length ? ` – đang có ${has.map((x) => x.sku + " " + lotText(x.lot).toLowerCase()).join(", ")}` : " – trống"}</option>; })}</select></>);
}
export function Suggest({ wh, sku, lot, skip, pick }: { wh: Wh; sku: string; lot: string; skip?: string; pick: (code: string) => void }) {
  const [rows, setRows] = useState<{ code: string; why: string; free: number }[]>([]);
  useEffect(() => { let live = true; rpc<typeof rows>("slot.suggest", { wh, sku, lot }).then((d) => live && setRows(d)).catch(() => {}); return () => { live = false; }; }, [wh, sku, lot]);
  const list = rows.filter((r) => r.code !== skip);
  if (!list.length) return null;
  return <details className="card" open><summary><b>Gợi ý hàng ({list.length})</b></summary>{list.map((r) => <button type="button" key={r.code} className="item" onClick={() => pick(r.code)}><b>{r.code}</b><span className="m">{r.why}{r.free > 0 ? ` · còn ${r.free} vị trí` : ""}</span></button>)}</details>;
}
