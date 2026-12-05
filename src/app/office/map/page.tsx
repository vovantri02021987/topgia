"use client";
import Link from "next/link";
import { useState } from "react";
import { dmy, fmt, rpc, useRpc } from "@/components/api";
import { loadLane, ZONE, type LaneItems } from "@/components/ops/common";
import { opHref } from "@/components/ops/LaneInfo";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { MapLegend, WhMap, type Lane } from "@/components/WhMap";
import { WAREHOUSES } from "@/lib/const";
export default function MapPage() {
  const { wh } = useWh(), cfg = WAREHOUSES[wh];
  const { data, error, reload } = useRpc<Lane[]>("map", { wh });
  const [sel, setSel] = useState(""), [info, setInfo] = useState<LaneItems | null>(null), [sku, setSku] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [find, setFind] = useState(""), [zoom, setZoom] = useState(1);
  const lane = data?.find((l) => l.code === sel);
  async function pick(code: string) {
    const l = data?.find((x) => x.code === code); if (!l) return; setSel(code); setSku(l.sku ?? ""); setInfo(null); setMsg(""); setBad("");
    try { setInfo(await loadLane(wh, code)); } catch (e) { setBad((e as Error).message); }
  }
  return (<>
    <h1>Sơ đồ {cfg.name}</h1><Err e={error} />
    <div className="row">{[["var(--pl)", "PL chưa đếm"], ["var(--pw)", "PW chưa đếm"], ["var(--wait)", "Chờ duyệt"], ["var(--full)", "Có hàng"], ["var(--card)", "Đã đếm, trống"], ["var(--locked)", "Đang khóa"]].map(([c, t]) => <span key={t} className="m"><i className="dot" style={{ background: c }} />{t}</span>)}
      <span className="m"><i className="dot pin" />Sát cột</span></div>
    <MapLegend wh={wh} />
    <div className="row"><input aria-label="Tìm ô hoặc mã hàng" placeholder="Tìm ô hoặc mã hàng" value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="zoom" role="group" aria-label="Thu phóng sơ đồ"><button className="btn alt" aria-label="Thu nhỏ" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button><span className="m">{zoom * 100}%</span><button className="btn alt" aria-label="Phóng to" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}>+</button></div></div>
    <div className="maprow"><div className="card sc mapbox"><WhMap wh={wh} lanes={data ?? []} selected={sel} find={find} zoom={zoom} onPick={pick} /></div>
      <aside className="card">{!lane ? <p className="m">Chọn một ô trên sơ đồ để xem tồn và mã gán.</p> : <>
        <h2>{lane.code}</h2><p className="m">{lane.depth} vị trí sâu · {ZONE[lane.zone]}</p>
        {lane.locked && <p className="msg bad">Ô đang khóa: {lane.locked}</p>}
        {info?.code === lane.code && <div className="actions">{info.can.move && <Link className="btn" prefetch={false} href={opHref(true, "move", `${wh}:${lane.code}`)}>Chuyển hàng</Link>}{info.can.receive && lane.zone !== "QT" && !lane.locked && <Link className="btn" prefetch={false} href={opHref(true, "receive", `${wh}:${lane.code}`)}>Cất hàng</Link>}
          {info.can.count && info.can.qty && <Link className="btn alt" prefetch={false} href={opHref(true, "count", `${wh}:${lane.code}`, true)}>Sửa tồn</Link>}<Link className="btn alt" prefetch={false} href={opHref(true, "lane", `${wh}:${lane.code}`)}>Sửa ô</Link>
          {info.can.qty && <Link className="btn alt" prefetch={false} href={`/office/moves?q=${lane.code}`}>Thẻ kho</Link>}</div>}
        {lane.zone === "PL" && <form onSubmit={async (e) => { e.preventDefault(); setBad(""); setMsg("");
          try { await rpc("slot.assign", { wh, rows: [{ lane: lane.code, sku: sku.trim() || null }] }); setMsg("Đã lưu mã gán cho ô"); reload(); } catch (x) { setBad((x as Error).message); } }}>
          <label className="lb">Mã hàng cố định</label><div className="row nw"><input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Để trống = bỏ gán" /><button className="btn">Lưu</button></div></form>}
        {msg && <p className="msg">{msg}</p>}<Err e={bad} />
        {info?.code === lane.code && info.can.qty && (info.items.length ? <table><thead><tr><th>Vị trí</th><th>Mã / lô / HSD</th><th className="num">SL</th></tr></thead><tbody>{info.items.map((s) => <tr key={s.bin + s.sku + s.lot}><td>{s.bin.slice(-2)}</td><td><b>{s.sku}</b><br /><span className="m">{s.name}<br />Lô {s.lot} · {dmy(s.exp)}</span></td><td className="num">{fmt(s.qty!)} {s.uom}</td></tr>)}</tbody></table> : <p className="m">Chưa có tồn.</p>)}
      </>}</aside></div>
  </>);
}
