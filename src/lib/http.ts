export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (message: string, status = 400) => json({ error: message }, status);
/** Chặn gửi chéo trang: bắt buộc JSON và Origin trùng Host. */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin"), host = req.headers.get("host");
  if (!origin || !host || !req.headers.get("content-type")?.startsWith("application/json")) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}
