"use client";
import { useState } from "react";
import { dt, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager, SelfApproveNote, type SelfApprove } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
type C = { id: number; kind: string; docNo: string; lane: string; at: string; by: string; decider: string | null; note: string | null; systemQty: number; countQty: number; lines: { depth: number; sku: string; name: string; packSpec: string | null; uom: string; lot: string; exp: string | null; qty: number }[] };
const TABS = [["SUBMITTED", "Chờ duyệt"], ["APPROVED", "Đã duyệt"], ["REJECTED", "Từ chối"]];
export function Counts({ canApprove }: { canApprove: boolean }) {
  const { wh } = useWh();
  const [status, setStatus] = useState("SUBMITTED"), [page, setPage] = useState(1);
  const { data, error, reload } = useRpc<{ total: number; rows: C[] }>("count.list", { wh, status, page });
  const sa = useRpc<SelfApprove>("selfApprove.get").data;
  const [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false), [notes, setNotes] = useState<Record<number, string>>({});
  async function decide(c: C, approve: boolean) {
    setBusy(true); setMsg(""); setBad("");
    try { const r = await rpc("count.decide", { id: c.id, approve, note: notes[c.id] ?? "" }); setMsg(`${approve ? "Đã duyệt" : "Đã từ chối"} ${r.docNo}`); } catch (e) { setBad((e as Error).message); }
    reload(); setBusy(false);
  }
  async function approveAll() {
    if (!window.confirm(`Duyệt tất cả ${data?.total ?? 0} phiếu đang chờ của ${WAREHOUSES[wh].name}? Tồn kho sẽ được cập nhật theo số đếm.`)) return;
    setBusy(true); setMsg(""); setBad("");
    try {
      const r = await rpc<{ total: number; approved: number; skipped: { docNo: string; reason: string }[] }>("count.approveAll", { wh });
      setMsg(`Đã duyệt ${r.approved}/${r.total} phiếu.`);
      if (r.skipped.length) setBad(`Bỏ qua ${r.skipped.length} phiếu: ` + r.skipped.map((x) => `${x.docNo} (${x.reason})`).join("; "));
    } catch (e) { setBad((e as Error).message); }
    setPage(1); reload(); setBusy(false);
  }
  return (<>
    <h1>Duyệt kiểm đếm · {WAREHOUSES[wh].name}</h1>
    <div className="row">{TABS.map(([k, t]) => <button key={k} className={"btn" + (k === status ? "" : " alt")} onClick={() => { setStatus(k); setPage(1); }}>{t}</button>)}<button className="btn alt" onClick={reload}>Tải lại</button></div>
    <SelfApproveNote on={sa?.on} />
    {msg && <p className="msg" role="status">{msg}</p>}<Err e={bad || error} />
    {canApprove && status === "SUBMITTED" && !!data?.total && <div className="row"><button className="btn go" disabled={busy} onClick={approveAll}>Duyệt tất cả ({fmt(data.total)})</button><span className="m">Duyệt toàn bộ phiếu đang chờ của {WAREHOUSES[wh].name}, kể cả các trang khác.</span></div>}
    {!canApprove && status === "SUBMITTED" && <p className="m">Bạn chỉ xem được phiếu. Thủ kho hoặc Quản trị mới duyệt.</p>}
    {data?.rows.length === 0 && <p className="m">Không có phiếu.</p>}
    {data?.rows.map((c) => <div className="card" key={c.id} data-doc={c.docNo}>
      <h2>{c.lane} · {c.docNo}{c.kind === "EDIT" && <span className="tag">Sửa tồn trực tiếp</span>}</h2><p className="m">{c.by} đếm lúc {dt(c.at)}{c.decider ? ` · xử lý: ${c.decider}` : ""}{c.note ? ` · ${c.note}` : ""}</p>
      {status === "SUBMITTED" && <p>Tồn hệ thống <b>{fmt(c.systemQty)}</b> → đếm được <b>{fmt(c.countQty)}</b> (lệch {c.countQty - c.systemQty > 0 ? "+" : ""}{fmt(c.countQty - c.systemQty)})</p>}
      {c.lines.length ? <div className="sc"><table><thead><tr><th>Vị trí</th><th>Mã hàng</th><th>Tên hàng</th><th>Quy cách đóng gói</th><th className="num">Số lượng</th><th>Đơn vị tính</th></tr></thead><tbody>{c.lines.map((l, i) => <tr key={i}><td>{l.depth}</td><td>{l.sku}</td><td>{l.name}</td><td>{l.packSpec || "—"}</td><td className="num">{fmt(l.qty)}</td><td>{l.uom}</td></tr>)}</tbody></table></div> : <p><b>Hàng trống</b></p>}
      {canApprove && status === "SUBMITTED" && <div className="row" style={{ marginTop: 10 }}><button className="btn go" disabled={busy} onClick={() => decide(c, true)}>Duyệt</button><input placeholder="Lý do từ chối" value={notes[c.id] ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} /><button className="btn red" disabled={busy} onClick={() => decide(c, false)}>Từ chối</button></div>}
    </div>)}
    {data && <Pager page={page} total={data.total} size={50} set={setPage} />}
  </>);
}
