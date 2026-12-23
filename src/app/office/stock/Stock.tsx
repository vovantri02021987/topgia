"use client";
import { useState } from "react";
import { dmy, downloadCsv, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES, type Wh } from "@/lib/const";
import { SkuCard } from "./SkuCard";
type R = { wh: Wh; bin: string; sku: string; name: string; lot: string; mfg: string | null; exp: string | null; qty: number; days: number | null };
export default function Stock({ canManage }: { canManage: boolean }) {
  const { whq } = useWh();
  const [q, setQ] = useState(""), [page, setPage] = useState(1), [bad, setBad] = useState("");
  const { data, error } = useRpc<{ total: number; qty: number; rows: R[] }>("stock.list", { wh: whq, q, page });
  return (<>
    <SkuCard canManage={canManage} />
    <h1 style={{ marginTop: 16 }}>Tồn kho theo vị trí · Cả 2 kho</h1>
    <div className="row"><input placeholder="Tìm vị trí, mã, tên, lô" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <button className="btn alt" onClick={async () => { setBad(""); try { const d = await rpc<{ total: number; rows: R[] }>("stock.list", { wh: whq, q, page: 1, all: true });
        if (d.total > d.rows.length) throw new Error("Quá 20.000 dòng, hãy lọc bớt trước khi xuất");
        downloadCsv(`ton-kho-ca-2-kho.csv`, [["Kho", "Vị trí", "Mã hàng", "Tên", "Lô", "NSX", "HSD", "Số lượng", "ĐVT"], ...d.rows.map((r) => [WAREHOUSES[r.wh].name, r.bin, r.sku, r.name, r.lot, dmy(r.mfg), dmy(r.exp), r.qty, "thùng/kiện"])]); } catch (e) { setBad((e as Error).message); } }}>Xuất CSV</button>
      {data && <span className="m">Tổng số lượng: <b>{fmt(data.qty)}</b> thùng/kiện</span>}</div>
    <Err e={bad || error} />
    <div className="card sc stockloc"><table><thead><tr><th>Kho</th><th>Vị trí</th><th>Mã</th><th>Tên</th><th>Lô</th><th>HSD</th><th className="num">Còn (ngày)</th><th className="num">Số lượng</th></tr></thead>
      <tbody>{data?.rows.map((r) => <tr key={r.wh + r.bin + r.sku + r.lot}><td>{WAREHOUSES[r.wh].name}</td><td>{r.bin}</td><td><b>{r.sku}</b></td><td>{r.name}</td><td>{r.lot || "—"}</td><td>{dmy(r.exp)}</td><td className="num" style={r.days !== null && r.days <= 90 ? { color: "var(--bad)", fontWeight: 700 } : undefined}>{r.days}</td><td className="num">{fmt(r.qty)} thùng/kiện</td></tr>)}</tbody></table>
      {data?.total === 0 && <p className="m">Chưa có tồn. Tồn xuất hiện sau khi phiếu đếm được duyệt hoặc cất hàng mới nhập.</p>}</div>
    {data && <Pager page={page} total={data.total} size={100} set={setPage} />}
  </>);
}
