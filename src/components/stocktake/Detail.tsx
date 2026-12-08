"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { dt, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager, SelfApproveNote, type SelfApprove } from "@/components/ui";
import { WAREHOUSES } from "@/lib/const";
import { exportStocktake, type Head } from "./export";
import { accuracy, result, STATE, type LaneRow } from "./types";
type Data = Head & { id: number; canManage: boolean; canApprove: boolean; me: number; users: { id: number; name: string; emp: string }[] };
const FILTERS: [string, string, (r: LaneRow) => boolean][] = [
  ["all", "Tất cả", () => true], ["todo", "Chưa đếm", (r) => r.state === "TODO"], ["recount", "Cần đếm lại", (r) => r.state === "RECOUNT"],
  ["pending", "Chờ duyệt", (r) => r.state === "PENDING"], ["diff", "Hàng lệch", (r) => !!r.diff && !r.opening && (r.state === "PENDING" || r.state === "DONE")], ["done", "Đã duyệt", (r) => r.state === "DONE"],
];
const SIZE = 50;
export function Stocktake({ id }: { id: number }) {
  const { data: d, error, reload } = useRpc<Data>("stocktake.get", { id });
  const self = useRpc<SelfApprove>("selfApprove.get").data?.on ?? false;
  const [filter, setFilter] = useState("all"), [rack, setRack] = useState(""), [who, setWho] = useState(""), [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]), [assignee, setAssignee] = useState(""), [notes, setNotes] = useState<Record<string, string>>({}), [closeNote, setCloseNote] = useState("");
  const [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const rows = useMemo(() => (d?.lanes ?? []).filter((r) => FILTERS.find((f) => f[0] === filter)![2](r) && (!rack || r.rack === rack) && (!who || String(r.assigneeId ?? 0) === who)), [d, filter, rack, who]);
  if (!d) return (<><h1>Đợt kiểm kê</h1><Err e={error} />{!error && <p className="m">Đang tải…</p>}</>);
  const open = d.status === "OPEN", s = d.sum, shown = rows.slice((page - 1) * SIZE, page * SIZE), racks = [...new Set(d.lanes.map((r) => r.rack))];
  const chosen = picked.filter((p) => rows.some((r) => r.lane === p));
  async function run(fn: () => Promise<string>) {
    setBusy(true); setMsg(""); setBad("");
    try { setMsg(await fn()); } catch (e) { setBad((e as Error).message); }
    reload(); setBusy(false);
  }
  const assign = () => run(async () => {
    const r = await rpc<{ lanes: number }>("stocktake.assign", { id, lanes: chosen, user: assignee === "0" ? null : Number(assignee) });
    setPicked([]); return `Đã ${assignee === "0" ? "bỏ giao" : "giao"} ${r.lanes} hàng`;
  });
  const decide = (r: LaneRow, approve: boolean) => run(async () => {
    await rpc("count.decide", { id: r.countId, approve, note: notes[r.lane] ?? "" });
    return approve ? `Đã duyệt hàng ${r.lane}` : `Hàng ${r.lane} chuyển sang cần đếm lại`;
  });
  const matched = d.lanes.filter((r) => r.state === "PENDING" && !r.diff).length;
  const filtered = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); setPicked([]); };
  return (<>
    <p className="m"><Link href="/office/stocktake" prefetch={false}>‹ Danh sách đợt</Link></p>
    <h1>{d.docNo} · {d.name}</h1>
    <SelfApproveNote on={self} />
    <p className="m">{WAREHOUSES[d.wh].name} · {open ? "Đang kiểm" : `Đã chốt ${dt(d.closedAt!)} · ${d.closedBy}`} · tạo {dt(d.at)} · {d.by}{d.closeNote ? ` · ${d.closeNote}` : ""}</p>
    <div className="g k">{([["Đã duyệt", `${fmt(s.done)}/${fmt(s.lanes)}`], ["Chờ duyệt", fmt(s.pending)], ["Chưa đếm", fmt(s.todo)], ["Cần đếm lại", fmt(s.recount)], ["Hàng lệch", fmt(s.diff)], ["Độ chính xác", accuracy(s)]]).map(([k, v]) => <div className="card" key={k} data-kpi={k}><div className="m">{k}</div><div className="n">{v}</div></div>)}</div>
    <progress className="bar" max={s.lanes} value={s.done} aria-label="Tiến độ duyệt" />
    {s.opening > 0 && <p className="m">{fmt(s.opening)} hàng đếm đầu kỳ (chưa có tồn trên hệ thống) không tính vào hàng lệch và độ chính xác.</p>}
    <div className="row"><button className="btn" onClick={() => exportStocktake(d)}>Xuất Excel</button><button className="btn alt" onClick={reload}>Tải lại</button>
      {open && d.canApprove && matched > 0 && <button className="btn go" disabled={busy} onClick={() => run(async () => { const r = await rpc<{ approved: number; own: number }>("stocktake.approveMatched", { id }); return `Đã duyệt ${r.approved} hàng khớp` + (r.own ? `; ${r.own} hàng do bạn đếm cần người khác duyệt` : ""); })}>Duyệt tất cả hàng khớp ({matched})</button>}</div>
    {msg && <p className="msg" role="status">{msg}</p>}<Err e={bad || error} />
    <div className="row">{FILTERS.map(([k, t, f]) => <button key={k} className={"btn" + (k === filter ? "" : " alt")} onClick={() => filtered(setFilter)(k)}>{t} ({d.lanes.filter(f).length})</button>)}</div>
    <div className="row"><select aria-label="Lọc theo dãy" value={rack} onChange={(e) => filtered(setRack)(e.target.value)}><option value="">Mọi dãy</option>{racks.map((r) => <option key={r}>{r}</option>)}</select>
      <select aria-label="Lọc theo người đếm" value={who} onChange={(e) => filtered(setWho)(e.target.value)}><option value="">Mọi người được giao</option><option value="0">Chưa giao</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.emp})</option>)}</select></div>
    {open && d.canManage && <div className="card row"><button className="btn alt" onClick={() => setPicked(chosen.length === rows.length ? [] : rows.map((r) => r.lane))}>{rows.length && chosen.length === rows.length ? "Bỏ chọn" : `Chọn cả ${rows.length} hàng đang lọc`}</button>
      <select aria-label="Giao cho" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">Giao cho…</option><option value="0">Bỏ giao</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.emp})</option>)}</select>
      <button className="btn" disabled={busy || !chosen.length || !assignee} onClick={assign}>Giao {chosen.length} hàng</button></div>}
    <div className="card sc"><table><thead><tr>{open && d.canManage && <th><span className="sr">Chọn</span></th>}<th>Hàng</th><th>Người được giao</th><th>Trạng thái</th><th>Kết quả</th><th>Người đếm</th><th>Chênh lệch (hệ thống → đếm)</th>{open && d.canApprove && <th>Xử lý</th>}</tr></thead>
      <tbody>{shown.map((r) => <tr key={r.lane} data-lane={r.lane}>
        {open && d.canManage && <td><input type="checkbox" aria-label={"Chọn " + r.lane} checked={chosen.includes(r.lane)} onChange={() => setPicked(chosen.includes(r.lane) ? chosen.filter((p) => p !== r.lane) : [...chosen, r.lane])} /></td>}
        <td><b>{r.lane}</b></td><td>{r.assignee ?? <span className="m">Chưa giao</span>}</td>
        <td>{STATE[r.state]}{r.rounds > 1 && <span className="m"> · lần {r.rounds}</span>}{r.state === "RECOUNT" && <div className="m">{r.note}</div>}</td>
        <td style={result(r) === "Lệch" ? { color: "var(--bad)", fontWeight: 700 } : undefined}>{result(r)}</td>
        <td>{r.by}{r.at && <div className="m">{dt(r.at)}</div>}</td>
        <td>{r.state !== "RECOUNT" && r.lines?.map((l) => <div key={l.depth + l.sku + l.lot}>Vị trí {String(l.depth).padStart(2, "0")} · {l.sku} · {l.lot ? `lô ${l.lot}` : "không ghi lô"}: {fmt(l.system)} → {fmt(l.count)} <b>({l.count > l.system ? "+" : ""}{fmt(l.count - l.system)})</b></div>)}</td>
        {open && d.canApprove && <td>{r.state === "PENDING" && (r.byId === d.me && !self ? <span className="m">Bạn đếm, người khác duyệt</span> : <div className="row" style={{ margin: 0 }}><button className="btn go" disabled={busy} onClick={() => decide(r, true)}>Duyệt</button><input aria-label={"Lý do đếm lại " + r.lane} placeholder="Lý do đếm lại" value={notes[r.lane] ?? ""} onChange={(e) => setNotes({ ...notes, [r.lane]: e.target.value })} /><button className="btn red" disabled={busy || !notes[r.lane]?.trim()} onClick={() => decide(r, false)}>Đếm lại</button></div>)}</td>}
      </tr>)}</tbody></table>{rows.length === 0 && <p className="m">Không có hàng nào theo bộ lọc.</p>}</div>
    <Pager page={page} total={rows.length} size={SIZE} set={setPage} />
    {open && d.canApprove && <div className="card"><h2>Chốt đợt</h2><p className="m">Chốt xong không mở lại được. Còn hàng chưa đếm xong thì phải ghi lý do.</p>
      <div className="row" style={{ margin: 0 }}><input aria-label="Ghi chú chốt đợt" placeholder="Ghi chú / lý do" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} maxLength={500} />
        <button className="btn red" disabled={busy || s.pending > 0} onClick={() => { if (confirm(`Chốt đợt ${d.docNo}?`)) run(async () => { await rpc("stocktake.close", { id, note: closeNote }); return `Đã chốt đợt ${d.docNo}`; }); }}>Chốt đợt</button></div>
      {s.pending > 0 && <p className="m">Còn {s.pending} hàng chờ duyệt.</p>}</div>}
  </>);
}
