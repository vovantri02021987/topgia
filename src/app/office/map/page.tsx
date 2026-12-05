"use client";
import { useState } from "react";
import { dmy, fmt, rpc, useRpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { MapLegend, WhMap, type Lane } from "@/components/WhMap";
import { WAREHOUSES } from "@/lib/const";
type St = { bin: string; sku: string; name: string; lot: string; exp: string; qty: number; uom: string };
export default function MapPage() {
  const { wh } = useWh(), cfg = WAREHOUSES[wh];
  const { data, error, reload } = useRpc<Lane[]>("map", { wh });
  const [sel, setSel] = useState(""), [stock, setStock] = useState<St[] | null>(null), [sku, setSku] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [find, setFind] = useState(""), [zoom, setZoom] = useState(1);
  const lane = data?.find((l) => l.code === sel);
  async function pick(code: string) {
    const l = data?.find((x) => x.code === code); if (!l) return; setSel(code); setSku(l.sku ?? ""); setStock(null); setMsg(""); setBad("");
    try { setStock(await rpc("lane.stock", { wh, lane: code })); } catch { /* vai trò không xem tồn */ }
  }
  return (<>
    <h1>Sơ đồ {cfg.name}</h1><Err e={error} />
    <div className="row">{[["var(--pl)", "PL chưa đếm"], ["var(--pw)", "PW chưa đếm"], ["var(--wait)", "Chờ duyệt"], ["var(--full)", "Có hàng"], ["var(--card)", "Đã đếm, trống"]].map(([c, t]) => <span key={t} className="m"><i className="dot" style={{ background: c }} />{t}</span>)}
      <span className="m"><i className="dot pin" />Sát cột</span></div>
    <MapLegend wh={wh} />
    <div className="row"><input aria-label="Tìm ô hoặc mã hàng" placeholder="Tìm ô hoặc mã hàng" value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="zoom" role="group" aria-label="Thu phóng sơ đồ"><button className="btn alt" aria-label="Thu nhỏ" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button><span className="m">{zoom * 100}%</span><button className="btn alt" aria-label="Phóng to" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}>+</button></div></div>
    <div className="maprow"><div className="card sc mapbox"><WhMap wh={wh} lanes={data ?? []} selected={sel} find={find} zoom={zoom} onPick={pick} /></div>
      <aside className="card">{!lane ? <p className="m">Chọn một ô trên sơ đồ để xem tồn và mã gán.</p> : <>
        <h2>{lane.code}</h2><p className="m">{lane.depth} vị trí sâu · {lane.zone === "PL" ? "Khu nhặt hàng" : lane.zone === "QT" ? "Khu hàng hoàn (biệt trữ)" : "Khu lưu trữ"}</p>
        {lane.zone === "PL" && <form onSubmit={async (e) => { e.preventDefault(); setBad(""); setMsg("");
          try { await rpc("slot.assign", { wh, rows: [{ lane: lane.code, sku: sku.trim() || null }] }); setMsg("Đã lưu mã gán cho ô"); reload(); } catch (x) { setBad((x as Error).message); } }}>
          <label className="lb">Mã hàng cố định</label><div className="row nw"><input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Để trống = bỏ gán" /><button className="btn">Lưu</button></div></form>}
        {msg && <p className="msg">{msg}</p>}<Err e={bad} />
        {stock && (stock.length ? <table><thead><tr><th>Vị trí</th><th>Mã / lô / HSD</th><th className="num">SL</th></tr></thead><tbody>{stock.map((s) => <tr key={s.bin + s.sku + s.lot}><td>{s.bin.slice(-2)}</td><td><b>{s.sku}</b><br /><span className="m">{s.name}<br />Lô {s.lot} · {dmy(s.exp)}</span></td><td className="num">{fmt(s.qty)} {s.uom}</td></tr>)}</tbody></table> : <p className="m">Chưa có tồn.</p>)}
      </>}</aside></div>
  </>);
}
