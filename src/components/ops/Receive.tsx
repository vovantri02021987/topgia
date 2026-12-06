"use client";
import { useRef, useState } from "react";
import { dmy, fmt, rpc } from "@/components/api";
import { useWh } from "@/components/Wh";
import { Done, Problem, ProductCard, ProductPick, Steps, Summary } from "./flow";
import { useHost, useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { depthIn, DepthSelect, laneBlock, loadLane, lotText, QtyFields, qtyError, Suggest, suggestDepth, totalQty, UNIT, useInitial, useLockWh, useRequestId, useTag, Where, type LaneItems } from "./common";
type Sku = { code: string; name: string; perPallet: number | null; uom: string; shelfLife: number | null };
const BLANK = { lot: "", mfg: "", pallets: "", loose: "" };
const STEPS = ["Hàng gì", "Bao nhiêu", "Cất vào hàng nào", "Kiểm tra và xác nhận"];
const SOURCES = [["FACTORY", "Nhà máy"], ["OEM", "OEM / nhập khẩu"]] as const;
/** Cất hàng mới nhập (nhà máy / OEM): chọn hàng → số lượng (lô nếu có) → quét hàng cất → đọc lại, xác nhận. */
export function Receive({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [sku, setSku] = useState<Sku>(), [f, setF] = useState(BLANK), [source, setSource] = useState<string>("FACTORY"), [ref, setRef] = useState(""), [counted, setCounted] = useState(false);
  const [dst, setDst] = useState<LaneItems>(), [depth, setDepth] = useState(1);
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  const host = useHost(), changed = useMapChanged(), chosen = useRef(false);
  useLockWh(!!dst); useMapMarks(undefined, dst?.code);
  async function openSku(code: string) {
    setErr(""); setDone("");
    try { const k = await rpc<Sku>("sku.get", { code }); setSku(k); setF(BLANK); setCounted(false); if (dst && !chosen.current) setDepth(suggestDepth(dst, k.code, "")); } catch (e) { setErr((e as Error).message); }
  }
  async function openDst(raw: string) {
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
  function next() {
    const bad = qtyError(f.pallets, f.loose, sku!.perPallet);
    if (bad) return setErr(bad);
    setCounted(true); setErr(""); setDone("");
    if (dst && !chosen.current) setDepth(suggestDepth(dst, sku!.code, lot));
  }
  function other() { setSku(undefined); setCounted(false); setDone(""); setErr(""); }
  async function send() {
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
  const step = !sku ? 1 : !counted ? 2 : !dst ? 3 : 4;
  const blocked = dst && sku ? laneBlock(dst, sku.code) : "";
  const mfg = <><label className="lb" htmlFor="rmfg">Ngày sản xuất</label><input id="rmfg" type="date" value={f.mfg} onChange={(e) => set({ mfg: e.target.value })} /></>;
  return (<>
    {done && <Done>{done}<br /><span className="m">Còn pallet cùng hàng thì nhập tiếp bên dưới.</span></Done>}
    <Steps names={STEPS} at={step} />
    {dst && step < 4 && <p className="msg">Sẽ cất vào hàng: <b>{dst.code}</b></p>}
    {step === 1 && <><div className="card"><ProductPick auto={!host} onPick={(s) => openSku(s.code)} onError={setErr} /></div><Problem e={err} /></>}
    {step === 2 && <>
      <ProductCard code={sku!.code} name={sku!.name} note={sku!.perPallet ? `1 pallet = ${fmt(sku!.perPallet)} ${UNIT}` : "chưa có quy cách pallet"} change={other} />
      <div className="card">
        <span className="lb">Hàng đến từ</span><div className="two choice" role="group" aria-label="Hàng đến từ">{SOURCES.map(([v, t]) => <button type="button" key={v} className={"chip" + (source === v ? " on" : "")} aria-pressed={source === v} onClick={() => setSource(v)}>{t}</button>)}</div>
        <label className="lb" htmlFor="rlot">Số lô (không bắt buộc)</label><input id="rlot" placeholder="Không thấy số lô thì bỏ trống" value={f.lot} onChange={(e) => set({ lot: e.target.value })} autoCapitalize="characters" autoComplete="off" />
        {sku!.shelfLife && mfg}
        <QtyFields id="r" pallets={f.pallets} loose={f.loose} per={sku!.perPallet} onPallets={(v) => set({ pallets: v })} onLoose={(v) => set({ loose: v })} />
        <details className="more" open={!!ref || (!sku!.shelfLife && !!f.mfg)}><summary>Thêm số phiếu giao{sku!.shelfLife ? "" : ", ngày sản xuất"} (không bắt buộc)</summary>
          <label className="lb" htmlFor="ref">Số phiếu giao / container</label><input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} />{!sku!.shelfLife && mfg}</details></div>
      <Problem e={err} />
      <button className="btn wide big" onClick={next}>{dst ? "Tiếp: kiểm tra lại →" : "Tiếp: chọn hàng cất →"}</button></>}
    {step === 3 && <>
      <ProductCard code={sku!.code} name={sku!.name} note={`${lotText(lot)} · ${fmt(totalQty(f.pallets, f.loose, sku!.perPallet) ?? 0)} ${UNIT}`} />
      <LaneScan key="dst" wh={wh} label="Quét tem đầu hàng cất hàng" onScan={openDst} /><Suggest wh={wh} sku={sku!.code} lot={lot} pick={openDst} />
      <Problem e={err} />
      <button className="btn alt wide" onClick={() => { setCounted(false); setErr(""); }}>← Sửa số lượng</button></>}
    {step === 4 && <>
      <Summary rows={[["Hàng", <><b>{sku!.name}</b><br /><span className="m">Mã {sku!.code} · {lotText(lot)}{f.mfg ? ` · NSX ${dmy(f.mfg)}` : ""}</span></>],
        ["Số lượng", <><b>{fmt(totalQty(f.pallets, f.loose, sku!.perPallet) ?? 0)} {UNIT}</b><br /><span className="m">{fmt(+f.pallets || 0)} pallet nguyên + {fmt(+f.loose || 0)} lẻ</span></>],
        ["Từ", SOURCES.find((s) => s[0] === source)![1] + (ref ? ` · phiếu ${ref}` : "")], ["Cất vào", <b className="code">{dst!.code}</b>]]} />
      <div className="card"><DepthSelect lane={dst!} value={depth} set={setDepth} /></div>
      <Where wh={dst!.wh} lane={dst!.code} open={false} />
      {blocked && <p className="msg bad">{blocked}</p>}
      <Problem e={err} />
      <button className="btn wide big" disabled={busy || !!blocked} onClick={send}>{busy ? "Đang cất…" : "Đúng rồi, xác nhận cất"}</button>
      <div className="two"><button className="btn alt" onClick={() => { setCounted(false); setErr(""); }}>Sửa số lượng</button><button className="btn alt" onClick={() => { setDst(undefined); setErr(""); }}>Đổi hàng cất</button></div></>}
    {sku && <button className="link" onClick={() => { other(); setDst(undefined); setF(BLANK); setRef(""); }}>Hủy, làm lại từ đầu</button>}
  </>);
}
