import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { call } from "./db";
import { COOKIE, SESSION_HOURS, signSession, verifySession } from "./session";
import type { Role } from "./const";

export type User = { id: number; emp: string; name: string; role: Role; active: boolean; ver: number; must: boolean; hash: string; perms: string[] };
export async function currentUser(): Promise<User | null> {
  const s = await verifySession((await cookies()).get(COOKIE)?.value);
  if (!s) return null;
  const u = await call<User | null>("fn_auth_user", [s.id]);
  return u && u.active && u.ver === s.v ? u : null;
}
/** Dùng ở layout: chưa đăng nhập thì về /login, còn mật khẩu một lần thì bắt đổi. */
export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.must) redirect("/change-password");
  return u;
}
export async function setSession(id: number, v: number) {
  (await cookies()).set(COOKIE, await signSession({ id, v, exp: Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600 }),
    { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.COOKIE_INSECURE !== "1", path: "/", maxAge: SESSION_HOURS * 3600 });
}
export const clearSession = async () => { (await cookies()).delete(COOKIE); };
