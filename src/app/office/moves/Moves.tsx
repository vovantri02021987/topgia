"use client";
import { useState } from "react";
import { dmy, downloadCsv, dt, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES, type Wh } from "@/lib/const";
type R = { wh: Wh; id: number; at: string; type: string; doc: string; bin: string; sku: string; name: string; lot: string; change: number; after: number; by: string; source: string | null; ref: string | null; other: string | null };
const TYPE: Record<string, string> = { OPENING: "Tồn đầu kỳ", COUNT_ADJ: "Điều chỉnh sau đếm", MOVE_OUT: "Chuyển đi", MOVE_IN: "Chuyển đến", RECEIVE: "Nhập mới" };
const note = (r: R) => r.type === "RECEIVE" ? [r.source === "OEM" ? "OEM" : "Nhà máy", r.ref].filter(Boolean).join(" · ") : r.other ? `${r.type === "MOVE_OUT" ? "→" : "←"} ${r.other}` : "";
export function Moves({ initial }: { initial: string }) {
  const { whq } = useWh();
  const [q, setQ] = useState(initial), [page, setPage] = useState(1), [bad, setBad] = useState("");
  const { data, error, reload } = useRpc<{ total: number; rows: R[] }>("movement.list", { wh: whq, q, page });
  return (<>
    <h1>Thẻ kho · Cả 2 kho</h1>
    <div className="row"><input aria-label="Tìm trong thẻ kho" placeholder="Tìm vị trí, mã, tên, lô, số phiếu" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <button className="btn alt" onClick={reload}>Tải lại</button>
      <button className="btn alt" onClick={async () => { setBad(""); try { const d = await rpc<{ total: number; rows: R[] }>("movement.list", { wh: whq, q, page: 1, all: true });
        if (d.total > d.rows.length) throw new Error("Quá 20.000 dòng, hãy lọc bớt trước khi xuất");
        downloadCsv(`the-kho-ca-2-kho.csv`, [["Kho", "Thời điểm", "Loại", "Số phiếu", "Vị trí", "Mã hàng", "Tên", "Lô", "Thay đổi", "Tồn sau", "ĐVT", "Ghi chú", "Người thực hiện"], ...d.rows.map((r) => [WAREHOUSES[r.wh].name, dt(r.at), TYPE[r.type], r.doc, r.bin, r.sku, r.name, r.lot, r.change, r.after, "thùng/kiện", note(r), r.by])]); } catch (e) { setBad((e as Error).message); } }}>Xuất CSV</button></div>
    <Err e={bad || error} />
    <div className="card sc"><table><thead><tr><th>Kho</th><th>Thời điểm</th><th>Loại</th><th>Số phiếu</th><th>Vị trí</th><th>Mã / lô</th><th className="num">Thay đổi</th><th className="num">Tồn sau</th><th>Người thực hiện</th></tr></thead>
      <tbody>{data?.rows.map((r) => <tr key={r.id}><td>{WAREHOUSES[r.wh].name}</td><td>{dt(r.at)}</td><td>{TYPE[r.type]}<br /><span className="m">{note(r)}</span></td><td>{r.doc}</td><td>{r.bin}</td><td><b>{r.sku}</b><br /><span className="m">{r.name} · {r.lot ? `lô ${r.lot}` : "không ghi lô"}</span></td>
        <td className="num"><b style={{ color: r.change < 0 ? "var(--bad)" : "var(--tealInk)" }}>{r.change > 0 ? "+" : ""}{fmt(r.change)}</b></td><td className="num">{fmt(r.after)} thùng/kiện</td><td>{r.by}</td></tr>)}</tbody></table>
      {data?.total === 0 && <p className="m">Chưa có biến động.</p>}</div>
    {data && <Pager page={page} total={data.total} size={100} set={setPage} />}
  </>);
}
