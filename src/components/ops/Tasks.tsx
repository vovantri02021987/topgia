"use client";
import { fmt, useRpc } from "@/components/api";
import type { Wh } from "@/lib/const";
type T = { total: number; mine: number; rows: { docNo: string; name: string; lane: string; mine: boolean; recount: boolean; note: string | null }[] };
/** Hàng còn phải đếm trong các đợt đang mở: của mình trước, rồi hàng chưa giao ai. */
export function Tasks({ wh, onPick }: { wh: Wh; onPick: (lane: string) => void }) {
  const { data } = useRpc<T>("stocktake.tasks", { wh });
  if (!data?.total) return null;
  return (<div className="card tasks"><h2>Việc kiểm kê: còn {fmt(data.total)} hàng{data.mine ? ` (giao cho bạn ${fmt(data.mine)})` : ""}</h2>
    {data.rows.map((r) => <button key={r.docNo + r.lane} type="button" className="btn alt wide task" onClick={() => onPick(r.lane)}>
      <b>{r.lane}</b><span className="m">{r.recount ? `Đếm lại: ${r.note ?? ""}` : r.mine ? "Giao cho bạn" : "Chưa giao"} · {r.name}</span></button>)}
    {data.total > data.rows.length && <p className="m">Hiện {data.rows.length} hàng đầu tiên.</p>}</div>);
}
