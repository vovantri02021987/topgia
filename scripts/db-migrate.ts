import { readdirSync, readFileSync } from "node:fs";
import { client } from "./pg";
const c = client(); await c.connect();
await c.query("create table if not exists _migrations(name text primary key, at timestamptz default now())");
for (const f of readdirSync("db").filter((f) => f.endsWith(".sql")).sort()) {
  if ((await c.query("select 1 from _migrations where name=$1", [f])).rowCount) continue;
  await c.query("begin");
  try { await c.query(readFileSync(`db/${f}`, "utf8")); await c.query("insert into _migrations(name) values ($1)", [f]); await c.query("commit"); console.log("đã áp dụng", f); }
  catch (e) { await c.query("rollback"); throw e; }
}
await c.end();
