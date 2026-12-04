// Phiên = cookie httpOnly ký HMAC-SHA256. "v" khớp users.session_ver: đổi mật khẩu/vai trò/khóa sẽ vô hiệu cookie cũ.
export const COOKIE = "topgia_session";
export const SESSION_HOURS = 12;
export type Session = { id: number; v: number; exp: number };
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64url");
function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("Thiếu SESSION_SECRET (>= 32 ký tự)");
  return crypto.subtle.importKey("raw", enc.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function signSession(s: Session) {
  const body = b64(enc.encode(JSON.stringify(s)));
  return `${body}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", await key(), enc.encode(body))))}`;
}
export async function verifySession(token?: string): Promise<Session | null> {
  const [body, sig] = token?.split(".") ?? [];
  if (!body || !sig) return null;
  if (!(await crypto.subtle.verify("HMAC", await key(), Buffer.from(sig, "base64url"), enc.encode(body)))) return null;
  const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
  return s.exp > Date.now() / 1000 ? s : null;
}
