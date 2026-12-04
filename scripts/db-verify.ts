import { client } from "./pg";
const c = client(); await c.connect();
const r = (await c.query("select fn_check_invariants() r")).rows[0].r as Record<string, number>;
console.table(r); await c.end();
if (Object.values(r).some((v) => v !== 0)) { console.error("VI PHẠM BẤT BIẾN"); process.exit(1); }
