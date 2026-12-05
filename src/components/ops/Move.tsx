"use client";
import { useState } from "react";
import { dmy, fmt, rpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { depthIn, DepthSelect, isInt, ItemText, LaneHead, loadLane, Suggest, suggestDepth, two, useInitial, useLockWh, useRequestId, useTag, Where, type Item, type LaneItems } from "./common";
type Result = { docNo: string; qty: number | null; to: string; fefo?: { lane: string; lot: string; exp: string } | null };
/** Chuyển vị trí / châm hàng: quét ô đi → chọn mã/lô → nhập số lượng → quét ô đến → xác nhận. */
export function Move({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [src, setSrc] = useState<LaneItems>(), [item, setItem] = useState<Item>(), [dst, setDst] = useState<LaneItems>(), [depth, setDepth] = useState(1);
  const [cases, setCases] = useState(""), [loose, setLoose] = useState(""), [all, setAll] = useState(false);
  const [err, setErr] = useState(""), [done, setDone] = useState<Result>(), [busy, setBusy] = useState(false);
  const changed = useMapChanged();
  useLockWh(!!src); useMapMarks(src?.code, dst?.code);
  function reset() { setSrc(undefined); setItem(undefined); setDst(undefined); setCases(""); setLoose(""); setAll(false); setErr(""); req.clear(); }
  async function openSrc(raw: string) {
    setErr(""); setDone(undefined);
    try {
      const t = tag(raw), l = await loadLane(t.wh, t.code);
      if (!l.can.move) throw new Error("Bạn không có quyền chuyển hàng");
      if (t.wh !== wh) setWh(t.wh);
      reset(); setSrc(l);
      // Quét đúng tem vị trí sâu có 1 dòng hàng thì chọn luôn.
      const at = l.items.filter((i) => i.bin === t.code);
      if (at.length === 1) setItem(at[0]);
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, openSrc);
  async function openDst(raw: string) {
    setErr("");
    try {
      const t = tag(raw);
      if (t.wh !== src!.wh) throw new Error("Chỉ chuyển trong cùng một kho");
      const l = await loadLane(t.wh, t.code);
      setDst(l); setDepth(depthIn(t.code, l.code) || suggestDepth(l, item!.sku, item!.lot));
    } catch (e) { setErr((e as Error).message); }
  }
  useMapPick((t) => (!src || !item ? openSrc(t) : openDst(t)));
  async function send() {
    if (!all && (![cases, loose].every(isInt) || !(+cases || +loose))) return setErr("Nhập số thùng hoặc số lẻ cần chuyển, hoặc chọn Chuyển hết");
    setBusy(true); setErr("");
    const body = { wh: src!.wh, fromBin: item!.bin, sku: item!.sku, lot: item!.lot, toLane: dst!.code, toDepth: depth, cases: all ? 0 : +cases || 0, loose: all ? 0 : +loose || 0, all };
    try { const r = await rpc<Result>("stock.move", { ...body, requestId: req.of(body) }); reset(); setDone(r); changed(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  if (!src) return (<>
    {done && <div className="msg" role="status"><b>Đã chuyển · {done.docNo}</b><br />Đến {done.to}{done.qty !== null ? ` · số lượng ${fmt(done.qty)}` : ""}
      {done.fefo && <><br />Lưu ý FEFO: ô {done.fefo.lane} còn lô {done.fefo.lot} hạn sớm hơn ({dmy(done.fefo.exp)}).</>}</div>}
    <LaneScan key="src" wh={wh} label="Quét ô đi (nơi lấy hàng)" onScan={openSrc} /><Err e={err} /></>);
  return (<>
    <LaneHead l={src} title="Ô đi" />
    {src.pending ? <p className="msg bad">Ô đang có phiếu đếm chờ duyệt, chưa chuyển được.</p> : !item ? <>
      {src.items.length ? <p className="m">Chọn hàng cần chuyển:</p> : <p className="msg">Ô này chưa có hàng trên hệ thống. Nếu thực tế có hàng, hãy đếm ô để thủ kho duyệt.</p>}
      {src.items.map((i) => <button key={i.bin + i.sku + i.lot} className="item" onClick={() => { setItem(i); setErr(""); }}><ItemText i={i} /></button>)}
    </> : <>
      <div className="card"><ItemText i={item} /><button className="btn alt wide" style={{ marginTop: 8 }} onClick={() => { setItem(undefined); setDst(undefined); }}>Chọn hàng khác</button></div>
      <div className="card"><label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Chuyển hết số tại vị trí sâu {two(item.depth)}</label>
        {!all && <div className="two"><div><label className="lb" htmlFor="mcases">Số thùng</label><input id="mcases" inputMode="numeric" value={cases} onChange={(e) => setCases(e.target.value)} /></div><div><label className="lb" htmlFor="mloose">Số lẻ</label><input id="mloose" inputMode="numeric" value={loose} onChange={(e) => setLoose(e.target.value)} /></div></div>}</div>
      {!dst ? <><LaneScan key="dst" wh={src.wh} label="Quét ô đến" onScan={openDst} /><Suggest wh={src.wh} sku={item.sku} lot={item.lot} pick={openDst} /></> : <>
        <LaneHead l={dst} title="Ô đến" />
        <Where wh={dst.wh} lane={dst.code} />
        <div className="card"><DepthSelect lane={dst} value={depth} set={setDepth} /></div>
        {dst.pending && <p className="msg bad">Ô đến đang có phiếu đếm chờ duyệt.</p>}
        <button className="btn wide" disabled={busy} onClick={send}>{busy ? "Đang chuyển…" : `Xác nhận chuyển ${src.code} → ${dst.code}`}</button>
        <button className="btn alt wide" onClick={() => { setDst(undefined); setErr(""); }}>Đổi ô đến</button></>}
    </>}
    <Err e={err} />
    <button className="btn alt wide" onClick={reset}>Hủy, quét ô đi khác</button>
  </>);
}
