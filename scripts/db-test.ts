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
  const [c0] = await q("select (select count(*) from lanes where wh='8000' and zone in ('PL','PW'))::int lanes, (select count(*) from bins b join lanes l on l.wh=b.wh and l.code=b.lane_code where l.wh='8000' and zone='PL')::int pl, (select count(*) from bins b join lanes l on l.wh=b.wh and l.code=b.lane_code where l.wh='8000' and zone='PW')::int pw, (select count(*) from bins where wh='8000' and near_pillar)::int pillar, (select count(*) from lanes where wh='8000' and rack='PL-H-03')::int h3");
  assert.deepEqual(c0, { lanes: 335, pl: 549, pw: 1540, pillar: 44, h3: 0 }); n++;
  const admin = await user("T-ADMIN", "ADMIN"), keeper = await user("T-KEEP", "KEEPER"), staff = await user("T-STAFF", "STAFF");
  const j = JSON.stringify;
  await call("fn_sku_import", [admin, j([{ code: "t-a", name: "Khăn A", units_per_case: 24 }, { code: "T-B", name: "Khăn B" }])]);
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới" }])]);
  assert.equal((await q("select units_per_case u from skus where code='T-A'"))[0].u, 24, "nạp lại không có cột quy cách thì giữ quy cách cũ"); n++;
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới", pack_spec: "  Lên chuyền " }, { code: "T-B", name: "Khăn B", pack_spec: "Dán đơn" }])]);
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới" }, { code: "T-B", name: "Khăn B", pack_spec: "  " }])]);
  assert.deepEqual((await q("select pack_spec p from skus where code in ('T-A','T-B') order by code")).map((r) => r.p), ["Lên chuyền", "Dán đơn"], "lưu quy cách đóng gói; nạp lại để trống thì giữ giá trị cũ"); n++;
  assert.deepEqual((await call("fn_sku_list", [staff, "lên chuyền", 1])).rows.map((r: { code: string }) => r.code), ["T-A"], "tìm được theo quy cách đóng gói"); n++;
  const find = async (text: string) => (await call("fn_sku_search", [staff, text])).rows.map((r: { code: string }) => r.code);
  assert.deepEqual(await find("KHAN a moi"), ["T-A"], "tìm tên không dấu, không phân biệt hoa thường"); n++;
  assert.deepEqual(await find("mới   KHĂN"), ["T-A"], "có dấu, đảo thứ tự từ, thừa khoảng trắng"); n++;
  assert.deepEqual(await find("khăn".normalize("NFD") + " b"), ["T-B"], "chữ dạng tổ hợp (dán từ máy Mac)"); n++;
  assert.equal((await find("t-b"))[0], "T-B", "gõ mã vẫn ra, đúng mã đứng đầu"); n++;
  assert.deepEqual([await find(""), await find("khong ton tai"), await find("%")], [[], [], []]); n++;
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
  const rj = await call("fn_count_submit", submit(staff, "PL-E-01-05", []));
  await call("fn_count_decide", [keeper, rj.id, false, "đếm lại"]);
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-05").count, "APPROVED", "từ chối phiếu đếm lại không xóa trạng thái đã chốt"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-05").bins[0].q, null); n++;
  await fails("fn_stock_list", [staff, "8000", "", 1, 10], /không có quyền/);
  await fails("fn_user_save", [admin, "T-ADMIN", "x", "STAFF", true, null], /chính mình/);
  await c.query("savepoint s"); await assert.rejects(c.query("delete from stock_movements"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  await call("fn_count_list", [keeper, "8000", "SUBMITTED", 1]); await call("fn_overview", [staff, "8000"]); await call("fn_labels", [admin, "8000", "PL-E-01"]); await call("fn_audit_list", [admin, 1]); await call("fn_lane_stock", [keeper, "8000", "PL-E-01-05"]); await call("fn_user_list", [admin]); await call("fn_sku_list", [staff, "", 1]);
  // kho 6000 (SG2): đủ vị trí theo file layout và tách biệt với kho 8000
  const [s2] = await q("select count(*)::int lanes, sum(depth) filter (where zone='PL')::int pl, sum(depth) filter (where zone='PW')::int pw, count(distinct rack)::int racks from lanes where wh='6000'");
  assert.deepEqual(s2, { lanes: 459, pl: 524, pw: 2772, racks: 21 }); n++;
  assert.equal((await q("select count(*)::int c from bins where wh='6000'"))[0].c, 3296); n++;
  const depth = async (rack: string) => (await q("select count(*)::int l, sum(depth)::int b from lanes where wh='6000' and rack=$1", [rack]))[0];
  assert.deepEqual([await depth("PW-A-03"), await depth("PW-B-02"), await depth("PL-B-01")], [{ l: 42, b: 252 }, { l: 44, b: 644 }, { l: 18, b: 54 }]); n++;
  await fails("fn_assign_slots", [admin, "6000", j([{ lane: "PL-E-01-05", sku: "T-A" }])], /Không có ô/);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-A-01-01", sku: "T-A" }])], /Không có ô/);
  await call("fn_assign_slots", [admin, "6000", j([{ lane: "PL-A-01-01", sku: "T-A" }])]);
  const s = await call("fn_count_submit", [staff, "6000", "PL-A-01-01", j([L({ depth: 2 })]), randomUUID()]);
  await call("fn_count_decide", [keeper, s.id, true, null]);
  assert.deepEqual([(await call("fn_stock_list", [keeper, "6000", "", 1, 10])).qty, (await call("fn_stock_list", [keeper, "8000", "", 1, 10])).qty], [51, 0], "tồn hai kho tách biệt"); n++;
  assert.equal((await call("fn_count_list", [keeper, "8000", "APPROVED", 1])).rows.some((r: { lane: string }) => r.lane === "PL-A-01-01"), false); n++;
  assert.equal((await q("select data->>'wh' w from audit_logs where action='SLOT_ASSIGN' order by id desc limit 1"))[0].w, "6000"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  assert.equal((await call("fn_labels", [admin, "6000", "PL-A-02"])).length, 20); n++;
  // chuyển vị trí, cất hàng mới nhập, sửa ô, sửa tồn, thẻ kho
  const lead = await user("T-LEAD", "LEAD"), qc = await user("T-QC", "QC");
  const items = (u: number, lane: string) => call("fn_lane_items", [u, "8000", lane]);
  const recv = (u: number, lane: string, depth: number, o: Partial<{ sku: string; lot: string; mfg: string | null; exp: string; cases: number; loose: number; source: string; id: string }> = {}) =>
    [u, "8000", lane, depth, o.sku ?? "T-A", o.lot ?? "n1", o.mfg ?? null, o.exp ?? "2029-01-01", o.cases ?? 10, o.loose ?? 0, o.source ?? "FACTORY", "PGH-01", o.id ?? randomUUID()];
  const mv = (u: number, from: string, lane: string, depth: number, o: Partial<{ sku: string; lot: string; cases: number; loose: number; all: boolean; id: string }> = {}) =>
    [u, "8000", from, o.sku ?? "T-A", o.lot ?? "N1", lane, depth, o.cases ?? 1, o.loose ?? 0, o.all ?? false, o.id ?? randomUUID()];
  await fails("fn_putaway", recv(qc, "PW-G-01-02", 14), /không có quyền/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 99), /Vị trí sâu/);
  await fails("fn_putaway", recv(staff, "QT-HOAN", 1), /biệt trữ/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 14, { exp: "2020-01-01" }), /hết hạn/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 14, { mfg: "2999-01-01", exp: "2999-02-01" }), /sản xuất không hợp lệ/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 14, { cases: 0 }), /lớn hơn 0/);
  await fails("fn_putaway", recv(staff, "PL-E-01-05", 1, { sku: "T-B" }), /chỉ được chứa/);
  const nid = randomUUID();
  const r1 = await call("fn_putaway", recv(staff, "PW-G-01-02", 14, { id: nid }));
  assert.match(r1.docNo, /^NH-\d{8}-\d{6}$/); assert.equal(r1.qty, 240); n++;
  assert.equal((await call("fn_putaway", recv(staff, "PW-G-01-02", 14, { id: nid }))).repeat, true); n++;
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 13, { lot: "N2" }), /1 lô/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 13, { exp: "2029-02-01" }), /NSX và HSD/);
  await fails("fn_putaway", recv(staff, "PW-G-01-02", 14, { exp: "2029-02-01" }), /NSX\/HSD khác/);
  // kiểm đếm mù: người không có quyền xem tồn không thấy số lượng
  assert.deepEqual([(await items(staff, "PW-G-01-02")).items[0].qty, (await items(lead, "PW-G-01-02-14")).items[0].qty], [null, 240]); n++;
  const FROM = "PW-G-01-02-14";
  await fails("fn_move", mv(qc, FROM, "PL-E-01-05", 1), /không có quyền/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-05", 1, { cases: 11 }), /Không đủ hàng/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-05", 1, { cases: 0 }), /lớn hơn 0/);
  await fails("fn_move", mv(staff, FROM, "PW-G-01-02", 14), /trùng vị trí đi/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-05", 1, { lot: "ZZ" }), /không có mã/);
  const mid = randomUUID();
  const m1 = await call("fn_move", mv(staff, FROM, "PL-E-01-05", 2, { cases: 3, loose: 1, id: mid }));
  assert.equal(m1.qty, null, "không trả số lượng cho người đếm mù"); assert.equal(m1.to, "PL-E-01-05-02"); n++;
  assert.equal((await call("fn_move", mv(staff, FROM, "PL-E-01-05", 2, { cases: 3, loose: 1, id: mid }))).repeat, true); n++;
  assert.deepEqual([(await items(keeper, "PL-E-01-05")).items[0].qty, (await items(keeper, "PW-G-01-02")).items[0].qty], [73, 167]); n++;
  // gợi ý ô và nhắc FEFO
  await call("fn_putaway", recv(staff, "PW-G-01-03", 14, { lot: "OLD", exp: "2027-06-01" }));
  const sug = await call("fn_slot_suggest", [staff, "8000", "t-a", "n1"]);
  assert.deepEqual([sug[0].code, sug.some((x: { code: string; free: number }) => x.code === "PW-G-01-02" && x.free === 13)], ["PL-E-01-05", true]); n++;
  const m2 = await call("fn_move", mv(lead, FROM, "PL-E-01-05", 2, { cases: 1 }));
  assert.deepEqual([m2.qty, m2.fefo.lane, m2.fefo.lot], [24, "PW-G-01-03", "OLD"]); n++;
  // PL: không trộn mã
  await call("fn_putaway", recv(staff, "PL-E-01-07", 1, { sku: "T-B", lot: "B1" }));
  await fails("fn_move", mv(staff, "PL-E-01-07-01", "PL-E-01-05", 1, { sku: "T-B", lot: "B1" }), /chỉ được chứa/);
  // khóa ô
  await fails("fn_lane_lock", [staff, "8000", "PL-E-01-07", true, "x"], /không có quyền/);
  await fails("fn_lane_lock", [lead, "8000", "PL-E-01-07", true, " "], /lý do/);
  await call("fn_lane_lock", [lead, "8000", "PL-E-01-07", true, "hỏng nền"]);
  await fails("fn_putaway", recv(staff, "PL-E-01-07", 2, { sku: "T-B", lot: "B1" }), /đang khóa/);
  await call("fn_move", mv(staff, "PL-E-01-07-01", "PL-E-01-08", 1, { sku: "T-B", lot: "B1", all: true }));
  assert.equal((await items(keeper, "PL-E-01-07")).items.length, 0, "ô khóa vẫn lấy hàng ra được"); n++;
  await fails("fn_move", mv(staff, "PL-E-01-08-01", "PL-E-01-07", 1, { sku: "T-B", lot: "B1" }), /đang khóa/);
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-07").locked, "hỏng nền"); n++;
  await call("fn_lane_lock", [lead, "8000", "PL-E-01-07", false, ""]);
  // biệt trữ: đưa vào ai cũng được, đưa ra phải là người duyệt
  await call("fn_move", mv(staff, "PL-E-01-08-01", "QT-HOAN", 1, { sku: "T-B", lot: "B1", cases: 0, loose: 4 }));
  await fails("fn_move", mv(staff, "QT-HOAN-01", "PL-E-01-08", 1, { sku: "T-B", lot: "B1", cases: 0, loose: 4 }), /thủ kho/);
  await call("fn_move", mv(keeper, "QT-HOAN-01", "PL-E-01-08", 1, { sku: "T-B", lot: "B1", cases: 0, loose: 4 }));
  // đếm: phiếu chờ duyệt chặn chuyển; biến động trong lúc đếm làm phiếu bị từ chối
  const rev = (await call("fn_lane_info", [staff, "8000", "PL-E-01-08"])).rev;
  await call("fn_move", mv(staff, "PL-E-01-08-01", "PL-E-01-08", 2, { sku: "T-B", lot: "B1", cases: 0, loose: 1 }));
  await fails("fn_count_submit", [staff, "8000", "PL-E-01-08", "[]", randomUUID(), rev, "COUNT"], /biến động/);
  await fails("fn_count_submit", [staff, "8000", "PL-E-01-08", "[]", randomUUID(), null, "EDIT"], /không có quyền/);
  const ed = await call("fn_count_submit", [lead, "8000", "PL-E-01-08", j([L({ sku: "T-B", lot: "B1", cases: 0, loose: 7 })]), randomUUID(), null, "EDIT"]);
  await fails("fn_move", mv(staff, "PL-E-01-08-01", "PL-E-01-09", 1, { sku: "T-B", lot: "B1" }), /chờ duyệt/);
  await fails("fn_putaway", recv(staff, "PL-E-01-08", 1, { sku: "T-B", lot: "B1" }), /chờ duyệt/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-08", 2], /chờ duyệt/);
  assert.equal((await call("fn_count_list", [keeper, "8000", "SUBMITTED", 1])).rows.find((x: { id: number }) => x.id === ed.id).kind, "EDIT"); n++;
  await call("fn_count_decide", [keeper, ed.id, true, null]);
  assert.deepEqual((await items(keeper, "PL-E-01-08")).items.map((x: { qty: number }) => x.qty), [7]); n++;
  assert.equal((await q("select count(*)::int c from stock_movements where bin_code like 'PL-E-01-08%' and type='OPENING'"))[0].c, 0, "ô đã có biến động thì lần duyệt đầu là điều chỉnh"); n++;
  // số vị trí sâu và sát cột
  await fails("fn_lane_depth", [lead, "8000", "PL-E-01-08", 2], /không có quyền/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-05", 1], /đang có hàng/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-05", 3], /đang có đúng/);
  const cells = async (lane: string) => q("select depth_no, gx, gy from bins where wh='8000' and lane_code=$1 order by depth_no", [lane]);
  const before = await cells("PL-E-01-09");
  await call("fn_lane_depth", [keeper, "8000", "PL-E-01-09", 2]);
  await call("fn_lane_depth", [keeper, "8000", "PL-E-01-09", 3]);
  assert.deepEqual(await cells("PL-E-01-09"), before, "bớt rồi thêm lại thì tọa độ như cũ"); n++;
  await call("fn_bin_pillar", [keeper, "8000", "PL-E-01-09", 3, true]);
  assert.deepEqual((await items(staff, "PL-E-01-09")).pillars.includes(3), true); n++;
  // thẻ kho
  const card = await call("fn_movement_list", [keeper, "8000", r1.docNo, 1, 100]);
  assert.deepEqual([card.total, card.rows[0].type, card.rows[0].change, card.rows[0].source], [1, "RECEIVE", 240, "FACTORY"]); n++;
  const pair = (await call("fn_movement_list", [keeper, "8000", m1.docNo, 1, 100])).rows;
  assert.deepEqual(pair.map((x: { change: number }) => x.change).sort(), [-73, 73].sort()); n++;
  await fails("fn_movement_list", [staff, "8000", "", 1, 10], /không có quyền/);
  await c.query("savepoint s"); await assert.rejects(c.query("delete from stock_ops"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  for (let i = 0; i < 5; i++) await call("fn_login_result", [staff, false]);
  assert.equal((await call("fn_login_lookup", ["t-staff"])).locked, true); n++;
  console.log(`ĐẠT ${n} kiểm tra`);
} finally { await c.query("rollback"); await c.end(); }
