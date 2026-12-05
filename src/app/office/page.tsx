"use client";
import { fmt, useRpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
type O = { zones: { zone: string; lanes: number; bins: number; assigned: number; counted: number; pending: number }[]; skus: number };
const NAME: Record<string, string> = { PL: "PL · Khu nhặt hàng", PW: "PW · Khu lưu trữ", QT: "QT · Hàng hoàn / biệt trữ" };
export default function Overview() {
  const { wh } = useWh();
  const { data, error } = useRpc<O>("overview", { wh });
  return (<>
    <h1>Tổng quan triển khai · {WAREHOUSES[wh].name}</h1><Err e={error} />
    {!data ? !error && <p>Đang tải…</p> : <>
      <div className="g k">{data.zones.map((z) => <div className="card" key={z.zone}><div className="m">{NAME[z.zone]}</div><div className="n">{fmt(z.counted)}/{fmt(z.lanes)}</div><div className="m">ô đã chốt tồn đầu kỳ · {fmt(z.bins)} vị trí · {fmt(z.pending)} ô chờ duyệt</div>{z.zone === "PL" && <div className="m">{fmt(z.assigned)}/{fmt(z.lanes)} ô đã gán mã hàng</div>}</div>)}
        <div className="card"><div className="m">Danh mục</div><div className="n">{fmt(data.skus)}</div><div className="m">mã hàng</div></div></div>
      <div className="card" style={{ marginTop: 12 }}><h2>Thứ tự triển khai</h2><ol><li>Nạp danh mục mã hàng (mục Mã hàng).</li><li>Gán mã hàng cố định cho ô PL (Sơ đồ kho hoặc dán danh sách ở mục Mã hàng).</li><li>In và dán tem QR đầu ô.</li><li>Đếm tồn đầu kỳ trên PDA, thủ kho duyệt.</li></ol></div>
    </>}
  </>);
}
