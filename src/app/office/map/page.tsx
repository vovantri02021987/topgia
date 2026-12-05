"use client";
import { useState } from "react";
import { dmy, fmt, rpc, useRpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
type Bin = { n: number; x: number | null; y: number | null; p: boolean; q: number | null };
type Lane = { code: string; zone: string; rack: string; depth: number; sku: string | null; count: string | null; bins: Bin[] };
type St = { bin: string; sku: string; name: string; lot: string; exp: string; qty: number; uom: string };
function fill(l: Lane, b: Bin) {
  if (l.count === "SUBMITTED") return "var(--wait)";
  if ((b.q ?? 0) > 0) return "var(--full)";
  if (l.count === "APPROVED") return b.q === null ? "var(--done)" : "var(--card)";
  return l.zone === "PL" ? "var(--pl)" : "var(--pw)";
}
function box(bs: Bin[]) {
  const xs = bs.map((b) => b.x!), ys = bs.map((b) => b.y!);
  return { x0: Math.min(...xs), x1: Math.max(...xs) + 1, y0: Math.min(...ys), y1: Math.max(...ys) + 1 };
}
export default function MapPage() {
  const { wh } = useWh(), cfg = WAREHOUSES[wh];
  const { data, error, reload } = useRpc<Lane[]>("map", { wh });
  const [sel, setSel] = useState(""), [stock, setStock] = useState<St[] | null>(null), [sku, setSku] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [find, setFind] = useState("");
  const lane = data?.find((l) => l.code === sel);
  async function pick(code: string) {
    const l = data!.find((x) => x.code === code)!; setSel(code); setSku(l.sku ?? ""); setStock(null); setMsg(""); setBad("");
    try { setStock(await rpc("lane.stock", { wh, lane: code })); } catch { /* vai trò không xem tồn */ }
  }
  const racks = new Map<string, Bin[]>();
  data?.forEach((l) => l.bins.forEach((b) => b.x !== null && racks.set(l.rack, [...(racks.get(l.rack) ?? []), b])));
  const hit = find.trim().toUpperCase();
  return (<>
    <h1>Sơ đồ {cfg.name}</h1><Err e={error} />
    <div className="row">{[["var(--pl)", "PL chưa đếm"], ["var(--pw)", "PW chưa đếm"], ["var(--wait)", "Chờ duyệt"], ["var(--full)", "Có hàng"], ["var(--card)", "Đã đếm, trống"]].map(([c, t]) => <span key={t} className="m"><i className="dot" style={{ background: c }} />{t}</span>)}
      <input placeholder="Tìm ô hoặc mã hàng" value={find} onChange={(e) => setFind(e.target.value)} /></div>
    <div className="maprow"><div className="card sc">
      <svg className={"map" + (cfg.marks.length ? " lg" : "")} viewBox={cfg.viewBox} role="img" aria-label={"Sơ đồ vị trí " + cfg.name}>
        {cfg.marks.map(([t, x, y, w, h]) => { const wall = t === "Tường", tall = h > w * 2, size = Math.min(1.3, (tall ? h : w) / (t.length * 0.55), (tall ? w : h) * 0.9);
          return <g key={t + x + "-" + y} pointerEvents="none"><rect className={wall ? "wall" : "mark"} x={x} y={y} width={w} height={h} />
            {!wall && size >= 0.45 && <text className="mt" fontSize={size} textAnchor="middle" dominantBaseline="central" transform={`translate(${x + w / 2} ${y + h / 2})${tall ? " rotate(-90)" : ""}`}>{t}</text>}</g>; })}
        {data?.flatMap((l) => l.bins.filter((b) => b.x !== null).map((b) => <rect key={l.code + b.n} data-lane={l.code} className={"c" + (l.code === sel || (hit && (l.code.includes(hit) || l.sku === hit)) ? " sel" : "")} x={b.x!} y={b.y!} width={0.94} height={0.94} fill={fill(l, b)} onClick={() => pick(l.code)}><title>{`${l.code}-${String(b.n).padStart(2, "0")}${l.sku ? " · " + l.sku : ""}${b.p ? " · sát cột" : ""}`}</title></rect>))}
        {data?.flatMap((l) => l.bins.filter((b) => b.p && b.x !== null).map((b) => <circle key={"p" + l.code + b.n} cx={b.x! + 0.47} cy={b.y! + 0.47} r={0.16} fill="var(--bad)" pointerEvents="none" />))}
        {[...racks].map(([r, bs]) => { const b = box(bs); const tall = b.y1 - b.y0 > (b.x1 - b.x0) * 2;
          // Hai dãy đặt lưng nhau: nhãn của dãy dưới/phải đưa ra phía ngoài để không đè lên dãy kia.
          const touch = [...racks.values()].map(box).some((o) => (tall ? o.x1 === b.x0 && o.y0 < b.y1 && o.y1 > b.y0 : o.y1 === b.y0 && o.x0 < b.x1 && o.x1 > b.x0));
          return <text key={r} fontSize={0.85} textAnchor="middle" transform={tall ? `translate(${touch ? b.x1 + 0.85 : b.x0 - 0.25} ${(b.y0 + b.y1) / 2}) rotate(-90)` : `translate(${(b.x0 + b.x1) / 2} ${touch ? b.y1 + 0.8 : b.y0 - 0.15})`}>{r}</text>; })}
      </svg></div>
      <aside className="card">{!lane ? <p className="m">Chọn một ô trên sơ đồ. Chấm đỏ là vị trí sát cột.</p> : <>
        <h2>{lane.code}</h2><p className="m">{lane.depth} vị trí sâu · {lane.zone === "PL" ? "Khu nhặt hàng" : "Khu lưu trữ"}</p>
        {lane.zone === "PL" && <form onSubmit={async (e) => { e.preventDefault(); setBad(""); setMsg("");
          try { await rpc("slot.assign", { wh, rows: [{ lane: lane.code, sku: sku.trim() || null }] }); setMsg("Đã lưu mã gán cho ô"); reload(); } catch (x) { setBad((x as Error).message); } }}>
          <label className="lb">Mã hàng cố định</label><div className="row nw"><input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Để trống = bỏ gán" /><button className="btn">Lưu</button></div></form>}
        {msg && <p className="msg">{msg}</p>}<Err e={bad} />
        {stock && (stock.length ? <table><thead><tr><th>Vị trí</th><th>Mã / lô / HSD</th><th className="num">SL</th></tr></thead><tbody>{stock.map((s) => <tr key={s.bin + s.sku + s.lot}><td>{s.bin.slice(-2)}</td><td><b>{s.sku}</b><br /><span className="m">{s.name}<br />Lô {s.lot} · {dmy(s.exp)}</span></td><td className="num">{fmt(s.qty)} {s.uom}</td></tr>)}</tbody></table> : <p className="m">Chưa có tồn.</p>)}
      </>}</aside></div>
  </>);
}
