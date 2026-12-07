"use client";
import { useEffect, useRef } from "react";
import { Camera } from "@/components/Scanner";
import { findSku, SkuName, type SkuHit } from "./SkuName";
import { fmt } from "@/components/api";
import { totalQty, two } from "./common";
/** Các mảnh dùng chung cho thao tác từng bước: mỗi màn chỉ hỏi một việc. */
export function Steps({ names, at }: { names: string[]; at: number }) {
  return (<div className="steps"><p><span>Bước {at}/{names.length}</span> <b>{names[at - 1]}</b></p>
    <div aria-hidden="true">{names.map((n, i) => <i key={n} className={i < at ? "on" : ""} />)}</div></div>);
}
export const Done = ({ children }: { children: React.ReactNode }) => <div className="done" role="status"><span aria-hidden="true">✓</span><div><b>ĐÃ XONG</b><br />{children}</div></div>;
/** Lỗi hiện ngay cạnh nút bấm, cuộn tới và rung máy để không bị bỏ sót. */
export function Problem({ e }: { e: string }) {
  const r = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (e) { r.current?.scrollIntoView({ block: "nearest" }); navigator.vibrate?.([120, 60, 120]); } }, [e]);
  return e ? <p ref={r} role="alert" className="msg bad problem">{e}</p> : null;
}
export function ProductCard({ code, name, note, change }: { code: string; name: string; note?: string; change?: () => void }) {
  return (<div className="card product"><div className="pname">{name || "Đang tra tên hàng…"}</div><div className="m">Mã {code}{note ? ` · ${note}` : ""}</div>
    {change && <button type="button" className="link" onClick={change}>Đổi hàng khác</button>}</div>);
}
/** Chọn hàng: gõ tên rồi chạm, hoặc quét mã trên thùng (đầu đọc PDA / camera). */
export function ProductPick({ onPick, onError, auto }: { onPick: (s: SkuHit) => void; onError: (m: string) => void; auto?: boolean }) {
  return (<><SkuName auto={auto} onPick={onPick} onType={() => onError("")} onError={onError} />
    <Camera label="Quét mã trên thùng bằng camera" onScan={(c) => { findSku(c).then(onPick).catch((x) => onError(x.message)); }} /></>);
}
export function DepthChips({ depth, value, set }: { depth: number; value: number; set: (n: number) => void }) {
  return (<><span className="lb">Hàng hóa nằm ở vị trí pallet số (01 sát lối đi)</span><div className="chips depths" id="depth" role="group" aria-label="Vị trí pallet">
    {Array.from({ length: depth }, (_, i) => i + 1).map((d) => <button type="button" key={d} className={"chip" + (value === d ? " on" : "")} aria-pressed={value === d} onClick={() => set(d)}>{two(d)}</button>)}</div></>);
}
/** Bảng "đọc lại trước khi bấm". */
export const Summary = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl className="card summary">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

/** Bảng nhập số lượng riêng cho từng vị trí pallet: mỗi dòng 2 ô (pallet nguyên, thùng/kiện lẻ) và tổng. */
export type QtyRow = { id: string; label: string; pallets: string; loose: string };
export function QtyGrid({ rows, per, onChange, error }: { rows: QtyRow[]; per: number | null | undefined; onChange: (id: string, p: { pallets?: string; loose?: string }) => void; error?: (r: QtyRow) => string }) {
  return (<div className="qgrid" role="group" aria-label="Số lượng từng vị trí pallet">{rows.map((r) => {
    const bad = error?.(r) ?? "", ok = /^\d*$/.test(r.pallets) && /^\d*$/.test(r.loose), t = ok ? totalQty(r.pallets, r.loose, per) : null;
    return (<div className={"qrow" + (r.label.length <= 3 ? " s" : "") + (bad ? " bad" : "")} key={r.id}><b className="code">{r.label}</b>
      <label><span className="m">Pallet</span><input inputMode="numeric" placeholder="Pallet" aria-label={`Số pallet nguyên ${r.label}`} value={r.pallets} onChange={(e) => onChange(r.id, { pallets: e.target.value })} /></label>
      <label><span className="m">Lẻ</span><input inputMode="numeric" placeholder="Lẻ" aria-label={`Số thùng/kiện lẻ ${r.label}`} value={r.loose} onChange={(e) => onChange(r.id, { loose: e.target.value })} /></label>
      <span className="m qtot">{t === null || !(+r.pallets || +r.loose) ? "–" : fmt(t)}</span>{bad && <span className="m err">{bad}</span>}</div>);
  })}</div>);
}
