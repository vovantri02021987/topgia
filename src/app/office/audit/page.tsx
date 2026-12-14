"use client";
import { useState } from "react";
import { dt, fmt, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { ROLES, type Role } from "@/lib/const";
type A = { id: number; at: string; by: string | null; action: string; ref: string | null; data: unknown };
type U = { id: number | null; name: string | null; role: Role | null; n: number; last_at: string };
type R = { total: number; rows: A[]; by_user: U[]; users: { id: number; name: string; emp: string }[]; actions: string[] };
/** Tên tiếng Việt của mã thao tác; mã chưa có tên thì hiện nguyên mã. */
const ACT: Record<string, string> = {
  LOGIN: "Đăng nhập", PASSWORD_CHANGE: "Đổi mật khẩu", USER_SAVE: "Lưu tài khoản", SKU_IMPORT: "Nạp mã hàng", SLOT_ASSIGN: "Gán mã ô PL", COUNT_SUBMIT: "Gửi phiếu đếm",
  COUNT_APPROVE: "Duyệt phiếu đếm", COUNT_REJECT: "Trả phiếu đếm", LABEL_PRINT: "In tem", PL_SLOT: "Cập nhật ô PL", PL_ALLOW: "Mã được phép hàng PL", SHIFT_CLOSE: "Chốt ca TMĐT",
  COUNT_APPROVE_ALL: "Duyệt hàng loạt phiếu đếm", STOCK_MOVE: "Chuyển hàng", STOCK_RECEIVE: "Cất hàng mới", LANE_LOCK: "Khóa ô", LANE_UNLOCK: "Mở khóa ô", LANE_DEPTH: "Đổi số vị trí sâu",
  BIN_PILLAR: "Đánh dấu sát cột", SKU_CATEGORY: "Đổi nhóm hàng", SELF_APPROVE_SET: "Bật/tắt tự duyệt", STOCKTAKE_CREATE: "Tạo đợt kiểm kê", STOCKTAKE_ASSIGN: "Giao hàng kiểm kê", STOCKTAKE_CLOSE: "Chốt đợt kiểm kê",
};
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export default function Audit() {
  const [page, setPage] = useState(1), [user, setUser] = useState<number | null>(null), [action, setAction] = useState<string | null>(null);
  const [from, setFrom] = useState<string>(""), [to, setTo] = useState<string>("");
  const { data, error } = useRpc<R>("audit.list", { page, user, action, from: from || null, to: to || null });
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1); };
  return (<><h1>Nhật ký thao tác</h1><Err e={error} />
    <div className="card row" style={{ gap: 10, alignItems: "center" }}>
      <label>Người <select value={user ?? ""} onChange={(e) => set(setUser)(e.target.value ? +e.target.value : null)}><option value="">Tất cả</option>{data?.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.emp})</option>)}</select></label>
      <label>Thao tác <select value={action ?? ""} onChange={(e) => set(setAction)(e.target.value || null)}><option value="">Tất cả</option>{data?.actions.map((a) => <option key={a} value={a}>{ACT[a] ?? a}</option>)}</select></label>
      <label>Từ ngày <input type="date" value={from} max={to || undefined} onChange={(e) => set(setFrom)(e.target.value)} /></label>
      <label>Đến ngày <input type="date" value={to} min={from || undefined} onChange={(e) => set(setTo)(e.target.value)} /></label>
      <button type="button" className="btn alt" onClick={() => { const d = today(); setFrom(d); setTo(d); setPage(1); }}>Hôm nay</button>
      {(user || action || from || to) && <button type="button" className="btn alt" onClick={() => { setUser(null); setAction(null); setFrom(""); setTo(""); setPage(1); }}>Bỏ lọc</button>}
    </div>
    {!!data?.by_user.length && <details className="card" open={!!(from || to)}><summary><b>Số thao tác theo nhân viên</b> <span className="m">trong khoảng đang lọc</span></summary>
      <div className="sc"><table><thead><tr><th>Nhân viên</th><th>Vai trò</th><th className="num">Số thao tác</th><th>Lần gần nhất</th></tr></thead>
        <tbody>{data.by_user.map((u) => <tr key={u.id ?? 0}><td><button type="button" className="link" style={{ display: "inline", width: "auto", minHeight: 0, fontSize: "inherit", color: "inherit" }} onClick={() => set(setUser)(u.id)}>{u.name ?? "(hệ thống)"}</button></td><td>{u.role ? ROLES[u.role] : ""}</td><td className="num">{fmt(u.n)}</td><td>{dt(u.last_at)}</td></tr>)}</tbody></table></div></details>}
    <div className="card sc"><table id="nhat-ky"><thead><tr><th>Thời điểm</th><th>Người</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>{data?.rows.map((a) => <tr key={a.id}><td>{dt(a.at)}</td><td>{a.by}</td><td>{ACT[a.action] ?? a.action}{ACT[a.action] && <span className="m"> · {a.action}</span>}</td><td>{a.ref}</td><td className="m">{a.data ? JSON.stringify(a.data) : ""}</td></tr>)}</tbody></table></div>
    {data && <Pager page={page} total={data.total} size={100} set={setPage} />}</>);
}
