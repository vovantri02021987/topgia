"use client";
import { useState } from "react";
import { post } from "@/components/api";
import { Logo } from "@/components/Logo";
import { Err, Logout } from "@/components/ui";
export default function ChangePassword() {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      const f = new FormData(e.currentTarget);
      if (f.get("next") !== f.get("again")) return setErr("Hai lần nhập mật khẩu mới không giống nhau");
      setBusy(true);
      try { await post("/api/auth/password", { current: f.get("current"), next: f.get("next") }); location.href = "/"; }
      catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="hero"><Logo size={40} /></div>
      <h1>Đổi mật khẩu</h1>
      <input name="current" type="password" placeholder="Mật khẩu hiện tại" autoComplete="current-password" required />
      <input name="next" type="password" placeholder="Mật khẩu mới (≥ 8 ký tự)" autoComplete="new-password" minLength={8} required />
      <input name="again" type="password" placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" required />
      <button className="btn" disabled={busy}>Lưu</button>
      <Err e={err} />
      <Logout />
    </form>
  );
}
