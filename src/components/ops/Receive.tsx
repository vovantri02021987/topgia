"use client";
import { useRef, useState } from "react";
import { fmt, rpc } from "@/components/api";
import { Scanner } from "@/components/Scanner";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { SkuName } from "./SkuName";
import { depthIn, DepthSelect, isInt, LaneHead, loadLane, Suggest, suggestDepth, useInitial, useLockWh, useRequestId, useTag, Where, type LaneItems } from "./common";
type Sku = { code: string; name: string; upc: number; uom: string; shelfLife: number | null };
const BLANK = { lot: "", mfg: "", exp: "", cases: "", loose: "" };
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
/** Cất hàng mới nhập (nhà máy / OEM): mã hàng → lô, HSD, số lượng → quét ô cất → xác nhận. */
export function Receive({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [sku, setSku] = useState<Sku>(), [f, setF] = useState(BLANK), [source, setSource] = useState("FACTORY"), [ref, setRef] = useState("");
  const [dst, setDst] = useState<LaneItems>(), [depth, setDepth] = useState(1);
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  const changed = useMapChanged(), chosen = useRef(false);
  useLockWh(!!dst); useMapMarks(undefined, dst?.code);
  async function openSku(code: string) {
    setErr(""); setDone("");
    try { const k = await rpc<Sku>("sku.get", { code }); setSku(k); setF(BLANK); if (dst && !chosen.current) setDepth(suggestDepth(dst, k.code, "")); } catch (e) { setErr((e as Error).message); }
  }
  async function openDst(raw: string) {
    setErr("");
    try {
      const t = tag(raw), l = await loadLane(t.wh, t.code);
      if (!l.can.receive) throw new Error("Bạn không có quyền cất hàng mới nhập");
      if (t.wh !== wh) setWh(t.wh);
      const d = depthIn(t.code, l.code);
      chosen.current = !!d; setDst(l); setDepth(d || suggestDepth(l, sku?.code ?? "", f.lot.trim().toUpperCase()));
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, openDst);
  useMapPick(openDst);
  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...f, [k]: e.target.value };
    if (k === "mfg" && next.mfg && sku?.shelfLife && !f.exp) next.exp = addDays(next.mfg, sku.shelfLife);
    setF(next);
  };
  async function send() {
    const lot = f.lot.trim().toUpperCase();
    if (!lot || !f.exp) return setErr("Nhập số lô và hạn sử dụng");
    if (![f.cases, f.loose].every(isInt) || !(+f.cases || +f.loose)) return setErr("Nhập số thùng hoặc số lẻ (số nguyên, lớn hơn 0)");
    setBusy(true); setErr("");
    const body = { wh: dst!.wh, lane: dst!.code, depth, sku: sku!.code, lot, mfg: f.mfg || null, exp: f.exp, cases: +f.cases || 0, loose: +f.loose || 0, source, ref };
    try {
      const r = await rpc("stock.receive", { ...body, requestId: req.of(body) });
      setDone(`Đã cất ${fmt(r.qty)} ${sku!.uom} ${sku!.code} vào ${r.to} · ${r.docNo}`);
      // Giữ mã, lô, HSD để cất tiếp pallet sau; số lượng và ô phải nhập lại.
      setDst(undefined); setF({ ...f, cases: "", loose: "" }); req.clear(); changed();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (<>
    {done && <p className="msg" role="status">{done}</p>}
    {!sku ? <>{dst && <LaneHead l={dst} title="Ô cất" />}<SkuName onPick={(s) => openSku(s.code)} onType={() => setErr("")} /><Scanner key="sku" label="Hoặc quét / nhập mã hàng mới nhập" onScan={openSku} /></> : <>
      <div className="card"><div className="m">Tên hàng</div><div className="pname">{sku.name}</div><div className="m">Mã hàng</div><div className="n">{sku.code}</div><div className="m">{sku.upc > 1 ? `${fmt(sku.upc)} ${sku.uom}/thùng` : `chưa khai quy đổi thùng, nhập ở ô Số lẻ`}</div>
        <button className="btn alt wide" style={{ marginTop: 8 }} onClick={() => { setSku(undefined); setDone(""); setErr(""); }}>Đổi mã hàng</button></div>
      <div className="card">
        <label className="lb" htmlFor="source">Nguồn nhập</label><select id="source" value={source} onChange={(e) => setSource(e.target.value)}><option value="FACTORY">Nhà máy</option><option value="OEM">OEM / nhập khẩu</option></select>
        <label className="lb" htmlFor="ref">Số phiếu giao / container (nếu có)</label><input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} />
        <label className="lb" htmlFor="rlot">Số lô</label><input id="rlot" value={f.lot} onChange={set("lot")} autoCapitalize="characters" />
        <div className="two"><div><label className="lb" htmlFor="rmfg">NSX (nếu có)</label><input id="rmfg" type="date" value={f.mfg} onChange={set("mfg")} /></div><div><label className="lb" htmlFor="rexp">Hạn sử dụng</label><input id="rexp" type="date" value={f.exp} onChange={set("exp")} /></div></div>
        <div className="two"><div><label className="lb" htmlFor="rcases">Số thùng</label><input id="rcases" inputMode="numeric" value={f.cases} onChange={set("cases")} /></div><div><label className="lb" htmlFor="rloose">Số lẻ</label><input id="rloose" inputMode="numeric" value={f.loose} onChange={set("loose")} /></div></div></div>
      {!dst ? <><LaneScan key="dst" wh={wh} label="Quét ô cất" onScan={openDst} /><Suggest wh={wh} sku={sku.code} lot={f.lot.trim().toUpperCase()} pick={openDst} /></> : <>
        <LaneHead l={dst} title="Ô cất" />
        <Where wh={dst.wh} lane={dst.code} />
        <div className="card"><DepthSelect lane={dst} value={depth} set={setDepth} /></div>
        {dst.pending && <p className="msg bad">Ô đang có phiếu đếm chờ duyệt, chưa nhận hàng được.</p>}
        <button className="btn wide" disabled={busy} onClick={send}>{busy ? "Đang cất…" : `Xác nhận cất vào ${dst.code}`}</button>
        <button className="btn alt wide" onClick={() => { setDst(undefined); setErr(""); }}>Đổi ô cất</button></>}
    </>}
    <Err e={err} />
  </>);
}
