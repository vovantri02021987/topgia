import { actions } from "@/lib/actions";
import { currentUser } from "@/lib/auth";
import { errorMessage } from "@/lib/db";
import { fail, json, sameOrigin } from "@/lib/http";

export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  if (!sameOrigin(req)) return fail("Yêu cầu không hợp lệ", 403);
  const { action } = await ctx.params;
  if (!Object.hasOwn(actions, action)) return fail("Không có thao tác này", 404);
  try {
    const me = await currentUser();
    if (!me) return fail("Phiên đăng nhập đã hết, đăng nhập lại", 401);
    if (me.must) return fail("Cần đổi mật khẩu trước", 403);
    const input = actions[action].schema.safeParse(await req.json().catch(() => null));
    if (!input.success) return fail("Dữ liệu không hợp lệ: " + input.error.issues.slice(0, 3).map((i) => i.path.join(".")).join(", "));
    return json(await actions[action].run(me.id, input.data));
  } catch (e) { const m = errorMessage(e); return fail(m.message, m.status); }
}
