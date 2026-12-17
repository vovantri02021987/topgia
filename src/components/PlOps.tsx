"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dt, fmt, rpc, useRpc } from "@/components/api";
import { MapView } from "@/components/MapView";
import { two } from "@/components/ops/common";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { MapLegend, type Lane, type Paint } from "@/components/WhMap";
import { WAREHOUSES } from "@/lib/const";

type Allowed = { sku: string; name: string; main: boolean };
type Slot = { bin: string; sku: string | null; name: string | null; fill: number; at: string; by: string | null; wrong: boolean };
type Board = {
  can: { set: boolean; allow: boolean };
  kpi: { lanes: number; positions: number; locked: number; undesignated: number; designated: number; full: number; half: number; empty: number; refill: number; untouched: number; fresh: number; wrong: number; skus: number; rate: number };
  racks: { rack: string; n: number; rate: number; refill: number }[]; slots: Slot[];
  lanes: { lane: string; rack: string; group: string | null; allowed: Allowed[] }[]; refill: { bin: string; sku: string; name: string }[];
};
type Fill = 0 | 50 | 100;
const FILLS: Fill[] = [0, 50, 100];
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) : 0);
const HALF = "linear-gradient(0deg, var(--f100) 50%, var(--fhalf) 50%)";
const DOTS: [string, string][] = [["var(--f100)", "Đầy 100%"], [HALF, "Đầy 50%"], ["var(--f0)", "Trống 0%"], ["var(--fnew)", "Chưa cập nhật"], ["var(--g4)", "Sai mã quy định"], ["var(--fnone)", "Chưa chỉ định mã"], ["var(--locked)", "Đang khóa"]];

/** Mã hàng được phép của một hàng PL: người có quyền gán thêm hoặc bớt mã cùng nhóm hàng với mã chính. */
function Allow({ wh, lane, group, allowed, onDone }: { wh: string; lane: string; group: string | null; allowed: Allowed[]; onDone: () => void }) {
  const [q, setQ] = useState(""), [rows, setRows] = useState<{ code: string; name: string }[]>([]), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const extra = allowed.filter((a) => !a.main).map((a) => a.sku);
  async function save(skus: string[]) {
    setBusy(true); setBad("");
    try { await rpc("pl.allow", { wh, lane, skus }); setRows([]); setQ(""); onDone(); } catch (e) { setBad((e as Error).message); } finally { setBusy(false); }
  }
  async function find(e: React.FormEvent) {
    e.preventDefault(); setBad("");
    try { setRows((await rpc<{ rows: { code: string; name: string }[] }>("sku.search", { q })).rows); } catch (x) { setBad((x as Error).message); }
  }
  return (<details className="plallow"><summary><b>Mã được phép của hàng {lane}</b></summary>
    <p className="m">Nhóm hàng cố định: <b>{group ?? "Chưa phân nhóm"}</b>. Mã thêm phải cùng nhóm với mã chính.</p>
    <ul className="plist">{allowed.map((a) => <li key={a.sku}><span><b>{a.sku}</b> <span className="m">{a.name}</span>{a.main && <> · <i className="m">mã chính</i></>}</span>
      {!a.main && <button type="button" className="btn alt" disabled={busy} aria-label={`Bỏ mã ${a.sku}`} onClick={() => save(extra.filter((x) => x !== a.sku))}>Bỏ</button>}</li>)}</ul>
    <form className="row" onSubmit={find}><input aria-label="Tìm mã hàng để thêm" placeholder="Tìm mã hoặc tên hàng để thêm" value={q} onChange={(e) => setQ(e.target.value)} /><button type="submit" className="btn alt">Tìm</button></form>
    {bad && <p className="msg bad" role="alert">{bad}</p>}
    {rows.filter((r) => !allowed.some((a) => a.sku === r.code)).map((r) => <button type="button" key={r.code} className="item" disabled={busy} onClick={() => save([...extra, r.code])}><b>Thêm {r.code}</b><span className="m">{r.name}</span></button>)}
  </details>);
}

/** Vận hành khu PL: sơ đồ tô màu theo mức lấp đầy từng ô pallet; bấm một ô để chọn đúng một mã hàng được phép và mức 0 / 50 / 100%. Không có thao tác chuyển vị trí. */
export function PlOps({ fit = false }: { fit?: boolean }) {
  const { wh } = useWh(), cfg = WAREHOUSES[wh];
  const map = useRpc<Lane[]>("map", { wh }), board = useRpc<Board>("pl.board", { wh }), reload = board.reload, b = board.data;
  const [sel, setSel] = useState(""), [bin, setBin] = useState(""), [sku, setSku] = useState<string | null>(null), [fill, setFill] = useState<Fill | null>(null);
  const [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false), panel = useRef<HTMLElement>(null), root = useRef<HTMLDivElement>(null);
  const lanes = useMemo(() => (map.data ?? []).filter((l) => l.zone === "PL"), [map.data]);
  const slotOf = useMemo(() => new Map((b?.slots ?? []).map((s) => [s.bin, s])), [b]);
  const laneOf = useMemo(() => new Map((b?.lanes ?? []).map((l) => [l.lane, l])), [b]);
  // Màn hình web rộng: khung vừa đúng phần còn lại của cửa sổ (sơ đồ và cột bên phải tự cuộn bên trong), không phải kéo cả trang.
  useEffect(() => {
    const el = root.current;
    if (!fit || !el) return;
    const set = () => {
      if (window.innerWidth < 1100 || window.innerHeight < 560) { el.style.height = ""; return; }
      el.style.height = `${Math.max(520, window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 14)}px`;
    };
    set(); window.addEventListener("resize", set);
    return () => { window.removeEventListener("resize", set); el.style.height = ""; };
  }, [fit]);
  // Làm mới định kỳ để thấy ô người khác vừa cập nhật.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden && !busy) reload(); }, 30000); return () => clearInterval(t); }, [reload, busy]);
  const paint = useCallback<Paint>((l, bn) => {
    const at = `${l.code}-${two(bn.n)}`, s = slotOf.get(at), al = laneOf.get(l.code);
    if (l.locked) return { fill: "var(--locked)", tip: `${at} · đang khóa: ${l.locked}` };
    if (!b) return { fill: "var(--fnew)", tip: at };
    if (!al) return { fill: "var(--fnone)", tip: `${at} · hàng chưa chỉ định mã hàng` };
    if (!s) return { fill: "var(--fnew)", tip: `${at} · chưa cập nhật` };
    const tip = `${at} · ${s.sku ? s.sku + " · " : "không mã · "}${s.fill}%${s.wrong ? " · SAI MÃ QUY ĐỊNH" : ""}`;
    return { fill: s.wrong ? "var(--g4)" : s.fill === 100 ? "var(--f100)" : s.fill === 50 ? "url(#fill-half)" : "var(--f0)", tip };
  }, [b, slotOf, laneOf]);
  function pick(code: string, depth?: number) {
    const l = lanes.find((x) => x.code === code);
    if (!l || !depth) return; // chỉ chọn ô pallet khu PL
    const at = `${code}-${two(depth)}`, s = slotOf.get(at), al = laneOf.get(code);
    setSel(code); setBin(at); setMsg(""); setBad("");
    setFill(s ? (s.fill as Fill) : null); setSku(s ? s.sku : al?.allowed.length === 1 ? al.allowed[0].sku : null);
    if (window.matchMedia("(max-width:950px)").matches) panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const pickBin = (at: string) => pick(at.slice(0, -3), Number(at.slice(-2)));
  const lane = lanes.find((l) => l.code === sel), al = laneOf.get(sel), cur = slotOf.get(bin);
  function chooseFill(f: Fill) { setFill(f); if (f > 0 && !sku && al?.allowed.length === 1) setSku(al.allowed[0].sku); setMsg(""); }
  async function save() {
    if (fill === null) return;
    setBusy(true); setBad(""); setMsg("");
    try { await rpc("pl.set", { wh, bin, sku, fill }); setMsg(`Đã lưu ${bin}: ${fill}%${sku ? " · " + sku : ""}`); reload(); } catch (e) { setBad((e as Error).message); } finally { setBusy(false); }
  }
  const k = b?.kpi, canSet = !!b?.can.set && !!al && !lane?.locked;
  const problem = fill === null ? "Chọn mức lấp đầy" : fill > 0 && !sku ? "Chọn mã hàng" : "";
  return (<div className={"plops" + (fit ? " plfit" : "")} ref={root}>
    <div className="plhead"><h1>Vận hành khu PL · {cfg.name}</h1>
      {k && <p className="m">{fmt(k.lanes)} hàng · {fmt(k.positions)} ô pallet · {fmt(k.designated)} ô đã chỉ định mã hàng</p>}
      {k && <p className="m plsub">Mã đang bày: <b>{fmt(k.skus)}</b> · Ô chưa chỉ định mã: <b>{fmt(k.undesignated)}</b> · Ô đang khóa: <b>{fmt(k.locked)}</b> · Sai mã quy định: <b className={k.wrong ? "bad" : ""}>{fmt(k.wrong)}</b></p>}</div><Err e={board.error || map.error} />
    {!k ? !board.error && <p>Đang tải…</p> : <>
      <div className="g k plkpi">
        <div className="card cap"><div className="m">Tỷ lệ lấp đầy khu PL</div><div className="n">{k.rate}%</div>
          <div className="bar" role="img" aria-label={`${k.full} ô đầy, ${k.half} ô nửa, ${k.empty} ô trống, trên ${k.designated} ô`}><i style={{ width: `${pct(k.full, k.designated)}%`, background: "var(--f100)" }} /><i style={{ width: `${pct(k.half, k.designated)}%`, background: "var(--f50)" }} /></div>
          <div className="m">tính trên {fmt(k.designated)} ô đã chỉ định, không khóa</div></div>
        <div className="card cap"><div className="m">Ô đầy 100%</div><div className="n">{fmt(k.full)}</div><div className="m">{pct(k.full, k.designated)}% số ô</div></div>
        <div className="card cap"><div className="m">Ô đầy 50%</div><div className="n">{fmt(k.half)}</div><div className="m">{pct(k.half, k.designated)}% số ô</div></div>
        <div className="card cap"><div className="m">Ô trống 0%</div><div className="n">{fmt(k.empty)}</div><div className="m">gồm {fmt(k.untouched)} ô chưa cập nhật · <b>{fmt(k.refill)}</b> ô hết hàng chờ châm</div></div>
        <div className="card cap"><div className="m">Chưa cập nhật</div><div className="n">{fmt(k.untouched)}</div><div className="m">{pct(k.fresh, k.designated)}% ô được cập nhật trong 24 giờ</div></div>
      </div>
    </>}
    <div className="row plegend">{DOTS.map(([c, t]) => <span key={t} className="m"><i className="dot" style={{ background: c }} />{t}</span>)}</div>
    <div className="maprow plmain"><div className="plmap"><MapView wh={wh} lanes={lanes} selected={sel} cell={bin} paint={paint} fitBox={fit} areas scope="-pl" defaultArea="PL" onPick={pick} /><MapLegend wh={wh} /></div>
      <div className="plside"><aside className="card plpanel" ref={panel}>{!sel || !lane ? <>
        <p className="m">Bấm vào một ô pallet khu PL trên sơ đồ để chọn mã hàng và cập nhật mức lấp đầy.</p>
        {!!b?.refill.length && <><h3>Cần châm hàng ({fmt(b.kpi.refill)} ô)</h3>
          {b.refill.map((r) => <button type="button" key={r.bin} className="item" onClick={() => pickBin(r.bin)}><b>{r.bin}</b><span className="m">{r.sku} · {r.name}</span></button>)}</>}</> : <>
        <h2>{bin}</h2>
        <p className="m">Hàng {lane.code} · nhóm hàng: <b>{al?.group ?? "–"}</b></p>
        {lane.locked && <p className="msg bad">Hàng đang khóa: {lane.locked}</p>}
        {!al && !lane.locked && <p className="msg">Hàng này chưa được chỉ định mã hàng nên chưa cập nhật được. Gán mã chính cho hàng ở Sơ đồ kho.</p>}
        {cur?.wrong && <p className="msg bad" role="alert">Mã đang ghi ({cur.sku}) không còn trong danh sách được phép của hàng. Chọn lại mã đúng.</p>}
        {al && !lane.locked && <>
          <h3 id="plsku-h">Mã hàng (chỉ chọn 1)</h3>
          <div className="plsku" role="group" aria-labelledby="plsku-h">{al.allowed.map((a) => <button type="button" key={a.sku} className={"item" + (sku === a.sku ? " on" : "")} aria-pressed={sku === a.sku} disabled={!canSet || busy}
            onClick={() => { setSku(sku === a.sku && fill === 0 ? null : a.sku); setMsg(""); }}><b>{a.sku}{a.main ? " · mã chính" : ""}</b><span className="m">{a.name}</span></button>)}</div>
          <h3 id="plfill-h">Mức lấp đầy</h3>
          <div className="plfill" role="group" aria-labelledby="plfill-h">{FILLS.map((f) => <button type="button" key={f} className={"btn" + (fill === f ? "" : " alt")} aria-pressed={fill === f} disabled={!canSet || busy} onClick={() => chooseFill(f)}>{f}%</button>)}</div>
          {canSet ? <button type="button" className="btn wide" disabled={!!problem || busy} onClick={save}>{busy ? "Đang lưu…" : problem || "Lưu"}</button> : <p className="m">Tài khoản này chỉ được xem, không cập nhật.</p>}
          {cur ? <p className="m">Cập nhật {dt(cur.at)}{cur.by ? ` · ${cur.by}` : ""}</p> : <p className="m">Ô này chưa cập nhật lần nào.</p>}</>}
        {msg && <p className="msg" role="status">{msg}</p>}{bad && <p className="msg bad" role="alert">{bad}</p>}
        {b?.can.allow && al && <Allow key={lane.code} wh={wh} lane={lane.code} group={al.group} allowed={al.allowed} onDone={reload} />}</>}
      </aside>
    {!!b?.racks.length && <section className="card plrackcard" aria-label="Mức lấp đầy theo dãy"><h2>Mức lấp đầy theo dãy<small className="rkn2"> · số đỏ = ô cần châm</small></h2>
      <div className="plracks">{b.racks.map((r) => <div className="rackbar" key={r.rack}><b>{r.rack}</b>
        <div className="bar" role="img" aria-label={`Dãy ${r.rack} lấp đầy ${r.rate}%`}><i style={{ width: `${r.rate}%`, background: "var(--f100)" }} /></div>
        <span className="m" title={`${fmt(r.n)} ô${r.refill ? ` · ${fmt(r.refill)} ô cần châm` : ""}`}>{r.rate}%<span className="rkn"> · {fmt(r.n)} ô{r.refill ? ` · ${fmt(r.refill)} cần châm` : ""}</span>{!!r.refill && <em className="rkb" aria-label={`${fmt(r.refill)} ô cần châm`}>{fmt(r.refill)}</em>}</span></div>)}</div></section>}</div></div>
  </div>);
}
