"use client";
import { useState } from "react";
import { dmy, fmt, rpc } from "@/components/api";
import { useWh } from "@/components/Wh";
import { Done, Problem, ProductCard, Steps, Summary } from "./flow";
import { useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { lotText, depthIn, DepthSelect, ItemText, laneBlock, LaneHead, loadLane, QtyFields, qtyError, qtyText, Suggest, suggestDepth, totalQty, two, UNIT, useInitial, useLockWh, useRequestId, useTag, Where, type Item, type LaneItems } from "./common";
type Result = { docNo: string; qty: number | null; to: string; fefo?: { lane: string; lot: string; exp: string } | null };
const STEPS = ["Lấy hàng hóa ở hàng nào", "Lấy bao nhiêu", "Bỏ vào hàng nào", "Kiểm tra và xác nhận"];
/** Chuyển vị trí / châm hàng: quét hàng lấy → hàng và số lượng → quét hàng đến → đọc lại, xác nhận. */
export function Move({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [src, setSrc] = useState<LaneItems>(), [item, setItem] = useState<Item>(), [dst, setDst] = useState<LaneItems>(), [depth, setDepth] = useState(1);
  const [pallets, setPallets] = useState(""), [loose, setLoose] = useState(""), [all, setAll] = useState(false), [counted, setCounted] = useState(false);
  const [err, setErr] = useState(""), [done, setDone] = useState<Result>(), [busy, setBusy] = useState(false);
  const changed = useMapChanged();
  useLockWh(!!src); useMapMarks(src?.code, dst?.code);
  function reset() { setSrc(undefined); setItem(undefined); setDst(undefined); setPallets(""); setLoose(""); setAll(false); setCounted(false); setErr(""); req.clear(); }
  function choose(i?: Item) { setItem(i); setDst(undefined); setPallets(""); setLoose(""); setAll(false); setCounted(false); setErr(""); }
  async function openSrc(raw: string) {
    setErr(""); setDone(undefined);
    try {
      const t = tag(raw), l = await loadLane(t.wh, t.code);
      if (!l.can.move) throw new Error("Bạn không có quyền chuyển hàng");
      if (t.wh !== wh) setWh(t.wh);
      reset(); setSrc(l);
      // Chỉ có một dòng hàng (ở vị trí vừa quét, hoặc cả hàng) thì chọn luôn.
      const at = l.items.filter((i) => i.bin === t.code), only = at.length ? at : l.items;
      if (only.length === 1) setItem(only[0]);
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, openSrc);
  async function openDst(raw: string) {
    setErr("");
    try {
      const t = tag(raw);
      if (t.wh !== src!.wh) throw new Error("Chỉ chuyển trong cùng một kho");
      const l = await loadLane(t.wh, t.code), bad = laneBlock(l, item!.sku, src!.code);
      if (bad) throw new Error(bad);
      setDst(l); setDepth(depthIn(t.code, l.code) || suggestDepth(l, item!.sku, item!.lot));
    } catch (e) { setErr((e as Error).message); }
  }
  useMapPick((t) => (!src || !item ? openSrc(t) : openDst(t)));
  function next(everything: boolean) {
    const bad = everything ? "" : qtyError(pallets, loose, item!.perPallet);
    if (bad) return setErr(+pallets || +loose ? bad : bad + ", hoặc bấm Lấy hết");
    setAll(everything); setCounted(true); setErr("");
  }
  async function send() {
    setBusy(true); setErr("");
    const body = { wh: src!.wh, fromBin: item!.bin, sku: item!.sku, lot: item!.lot, toLane: dst!.code, toDepth: depth, pallets: all ? 0 : +pallets || 0, loose: all ? 0 : +loose || 0, all };
    try { const r = await rpc<Result>("stock.move", { ...body, requestId: req.of(body) }); reset(); setDone(r); changed(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  if (!src) return (<>
    {done && <Done>Đã chuyển · {done.docNo}<br />Đến {done.to}{done.qty !== null ? ` · số lượng ${fmt(done.qty)} ${UNIT}` : ""}
      {done.fefo && <><br />Lưu ý FEFO: hàng {done.fefo.lane} còn {done.fefo.lot ? `lô ${done.fefo.lot}` : "hàng không ghi lô"} hạn sớm hơn ({dmy(done.fefo.exp)}).</>}</Done>}
    <Steps names={STEPS} at={1} /><LaneScan key="src" wh={wh} label="Quét tem đầu hàng lấy hàng" onScan={openSrc} /><Problem e={err} /></>);
  const step = !item || !counted ? 2 : !dst ? 3 : 4;
  const amount = !item ? "" : all ? (item.qty === null ? `Lấy HẾT hàng ở vị trí pallet ${two(item.depth)}` : `Lấy HẾT: ${qtyText(item)}`)
    : `${fmt(totalQty(pallets, loose, item.perPallet) ?? 0)} ${UNIT} (${fmt(+pallets || 0)} pallet nguyên + ${fmt(+loose || 0)} lẻ)`;
  const stay = !!dst && !!item && dst.code === src.code && depth === item.depth;
  return (<>
    <Steps names={STEPS} at={step} />
    {step < 4 && <LaneHead l={src} title="Hàng lấy hàng hóa" />}
    {src.pending ? <p className="msg bad">Hàng đang có phiếu đếm chờ duyệt, chưa chuyển được.</p> : !item ? <>
      {src.items.length ? <p className="ask">Chạm vào hàng cần lấy:</p> : <p className="msg">Hàng này chưa có hàng hóa trên hệ thống. Nếu thực tế có hàng, hãy vào "Đếm hàng" để thủ kho duyệt.</p>}
      {src.items.map((i) => <button key={i.bin + i.sku + i.lot} className="item" onClick={() => choose(i)}><ItemText i={i} /></button>)}
      <Problem e={err} />
    </> : step === 2 ? <>
      <ProductCard code={item.sku} name={item.name} note={`${lotText(item.lot)} · vị trí pallet ${two(item.depth)}${item.qty !== null ? ` · đang có ${qtyText(item)}` : ""}`} change={src.items.length > 1 ? () => choose() : undefined} />
      <div className="card"><QtyFields id="m" pallets={pallets} loose={loose} per={item.perPallet} onPallets={(v) => { setPallets(v); setErr(""); }} onLoose={(v) => { setLoose(v); setErr(""); }} /></div>
      {dst && <p className="msg">Đã chọn hàng đến: {dst.code}</p>}
      <Problem e={err} />
      <button className="btn wide big" onClick={() => next(false)}>Tiếp: chọn hàng đến →</button>
      <button className="btn alt wide" onClick={() => next(true)}>Lấy hết hàng ở vị trí pallet {two(item.depth)}</button>
    </> : step === 3 ? <>
      <ProductCard code={item.sku} name={item.name} note={amount} />
      <LaneScan key="dst" wh={src.wh} label="Quét tem đầu hàng bỏ hàng vào" onScan={openDst} /><Suggest wh={src.wh} sku={item.sku} lot={item.lot} skip={src.code} pick={openDst} />
      <Problem e={err} />
      <button className="btn alt wide" onClick={() => { setCounted(false); setErr(""); }}>← Sửa số lượng</button>
    </> : <>
      <Summary rows={[["Hàng", <><b>{item.name}</b><br /><span className="m">Mã {item.sku} · {lotText(item.lot)}</span></>], ["Số lượng", <b>{amount}</b>],
        ["Lấy ở", <><b className="code">{src.code}</b><br /><span className="m">vị trí pallet {two(item.depth)}</span></>], ["Bỏ vào", <b className="code">{dst!.code}</b>]]} />
      <div className="card"><DepthSelect lane={dst!} value={depth} set={setDepth} /></div>
      <Where wh={dst!.wh} lane={dst!.code} open={false} />
      {stay && <p className="msg bad">Đang bỏ lại đúng chỗ cũ. Chọn vị trí pallet khác.</p>}
      <Problem e={err} />
      <button className="btn wide big" disabled={busy || stay} onClick={send}>{busy ? "Đang chuyển…" : "Đúng rồi, xác nhận chuyển"}</button>
      <div className="two"><button className="btn alt" onClick={() => { setCounted(false); setErr(""); }}>Sửa số lượng</button><button className="btn alt" onClick={() => { setDst(undefined); setErr(""); }}>Đổi hàng đến</button></div>
    </>}
    <button className="link" onClick={reset}>Hủy, làm lại từ đầu</button>
  </>);
}
