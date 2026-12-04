import pg from "pg";
export function client() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL / DIRECT_URL");
  return new pg.Client({ connectionString: url });
}
