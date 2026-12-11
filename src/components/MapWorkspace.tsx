"use client";
import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";
import { fmt, rpc, useRpc } from "@/components/api";
import { MapView } from "@/components/MapView";
import { loadLane, two, ZONE, type LaneItems } from "@/components/ops/common";
import { Count } from "@/components/ops/Count";
import { HostProvider, type Host } from "@/components/ops/host";
import { LaneInfo } from "@/components/ops/LaneInfo";
import { Move } from "@/components/ops/Move";
import { RackSkus } from "@/components/ops/RackSkus";
import { Receive } from "@/components/ops/Receive";
import { Err } from "@/components/ui";
import { SkuLocate, type Locate } from "@/components/SkuLocate";
import { useWh } from "@/components/Wh";
import { MapLegend, type Lane } from "@/components/WhMap";
import { WAREHOUSES } from "@/lib/const";
import type { Op } from "@/lib/ops";
type Tab = "view" | Op;
/** Sơ đồ kho kèm khung thao tác: bấm một vị trí rồi cất, chuyển, đếm, sửa ngay tại chỗ. */
export function MapWorkspace({ office }: { office?: boolean }) {
  const { wh } = useWh(), cfg = WAREHOUSES[wh];
  const { data, error, reload } = useRpc<Lane[]>("map", { wh });
  const [sel, setSel] = useState(""), [bin, setBin] = useState(""), [info, setInfo] = useState<LaneItems | null>(null), [sku, setSku] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState("");
  const [tab, setTab] = useState<{ op: Tab; n: number; start: string; edit: boolean }>({ op: "view", n: 0, start: "", edit: false });
  const [found, setFound] = useState<Locate | null>(null), [byGroup, setByGroup] = useState(false);
  const groups = useRpc<{ n: number; name: string }[]>("sku.groups").data;
  const [marks, setMarks] = useState<{ from?: string; to?: string; spots?: string[] }>({});
  const panel = useRef<HTMLElement>(null), pickRef = useRef<Host["pick"]["current"]>(null), dirty = useRef(false), last = useRef(""), changed = useRef(() => {});
  async function load(code: string) {
    try { const x = await loadLane(wh, code); if (last.current === code) { setInfo(x); setSku(x.sku ?? ""); } } catch (e) { setBad((e as Error).message); }
  }
  changed.current = () => { reload(); if (last.current) load(last.current); };
  const mark = useCallback((from?: string, to?: string, spots?: string[]) => setMarks({ from, to, spots }), []);
  const host = useMemo<Host>(() => ({ pick: pickRef, dirty, mark, changed: () => changed.current() }), [mark]);
  function pick(code: string, depth?: number) {
    if (!data?.some((x) => x.code === code)) return;
    const at = depth ? `${code}-${two(depth)}` : code;
    if (code !== sel) setInfo(null);
    last.current = code; setSel(code); setBin(at); setMsg(""); setBad(""); load(code);
    pickRef.current?.(`${wh}:${at}`);
    if (window.matchMedia("(max-width:950px)").matches) panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function go(op: Tab) {
    if (dirty.current && !confirm("Bỏ các dòng đếm chưa gửi?")) return;
    dirty.current = false; setMsg(""); setBad("");
    setTab({ op, n: tab.n + 1, start: `${wh}:${bin}`, edit: op === "count" && !!info?.can.qty });
    if (op === "view" && sel) load(sel);
  }
  const lane = data?.find((l) => l.code === sel), here = info && info.code === sel ? info : null, view = tab.op === "view";
  const tabs: [Tab, string][] = !here ? [] : ([["view", "Xem", true], ["receive", "Cất hàng", here.can.receive && here.zone !== "QT" && !here.locked], ["move", "Chuyển hàng", here.can.move],
    ["count", here.can.qty ? "Sửa tồn" : "Đếm hàng", here.can.count], ["lane", "Sửa hàng", here.can.assign || here.can.lock || here.can.edit]] as const).filter((t) => t[2] || t[0] === tab.op).map((t) => [t[0], t[1]]);
  const sees = !!data?.some((l) => l.bins.some((b) => b.q !== null));
  const hits = useMemo(() => (found?.bins.length ? new Set(found.bins.map((b) => b.bin)) : undefined), [found]);
  const dots = sees && byGroup ? [...(groups ?? []).map((g) => [`var(--g${g.n})`, g.name]), ["var(--g0)", "Chưa phân nhóm"], ["var(--pl)", "Chưa có hàng · PL"], ["var(--pw)", "Chưa có hàng · PW"], ["var(--locked)", "Đang khóa"]] : sees ? [["var(--full)", "Có hàng"], ["var(--pl)", "Chưa có hàng · PL"], ["var(--pw)", "Chưa có hàng · PW"], ["var(--locked)", "Đang khóa"]] : [["var(--pl)", "PL chưa đếm"], ["var(--pw)", "PW chưa đếm"], ["var(--done)", "Đã đếm"], ["var(--locked)", "Đang khóa"]];
  const legend = (<><div className="row">{dots.map(([c, t]) => <span key={t} className="m"><i className="dot" style={{ background: c }} />{t}</span>)}
    <span className="m"><i className="dot" style={{ background: "var(--card)", borderColor: "var(--wait)", borderWidth: 2 }} />Viền đỏ: chờ duyệt đếm</span>
    <span className="m"><i className="dot pin" />Sát cột</span></div><MapLegend wh={wh} /></>);
  return (<HostProvider value={host}>
    <h1>Sơ đồ {cfg.name}</h1><Err e={error} />
    {sees && <div className="chips" role="group" aria-label="Màu sơ đồ"><span className="m">Màu theo:</span><button type="button" className={"chip" + (byGroup ? "" : " on")} aria-pressed={!byGroup} onClick={() => setByGroup(false)}>Trạng thái</button><button type="button" className={"chip" + (byGroup ? " on" : "")} aria-pressed={byGroup} onClick={() => setByGroup(true)}>Nhóm hàng</button></div>}
    {sees && <SkuLocate wh={wh} rev={data} onFound={setFound} onPick={pick} />}
    <div className="maprow"><MapView wh={wh} lanes={data ?? []} hits={hits} byGroup={byGroup} laneFind={!sees /* ô tìm cũ ẩn khi đã có ô tìm mã hàng; đổi thành true để hiện lại */} selected={view ? sel : marks.from} to={view ? undefined : marks.to} spots={view ? undefined : marks.spots} cell={bin} onPick={pick} />
      <aside className="card" ref={panel}>{!sel || !lane ? <p className="m">Bấm vào một vị trí trên sơ đồ để xem và cập nhật.</p> : <>
        {view && <><h2>{lane.code}</h2><p className="m">{lane.depth} vị trí pallet · {ZONE[lane.zone]}{bin !== lane.code ? ` · đang chọn vị trí ${bin.slice(-2)}` : ""}</p>
          {lane.locked && <p className="msg bad">Hàng đang khóa: {lane.locked}</p>}</>}
        <div className="chips ops" role="group" aria-label="Thao tác tại hàng">{tabs.map(([op, t]) => <button type="button" key={op} className={"chip" + (tab.op === op ? " on" : "")} aria-pressed={tab.op === op} onClick={() => go(op)}>{t}</button>)}
          {office && here?.can.qty && <Link className="chip" prefetch={false} href={`/office/moves?q=${lane.code}`}>Thẻ kho</Link>}</div>
        {view && <>
          {lane.zone === "PL" && here?.can.assign && <form onSubmit={async (e) => { e.preventDefault(); setBad(""); setMsg("");
            try { await rpc("slot.assign", { wh, rows: [{ lane: lane.code, sku: sku.trim() || null }] }); setMsg("Đã lưu mã gán cho hàng"); changed.current(); } catch (x) { setBad((x as Error).message); } }}>
            <label className="lb">Mã hàng cố định</label><div className="row nw"><input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Để trống = bỏ gán" /><button className="btn">Lưu</button></div></form>}
          {msg && <p className="msg">{msg}</p>}
          {lane.zone === "PL" && <RackSkus wh={wh} rack={lane.rack} current={sel} rev={data} onPick={(c) => pick(c)} />}
          {here && (here.items.length ? <table><thead><tr><th>Vị trí</th><th>Mã / lô</th>{here.can.qty && <th className="num">SL</th>}</tr></thead><tbody>{here.items.map((s) => <tr key={s.bin + s.sku + s.lot}><td>{s.bin.slice(-2)}</td><td><b>{s.sku}</b><br /><span className="m">{s.name}<br />{s.lot ? `Lô ${s.lot}` : "Không ghi lô"}</span></td>{here.can.qty && <td className="num">{fmt(s.qty!)} thùng/kiện</td>}</tr>)}</tbody></table> : <p className="m">Chưa có tồn.</p>)}
        </>}
        <Err e={bad} />
        {!view && <div className="pda inmap" key={tab.n}>{tab.op === "count" ? <Count initial={tab.start} edit={tab.edit} /> : tab.op === "move" ? <Move initial={tab.start} /> : tab.op === "receive" ? <Receive initial={tab.start} /> : <LaneInfo initial={tab.start} />}</div>}
      </>}</aside></div>
  {office ? legend : <details className="card"><summary>Chú giải màu</summary>{legend}</details>}
  </HostProvider>);
}
