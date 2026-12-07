"use client";
import { useEffect, useState } from "react";
import { fmt, rpc } from "@/components/api";
import type { SkuHit } from "@/components/ops/SkuName";
import { Err } from "@/components/ui";
import { WAREHOUSES, type Wh } from "@/lib/const";
export type Locate = { sku: string; name: string; uom: string; bins: { lane: string; n: number; bin: string; qty: number; lots: number }[]; others: { wh: string; bins: number; qty: number }[] };
const WAIT = 300;
/**
 * Ô tìm mã hàng / tên hàng trên Sơ đồ kho. Gõ mã hoặc tên (không cần dấu): chỉ còn một mã khớp thì tự chọn,
 * nhiều mã thì chọn trong danh sách. Chọn xong, mọi vị trí pallet đang chứa mã đó được báo lên sơ đồ để tô sáng.
 */
export function SkuLocate({ wh, rev, onFound, onPick }: { wh: Wh; rev: unknown; onFound: (l: Locate | null) => void; onPick: (lane: string, n: number) => void }) {
  const [q, setQ] = useState(""), [rows, setRows] = useState<SkuHit[]>([]), [total, setTotal] = useState(0), [code, setCode] = useState(""), [res, setRes] = useState<Locate | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const text = q.trim();
  // Gõ xong chờ 300 ms rồi tìm mã; chỉ nhận kết quả của lần gõ mới nhất.
  useEffect(() => {
    if (code || text.length < 2) { setRows([]); setTotal(0); return; }
    let live = true;
    const t = setTimeout(() => rpc<{ total: number; rows: SkuHit[] }>("sku.search", { q: text }).then((d) => {
      if (!live) return;
      setError(""); setRows(d.rows); setTotal(d.total);
      const exact = d.rows.find((r) => r.code === text.toUpperCase());
      if (exact || d.total === 1) setCode((exact ?? d.rows[0]).code);
    }).catch((e) => live && setError(e.message)), WAIT);
    return () => { live = false; clearTimeout(t); };
  }, [text, code]);
  // Có mã rồi thì tra vị trí; tra lại khi đổi kho hoặc khi sơ đồ vừa nạp lại sau một thao tác.
  useEffect(() => {
    if (!code) { setRes(null); onFound(null); return; }
    let live = true; setBusy(true);
    rpc<Locate>("stock.locate", { wh, sku: code }).then((d) => { if (live) { setRes(d); setError(""); onFound(d); } }).catch((e) => { if (live) { setError(e.message); setRes(null); onFound(null); } }).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [code, wh, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  function clear() { setQ(""); setCode(""); setRows([]); setTotal(0); setRes(null); setError(""); onFound(null); }
  const sum = res?.bins.reduce((a, b) => a + b.qty, 0) ?? 0, lanes = new Set(res?.bins.map((b) => b.lane)).size;
  return (<section className="card skulocate" aria-label="Tìm vị trí của một mã hàng">
    <div className="row nw"><input type="search" autoComplete="off" enterKeyHint="search" aria-label="Tìm mã hàng hoặc tên hàng" placeholder="Tìm mã hàng hoặc tên hàng, ví dụ: khau trang" value={q}
      onChange={(e) => { setQ(e.target.value); setCode(""); }} />{(q || code) && <button type="button" className="btn alt" onClick={clear}>Xóa</button>}</div>
    <Err e={error} />
    {!code && text.length >= 2 && !error && (rows.length ? <div className="hits" aria-live="polite">{rows.map((r) => <button type="button" key={r.code} className="item" onClick={() => { setCode(r.code); setQ(r.name); }}><b>{r.name}</b><span className="m">{r.code}{r.packSpec ? ` · ${r.packSpec}` : ""}</span></button>)}
      {total > rows.length && <p className="m">Còn {total - rows.length} mã khác, gõ thêm chữ để thu hẹp.</p>}</div> : <p className="m" aria-live="polite">Không thấy mã hàng nào khớp.</p>)}
    {res && <div aria-live="polite">
      <p className="pname">{res.name} <span className="m">· {res.sku}</span></p>
      {res.bins.length ? <><p>{busy ? "Đang cập nhật…" : <><b>{res.bins.length}</b> vị trí pallet ở <b>{lanes}</b> hàng · tổng <b>{fmt(sum)}</b> thùng/kiện. Các vị trí đã được tô sáng trên sơ đồ.</>}</p>
        <div className="chips locs">{res.bins.map((b) => <button type="button" key={b.bin} className="chip" onClick={() => onPick(b.lane, b.n)} title={`${b.lots} lô`}>{b.bin}<span className="m"> · {fmt(b.qty)}</span></button>)}</div></>
        : <p className="m">Chưa có vị trí nào trong {WAREHOUSES[wh].name} lưu mã này.</p>}
      {res.others.map((o) => <p key={o.wh} className="m">{WAREHOUSES[o.wh as Wh]?.name ?? o.wh} còn {o.bins} vị trí, {fmt(o.qty)} thùng/kiện (đổi kho để xem).</p>)}
    </div>}
  </section>);
}
