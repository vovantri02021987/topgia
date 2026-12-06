"use client";
import { useState } from "react";
import { dt, rpc, useRpc } from "@/components/api";
import { Err, type SelfApprove } from "@/components/ui";
import { ROLES, type Role } from "@/lib/const";
type U = { id: number; emp: string; name: string; role: Role; active: boolean; must: boolean };
const blank = { emp: "", name: "", role: "STAFF" as Role, active: true, reset: true };
export default function Users() {
  const { data, error, reload } = useRpc<U[]>("user.list");
  const [f, setF] = useState(blank), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const sa = useRpc<SelfApprove>("selfApprove.get");
  const exists = data?.some((u) => u.emp === f.emp.trim().toUpperCase());
  return (<>
    <h1>Tài khoản</h1>
    <div className="card" data-self-approve-switch>
      <h2>Chế độ chạy thử: người đếm tự duyệt phiếu của mình</h2>
      <p className="m">Đang <b>{sa.data?.on ? "BẬT" : "TẮT"}</b>. {sa.data?.on ? "Ai có quyền duyệt cũng duyệt được phiếu do chính mình đếm; mỗi lần ghi vào Nhật ký." : "Người đếm phải để người khác duyệt (quy định khi chạy thật)."}{sa.data?.at ? ` Đổi lần cuối ${dt(sa.data.at)}${sa.data.by ? ` bởi ${sa.data.by}` : ""}.` : ""}</p>
      {sa.data?.canSet && <button className={"btn" + (sa.data.on ? " red" : "")} disabled={busy} onClick={async () => { setBusy(true); setMsg(""); setBad(""); try { await rpc("selfApprove.set", { on: !sa.data!.on }); setMsg(sa.data!.on ? "Đã tắt: người đếm không còn tự duyệt được" : "Đã bật chế độ chạy thử"); sa.reload(); } catch (x) { setBad((x as Error).message); } setBusy(false); }}>{sa.data.on ? "Tắt chế độ chạy thử" : "Bật chế độ chạy thử"}</button>}
    </div>
    <form className="card row" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setMsg(""); setBad("");
      try { const r = await rpc("user.save", { ...f, reset: f.reset || !exists }); setMsg(r.password ? `Mật khẩu một lần của ${f.emp.toUpperCase()}: ${r.password} (chỉ hiện một lần, người dùng phải đổi khi đăng nhập)` : "Đã lưu"); setF(blank); reload(); } catch (x) { setBad((x as Error).message); } setBusy(false); }}>
      <input placeholder="Mã nhân viên" value={f.emp} onChange={(e) => setF({ ...f, emp: e.target.value })} required />
      <input placeholder="Họ tên" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      <select aria-label="Vai trò" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <label><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Đang dùng</label>
      <label><input type="checkbox" checked={f.reset || !exists} disabled={!exists} onChange={(e) => setF({ ...f, reset: e.target.checked })} /> Cấp mật khẩu mới</label>
      <button className="btn" disabled={busy}>{exists ? "Cập nhật" : "Tạo tài khoản"}</button></form>
    {msg && <p className="msg" role="status">{msg}</p>}<Err e={bad || error} />
    <div className="card sc"><table><thead><tr><th>Mã</th><th>Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th /></tr></thead><tbody>{data?.map((u) => <tr key={u.id}><td>{u.emp}</td><td>{u.name}</td><td>{ROLES[u.role]}</td><td>{!u.active ? "Đã khóa" : u.must ? "Chưa đổi mật khẩu" : "Đang dùng"}</td><td><button className="btn alt" onClick={() => setF({ emp: u.emp, name: u.name, role: u.role, active: u.active, reset: false })}>Sửa</button></td></tr>)}</tbody></table></div>
  </>);
}
