"use client";
import { post } from "./api";
export const Err = ({ e }: { e?: string }) => (e ? <p role="alert" className="msg bad">{e}</p> : null);
export function Pager({ page, total, size, set }: { page: number; total: number; size: number; set: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="row"><button className="btn alt" disabled={page <= 1} onClick={() => set(page - 1)}>‹ Trước</button><span className="m">Trang {page}/{pages} · {total.toLocaleString("vi-VN")} dòng</span><button className="btn alt" disabled={page >= pages} onClick={() => set(page + 1)}>Sau ›</button></div>;
}
export const Logout = () => <button className="btn alt" onClick={async () => { await post("/api/auth/logout"); location.href = "/login"; }}>Đăng xuất</button>;
