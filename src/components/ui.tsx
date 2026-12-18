"use client";
import { post } from "./api";
export const Err = ({ e }: { e?: string }) => (e ? <p role="alert" className="msg bad">{e}</p> : null);
export function Pager({ page, total, size, set }: { page: number; total: number; size: number; set: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="row"><button className="btn alt" disabled={page <= 1} onClick={() => set(page - 1)}>‹ Trước</button><span className="m">Trang {page}/{pages} · {total.toLocaleString("vi-VN")} dòng</span><button className="btn alt" disabled={page >= pages} onClick={() => set(page + 1)}>Sau ›</button></div>;
}
export const Logout = () => <button className="btn alt logout" title="Đăng xuất" onClick={async () => { await post("/api/auth/logout"); location.href = "/login"; }}><span className="lo-t">Đăng xuất</span><svg className="lo-i" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg></button>;
/** Công tắc chạy thử: người đếm tự duyệt phiếu của mình. Hiện cảnh báo ở các màn duyệt khi đang bật. */
export type SelfApprove = { on: boolean; canSet: boolean; at: string | null; by: string | null };
export const SelfApproveNote = ({ on }: { on?: boolean }) => (on ? <p className="msg bad" role="note" data-self-approve>Đang bật chế độ chạy thử: người đếm được tự duyệt phiếu của mình. Mỗi lần tự duyệt đều ghi vào Nhật ký. Quản trị tắt ở Cài đặt → Tài khoản khi chạy thật.</p> : null);
