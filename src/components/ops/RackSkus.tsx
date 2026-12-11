"use client";
import { useEffect, useState } from "react";
import { useRpc } from "@/components/api";
import type { Wh } from "@/lib/const";
type Row = { code: string; depth: number; sku: string | null; name: string | null; locked: string | null; used: number; has: { sku: string; name: string }[]; state: "ok" | "wrong" | "empty" | "unassigned" | "free" | "locked" };
const STATE: Record<Row["state"], string> = { ok: "Đúng hàng", wrong: "SAI HÀNG", empty: "Trống", unassigned: "Chưa gán mã, đang có hàng", free: "Chưa gán mã", locked: "Đang khóa" };
const last = (c: string) => c.slice(-2);
/** Khu PL: chọn dãy → danh sách mã hàng được phép lưu ở dãy đó (theo từng hàng) và đối chiếu hàng đang đặt có đúng quy định không. */
export function RackSkus({ wh, rack, sku, current, rev, onPick, onSku }: { wh: Wh; rack?: string; sku?: string; current?: string; rev?: unknown; onPick?: (lane: string) => void; onSku?: (sku: string) => void }) {
  const [mine, setMine] = useState(rack ?? "");
  useEffect(() => { if (rack) setMine(rack); }, [rack]);
  const { data, error, reload } = useRpc<{ racks: string[]; rows: Row[] }>("rack.skus", { wh, rack: mine });
  useEffect(() => { reload(); }, [rev, reload]);
  if (error) return <p className="msg bad">{error}</p>;
  if (data && !data.racks.length) return null;
  const rows = data?.rows ?? [], wrong = rows.filter((r) => r.state === "wrong" || r.state === "unassigned");
  const groups = new Map<string, { name: string; lanes: Row[] }>();
  rows.filter((r) => r.sku).forEach((r) => { const g = groups.get(r.sku!) ?? { name: r.name ?? "", lanes: [] }; g.lanes.push(r); groups.set(r.sku!, g); });
  const free = rows.filter((r) => !r.sku);
  const ordered = [...groups].sort((a, b) => Number(b[0] === sku) - Number(a[0] === sku) || a[1].lanes[0].code.localeCompare(b[1].lanes[0].code));
  const chip = (r: Row) => <button type="button" key={r.code} className={"chip lane " + r.state + (r.code === current ? " on" : "")} aria-label={`Hàng ${r.code}: ${STATE[r.state]}`} disabled={!onPick} onClick={() => onPick?.(r.code)}>{last(r.code)}{r.state === "wrong" || r.state === "unassigned" ? " ⚠" : r.state === "ok" ? " ✓" : ""}</button>;
  return (<details className="card racksku" open><summary><b>Mã hàng được phép lưu theo dãy</b></summary>
    {!rack && <><label className="lb" htmlFor="rackpick">Chọn dãy</label><select id="rackpick" value={mine} onChange={(e) => setMine(e.target.value)}><option value="">– chọn dãy –</option>{data?.racks.map((r) => <option key={r} value={r}>{r}</option>)}</select></>}
    {mine && data && <>
      <p className="m">Dãy <b>{mine}</b> · {groups.size} mã hàng · {rows.length} hàng</p>
      {wrong.length > 0 ? <p className="msg bad" role="alert">Có {wrong.length} hàng đặt sai quy định: {wrong.map((r) => last(r.code)).join(", ")}</p> : rows.some((r) => r.used > 0) && <p className="msg" role="status">Hàng đang đặt đúng quy định.</p>}
      {ordered.map(([code, g]) => <div key={code} className={"rs" + (code === sku ? " cur" : "")}>{onSku && code !== sku ? <button type="button" className="item" onClick={() => onSku(code)}><b>{code}</b><span className="m">{g.name} · bấm để chọn mã này</span></button> : <><b>{code}</b> – {g.name}{code === sku ? " (mã đang cất)" : ""}</>}
        <div className="chips">{g.lanes.map(chip)}</div>
        {g.lanes.filter((r) => r.state === "wrong").map((r) => <p key={r.code} className="msg bad">Hàng {last(r.code)} chỉ để {code}, đang có {r.has.filter((h) => h.sku !== code).map((h) => `${h.sku} – ${h.name}`).join("; ")}</p>)}</div>)}
      {free.length > 0 && <div className="rs"><b>Chưa gán mã</b><div className="chips">{free.map(chip)}</div>
        {free.filter((r) => r.state === "unassigned").map((r) => <p key={r.code} className="msg bad">Hàng {last(r.code)} chưa gán mã nhưng đang có {r.has.map((h) => `${h.sku} – ${h.name}`).join("; ")}</p>)}</div>}
      <p className="m">✓ đúng hàng · ⚠ sai hàng · không dấu = trống. Bấm số hàng để chọn.</p></>}
  </details>);
}
