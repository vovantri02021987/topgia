import { z } from "zod";
import { call, errorMessage } from "@/lib/db";
import { clearSession, currentUser, setSession, type User } from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import { fail, json, sameOrigin } from "@/lib/http";

const DUMMY = hashPassword("khong-ton-tai");
export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  if (!sameOrigin(req)) return fail("Yêu cầu không hợp lệ", 403);
  const { action } = await ctx.params;
  try {
    if (action === "logout") { await clearSession(); return json({ ok: true }); }
    const body = await req.json().catch(() => null);
    if (action === "login") {
      const p = z.object({ emp: z.string().min(1).max(40), password: z.string().min(1).max(200) }).safeParse(body);
      if (!p.success) return fail("Nhập mã nhân viên và mật khẩu");
      const u = await call<{ id: number; hash: string; locked: boolean; active: boolean } | null>("fn_login_lookup", [p.data.emp]);
      const ok = verifyPassword(p.data.password, u?.hash ?? DUMMY);
      if (u?.locked) return fail("Tài khoản tạm khóa 15 phút do nhập sai nhiều lần", 429);
      if (!u || !u.active) return fail("Sai mã nhân viên hoặc mật khẩu", 401);
      await call("fn_login_result", [u.id, ok]);
      if (!ok) return fail("Sai mã nhân viên hoặc mật khẩu", 401);
      const me = (await call<User>("fn_auth_user", [u.id]));
      await setSession(me.id, me.ver);
      return json({ must: me.must, role: me.role });
    }
    if (action === "password") {
      const me = await currentUser();
      if (!me) return fail("Phiên đăng nhập đã hết, đăng nhập lại", 401);
      const p = z.object({ current: z.string().min(1), next: z.string().min(8).max(100) }).safeParse(body);
      if (!p.success) return fail("Mật khẩu mới tối thiểu 8 ký tự");
      if ((await call<{ locked: boolean }>("fn_login_lookup", [me.emp])).locked) return fail("Tài khoản tạm khóa 15 phút do nhập sai nhiều lần", 429);
      if (!verifyPassword(p.data.current, me.hash)) { await call("fn_login_result", [me.id, false]); return fail("Mật khẩu hiện tại không đúng"); }
      if (p.data.current === p.data.next) return fail("Mật khẩu mới phải khác mật khẩu cũ");
      const r = await call<{ ver: number }>("fn_change_password", [me.id, hashPassword(p.data.next)]);
      await setSession(me.id, r.ver);
      return json({ role: me.role });
    }
    return fail("Không có thao tác này", 404);
  } catch (e) { const m = errorMessage(e); return fail(m.message, m.status); }
}
