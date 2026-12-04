"use client";
import { useState } from "react";
import { dt, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
type A = { id: number; at: string; by: string | null; action: string; ref: string | null; data: unknown };
export default function Audit() {
  const [page, setPage] = useState(1);
  const { data, error } = useRpc<{ total: number; rows: A[] }>("audit.list", { page });
  return (<><h1>Nhật ký thao tác</h1><Err e={error} />
    <div className="card sc"><table><thead><tr><th>Thời điểm</th><th>Người</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>{data?.rows.map((a) => <tr key={a.id}><td>{dt(a.at)}</td><td>{a.by}</td><td>{a.action}</td><td>{a.ref}</td><td className="m">{a.data ? JSON.stringify(a.data) : ""}</td></tr>)}</tbody></table></div>
    {data && <Pager page={page} total={data.total} size={100} set={setPage} />}</>);
}
