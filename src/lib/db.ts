import { neon } from "@neondatabase/serverless";
/** Gọi một hàm nghiệp vụ trong Postgres. Tên hàm chỉ đến từ mã máy chủ. Jsonb truyền dưới dạng chuỗi JSON. */
export async function call<T = unknown>(fn: string, args: unknown[]): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL");
  const text = `select ${fn}(${args.map((_, i) => "$" + (i + 1)).join(",")}) as r`;
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    // Chỉ dùng khi chạy máy/CI. Mỗi lần gọi một kết nối: runtime Workers không cho dùng lại socket giữa các request.
    const { default: pg } = await import("pg");
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    try { return (await c.query(text, args)).rows[0].r as T; } finally { await c.end(); }
  }
  const rows = await neon(url).query(text, args, { fetchOptions: { signal: AbortSignal.timeout(15000) } });
  return (rows as { r: T }[])[0].r;
}
export function errorMessage(e: unknown): { status: number; message: string } {
  const x = e as { code?: string; message?: string };
  if (x.code === "P0001") return { status: 400, message: x.message ?? "Không thực hiện được" };
  if (x.code?.startsWith("23") || x.code?.startsWith("22")) return { status: 400, message: "Dữ liệu không hợp lệ, kiểm tra lại các ô đã nhập" };
  console.error(e);
  return { status: 500, message: "Lỗi hệ thống, thử lại sau ít phút" };
}
