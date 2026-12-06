"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dt, fmt, rpc, useRpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
import { accuracy, type Sum } from "./types";
type Data = { canManage: boolean; racks: { rack: string; zone: string; lanes: number }[]; rows: { id: number; docNo: string; name: string; status: string; at: string; by: string; closedAt: string | null; sum: Sum }[] };
export function Stocktakes() {
  const { wh } = useWh(), router = useRouter();
  const { data, error } = useRpc<Data>("stocktake.list", { wh });
  const [name, setName] = useState(""), [picked, setPicked] = useState<string[]>([]), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const racks = data?.racks ?? [], mine = picked.filter((p) => racks.some((r) => r.rack === p));
  const total = racks.filter((r) => mine.includes(r.rack)).reduce((s, r) => s + r.lanes, 0);
  const toggle = (rack: string) => setPicked(mine.includes(rack) ? mine.filter((p) => p !== rack) : [...mine, rack]);
  async function create() {
    setBusy(true); setBad("");
    try { const r = await rpc<{ id: number }>("stocktake.create", { wh, name, racks: mine }); router.push(`/office/stocktake?id=${r.id}`); }
    catch (e) { setBad((e as Error).message); setBusy(false); }
  }
  return (<>
    <h1>Đợt kiểm kê · {WAREHOUSES[wh].name}</h1>
    <Err e={error} />
    {data?.canManage && <div className="card"><h2>Tạo đợt mới</h2>
      <label className="lb" htmlFor="stname">Tên đợt</label><input id="stname" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Kiểm đếm đầu kỳ khu PL" maxLength={120} />
      <div className="row" style={{ marginTop: 10 }}>{["PL", "PW"].map((z) => <button key={z} type="button" className="btn alt" onClick={() => setPicked([...new Set([...mine, ...racks.filter((r) => r.zone === z).map((r) => r.rack)])])}>Chọn hết khu {z}</button>)}<button type="button" className="btn alt" onClick={() => setPicked([])}>Bỏ chọn</button></div>
      <div className="racks" role="group" aria-label="Dãy cần kiểm kê">{racks.map((r) => <label key={r.rack} className={"rack" + (mine.includes(r.rack) ? " on" : "")}><input type="checkbox" checked={mine.includes(r.rack)} onChange={() => toggle(r.rack)} />{r.rack} <span className="m">{r.lanes} hàng</span></label>)}</div>
      <Err e={bad} />
      <button className="btn" disabled={busy || !mine.length || !name.trim()} onClick={create}>Tạo đợt ({mine.length} dãy, {fmt(total)} hàng)</button></div>}
    <div className="card sc"><table><thead><tr><th>Số đợt</th><th>Tên</th><th>Trạng thái</th><th>Tạo lúc</th><th className="num">Đã duyệt</th><th className="num">Chờ duyệt</th><th className="num">Hàng lệch</th><th className="num">Độ chính xác</th></tr></thead>
      <tbody>{data?.rows.map((r) => <tr key={r.id}><td><Link href={`/office/stocktake?id=${r.id}`} prefetch={false}><b>{r.docNo}</b></Link></td><td>{r.name}</td><td>{r.status === "OPEN" ? "Đang kiểm" : "Đã chốt"}</td><td>{dt(r.at)} · {r.by}</td><td className="num">{fmt(r.sum.done)}/{fmt(r.sum.lanes)}</td><td className="num">{fmt(r.sum.pending)}</td><td className="num">{fmt(r.sum.diff)}</td><td className="num">{accuracy(r.sum)}</td></tr>)}</tbody></table>
      {data?.rows.length === 0 && <p className="m">Chưa có đợt kiểm kê.</p>}</div>
  </>);
}
