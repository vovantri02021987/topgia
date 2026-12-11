"use client";
import { useRef, useState } from "react";
import { dmy, fmt, rpc } from "@/components/api";
import { useWh } from "@/components/Wh";
import { Done, Problem, ProductCard, ProductPick, QtyGrid, Steps, Summary } from "./flow";
import { useHost, useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { RackSkus } from "./RackSkus";
import { depthIn, DepthSelect, laneBlock, loadLane, lotText, QtyFields, two, qtyError, Suggest, suggestDepth, totalQty, UNIT, useInitial, useLockWh, useRequestId, useTag, Where, type LaneItems } from "./common";
type Sku = { code: string; name: string; perPallet: number | null; uom: string; shelfLife: number | null };
const BLANK = { lot: "", mfg: "", pallets: "", loose: "" };
const STEPS = ["Hàng gì", "Bao nhiêu", "Cất vào hàng nào", "Kiểm tra và xác nhận"];
const MAX_SPOTS = 60;
type Spot = { lane: string; depth: number; pallets?: string; loose?: string };
const key = (s: Spot) => `${s.lane}-${two(s.depth)}`;
/** Vị trí pallet trống kế tiếp của hàng (từ trong ra ngoài, giống gợi ý một vị trí), bỏ qua vị trí đã chọn. */
const freeDepths = (l: LaneItems, taken: Spot[]) => Array.from({ length: l.depth }, (_, i) => l.depth - i).filter((d) => !l.items.some((x) => x.depth === d) && !taken.some((t) => t.lane === l.code && t.depth === d));
const SOURCES = [["FACTORY", "Nhà máy"], ["OEM", "OEM / nhập khẩu"]] as const;
/** Cất hàng mới nhập (nhà máy / OEM): chọn hàng → số lượng (lô nếu có) → quét hàng cất → đọc lại, xác nhận. */
export function Receive({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [sku, setSku] = useState<Sku>(), [f, setF] = useState(BLANK), [source, setSource] = useState<string>("FACTORY"), [ref, setRef] = useState(""), [counted, setCounted] = useState(false);
  const [dst, setDst] = useState<LaneItems>(), [depth, setDepth] = useState(1);
  const [multi, setMulti] = useState(false), [spots, setSpotsState] = useState<Spot[]>([]), spotsRef = useRef<Spot[]>([]), [review, setReview] = useState(false), lanes = useRef(new Map<string, LaneItems>());
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  const host = useHost(), changed = useMapChanged(), chosen = useRef(false);
  /** Giữ bản mới nhất trong ref: hai lần bấm sơ đồ sát nhau (mỗi lần phải tải hàng) không được ghi đè lên nhau. */
  const setSpots = (v: Spot[]) => { spotsRef.current = v; setSpotsState(v); };
  useLockWh(!!dst || spots.length > 0); useMapMarks(undefined, multi ? undefined : dst?.code, multi ? spots.map(key) : undefined);
  async function openSku(code: string) {
    setErr(""); setDone("");
    try { const k = await rpc<Sku>("sku.get", { code }); setSku(k); setF(BLANK); setCounted(false); if (dst && !chosen.current) setDepth(suggestDepth(dst, k.code, "")); } catch (e) { setErr((e as Error).message); }
  }
  /** Chế độ nhiều vị trí: bấm/quét một vị trí thì chọn, bấm lại thì bỏ chọn; chỉ chọn hàng thì thêm vị trí trống kế tiếp. */
  async function toggleSpot(raw: string) {
    setErr(""); setDone("");
    try {
      const t = tag(raw), l = await loadLane(t.wh, t.code), spots = spotsRef.current;
      if (!l.can.receive) throw new Error("Bạn không có quyền cất hàng mới nhập");
      if (l.zone === "QT") throw new Error("Hàng mới nhập không cất vào khu hàng hoàn");
      const bad = laneBlock(l, sku?.code);
      if (bad) throw new Error(bad);
      if (t.wh !== wh) setWh(t.wh);
      const d = depthIn(t.code, l.code);
      lanes.current.set(l.code, l);
      if (d && spots.some((x) => x.lane === l.code && x.depth === d)) return setSpots(spots.filter((x) => !(x.lane === l.code && x.depth === d)));
      const add = d || freeDepths(l, spots)[0];
      if (!add) throw new Error(`Hàng ${l.code} không còn vị trí pallet trống`);
      if (spots.length >= MAX_SPOTS) throw new Error(`Mỗi lần cất tối đa ${MAX_SPOTS} vị trí pallet`);
      setSpots([...spots, { lane: l.code, depth: add }]); setReview(false);
    } catch (e) { setErr((e as Error).message); }
  }
  function fillLane(code: string) {
    const l = lanes.current.get(code); if (!l) return;
    const spots = spotsRef.current, free = freeDepths(l, spots).slice(0, MAX_SPOTS - spots.length);
    if (!free.length) return setErr(`Hàng ${code} không còn vị trí pallet trống`);
    setSpots([...spots, ...free.map((depth) => ({ lane: code, depth }))]); setReview(false);
  }
  async function openDst(raw: string) {
    if (multi) return toggleSpot(raw);
    setErr("");
    try {
      const t = tag(raw), l = await loadLane(t.wh, t.code);
      if (!l.can.receive) throw new Error("Bạn không có quyền cất hàng mới nhập");
      if (l.zone === "QT") throw new Error("Hàng mới nhập không cất vào khu hàng hoàn");
      const bad = laneBlock(l, sku?.code);
      if (bad) throw new Error(bad);
      if (t.wh !== wh) setWh(t.wh);
      const d = depthIn(t.code, l.code);
      chosen.current = !!d; setDst(l); setDepth(d || suggestDepth(l, sku?.code ?? "", f.lot.trim().toUpperCase()));
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, openDst);
  useMapPick(openDst);
  const set = (p: Partial<typeof BLANK>) => { setErr(""); setF({ ...f, ...p }); };
  const lot = f.lot.trim().toUpperCase();
  const qOf = (x: Spot) => ({ pallets: x.pallets ?? f.pallets, loose: x.loose ?? f.loose });
  const sorted = () => [...spots].sort((a, b) => a.lane.localeCompare(b.lane) || a.depth - b.depth);
  const spotErr = (x: Spot) => { const q = qOf(x); return qtyError(q.pallets, q.loose, sku!.perPallet); };
  const patchSpot = (id: string, p: { pallets?: string; loose?: string }) => { setErr(""); setSpots(spots.map((x) => (key(x) === id ? { ...x, ...p } : x))); };
  const sumQty = () => spots.reduce((n, x) => n + (totalQty(qOf(x).pallets, qOf(x).loose, sku!.perPallet) ?? 0), 0);
  function next() {
    const bad = qtyError(f.pallets, f.loose, sku!.perPallet);
    if (bad) return setErr(bad);
    setCounted(true); setErr(""); setDone("");
    if (dst && !chosen.current) setDepth(suggestDepth(dst, sku!.code, lot));
  }
  function other() { setSku(undefined); setCounted(false); setDone(""); setErr(""); }
  function setMode(on: boolean) { setMulti(on); setSpots([]); setReview(false); setDst(undefined); chosen.current = false; setErr(""); }
  async function sendMany() {
    setBusy(true); setErr("");
    const bad = spots.find((x) => spotErr(x));
    if (bad) { setBusy(false); return setErr(`Vị trí ${key(bad)}: ${spotErr(bad)}`); }
    const body = { wh, spots: sorted().map((x) => ({ lane: x.lane, depth: x.depth, pallets: +qOf(x).pallets || 0, loose: +qOf(x).loose || 0 })), sku: sku!.code, lot, mfg: f.mfg || null, pallets: +f.pallets || 0, loose: +f.loose || 0, source, ref };
    try {
      const r = await rpc("stock.receiveMany", { ...body, requestId: req.of(body) });
      setDone(`Đã cất ${r.qty === null ? "" : fmt(r.qty) + " " + UNIT + " "}${sku!.name} vào ${r.count} vị trí pallet`);
      setSpots([]); setReview(false); setCounted(false); setF({ ...f, pallets: "", loose: "" }); req.clear(); changed();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function send() {
    if (multi) return sendMany();
    setBusy(true); setErr("");
    const body = { wh: dst!.wh, lane: dst!.code, depth, sku: sku!.code, lot, mfg: f.mfg || null, pallets: +f.pallets || 0, loose: +f.loose || 0, source, ref };
    try {
      const r = await rpc("stock.receive", { ...body, requestId: req.of(body) });
      setDone(`Đã cất ${fmt(r.qty)} ${UNIT} ${sku!.name} vào ${r.to} · ${r.docNo}`);
      // Giữ hàng, lô, NSX để cất tiếp pallet sau; số lượng và hàng phải nhập lại.
      setDst(undefined); setCounted(false); setF({ ...f, pallets: "", loose: "" }); req.clear(); changed();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const dstRack = dst?.zone === "PL" ? dst.code.split("-").slice(0, 3).join("-") : undefined;
  const step = !sku ? 1 : !counted ? 2 : (multi ? !review : !dst) ? 3 : 4;
  const blocked = !multi && dst && sku ? laneBlock(dst, sku.code) : "";
  const mfg = <><label className="lb" htmlFor="rmfg">Ngày sản xuất</label><input id="rmfg" type="date" value={f.mfg} onChange={(e) => set({ mfg: e.target.value })} /></>;
  return (<>
    {done && <Done>{done}<br /><span className="m">Còn pallet cùng hàng thì nhập tiếp bên dưới.</span></Done>}
    <Steps names={STEPS} at={step} />
    {!multi && dst && step < 4 && <p className="msg">Sẽ cất vào hàng: <b>{dst.code}</b></p>}
    {sku && step < 4 && <label className="chk"><input type="checkbox" checked={multi} onChange={(e) => setMode(e.target.checked)} /> Cất nhiều vị trí pallet cùng lúc <span className="m">(số lượng nhập là mặc định cho mỗi vị trí, sửa riêng từng vị trí ở bước kiểm tra)</span></label>}
    {step === 1 && <><div className="card"><ProductPick auto={!host} onPick={(s) => openSku(s.code)} onError={setErr} /></div><RackSkus wh={wh} rack={dstRack} current={dst?.code} onPick={openDst} onSku={openSku} /><Problem e={err} /></>}
    {step === 2 && <>
      <ProductCard code={sku!.code} name={sku!.name} note={sku!.perPallet ? `1 pallet = ${fmt(sku!.perPallet)} ${UNIT}` : "chưa có quy cách pallet"} change={other} />
      <div className="card">
        <span className="lb">Hàng đến từ</span><div className="two choice" role="group" aria-label="Hàng đến từ">{SOURCES.map(([v, t]) => <button type="button" key={v} className={"chip" + (source === v ? " on" : "")} aria-pressed={source === v} onClick={() => setSource(v)}>{t}</button>)}</div>
        <label className="lb" htmlFor="rlot">Số lô (không bắt buộc)</label><input id="rlot" placeholder="Không thấy số lô thì bỏ trống" value={f.lot} onChange={(e) => set({ lot: e.target.value })} autoCapitalize="characters" autoComplete="off" />
        {sku!.shelfLife && mfg}
        {multi && <p className="m">Số lượng dưới đây là mặc định cho mỗi vị trí pallet (thường 1 pallet nguyên). Vị trí nào khác thì sửa riêng ở bước kiểm tra.</p>}
        <QtyFields id="r" pallets={f.pallets} loose={f.loose} per={sku!.perPallet} onPallets={(v) => set({ pallets: v })} onLoose={(v) => set({ loose: v })} />
        <details className="more" open={!!ref || (!sku!.shelfLife && !!f.mfg)}><summary>Thêm số phiếu giao{sku!.shelfLife ? "" : ", ngày sản xuất"} (không bắt buộc)</summary>
          <label className="lb" htmlFor="ref">Số phiếu giao / container</label><input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} />{!sku!.shelfLife && mfg}</details></div>
      {dstRack && <RackSkus wh={wh} rack={dstRack} sku={sku!.code} current={dst?.code} />}
      <Problem e={err} />
      <button className="btn wide big" onClick={next}>{multi ? (spots.length ? "Tiếp: kiểm tra lại →" : "Tiếp: chọn vị trí cất →") : dst ? "Tiếp: kiểm tra lại →" : "Tiếp: chọn hàng cất →"}</button></>}
    {step === 3 && <>
      <ProductCard code={sku!.code} name={sku!.name} note={`${lotText(lot)} · ${fmt(totalQty(f.pallets, f.loose, sku!.perPallet) ?? 0)} ${UNIT}`} />
      {multi && <div className="card" data-spots><p><b>Đã chọn {spots.length} vị trí pallet</b> <span className="m">· bấm vị trí trên sơ đồ để chọn hoặc bỏ chọn, tối đa {MAX_SPOTS}</span></p>
        {spots.length > 0 && <div className="chips">{spots.map((x) => <button type="button" key={key(x)} className="chip on" aria-label={`Bỏ ${key(x)}`} onClick={() => setSpots(spots.filter((y) => y !== x))}>{key(x)} ✕</button>)}</div>}
        {[...new Set(spots.map((x) => x.lane))].slice(-1).map((c) => <button type="button" key={c} className="btn alt" onClick={() => fillLane(c)}>Chọn hết vị trí trống của hàng {c}</button>)}
        {spots.length > 0 && <button type="button" className="link" onClick={() => setSpots([])}>Bỏ chọn tất cả</button>}
        <button className="btn wide big" disabled={!spots.length} onClick={() => { setReview(true); setErr(""); }}>Tiếp: kiểm tra lại ({spots.length} vị trí) →</button></div>}
      <LaneScan key="dst" wh={wh} label={multi ? "Quét tem hàng để thêm vị trí trống" : "Quét tem đầu hàng cất hàng"} onScan={openDst} /><Suggest wh={wh} sku={sku!.code} lot={lot} pick={openDst} /><RackSkus wh={wh} sku={sku!.code} current={dst?.code} onPick={openDst} />
      <Problem e={err} />
      <button className="btn alt wide" onClick={() => { setCounted(false); setErr(""); }}>← Sửa số lượng</button></>}
    {step === 4 && <>
      <Summary rows={[["Hàng", <><b>{sku!.name}</b><br /><span className="m">Mã {sku!.code} · {lotText(lot)}{f.mfg ? ` · NSX ${dmy(f.mfg)}` : ""}</span></>],
        ...(multi ? [["Tổng", <><b>{fmt(sumQty())} {UNIT}</b><br /><span className="m">{spots.length} vị trí pallet · mặc định mỗi vị trí {fmt(totalQty(f.pallets, f.loose, sku!.perPallet) ?? 0)} {UNIT}</span></>] as [string, React.ReactNode]]
          : [["Số lượng", <><b>{fmt(totalQty(f.pallets, f.loose, sku!.perPallet) ?? 0)} {UNIT}</b><br /><span className="m">{fmt(+f.pallets || 0)} pallet nguyên + {fmt(+f.loose || 0)} lẻ</span></>] as [string, React.ReactNode]]),
        ["Từ", SOURCES.find((s) => s[0] === source)![1] + (ref ? ` · phiếu ${ref}` : "")], ["Cất vào", multi ? <span className="code">{sorted().map(key).join(", ")}</span> : <b className="code">{dst!.code}</b>]]} />
      {multi && <div className="card"><p><b>Số lượng từng vị trí</b> <span className="m">· sửa ô nào khác mặc định</span></p>
        <QtyGrid rows={sorted().map((x) => ({ id: key(x), label: key(x), ...qOf(x) }))} per={sku!.perPallet} onChange={patchSpot} error={(r) => spotErr(spots.find((x) => key(x) === r.id)!)} />
        <button type="button" className="link" onClick={() => setSpots(spots.map(({ lane, depth }) => ({ lane, depth })))}>Đặt lại tất cả về số lượng mặc định</button></div>}
      {!multi && <><div className="card"><DepthSelect lane={dst!} value={depth} set={setDepth} /></div><Where wh={dst!.wh} lane={dst!.code} open={false} /></>}
      {!multi && dstRack && <RackSkus wh={wh} rack={dstRack} sku={sku!.code} current={dst!.code} />}
      {blocked && <p className="msg bad">{blocked}</p>}
      <Problem e={err} />
      <button className="btn wide big" disabled={busy || !!blocked} onClick={send}>{busy ? "Đang cất…" : "Đúng rồi, xác nhận cất"}</button>
      <div className="two"><button className="btn alt" onClick={() => { setCounted(false); setErr(""); }}>Sửa số lượng</button><button className="btn alt" onClick={() => { setDst(undefined); setReview(false); setErr(""); }}>{multi ? "Đổi vị trí cất" : "Đổi hàng cất"}</button></div></>}
    {sku && <button className="link" onClick={() => { other(); setDst(undefined); setSpots([]); setReview(false); setF(BLANK); setRef(""); }}>Hủy, làm lại từ đầu</button>}
  </>);
}
