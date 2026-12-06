"use client";
import { post } from "./api";
export const Err = ({ e }: { e?: string }) => (e ? <p role="alert" className="msg bad">{e}</p> : null);
export function Pager({ page, total, size, set }: { page: number; total: number; size: number; set: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="row"><button className="btn alt" disabled={page <= 1} onClick={() => set(page - 1)}>‹ Trước</button><span className="m">Trang {page}/{pages} · {total.toLocaleString("vi-VN")} dòng</span><button className="btn alt" disabled={page >= pages} onClick={() => set(page + 1)}>Sau ›</button></div>;
}
export const Logout = () => <button className="btn alt" onClick={async () => { await post("/api/auth/logout"); location.href = "/login"; }}>Đăng xuất</button>;
/** Công tắc chạy thử: người đếm tự duyệt phiếu của mình. Hiện cảnh báo ở các màn duyệt khi đang bật. */
export type SelfApprove = { on: boolean; canSet: boolean; at: string | null; by: string | null };
export const SelfApproveNote = ({ on }: { on?: boolean }) => (on ? <p className="msg bad" role="note" data-self-approve>Đang bật chế độ chạy thử: người đếm được tự duyệt phiếu của mình. Mỗi lần tự duyệt đều ghi vào Nhật ký. Quản trị tắt ở Cài đặt → Tài khoản khi chạy thật.</p> : null);
