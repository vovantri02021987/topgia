"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { rpc } from "@/components/api";
import { Scanner } from "@/components/Scanner";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { useHost, useMapChanged, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { SkuName } from "./SkuName";
import { ItemText, LaneHead, loadLane, two, useInitial, useLockWh, useTag, Where, type LaneItems } from "./common";
export const opHref = (office: boolean, op: string, tag: string, edit = false) => (office ? `/office/ops?do=${op}&` : `/mobile/${op}?`) + `lane=${encodeURIComponent(tag)}${edit ? "&edit=1" : ""}`;
/** Thông tin một ô: xem hàng, gán mã cố định, khóa ô hỏng, đánh dấu sát cột, đổi số vị trí sâu. */
export function LaneInfo({ initial }: { initial?: string }) {
  const { wh, setWh } = useWh(), tag = useTag(), office = usePathname().startsWith("/office");
  const [l, setL] = useState<LaneItems>(), [note, setNote] = useState(""), [depth, setDepth] = useState(""), [assign, setAssign] = useState(false);
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), [rev, setRev] = useState(0);
  const host = useHost(), changed = useMapChanged();
  useLockWh(!!l); useMapMarks(l?.code);
  async function open(raw: string) {
    setErr(""); setMsg("");
    try { const t = tag(raw), x = await loadLane(t.wh, t.code); if (t.wh !== wh) setWh(t.wh); setL(x); setNote(""); setDepth(String(x.depth)); setAssign(false); }
    catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, open);
  useMapPick(open);
  async function act(action: string, body: object, ok: string) {
    setBusy(true); setErr(""); setMsg("");
    try { await rpc(action, body); const x = await loadLane(l!.wh, l!.code); setL(x); setDepth(String(x.depth)); setNote(""); setAssign(false); setRev(rev + 1); setMsg(ok); changed(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  if (!l) return (<><LaneScan wh={wh} label="Quét tem ô cần xem" onScan={open} /><Err e={err} /></>);
  const at = { wh: l.wh, lane: l.code }, t = `${l.wh}:${l.code}`;
  return (<>
    <LaneHead l={l} />
    <Where key={rev} wh={l.wh} lane={l.code} open={false} />
    {msg && <p className="msg" role="status">{msg}</p>}<Err e={err} />
    {l.pending && <p className="msg bad">Ô đang có phiếu đếm chờ duyệt.</p>}
    {!host && <div className="actions">{l.can.move && <Link className="btn" href={opHref(office, "move", t)}>Chuyển hàng đi</Link>}{l.can.receive && l.zone !== "QT" && !l.locked && <Link className="btn" href={opHref(office, "receive", t)}>Cất hàng vào</Link>}
      {l.can.count && <Link className="btn alt" href={opHref(office, "count", t)}>Đếm lại ô</Link>}{l.can.count && l.can.qty && <Link className="btn alt" href={opHref(office, "count", t, true)}>Sửa tồn ô</Link>}</div>}
    <div className="card"><h2>Hàng trong ô</h2>{l.items.length ? l.items.map((i) => <div className="line" key={i.bin + i.sku + i.lot}><ItemText i={i} /></div>) : <p className="m">Chưa có hàng trên hệ thống.</p>}</div>
    {l.zone === "PL" && l.can.assign && <div className="card"><h2>Mã hàng cố định</h2><p>{l.sku ? <><b>{l.sku}</b> – {l.skuName}</> : "Chưa gán"}</p>
      {!assign ? <button className="btn alt wide" onClick={() => setAssign(true)}>{l.sku ? "Đổi mã" : "Gán mã"}</button> : <>
        <SkuName onPick={(s) => confirm(`Gán ${s.code} – ${s.name} cho ô ${l.code}?`) && act("slot.assign", { wh: l.wh, rows: [{ lane: l.code, sku: s.code }] }, `Đã gán ${s.code} cho ô ${l.code}`)} />
        <Scanner label="Hoặc quét / nhập mã hàng cố định" onScan={(sku) => act("slot.assign", { wh: l.wh, rows: [{ lane: l.code, sku }] }, `Đã gán ${sku} cho ô ${l.code}`)} />
        <button className="btn alt wide" onClick={() => setAssign(false)}>Thôi</button></>}
      {l.sku && <button className="btn alt wide" disabled={busy} onClick={() => confirm(`Bỏ gán ${l.sku} khỏi ô ${l.code}?`) && act("slot.assign", { wh: l.wh, rows: [{ lane: l.code, sku: null }] }, "Đã bỏ gán mã")}>Bỏ gán</button>}</div>}
    {l.can.lock && <div className="card"><h2>Khóa ô hỏng</h2>{l.locked
      ? <button className="btn wide" disabled={busy} onClick={() => act("lane.lock", { ...at, locked: false }, "Đã mở khóa ô")}>Mở khóa ô</button>
      : <><label className="lb" htmlFor="lockwhy">Lý do khóa</label><input id="lockwhy" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: hỏng nền, đổ pallet" />
        <button className="btn red wide" style={{ marginTop: 8 }} disabled={busy} onClick={() => act("lane.lock", { ...at, locked: true, note }, "Đã khóa ô, ô không nhận thêm hàng")}>Khóa ô</button></>}</div>}
    {l.can.edit && <div className="card"><h2>Sát cột</h2><p className="m">Bấm vào vị trí sâu để đánh dấu hoặc bỏ đánh dấu.</p>
      <div className="chips">{Array.from({ length: l.depth }, (_, i) => i + 1).map((d) => { const on = l.pillars.includes(d);
        return <button key={d} className={"chip" + (on ? " on" : "")} aria-pressed={on} aria-label={`Sát cột vị trí ${two(d)}`} disabled={busy} onClick={() => act("bin.pillar", { ...at, depth: d, pillar: !on }, `Đã ${on ? "bỏ" : "đánh"} dấu sát cột vị trí ${two(d)}`)}>{two(d)}</button>; })}</div>
      <label className="lb" htmlFor="ldepth">Số vị trí sâu</label><div className="row nw"><input id="ldepth" inputMode="numeric" value={depth} onChange={(e) => setDepth(e.target.value)} />
        <button className="btn" disabled={busy} onClick={() => { if (!/^\d+$/.test(depth) || +depth < 1 || +depth > 30) return setErr("Số vị trí sâu phải từ 1 đến 30");
          if (confirm(`Đổi ô ${l.code} từ ${l.depth} thành ${+depth} vị trí sâu? Nhớ in lại tem ô.`)) act("lane.depth", { ...at, depth: +depth }, "Đã đổi số vị trí sâu, nhớ in lại tem ô"); }}>Lưu</button></div></div>}
    <button className="btn alt wide" onClick={() => { setL(undefined); setErr(""); setMsg(""); }}>Quét ô khác</button>
  </>);
}
