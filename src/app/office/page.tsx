"use client";
import { useEffect } from "react";
import { fmt, useRpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES, type Wh } from "@/lib/const";
type O = { zones: { zone: string; lanes: number; bins: number; assigned: number; counted: number; pending: number }[]; skus: number };
type Cap = { wh: string; zone: "PL" | "PW"; bins: number; occupied: number; empty: number; locked: number; lanes: number; lanes_used: number; pl_refill: number };
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) : 0);
/** Sức chứa từng khu PW, PL của mỗi kho: vị trí pallet có hàng / còn trống / đang khóa. Tự làm mới để theo kịp thao tác của nhân viên. */
function Capacity() {
  const { data, reload } = useRpc<Cap[] | null>("capacity");
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) reload(); }, 30000); return () => clearInterval(t); }, [reload]);
  if (!data?.length) return null;
  return (<section aria-label="Sức chứa theo khu"><h2>Sức chứa theo khu</h2>
    <p className="m" style={{ margin: "0 0 8px" }}>Hàng = một ô trên sơ đồ, gồm nhiều vị trí pallet xếp sâu vào trong. Vị trí pallet = một chỗ để 1 pallet.</p>
    {Object.keys(WAREHOUSES).map((w) => { const rows = data.filter((c) => c.wh === w); return !rows.length ? null : (<div key={w} style={{ marginBottom: 12 }}>
      <h3 style={{ margin: "4px 0 8px" }}>{WAREHOUSES[w as Wh].name}</h3>
      <div className="g k">{rows.sort((a, b) => b.zone.localeCompare(a.zone)).map((c) => { const p = pct(c.occupied, c.bins); return (<div className="card cap" key={c.zone}>
        <div className="m">{NAME[c.zone]}</div><div className="n">{p}%<span className="m"> lấp đầy</span></div>
        <div className="bar" role="img" aria-label={`${c.occupied} có hàng, ${c.empty} còn trống, ${c.locked} đang khóa, trên ${c.bins} vị trí`}>
          <i style={{ width: `${pct(c.occupied, c.bins)}%`, background: "var(--full)" }} /><i style={{ width: `${pct(c.locked, c.bins)}%`, background: "var(--locked)" }} /></div>
        <div className="m"><b>{fmt(c.occupied)}</b> có hàng · <b>{fmt(c.empty)}</b> còn trống{c.locked ? <> · <b>{fmt(c.locked)}</b> đang khóa</> : null} / {fmt(c.bins)} vị trí pallet</div>
        <div className="m">{fmt(c.lanes_used)}/{fmt(c.lanes)} hàng đã có pallet{c.zone === "PL" ? <> · {fmt(c.pl_refill)} hàng PL đã gán mã đang trống (cần châm hàng)</> : null}</div></div>); })}</div></div>); })}
  </section>);
}
const NAME: Record<string, string> = { PL: "PL · Khu nhặt hàng", PW: "PW · Khu lưu trữ", QT: "QT · Hàng hoàn / biệt trữ" };
export default function Overview() {
  const { wh } = useWh();
  const { data, error } = useRpc<O>("overview", { wh });
  return (<>
    <h1>Tổng quan triển khai · {WAREHOUSES[wh].name}</h1><Err e={error} />
    <Capacity />
    {!data ? !error && <p>Đang tải…</p> : <>
      <div className="g k">{data.zones.map((z) => <div className="card" key={z.zone}><div className="m">{NAME[z.zone]}</div><div className="n">{fmt(z.counted)}/{fmt(z.lanes)}</div><div className="m">hàng đã chốt tồn đầu kỳ · {fmt(z.bins)} vị trí pallet · {fmt(z.pending)} hàng chờ duyệt</div>{z.zone === "PL" && <div className="m">{fmt(z.assigned)}/{fmt(z.lanes)} hàng đã gán mã</div>}</div>)}
        <div className="card"><div className="m">Danh mục</div><div className="n">{fmt(data.skus)}</div><div className="m">mã hàng</div></div></div>
      <div className="card" style={{ marginTop: 12 }}><h2>Thứ tự triển khai</h2><ol><li>Nạp danh mục mã hàng (mục Mã hàng).</li><li>Gán mã hàng cố định cho ô PL (Sơ đồ kho hoặc dán danh sách ở mục Mã hàng).</li><li>In và dán tem QR đầu ô.</li><li>Đếm tồn đầu kỳ trên PDA, thủ kho duyệt.</li></ol></div>
    </>}
  </>);
}
