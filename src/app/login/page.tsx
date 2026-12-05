"use client";
import { useState } from "react";
import { post } from "@/components/api";
import { Logo } from "@/components/Logo";
import { Err } from "@/components/ui";
import { InstallApp, isInstalled } from "@/components/Pwa";
export default function Login() {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      const f = new FormData(e.currentTarget);
      try { const r = await post("/api/auth/login", { emp: f.get("emp"), password: f.get("password") }); location.href = r.must ? "/change-password" : isInstalled() ? "/mobile" : "/"; }
      catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="hero"><Logo size={46} /></div>
      <h1>Topgia WMS · Kho Củ Chi</h1>
      <input name="emp" placeholder="Mã nhân viên" autoComplete="username" autoCapitalize="characters" required />
      <input name="password" type="password" placeholder="Mật khẩu" autoComplete="current-password" required />
      <button className="btn" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
      <Err e={err} />
      <InstallApp />
    </form>
  );
}
