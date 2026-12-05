"use client";
import { useState } from "react";
import { fmt, rpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import type { Wh } from "@/lib/const";
import { useHost, useMapChanged, useMapDirty, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { SkuName, useSkuName } from "./SkuName";
import { Tasks } from "./Tasks";
import { depthIn, LaneHead, loadLane, QtyFields, qtyError, totalQty, two, UNIT, useInitial, useLockWh, useRequestId, useTag, Where } from "./common";
type Info = { wh: Wh; code: string; zone: string; depth: number; sku: string | null; skuName: string | null; locked: string | null; pending: boolean; rev: number; canEdit: boolean };
type Line = { depth: number; name?: string; perPallet?: number | null; sku: string; lot: string; mfg: string; exp: string | null; pallets: string; loose: string };
const empty = (sku: string): Line => ({ depth: 1, sku, lot: "", mfg: "", exp: null, pallets: "", loose: "" });
/** Đếm mù một ô, hoặc (người được xem tồn) nạp tồn hiện tại rồi sửa. Cả hai đều chờ người khác duyệt mới đổi tồn. */
export function Count({ initial, edit }: { initial?: string; edit?: boolean }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [info, setInfo] = useState<Info>(), [lines, setLines] = useState<Line[]>([]), [f, setF] = useState<Line>(empty("")), [kind, setKind] = useState<"COUNT" | "EDIT">("COUNT");
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  const host = useHost(), changed = useMapChanged(), product = useSkuName(f.sku);
  useLockWh(!!info); useMapMarks(info?.code); useMapDirty(lines.length > 0);
  async function current(i: Info) {
    const l = await loadLane(i.wh, i.code);
    setLines(l.items.map((x) => ({ depth: x.depth, name: x.name, sku: x.sku, lot: x.lot, mfg: x.mfg ?? "", exp: x.exp, perPallet: x.perPallet, pallets: x.perPallet ? String(Math.floor(x.qty! / x.perPallet)) : "", loose: String(x.perPallet ? x.qty! % x.perPallet : x.qty) })));
    setKind("EDIT");
  }
  async function open(raw: string, load = false) {
    setErr(""); setDone("");
    try {
      const t = tag(raw), i = { ...(await rpc<Omit<Info, "wh">>("lane.info", { wh: t.wh, lane: t.code })), wh: t.wh };
      if (t.wh !== wh) setWh(t.wh);
      setInfo(i); setLines([]); setKind("COUNT"); setF({ ...empty(i.sku ?? ""), depth: depthIn(t.code, i.code) || 1 }); req.clear();
      if (load && i.canEdit && !i.pending) await current(i);
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, (r) => open(r, edit));
  // Bấm sơ đồ: cùng ô thì chọn vị trí ô đang đếm, khác ô thì mở ô mới.
  useMapPick((raw) => {
    const code = raw.slice(raw.indexOf(":") + 1);
    if (info && (code === info.code || code.startsWith(info.code + "-"))) { const d = depthIn(code, info.code); if (d) setF((v) => ({ ...v, depth: d })); return; }
    if (lines.length && !confirm("Bỏ các dòng chưa gửi?")) return;
    open(raw, edit);
  });
  function add() {
    setErr("");
    const sku = f.sku.trim().toUpperCase(), lot = f.lot.trim().toUpperCase();
    if (!sku || !lot) return setErr("Nhập đủ mã hàng (hoặc chọn tên hàng) và số lô");
    const bad = qtyError(f.pallets, f.loose, product.perPallet);
    if (bad) return setErr(bad);
    if (+f.pallets && product.perPallet === undefined) return setErr(product.missing ? "Chưa có mã hàng này trong danh mục" : "Đang tra quy cách pallet, bấm lại sau giây lát");
    if (info!.zone === "PL" && lines.some((l) => l.sku !== sku)) return setErr("Mỗi ô PL chỉ chứa tối đa 1 mã hàng");
    if (lines.some((l) => l.depth === f.depth && l.sku === sku && l.lot === lot)) return setErr("Đã có dòng này, bấm Sửa ở dòng đó nếu cần đổi");
    setLines([...lines, { ...f, sku, lot, name: product.name, perPallet: product.perPallet }]);
    setF({ ...f, depth: Math.min(info!.depth, f.depth + 1), pallets: "", loose: "" });
  }
  async function send() {
    if (f.pallets || f.loose) return setErr("Còn số lượng chưa bấm Thêm dòng");
    if (!lines.length && !confirm(`Xác nhận ô ${info!.code} KHÔNG có hàng?`)) return;
    setBusy(true); setErr("");
    const body = { wh: info!.wh, lane: info!.code, rev: info!.rev, kind, lines: lines.map((l) => ({ depth: l.depth, sku: l.sku, lot: l.lot, mfg: l.mfg || null, exp: l.exp, pallets: +l.pallets || 0, loose: +l.loose || 0 })) };
    try { const r = await rpc("count.submit", { ...body, requestId: req.of(body) }); setDone(`Đã gửi ${r.docNo} cho ô ${info!.code}. Chờ thủ kho duyệt.`); setInfo(undefined); setLines([]); changed(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  // Đổi mã / lô / NSX thì bỏ hạn dùng đã nạp kèm dòng cũ.
  const set = (k: "sku" | "lot" | "mfg") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value, exp: null });
  if (!info) return (<>{done && <p className="msg" role="status">{done}</p>}<LaneScan wh={wh} label="Quét tem ô cần đếm" onScan={open} /><Err e={err} />{!host && <Tasks wh={wh} onPick={open} />}</>);
  return (<>
    <LaneHead l={info} />
    <Where wh={info.wh} lane={info.code} open={kind === "COUNT"} />
    {info.pending ? <p className="msg bad">Ô này đang có phiếu chờ duyệt, chưa đếm lại được.</p> : <>
      {info.canEdit && kind === "COUNT" && !lines.length && <button className="btn alt wide" onClick={() => current(info).catch((e) => setErr(e.message))}>Nạp tồn hiện tại để sửa</button>}
      {kind === "EDIT" && <p className="msg">Đang sửa tồn của ô: sửa hoặc xóa dòng sai, thêm dòng thiếu rồi gửi. Tồn chỉ đổi sau khi người khác duyệt.</p>}
      <div className="card">
        <label className="lb" htmlFor="depth">Vị trí ô</label><select id="depth" value={f.depth} onChange={(e) => setF({ ...f, depth: +e.target.value })}>{Array.from({ length: info.depth }, (_, i) => <option key={i} value={i + 1}>{two(i + 1)}</option>)}</select>
        <SkuName value={info.zone === "PL" && info.sku ? info.skuName ?? "" : product.name} readOnly={info.zone === "PL" && !!info.sku} onPick={(s) => { product.remember(s); setF((v) => ({ ...v, sku: s.code, exp: null })); }} onType={() => setF((v) => ({ ...v, sku: "", exp: null }))} />
        <label className="lb" htmlFor="sku">Mã hàng</label><input id="sku" value={f.sku} onChange={set("sku")} readOnly={info.zone === "PL" && !!info.sku} autoCapitalize="characters" placeholder="Tự điền khi chọn tên hàng" />
        {product.missing && <p className="m">Chưa có mã hàng này trong danh mục.</p>}
        <label className="lb" htmlFor="lot">Số lô</label><input id="lot" value={f.lot} onChange={set("lot")} autoCapitalize="characters" />
        <label className="lb" htmlFor="mfg">NSX (nếu có)</label><input id="mfg" type="date" value={f.mfg} onChange={set("mfg")} />
        <QtyFields pallets={f.pallets} loose={f.loose} per={f.sku ? product.perPallet : undefined} onPallets={(v) => setF({ ...f, pallets: v })} onLoose={(v) => setF({ ...f, loose: v })} />
        <button className="btn alt wide" style={{ marginTop: 10 }} onClick={add}>+ Thêm dòng</button></div>
      <Err e={err} />
      {lines.map((l, i) => <div className="card row nw" key={i} style={{ justifyContent: "space-between" }}><span><b>Ô {two(l.depth)}</b> · {l.sku}<br />{l.name && <>{l.name}<br /></>}<span className="m">Lô {l.lot} · {fmt(+l.pallets || 0)} pallet nguyên + {fmt(+l.loose || 0)} lẻ = <b>{fmt(totalQty(l.pallets, l.loose, l.perPallet) ?? 0)} {UNIT}</b></span></span>
        <span className="row nw" style={{ margin: 0 }}><button className="btn alt" onClick={() => { setF(l); setLines(lines.filter((_, j) => j !== i)); }}>Sửa</button><button className="btn red" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Xóa</button></span></div>)}
      <button className="btn wide" disabled={busy} onClick={send}>{busy ? "Đang gửi…" : lines.length ? `Gửi phiếu (${lines.length} dòng)` : "Báo ô trống"}</button></>}
    {info.pending && <Err e={err} />}
    <button className="btn alt wide" onClick={() => { if (!lines.length || confirm("Bỏ các dòng chưa gửi?")) { setInfo(undefined); setErr(""); } }}>Quét ô khác</button>
  </>);
}
