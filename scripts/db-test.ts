// Kiểm thử nghiệp vụ trong một giao dịch rồi ROLLBACK: không để lại dữ liệu.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { client } from "./pg";
const c = client(); await c.connect(); await c.query("begin");
let n = 0;
const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;
const call = async (fn: string, args: unknown[]) => (await q(`select ${fn}(${args.map((_, i) => "$" + (i + 1))}) r`, args))[0].r;
async function fails(fn: string, args: unknown[], re: RegExp) {
  await c.query("savepoint s");
  await assert.rejects(call(fn, args), re); await c.query("rollback to savepoint s"); n++;
}
const user = async (code: string, role: string) => (await q("insert into users(emp_code,name,role,password_hash,must_change) values ($1,$1,$2,'x',false) returning id", [code, role]))[0].id as number;
try {
  const [c0] = await q("select (select count(*) from lanes where zone in ('PL','PW'))::int lanes, (select count(*) from bins b join lanes l on l.wh=b.wh and l.code=b.lane_code where zone='PL')::int pl, (select count(*) from bins b join lanes l on l.wh=b.wh and l.code=b.lane_code where zone='PW')::int pw, (select count(*) from bins where near_pillar)::int pillar, (select count(*) from lanes where rack='PL-H-03')::int h3");
  assert.deepEqual(c0, { lanes: 335, pl: 549, pw: 1540, pillar: 44, h3: 0 }); n++;
  const admin = await user("T-ADMIN", "ADMIN"), keeper = await user("T-KEEP", "KEEPER"), staff = await user("T-STAFF", "STAFF");
  const j = JSON.stringify;
  await call("fn_sku_import", [admin, j([{ code: "t-a", name: "Khăn A", units_per_case: 24 }, { code: "T-B", name: "Khăn B" }])]);
  await fails("fn_sku_import", [staff, j([{ code: "T-C", name: "C" }])], /không có quyền/);
  await call("fn_assign_slots", [admin, "8000", j([{ lane: "pl-e-01-05", sku: "t-a" }])]);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PW-G-01-01", sku: "T-A" }])], /Chỉ gán/);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-H-03-01", sku: "T-A" }])], /Không có ô/);
  const L = (o: object) => ({ depth: 1, sku: "T-A", lot: "l1", exp: "2028-01-01", cases: 2, loose: 3, ...o });
  const submit = (u: number, lane: string, lines: object[], id = randomUUID()) => [u, "8000", lane, j(lines), id];
  await fails("fn_count_submit", submit(staff, "PL-XX", [L({})]), /Không có ô/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ sku: "T-B" })]), /chỉ được chứa/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-06", [L({}), L({ depth: 2, sku: "T-B" })]), /tối đa 1 mã/);
  await fails("fn_count_submit", submit(staff, "PW-G-01-01", [L({}), L({ depth: 2, lot: "L2" })]), /1 lô/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ depth: 4 })]), /Vị trí sâu/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ cases: 0, loose: 0 })]), /lớn hơn 0/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ cases: -1, loose: 99 })]), /âm/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ sku: "NOPE" })]), /Không có SKU/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({ lot: " " })]), /Bắt buộc/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-05", [L({}), L({})]), /Trùng dòng/);
  const rid = randomUUID();
  const a = await call("fn_count_submit", submit(staff, "PL-E-01-05", [L({})], rid));
  const again = await call("fn_count_submit", submit(staff, "PL-E-01-05", [L({})], rid));
  assert.equal(again.id, a.id); assert.equal(again.repeat, true); n++;
  await fails("fn_count_submit", submit(keeper, "PL-E-01-05", [L({})]), /chờ duyệt/);
  const info = await call("fn_lane_info", [staff, "8000", "PL-E-01-05-02"]);
  assert.equal(info.code, "PL-E-01-05"); assert.equal(info.pending, true); assert.ok(!("qty" in info)); n++;
  await fails("fn_count_decide", [staff, a.id, true, null], /không có quyền/);
  const own = await call("fn_count_submit", submit(keeper, "PL-E-01-06", [L({})]));
  await fails("fn_count_decide", [keeper, own.id, true, null], /tự duyệt/);
  await fails("fn_count_decide", [keeper, a.id, false, " "], /lý do/);
  await call("fn_count_decide", [keeper, a.id, true, null]);
  await fails("fn_count_decide", [keeper, a.id, true, null], /đã được xử lý/);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 51); n++;
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-E-01-05", sku: "T-B" }])], /đang chứa mã hàng khác/);
  // đếm lại: đổi vị trí sâu và số lượng, rồi đếm ô trống
  const b = await call("fn_count_submit", submit(staff, "PL-E-01-05", [L({ depth: 2, cases: 1, loose: 0 })]));
  await call("fn_count_decide", [keeper, b.id, true, null]);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 24); n++;
  const e = await call("fn_count_submit", submit(staff, "PL-E-01-05", []));
  await call("fn_count_decide", [keeper, e.id, true, null]);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 0); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-05").bins[0].q, null); n++;
  await fails("fn_stock_list", [staff, "8000", "", 1, 10], /không có quyền/);
  await fails("fn_user_save", [admin, "T-ADMIN", "x", "STAFF", true, null], /chính mình/);
  await c.query("savepoint s"); await assert.rejects(c.query("delete from stock_movements"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  await call("fn_count_list", [keeper, "8000", "SUBMITTED", 1]); await call("fn_overview", [staff, "8000"]); await call("fn_labels", [admin, "8000", "PL-E-01"]); await call("fn_audit_list", [admin, 1]); await call("fn_lane_stock", [keeper, "8000", "PL-E-01-05"]); await call("fn_user_list", [admin]); await call("fn_sku_list", [staff, "", 1]);
  for (let i = 0; i < 5; i++) await call("fn_login_result", [staff, false]);
  assert.equal((await call("fn_login_lookup", ["t-staff"])).locked, true); n++;
  console.log(`ĐẠT ${n} kiểm tra`);
} finally { await c.query("rollback"); await c.end(); }
