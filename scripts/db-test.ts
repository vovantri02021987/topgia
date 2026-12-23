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
  assert.equal((await call("fn_self_approve_get", [admin])).on, true, "mặc định bật để chạy thử"); n++;
  await fails("fn_self_approve_set", [keeper, false], /không có quyền/);
  await call("fn_self_approve_set", [admin, false]); // các kiểm thử bên dưới theo quy định chạy thật: người đếm không tự duyệt
  await call("fn_sku_import", [admin, j([{ code: "t-a", name: "Khăn A", units_per_case: 24, cases_per_pallet: 24 }, { code: "T-B", name: "Khăn B", cases_per_pallet: 1 }, { code: "T-N", name: "Chưa có quy cách" }])]);
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới" }])]);
  assert.equal((await q("select units_per_case u from skus where code='T-A'"))[0].u, 24, "nạp lại không có cột quy cách thì giữ quy cách cũ"); n++;
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới", pack_spec: "  Lên chuyền " }, { code: "T-B", name: "Khăn B", pack_spec: "Dán đơn" }])]);
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới" }, { code: "T-B", name: "Khăn B", pack_spec: "  " }])]);
  assert.deepEqual((await q("select pack_spec p from skus where code in ('T-A','T-B') order by code")).map((r) => r.p), ["Lên chuyền", "Dán đơn"], "lưu quy cách đóng gói; nạp lại để trống thì giữ giá trị cũ"); n++;
  assert.deepEqual((await call("fn_sku_list", [staff, "lên chuyền", 1])).rows.map((r: { code: string }) => r.code), ["T-A"], "tìm được theo quy cách đóng gói"); n++;
  const find = async (text: string) => (await call("fn_sku_search", [staff, text])).rows.map((r: { code: string }) => r.code);
  assert.deepEqual(await find("KHAN a moi"), ["T-A"], "tìm tên không dấu, không phân biệt hoa thường"); n++;
  assert.deepEqual(await find("mới   KHĂN"), ["T-A"], "có dấu, đảo thứ tự từ, thừa khoảng trắng"); n++;
  assert.ok((await find("khăn".normalize("NFD") + " b")).includes("T-B"), "chữ dạng tổ hợp (dán từ máy Mac)"); n++; // danh mục thật có nhiều tên 'Khăn …' nên chỉ kiểm tra có mã thử
  assert.equal((await find("t-b"))[0], "T-B", "gõ mã vẫn ra, đúng mã đứng đầu"); n++;
  assert.deepEqual([await find(""), await find("khong ton tai"), await find("%")], [[], [], []]); n++;
  await fails("fn_sku_import", [staff, j([{ code: "T-C", name: "C" }])], /không có quyền/);
  await call("fn_assign_slots", [admin, "8000", j([{ lane: "pl-e-01-01-05", sku: "t-a" }])]);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PW-G-01-01-01", sku: "T-A" }])], /Chỉ gán/);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-H-03-01-01", sku: "T-A" }])], /Không có hàng/);
  const L = (o: object) => ({ depth: 1, sku: "T-A", lot: "l1", exp: "2028-01-01", pallets: 2, loose: 3, ...o });
  const submit = (u: number, lane: string, lines: object[], id = randomUUID()) => [u, "8000", lane, j(lines), id];
  await fails("fn_count_submit", submit(staff, "PL-XX", [L({})]), /Không có hàng/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ sku: "T-B" })]), /chỉ được chứa/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-06", [L({}), L({ depth: 2, sku: "T-B" })]), /tối đa 1 mã/);
  await fails("fn_count_submit", submit(staff, "PW-G-01-01-01", [L({}), L({ depth: 2, lot: "L2" })]), /1 lô/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ depth: 4 })]), /Vị trí pallet/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ pallets: 0, loose: 0 })]), /lớn hơn 0/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ pallets: -1, loose: 99 })]), /âm/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ sku: "NOPE" })]), /Không có SKU/);
  await fails("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({}), L({})]), /Trùng dòng/);
  const rid = randomUUID();
  const a = await call("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({})], rid));
  const again = await call("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({})], rid));
  assert.equal(again.id, a.id); assert.equal(again.repeat, true); n++;
  await fails("fn_count_submit", submit(keeper, "PL-E-01-01-05", [L({})]), /chờ duyệt/);
  const info = await call("fn_lane_info", [staff, "8000", "PL-E-01-01-05-02"]);
  assert.equal(info.code, "PL-E-01-01-05"); assert.equal(info.pending, true); assert.ok(!("qty" in info)); n++;
  await fails("fn_count_decide", [staff, a.id, true, null], /không có quyền/);
  const own = await call("fn_count_submit", submit(keeper, "PL-E-01-01-06", [L({})]));
  await fails("fn_count_decide", [keeper, own.id, true, null], /tự duyệt/);
  await call("fn_self_approve_set", [admin, true]);
  const sg = await call("fn_self_approve_get", [keeper]); assert.equal(sg.on, true); assert.equal(sg.canSet, false); assert.equal(sg.by, "T-ADMIN"); n++;
  await call("fn_count_decide", [keeper, own.id, false, "thử tự từ chối"]);
  assert.equal((await q("select count(*)::int c from audit_logs where action='COUNT_SELF_REJECT' and ref=(select doc_no from lane_counts where id=$1)", [own.id]))[0].c, 1, "tự duyệt có ghi nhật ký"); n++;
  await call("fn_self_approve_set", [admin, false]);
  await call("fn_count_submit", submit(keeper, "PL-E-01-01-06", [L({})]));
  await fails("fn_count_decide", [keeper, (await q("select id from lane_counts where lane_code='PL-E-01-01-06' and status='SUBMITTED'"))[0].id, true, null], /tự duyệt/);
  await fails("fn_count_decide", [keeper, a.id, false, " "], /lý do/);
  await call("fn_count_decide", [keeper, a.id, true, null]);
  await fails("fn_count_decide", [keeper, a.id, true, null], /đã được xử lý/);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 51); n++;
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-E-01-01-05", sku: "T-B" }])], /đang chứa mã hàng khác/);
  // đếm lại: đổi vị trí sâu và số lượng, rồi đếm hàng trống
  const b = await call("fn_count_submit", submit(staff, "PL-E-01-01-05", [L({ depth: 2, pallets: 1, loose: 0 })]));
  await call("fn_count_decide", [keeper, b.id, true, null]);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 24); n++;
  const e = await call("fn_count_submit", submit(staff, "PL-E-01-01-05", []));
  await call("fn_count_decide", [keeper, e.id, true, null]);
  assert.equal((await call("fn_stock_list", [keeper, "8000", "", 1, 100])).qty, 0); n++;
  const rj = await call("fn_count_submit", submit(staff, "PL-E-01-01-05", []));
  await call("fn_count_decide", [keeper, rj.id, false, "đếm lại"]);
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-01-05").count, "APPROVED", "từ chối phiếu đếm lại không xóa trạng thái đã chốt"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-01-05").bins[0].q, null); n++;
  await fails("fn_stock_list", [staff, "8000", "", 1, 10], /không có quyền/);
  await fails("fn_user_save", [admin, "T-ADMIN", "x", "STAFF", true, null], /chính mình/);
  await c.query("savepoint s"); await assert.rejects(c.query("delete from stock_movements"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  await call("fn_count_list", [keeper, "8000", "SUBMITTED", 1]); await call("fn_overview", [staff, "8000"]); await call("fn_labels", [admin, "8000", "PL-E-01"]); await call("fn_audit_list", [admin, 1]); await call("fn_lane_stock", [keeper, "8000", "PL-E-01-01-05"]); await call("fn_user_list", [admin]); await call("fn_sku_list", [staff, "", 1]);
  // kho 6000 (SG2): đủ vị trí theo file layout và tách biệt với kho 8000
  const [s2] = await q("select count(*)::int lanes, sum(depth) filter (where zone='PL')::int pl, sum(depth) filter (where zone='PW')::int pw, count(distinct rack)::int racks from lanes where wh='6000'");
  assert.deepEqual(s2, { lanes: 459, pl: 524, pw: 2772, racks: 21 }); n++;
  assert.equal((await q("select count(*)::int c from bins where wh='6000'"))[0].c, 3296); n++;
  assert.equal((await q("select name from warehouses where code='6000'"))[0].name, 'Kho SG 2'); n++;
  assert.equal((await q("select count(*)::int c from pg_proc where pronamespace='public'::regnamespace and prosrc like '%ị trí sâu%'"))[0].c, 0); n++;
  const depth = async (rack: string) => (await q("select count(*)::int l, sum(depth)::int b from lanes where wh='6000' and rack=$1", [rack]))[0];
  assert.deepEqual([await depth("PW-A-03"), await depth("PW-B-02"), await depth("PL-B-01")], [{ l: 42, b: 252 }, { l: 44, b: 644 }, { l: 18, b: 54 }]); n++;
  await fails("fn_assign_slots", [admin, "6000", j([{ lane: "PL-E-01-01-05", sku: "T-A" }])], /Không có hàng/);
  await fails("fn_assign_slots", [admin, "8000", j([{ lane: "PL-A-01-01-01", sku: "T-A" }])], /Không có hàng/);
  await call("fn_assign_slots", [admin, "6000", j([{ lane: "PL-A-01-01-01", sku: "T-A" }])]);
  const s = await call("fn_count_submit", [staff, "6000", "PL-A-01-01-01", j([L({ depth: 2 })]), randomUUID()]);
  await call("fn_count_decide", [keeper, s.id, true, null]);
  assert.deepEqual([(await call("fn_stock_list", [keeper, "6000", "", 1, 10])).qty, (await call("fn_stock_list", [keeper, "8000", "", 1, 10])).qty], [51, 0], "tồn hai kho tách biệt"); n++;
  assert.equal((await call("fn_count_list", [keeper, "8000", "APPROVED", 1])).rows.some((r: { lane: string }) => r.lane === "PL-A-01-01-01"), false); n++;
  assert.equal((await q("select data->>'wh' w from audit_logs where action='SLOT_ASSIGN' order by id desc limit 1"))[0].w, "6000"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  assert.equal((await call("fn_labels", [admin, "6000", "PL-A-02"])).length, 20); n++;
  // chuyển vị trí, cất hàng mới nhập, sửa hàng, sửa tồn, thẻ kho
  const lead = await user("T-LEAD", "LEAD"), qc = await user("T-QC", "QC");
  const items = (u: number, lane: string) => call("fn_lane_items", [u, "8000", lane]);
  const recv = (u: number, lane: string, depth: number, o: Partial<{ sku: string; lot: string; mfg: string | null; exp: string; pallets: number; loose: number; source: string; id: string }> = {}) =>
    [u, "8000", lane, depth, o.sku ?? "T-A", o.lot ?? "n1", o.mfg ?? null, o.exp ?? "2029-01-01", o.pallets ?? 10, o.loose ?? 0, o.source ?? "FACTORY", "PGH-01", o.id ?? randomUUID()];
  const mv = (u: number, from: string, lane: string, depth: number, o: Partial<{ sku: string; lot: string; pallets: number; loose: number; all: boolean; id: string }> = {}) =>
    [u, "8000", from, o.sku ?? "T-A", o.lot ?? "N1", lane, depth, o.pallets ?? 1, o.loose ?? 0, o.all ?? false, o.id ?? randomUUID()];
  await fails("fn_putaway", recv(qc, "PW-G-01-01-02", 14), /không có quyền/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 99), /Vị trí pallet/);
  await fails("fn_putaway", recv(staff, "QT-HOAN", 1), /biệt trữ/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { exp: "2020-01-01" }), /hết hạn/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { mfg: "2999-01-01", exp: "2999-02-01" }), /sản xuất không hợp lệ/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { pallets: 0 }), /lớn hơn 0/);
  await fails("fn_putaway", recv(staff, "PL-E-01-01-05", 1, { sku: "T-B" }), /chỉ được chứa/);
  const nid = randomUUID();
  const r1 = await call("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { id: nid }));
  assert.match(r1.docNo, /^NH-\d{8}-\d{6}$/); assert.equal(r1.qty, 240); n++;
  assert.equal((await call("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { id: nid }))).repeat, true); n++;
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 13, { lot: "N2" }), /1 lô/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 13, { exp: "2029-02-01" }), /NSX và HSD/);
  await fails("fn_putaway", recv(staff, "PW-G-01-01-02", 14, { exp: "2029-02-01" }), /NSX\/HSD khác/);
  // cất nhiều vị trí pallet cùng lúc: một giao dịch, mỗi vị trí một phiếu, lỗi một vị trí thì không vị trí nào được cất
  const many = (u: number, spots: object[], o: Partial<{ lot: string; exp: string; pallets: number; id: string }> = {}) =>
    [u, "8000", j(spots), "T-A", o.lot ?? "m1", null, o.exp ?? "2029-01-01", o.pallets ?? 1, 0, "FACTORY", "PGH-02", o.id ?? randomUUID()];
  const spots3 = [{ lane: "PW-G-01-01-09", depth: 14 }, { lane: "PW-G-01-01-09", depth: 13 }, { lane: "pw-g-01-01-10", depth: 14 }];
  await fails("fn_putaway_many", many(qc, spots3), /không có quyền/);
  await fails("fn_putaway_many", many(staff, []), /ít nhất một vị trí/);
  await fails("fn_putaway_many", many(staff, [spots3[0], spots3[0]]), /hai lần/);
  await fails("fn_putaway_many", many(staff, [spots3[0], { lane: "PW-G-01-01-10", depth: 99 }]), /Vị trí pallet/);
  await fails("fn_putaway_many", many(staff, [{ lane: "PW-G-01-01-02", depth: 13 }, spots3[0]], { lot: "N2" }), /1 lô/);
  await fails("fn_putaway_many", many(staff, Array.from({ length: 61 }, (_, i) => ({ lane: "PW-G-01-01-05", depth: i + 1 }))), /tối đa 60/);
  assert.equal((await items(lead, "PW-G-01-01-09")).items.length, 0); n++;
  const mid1 = randomUUID(), rm = await call("fn_putaway_many", many(staff, spots3, { id: mid1 }));
  assert.deepEqual([rm.count, rm.qty, rm.docs.length, rm.repeat], [3, null, 3, false]); n++;
  assert.deepEqual([(await items(lead, "PW-G-01-01-09")).items.map((x: { depth: number; qty: number }) => [x.depth, x.qty]).sort()], [[[13, 24], [14, 24]]]); n++;
  const rr = await call("fn_putaway_many", many(staff, spots3, { id: mid1 }));
  assert.deepEqual([rr.repeat, (await items(lead, "PW-G-01-01-09")).items.reduce((a: number, x: { qty: number }) => a + x.qty, 0)], [true, 48]); n++;
  // kiểm đếm mù: người không có quyền xem tồn không thấy số lượng
  assert.deepEqual([(await items(staff, "PW-G-01-01-02")).items[0].qty, (await items(lead, "PW-G-01-01-02-14")).items[0].qty], [null, 240]); n++;
  const FROM = "PW-G-01-01-02-14";
  await fails("fn_move", mv(qc, FROM, "PL-E-01-01-05", 1), /không có quyền/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-01-05", 1, { pallets: 11 }), /Không đủ hàng/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-01-05", 1, { pallets: 0 }), /lớn hơn 0/);
  await fails("fn_move", mv(staff, FROM, "PW-G-01-01-02", 14), /trùng vị trí đi/);
  await fails("fn_move", mv(staff, FROM, "PL-E-01-01-05", 1, { lot: "ZZ" }), /không có mã/);
  const mid = randomUUID();
  const m1 = await call("fn_move", mv(staff, FROM, "PL-E-01-01-05", 2, { pallets: 3, loose: 1, id: mid }));
  assert.equal(m1.qty, null, "không trả số lượng cho người đếm mù"); assert.equal(m1.to, "PL-E-01-01-05-02"); n++;
  assert.equal((await call("fn_move", mv(staff, FROM, "PL-E-01-01-05", 2, { pallets: 3, loose: 1, id: mid }))).repeat, true); n++;
  assert.deepEqual([(await items(keeper, "PL-E-01-01-05")).items[0].qty, (await items(keeper, "PW-G-01-01-02")).items[0].qty], [73, 167]); n++;
  // gợi ý hàng và nhắc FEFO
  await call("fn_putaway", recv(staff, "PW-G-01-01-03", 14, { lot: "OLD", exp: "2027-06-01" }));
  const sug = await call("fn_slot_suggest", [staff, "8000", "t-a", "n1"]);
  assert.deepEqual([sug[0].code, sug.some((x: { code: string; free: number }) => x.code === "PW-G-01-01-02" && x.free === 13)], ["PL-E-01-01-05", true]); n++;
  const m2 = await call("fn_move", mv(lead, FROM, "PL-E-01-01-05", 2, { pallets: 1 }));
  assert.deepEqual([m2.qty, m2.fefo.lane, m2.fefo.lot], [24, "PW-G-01-01-03", "OLD"]); n++;
  // PL: không trộn mã
  await call("fn_putaway", recv(staff, "PL-E-01-01-07", 1, { sku: "T-B", lot: "B1" }));
  await fails("fn_move", mv(staff, "PL-E-01-01-07-01", "PL-E-01-01-05", 1, { sku: "T-B", lot: "B1" }), /chỉ được chứa/);
  // danh sách mã được phép theo dãy PL + đối chiếu hàng đang đặt
  const rk = await call("fn_rack_skus", [staff, "8000", "PL-E-01"]);
  const rkRow = (c: string) => rk.rows.find((x: { code: string }) => x.code === c);
  assert.ok(rk.racks.includes("PL-E-01")); assert.deepEqual([rkRow("PL-E-01-01-05").sku, rkRow("PL-E-01-01-05").state, rkRow("PL-E-01-01-07").state === "unassigned" || rkRow("PL-E-01-01-07").state === "ok"], ["T-A", "ok", true]); n++;
  assert.deepEqual((await call("fn_rack_skus", [staff, "8000", ""])).rows, []); n++;
  await q("update lanes set sku_code='T-A' where wh='8000' and code='PL-E-01-01-07'");
  assert.equal((await call("fn_rack_skus", [staff, "8000", "PL-E-01"])).rows.find((x: { code: string }) => x.code === "PL-E-01-01-07").state, "wrong"); n++;
  await q("update lanes set sku_code=null where wh='8000' and code='PL-E-01-01-07'");
  // Vận hành khu PL: mỗi ô chọn đúng 1 mã được phép + mức lấp đầy 0/50/100, độc lập với tồn kho
  {
    const bd = () => call("fn_pl_board", [staff, "8000"]), bin = "PL-E-01-01-05-01";
    const mov0 = (await q("select count(*)::int c from stock_movements"))[0].c, qty0 = (await q("select coalesce(sum(qty),0)::int s from stock"))[0].s, b0 = await bd();
    assert.deepEqual(b0.lanes.find((l: { lane: string }) => l.lane === "PL-E-01-01-05").allowed.map((a: { sku: string; main: boolean }) => [a.sku, a.main]), [["T-A", true]]);
    assert.deepEqual(b0.can, { set: true, allow: false }); assert.equal(b0.kpi.half, 0); n += 2;
    await call("fn_pl_slot_set", [staff, "8000", bin, "t-a", 50]);
    const b1 = await bd(), s1 = b1.slots.find((x: { bin: string }) => x.bin === bin);
    assert.deepEqual([s1.sku, s1.fill, s1.by, b1.kpi.half - b0.kpi.half, b1.kpi.untouched - b0.kpi.untouched], ["T-A", 50, "T-STAFF", 1, -1]); n++;
    assert.ok(b1.kpi.rate > b0.kpi.rate, "tỷ lệ lấp đầy tăng khi có ô 50%"); n++;
    await fails("fn_pl_slot_set", [staff, "8000", bin, "T-A", 30], /0, 50 hoặc 100/);
    await fails("fn_pl_slot_set", [staff, "8000", bin, null, 50], /Chọn mã hàng/);
    await fails("fn_pl_slot_set", [staff, "8000", bin, "T-B", 100], /không nằm trong danh sách/);
    await fails("fn_pl_slot_set", [staff, "8000", "PL-E-01-01-07-01", "T-A", 100], /chưa được chỉ định/);
    await fails("fn_pl_slot_set", [staff, "8000", "PW-G-01-01-03-01", "T-A", 100], /khu PL/);
    await fails("fn_pl_slot_set", [staff, "8000", "PL-X-99-01-01-01", "T-A", 100], /Không có vị trí/);
    // mã thêm: cần quyền gán mã, hàng phải có mã chính, phải cùng nhóm hàng với mã chính
    await fails("fn_pl_allow_set", [staff, "8000", "PL-E-01-01-05", j(["T-B"])], /không có quyền/);
    await fails("fn_pl_allow_set", [admin, "8000", "PL-E-01-01-07", j(["T-B"])], /chưa có mã chính/);
    await fails("fn_pl_allow_set", [admin, "8000", "PW-G-01-01-03", j(["T-B"])], /khu PL/);
    await call("fn_sku_set_category", [admin, j(["T-N"]), "Quà tặng"]);
    await fails("fn_pl_allow_set", [admin, "8000", "PL-E-01-01-05", j(["T-N"])], /khác nhóm/);
    await fails("fn_pl_allow_set", [admin, "8000", "PL-E-01-01-05", j(["KHONG-CO"])], /không có trong danh mục/);
    const al2 = await call("fn_pl_allow_set", [admin, "8000", "PL-E-01-01-05", j(["T-B", "t-b", "T-A"])]);
    assert.deepEqual(al2.map((a: { sku: string }) => a.sku), ["T-A", "T-B"]); n++;
    await call("fn_pl_slot_set", [staff, "8000", bin, "T-B", 100]);
    assert.equal((await q("select count(*)::int c from pl_slot_state where bin_code=$1", [bin]))[0].c, 1, "mỗi ô chỉ giữ một mã"); n++;
    // bỏ mã thêm: ô đang ghi mã đó bị đánh dấu sai mã quy định
    await call("fn_pl_allow_set", [admin, "8000", "PL-E-01-01-05", "[]"]);
    const b2 = await bd();
    assert.deepEqual([b2.kpi.wrong, b2.slots.find((x: { bin: string }) => x.bin === bin).wrong], [1, true]); n++;
    // 0% giữ mã = hết hàng chờ châm; 0% bỏ mã = ô trống
    await call("fn_pl_slot_set", [staff, "8000", bin, "T-A", 0]);
    const b3 = await bd();
    assert.deepEqual([b3.kpi.wrong, b3.kpi.refill, b3.refill.map((r: { bin: string }) => r.bin)], [0, 1, [bin]]); n++;
    await call("fn_pl_slot_set", [staff, "8000", bin, null, 0]);
    assert.deepEqual([(await bd()).kpi.refill, (await bd()).kpi.empty], [0, b0.kpi.empty]); n++;
    // hàng khóa thì không cập nhật được
    await q("update lanes set locked_note='hỏng nền' where wh='8000' and code='PL-E-01-01-05'");
    await fails("fn_pl_slot_set", [staff, "8000", bin, "T-A", 100], /đang khóa/);
    await q("update lanes set locked_note=null where wh='8000' and code='PL-E-01-01-05'");
    // không đụng tồn kho, thẻ kho; có ghi nhật ký
    assert.deepEqual([(await q("select count(*)::int c from stock_movements"))[0].c, (await q("select coalesce(sum(qty),0)::int s from stock"))[0].s], [mov0, qty0]); n++;
    assert.ok((await q("select count(*)::int c from audit_logs where action in ('PL_SLOT','PL_ALLOW')"))[0].c >= 6); n++;
    // kho khác không lẫn dữ liệu
    assert.equal((await call("fn_pl_board", [staff, "6000"])).slots.length, 0); n++;
  }
  // khóa hàng
  await fails("fn_lane_lock", [staff, "8000", "PL-E-01-01-07", true, "x"], /không có quyền/);
  await fails("fn_lane_lock", [lead, "8000", "PL-E-01-01-07", true, " "], /lý do/);
  const capPL = async (wh = "8000", zone = "PL") => (await call("fn_capacity", [keeper])).find((x: { wh: string; zone: string }) => x.wh === wh && x.zone === zone);
  const sum = (x: { occupied: number; empty: number; locked: number }) => x.occupied + x.empty + x.locked;
  const b0 = await capPL();
  assert.equal(b0.bins, 549); assert.equal(sum(b0), 549); assert.equal((await capPL("8000", "PW")).bins, 1540); n += 3;
  assert.equal(await call("fn_capacity", [staff]), null, "nhân viên đếm mù không thấy hàng trống hay đầy"); n++;
  const occ = (await q("select count(*)::int c from stock s join bins b on b.wh=s.wh and b.code=s.bin_code join lanes l on l.wh=b.wh and l.code=b.lane_code where l.wh='8000' and l.zone='PL' and l.locked_note is null"))[0].c;
  assert.equal(b0.occupied, occ, "KPI có hàng khớp tồn thực"); n++;
  await call("fn_lane_lock", [lead, "8000", "PL-E-01-01-07", true, "hỏng nền"]);
  const dep = (await q("select depth d from lanes where wh='8000' and code='PL-E-01-01-07'"))[0].d;
  const b1 = await capPL();
  assert.equal(b1.locked, b0.locked + dep); assert.equal(sum(b1), 549, "khóa hàng: chuyển từ có hàng/trống sang đang khóa"); n += 2;
  await fails("fn_putaway", recv(staff, "PL-E-01-01-07", 2, { sku: "T-B", lot: "B1" }), /đang khóa/);
  await call("fn_move", mv(staff, "PL-E-01-01-07-01", "PL-E-01-01-08", 1, { sku: "T-B", lot: "B1", all: true }));
  assert.equal((await items(keeper, "PL-E-01-01-07")).items.length, 0, "hàng khóa vẫn lấy hàng ra được"); n++;
  await fails("fn_move", mv(staff, "PL-E-01-01-08-01", "PL-E-01-01-07", 1, { sku: "T-B", lot: "B1" }), /đang khóa/);
  assert.equal((await call("fn_map", [staff, "8000"])).find((l: { code: string }) => l.code === "PL-E-01-01-07").locked, "hỏng nền"); n++;
  await call("fn_lane_lock", [lead, "8000", "PL-E-01-01-07", false, ""]);
  // biệt trữ: đưa vào ai cũng được, đưa ra phải là người duyệt
  await call("fn_move", mv(staff, "PL-E-01-01-08-01", "QT-HOAN", 1, { sku: "T-B", lot: "B1", pallets: 0, loose: 4 }));
  await fails("fn_move", mv(staff, "QT-HOAN-01", "PL-E-01-01-08", 1, { sku: "T-B", lot: "B1", pallets: 0, loose: 4 }), /thủ kho/);
  await call("fn_move", mv(keeper, "QT-HOAN-01", "PL-E-01-01-08", 1, { sku: "T-B", lot: "B1", pallets: 0, loose: 4 }));
  // đếm: phiếu chờ duyệt chặn chuyển; biến động trong lúc đếm làm phiếu bị từ chối
  const rev = (await call("fn_lane_info", [staff, "8000", "PL-E-01-01-08"])).rev;
  await call("fn_move", mv(staff, "PL-E-01-01-08-01", "PL-E-01-01-08", 2, { sku: "T-B", lot: "B1", pallets: 0, loose: 1 }));
  await fails("fn_count_submit", [staff, "8000", "PL-E-01-01-08", "[]", randomUUID(), rev, "COUNT"], /biến động/);
  await fails("fn_count_submit", [staff, "8000", "PL-E-01-01-08", "[]", randomUUID(), null, "EDIT"], /không có quyền/);
  const ed = await call("fn_count_submit", [lead, "8000", "PL-E-01-01-08", j([L({ sku: "T-B", lot: "B1", pallets: 0, loose: 7 })]), randomUUID(), null, "EDIT"]);
  await fails("fn_move", mv(staff, "PL-E-01-01-08-01", "PL-E-01-01-09", 1, { sku: "T-B", lot: "B1" }), /chờ duyệt/);
  await fails("fn_putaway", recv(staff, "PL-E-01-01-08", 1, { sku: "T-B", lot: "B1" }), /chờ duyệt/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-01-08", 2], /chờ duyệt/);
  assert.equal((await call("fn_count_list", [keeper, "8000", "SUBMITTED", 1])).rows.find((x: { id: number }) => x.id === ed.id).kind, "EDIT"); n++;
  await call("fn_count_decide", [keeper, ed.id, true, null]);
  assert.deepEqual((await items(keeper, "PL-E-01-01-08")).items.map((x: { qty: number }) => x.qty), [7]); n++;
  assert.equal((await q("select count(*)::int c from stock_movements where bin_code like 'PL-E-01-01-08%' and type='OPENING'"))[0].c, 0, "hàng đã có biến động thì lần duyệt đầu là điều chỉnh"); n++;
  // số vị trí sâu và sát cột
  await fails("fn_lane_depth", [lead, "8000", "PL-E-01-01-08", 2], /không có quyền/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-01-05", 1], /đang có hàng/);
  await fails("fn_lane_depth", [keeper, "8000", "PL-E-01-01-05", 3], /đang có đúng/);
  const cells = async (lane: string) => q("select depth_no, gx, gy from bins where wh='8000' and lane_code=$1 order by depth_no", [lane]);
  const before = await cells("PL-E-01-01-09");
  await call("fn_lane_depth", [keeper, "8000", "PL-E-01-01-09", 2]);
  await call("fn_lane_depth", [keeper, "8000", "PL-E-01-01-09", 3]);
  assert.deepEqual(await cells("PL-E-01-01-09"), before, "bớt rồi thêm lại thì tọa độ như cũ"); n++;
  await call("fn_bin_pillar", [keeper, "8000", "PL-E-01-01-09", 3, true]);
  assert.deepEqual((await items(staff, "PL-E-01-01-09")).pillars.includes(3), true); n++;
  // thẻ kho
  const card = await call("fn_movement_list", [keeper, "8000", r1.docNo, 1, 100]);
  assert.deepEqual([card.total, card.rows[0].type, card.rows[0].change, card.rows[0].source], [1, "RECEIVE", 240, "FACTORY"]); n++;
  const pair = (await call("fn_movement_list", [keeper, "8000", m1.docNo, 1, 100])).rows;
  assert.deepEqual(pair.map((x: { change: number }) => x.change).sort(), [-73, 73].sort()); n++;
  await fails("fn_movement_list", [staff, "8000", "", 1, 10], /không có quyền/);
  await c.query("savepoint s"); await assert.rejects(c.query("delete from stock_ops"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  // nhập theo pallet nguyên + thùng/kiện lẻ; hạn dùng không bắt buộc
  const put = (lane: string, depth: number, sku: string, lot: string, mfg: string | null, pallets: number, loose: number) =>
    [staff, "8000", lane, depth, sku, lot, mfg, null, pallets, loose, "FACTORY", "", randomUUID()];
  await fails("fn_putaway", put("PW-G-01-01-04", 14, "T-N", "P1", null, 1, 0), /chưa có quy cách xếp pallet/);
  assert.equal((await call("fn_putaway", put("PW-G-01-01-04", 14, "T-N", "P1", null, 0, 5))).qty, 5, "chưa có quy cách vẫn nhập được thùng lẻ"); n++;
  assert.equal((await call("fn_putaway", put("PW-G-01-01-05", 14, "T-A", "P2", null, 2, 5))).qty, 53, "2 pallet x 24 + 5 lẻ"); n++;
  assert.equal((await q("select exp_date e from stock where lot_code='P2'"))[0].e, null); n++;
  await call("fn_putaway", put("PW-G-01-01-05", 13, "T-A", "P2", "2026-01-10", 1, 0));
  await fails("fn_putaway", put("PW-G-01-01-05", 12, "T-A", "P2", "2026-02-10", 1, 0), /NSX và HSD/);
  await call("fn_sku_import", [admin, j([{ code: "T-A", name: "Khăn A mới", shelf_life_days: 365 }])]);
  await call("fn_putaway", put("PW-G-01-01-06", 14, "T-A", "P3", "2026-01-10", 1, 0));
  assert.equal((await q("select to_char(exp_date,'YYYY-MM-DD') e from stock where lot_code='P3'"))[0].e, "2027-01-10", "suy hạn dùng từ NSX"); n++;
  await call("fn_move", mv(staff, "PW-G-01-01-05-14", "PL-E-01-01-10", 1, { lot: "P2", pallets: 1, loose: 1 }));
  assert.equal((await items(keeper, "PL-E-01-01-10")).items[0].qty, 25); n++;
  assert.equal((await items(keeper, "PL-E-01-01-10")).items[0].perPallet, 24); n++;
  await fails("fn_move", mv(staff, "PW-G-01-01-04-14", "PL-E-01-01-11", 1, { sku: "T-N", lot: "P1", pallets: 1, loose: 0 }), /chưa có quy cách xếp pallet/);
  const noExp = { depth: 1, sku: "T-A", lot: "p4", pallets: 3, loose: 2 };
  await fails("fn_count_submit", [staff, "8000", "PL-E-01-01-11", j([{ ...noExp, pallets: undefined, cases: 3 }]), randomUUID()], /tải lại trang/);
  const pc = await call("fn_count_submit", [staff, "8000", "PL-E-01-01-11", j([noExp, { ...noExp, depth: 2, mfg: "2026-01-10" }]), randomUUID()]);
  await call("fn_count_decide", [keeper, pc.id, true, null]);
  assert.deepEqual((await items(keeper, "PL-E-01-01-11")).items.map((x: { qty: number }) => x.qty), [74, 74]); n++;
  assert.equal((await call("fn_stock_list", [keeper, "8000", "P1", 1, 10])).rows[0].days, null); n++;
  assert.deepEqual([(await call("fn_sku_search", [staff, "T-A"])).rows[0].perPallet, (await call("fn_sku_get", [staff, "T-N"])).perPallet], [24, null]); n++;
  assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  // số lô không bắt buộc
  {
    const rows = (lane: string) => q("select s.lot_code l, b.depth_no d, s.qty, to_char(s.mfg_date,'YYYY-MM-DD') m from stock s join bins b on b.wh=s.wh and b.code=s.bin_code where b.wh='8000' and b.lane_code=$1 order by b.depth_no, s.lot_code", [lane]);
    const count = async (lane: string, lines: object[]) => {
      const p = await call("fn_count_submit", [staff, "8000", lane, j(lines), randomUUID()]);
      await call("fn_count_decide", [keeper, p.id, true, null]);
      return rows(lane);
    };
    const line = (o: object) => ({ depth: 1, sku: "T-A", lot: "", pallets: 0, loose: 5, ...o });
    await call("fn_putaway", put("PW-G-01-01-08", 14, "T-A", "", null, 0, 5));
    assert.deepEqual((await rows("PW-G-01-01-08")).map((r) => [r.l, r.qty]), [["", 5]], "cất hàng không ghi lô"); n++;
    await fails("fn_putaway", put("PW-G-01-01-08", 13, "T-A", "LX", null, 0, 1), /lô khác/);
    await call("fn_move", mv(staff, "PW-G-01-01-08-14", "PL-E-01-01-12", 1, { lot: "", pallets: 0, loose: 2 }));
    assert.deepEqual((await rows("PL-E-01-01-12")).map((r) => [r.l, r.qty]), [["", 2]], "chuyển hàng không ghi lô"); n++;
    assert.deepEqual((await count("PL-E-01-01-13", [line({})])).map((r) => r.l), [""], "đếm hàng trống, không ghi lô"); n++;
    await count("PL-E-01-01-14", [line({ lot: "AA", mfg: "2026-01-10" })]);
    assert.deepEqual((await count("PL-E-01-01-14", [line({ loose: 7 })])).map((r) => [r.l, r.qty, r.m]), [["AA", 7, "2026-01-10"]], "đếm mù bỏ trống thì giữ lô và NSX đang ghi"); n++;
    assert.deepEqual((await count("PL-E-01-01-14", [line({}), line({ depth: 2 })])).map((r) => [r.d, r.l]), [[1, "AA"], [2, "AA"]], "hai dòng trống cùng mã đều giữ lô"); n++;
    assert.deepEqual((await count("PL-E-01-01-14", [line({}), line({ depth: 2, lot: "BB" })])).map((r) => [r.d, r.l]), [[1, ""], [2, "BB"]], "người đếm có ghi lô khác thì không đoán"); n++;
    await count("PL-E-01-01-14", [line({ lot: "AA" }), line({ depth: 2, lot: "BB" })]);
    assert.deepEqual((await count("PL-E-01-01-14", [line({}), line({ depth: 3 })])).map((r) => [r.d, r.l]), [[1, "AA"], [3, ""]], "đúng vị trí thì giữ lô, hàng có 2 lô thì để trống"); n++;
    await fails("fn_count_submit", [staff, "8000", "PL-E-01-01-13", j([line({}), line({})]), randomUUID()], /không ghi/);
    assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  }
  // đợt kiểm kê: tạo theo dãy, giao việc, đếm mù, đếm lại, duyệt hàng khớp, chốt
  {
    const lead2 = await user("T-LEAD2", "LEAD"), staff2 = await user("T-STAFF2", "STAFF");
    await fails("fn_stocktake_create", [staff, "8000", "x", j(["PL-G-01"])], /không có quyền/);
    await fails("fn_stocktake_create", [keeper, "8000", "x", j([])], /ít nhất một dãy/);
    await fails("fn_stocktake_create", [keeper, "8000", " ", j(["PL-G-01"])], /tên đợt/);
    await fails("fn_stocktake_create", [keeper, "8000", "x", j(["KHONG"])], /không có hàng/);
    const lanes = (await q("select code from lanes where wh='8000' and rack='PL-G-01' order by code")).map((r) => r.code as string);
    const [l1, l2, l3, l4] = lanes;
    // tồn có sẵn ở l1 (có NSX) và l2, đếm trước khi vào đợt
    for (const lane of [l1, l2]) {
      const p = await call("fn_count_submit", [staff, "8000", lane, j([{ depth: 1, sku: "T-A", lot: "KK", mfg: "2026-01-10", pallets: 1, loose: 0 }]), randomUUID()]);
      await fails("fn_stocktake_create", [keeper, "8000", "x", j(["PL-G-01"])], /đang chờ/);
      await call("fn_count_decide", [keeper, p.id, true, null]);
    }
    const st = await call("fn_stocktake_create", [lead2, "8000", "Đợt thử", j(["pl-g-01"])]);
    assert.equal(st.lanes, lanes.length); assert.match(st.docNo, /^KK-/); n++;
    await fails("fn_stocktake_create", [keeper, "8000", "trùng", j(["PL-G-01"])], /chưa chốt/);
    await fails("fn_stocktake_assign", [staff, st.id, j([l1]), staff], /không có quyền/);
    await fails("fn_stocktake_assign", [keeper, st.id, j(["PL-E-01-01-05"]), staff], /ít nhất một hàng/);
    await call("fn_stocktake_assign", [keeper, st.id, j([l1, l2]), staff]);
    const mineTasks = await call("fn_stocktake_tasks", [staff, "8000"]);
    assert.deepEqual([mineTasks.total, mineTasks.mine, mineTasks.rows[0].lane, "system" in mineTasks.rows[0]], [lanes.length, 2, l1, false]); n++;
    assert.equal((await call("fn_stocktake_tasks", [staff2, "8000"])).total, lanes.length - 2); n++;
    const blind = (lane: string, u: number, lines: object[]) => [u, "8000", lane, j(lines), randomUUID()];
    const same = { depth: 1, sku: "T-A", lot: "kk", pallets: 1, loose: 0 };
    await fails("fn_count_submit", blind(l1, staff2, [same]), /đã giao cho/);
    await fails("fn_count_submit", [lead2, "8000", l1, j([same]), randomUUID(), null, "EDIT"], /đếm mù/);
    const k1 = await call("fn_count_submit", blind(l1, staff, [same]));
    const k2 = await call("fn_count_submit", blind(l2, staff, [{ ...same, pallets: 0, loose: 20 }]));
    await call("fn_count_submit", blind(l3, staff2, [])); // hàng trống, chưa từng có tồn = đầu kỳ
    let d = await call("fn_stocktake_get", [keeper, st.id]);
    const at = (lane: string) => d.lanes.find((x: { lane: string }) => x.lane === lane);
    assert.deepEqual([at(l1).state, at(l1).diff, at(l2).diff, at(l3).opening, at(l4).state], ["PENDING", false, true, true, "TODO"]); n++;
    assert.deepEqual(at(l2).lines.map((x: { system: number; count: number }) => [x.system, x.count]), [[24, 20]]); n++;
    await fails("fn_stocktake_get", [staff, st.id], /không có quyền/);
    await fails("fn_stocktake_close", [keeper, st.id, "x"], /chờ duyệt/);
    // yêu cầu đếm lại hàng lệch
    await call("fn_count_decide", [keeper, k2.id, false, "đếm lại lớp trong"]);
    const re = await call("fn_stocktake_tasks", [staff, "8000"]);
    assert.deepEqual([re.rows[0].lane, re.rows[0].recount, re.rows[0].note], [l2, true, "đếm lại lớp trong"]); n++;
    await fails("fn_stocktake_approve_matched", [lead2, st.id], /không có quyền/);
    assert.deepEqual(await call("fn_stocktake_approve_matched", [keeper, st.id]), { approved: 2, own: 0 }); n++;
    assert.equal((await q("select to_char(mfg_date,'YYYY-MM-DD') m from stock s join bins b on b.wh=s.wh and b.code=s.bin_code where b.wh='8000' and b.lane_code=$1", [l1]))[0].m, "2026-01-10", "đếm mù không nhập NSX thì không mất NSX cũ"); n++;
    const k3 = await call("fn_count_submit", blind(l2, staff, [{ ...same, pallets: 0, loose: 22 }]));
    const own = await call("fn_count_submit", blind(l4, keeper, []));
    assert.deepEqual(await call("fn_stocktake_approve_matched", [keeper, st.id]), { approved: 0, own: 1 }); n++;
    await call("fn_count_decide", [admin, own.id, true, null]);
    await call("fn_count_decide", [keeper, k3.id, true, null]);
    d = await call("fn_stocktake_get", [keeper, st.id]);
    assert.deepEqual([at(l2).rounds, at(l2).state, d.sum.done, d.sum.checked, d.sum.matched, d.sum.diff, d.sum.opening], [2, "DONE", 4, 2, 1, 1, 2]); n++;
    assert.deepEqual(at(l2).lines.map((x: { system: number; count: number }) => [x.system, x.count]), [[24, 22]], "giữ được tồn hệ thống trước khi duyệt"); n++;
    assert.equal(at(l1).countId, k1.id); n++;
    await fails("fn_stocktake_close", [keeper, st.id, " "], /ghi lý do/);
    assert.equal((await call("fn_stocktake_close", [keeper, st.id, "thử"])).left, lanes.length - 4); n++;
    await fails("fn_stocktake_assign", [keeper, st.id, j([l1]), null], /đã chốt/);
    await fails("fn_stocktake_close", [keeper, st.id, "x"], /đã chốt/);
    // chốt rồi thì hàng đếm bình thường trở lại, không gắn vào đợt cũ
    const after = await call("fn_count_submit", blind(l1, staff2, [same]));
    assert.equal((await q("select stocktake_id s from lane_counts where id=$1", [after.id]))[0].s, null); n++;
    await call("fn_count_decide", [keeper, after.id, false, "dọn"]);
    assert.equal((await call("fn_stocktake_list", [keeper, "8000"])).rows[0].status, "CLOSED"); n++;
    assert.equal((await call("fn_stocktake_list", [keeper, "6000"])).rows.length, 0); n++;
    assert.deepEqual(Object.values(await call("fn_check_invariants", [])), [0, 0, 0, 0, 0]); n++;
  }
  { // Chốt ca TMĐT (db/029)
    const lead = await user("T-LEAD3", "LEAD"), data = await user("T-DATA", "DATA");
    const today = (await q("select (now() at time zone 'Asia/Ho_Chi_Minh')::date::text d"))[0].d as string;
    const hourVN = (await q("select extract(hour from now() at time zone 'Asia/Ho_Chi_Minh')::int h"))[0].h as number;
    const day = hourVN >= 7 ? today : (await q("select ((now() at time zone 'Asia/Ho_Chi_Minh')::date - 1)::text d"))[0].d as string;
    const S = (o: object = {}) => ({ day, no: 1, sale: false, handed: 900, not_scanned: 80, not_shipped: 20, kdpp_waiting: 5, kdpp_overdue: 2, kdpp_soon: 1,
      kdpp_overdue_ids: ["SO-1", "SO-2"], by_carrier: { "J&T": 60, "GHN": 40 }, note: " giao chậm do mưa ", file_name: "x.xlsx", file_rows: 1500, file_orders: 1000, data_until: day + " 15:30:00", ...o });
    await fails("fn_shift_close", [staff, "8000", j(S()), randomUUID()], /không có quyền/);
    await fails("fn_shift_close", [data, "8000", j(S()), randomUUID()], /không có quyền/);
    await fails("fn_shift_close", [lead, "9999", j(S()), randomUUID()], /Không có kho/);
    await fails("fn_shift_close", [lead, "8000", j(S({ no: 3 })), randomUUID()], /ca 1 hoặc ca 2/);
    await fails("fn_shift_close", [lead, "8000", j(S({ day: "2020-01-01" })), randomUUID()], /7 ngày/);
    await fails("fn_shift_close", [lead, "8000", j(S({ handed: -1 })), randomUUID()], /không hợp lệ/);
    await fails("fn_shift_close", [lead, "8000", j(S({ handed: null })), randomUUID()], /Thiếu số liệu/);
    await fails("fn_shift_close", [lead, "8000", j(S({ kdpp_overdue: 9 })), randomUUID()], /không hợp lệ/);
    await fails("fn_shift_close", [lead, "8000", j(S({ kdpp_overdue_ids: Array.from({ length: 301 }, (_, i) => "SO" + i) })), randomUUID()], /tối đa 300/);
    await fails("fn_shift_close", [lead, "8000", j(S({ by_carrier: { x: "a" } })), randomUUID()], /ĐVVC/);
    const rq = randomUUID(), sc = await call("fn_shift_close", [lead, "8000", j(S()), rq]);
    assert.equal(sc.repeat, false);
    assert.deepEqual([(await call("fn_shift_close", [lead, "8000", j(S()), rq])).id, (await call("fn_shift_close", [lead, "8000", j(S()), rq])).repeat], [sc.id, true], "bấm lại không tạo bản ghi trùng"); n++;
    await call("fn_shift_close", [lead, "8000", j(S({ handed: 950, not_scanned: 30, sale: true })), randomUUID()]);
    const ls = await call("fn_shift_list", [data, "8000", 1, null]);
    assert.deepEqual([ls.total, ls.can.close, ls.rows[0].handed, ls.rows[0].total, Number(ls.rows[0].rate), ls.rows[1].note, ls.rows[1].by], [2, false, 950, 1000, 0.95, "giao chậm do mưa", "T-LEAD3"]); n++;
    assert.deepEqual([ls.rows[1].starts_at.slice(11, 16), ls.rows[1].ends_at.slice(11, 16), ls.rows[0].ends_at.slice(11, 16)], ["07:00", "16:00", "19:00"], "khung ca thường 07–16h, ngày sale 07–19h"); n++;
    assert.deepEqual((await q("select ends_at::text e from fn_shift_window('2026-12-12', 2, true)"))[0].e, "2026-12-13 07:00:00", "ca 2 ngày sale kết thúc 7h sáng hôm sau"); n++;
    assert.equal((await call("fn_shift_list", [lead, "6000", 1, null])).total, 0); n++;
    await fails("fn_shift_list", [staff, "8000", 1, null], /không có quyền/);
    await c.query("savepoint s"); await assert.rejects(q("update shift_closes set handed = 1"), /không được sửa/); await c.query("rollback to savepoint s"); n++;
    const au = await call("fn_audit_list", [admin, 1, lead, "SHIFT_CLOSE", day, day]);
    assert.deepEqual([au.total, au.rows[0].action, au.by_user[0].name, au.by_user[0].n], [2, "SHIFT_CLOSE", "T-LEAD3", 2], "lọc nhật ký theo người và thao tác"); n++;
    assert.equal((await call("fn_audit_list", [admin, 1, lead, null, "2020-01-01", "2020-01-02"])).total, 0); n++;
    await fails("fn_audit_list", [lead, 1], /không có quyền/);
  }
  for (let i = 0; i < 5; i++) await call("fn_login_result", [staff, false]);
  assert.equal((await call("fn_login_lookup", ["t-staff"])).locked, true); n++;
  { // trung bình bán/ngày (migration 037)
    const row = (o: object) => ({ sku: "T-A", normal: 7.5, d7: 9, d30: 8, all: 6.25, ...o });
    await fails("fn_sku_sales_set", [staff, "2026-12-20", j([row({})])], /không có quyền/);
    await fails("fn_sku_sales_set", [admin, "2026-12-20", j([row({ sku: "KHONG-CO" })])], /Không có mã hàng: KHONG-CO/);
    await fails("fn_sku_sales_set", [admin, "2026-12-20", j([row({}), row({ sku: "T-B", d7: -1 })])], /không âm/);
    await fails("fn_sku_sales_set", [admin, "2099-01-01", j([row({})])], /Ngày số liệu/);
    assert.equal((await q("select count(*)::int c from sku_sales_avg where sku_code in ('T-A','T-B')"))[0].c, 0, "sai một dòng thì không dòng nào được lưu"); n++;
    assert.equal((await call("fn_sku_sales_set", [admin, "2026-12-20", j([row({}), row({ sku: "T-B", normal: 0 })])])).count, 2); n++;
    await call("fn_sku_sales_set", [admin, "2026-12-21", j([row({ normal: 10 })])]);
    assert.deepEqual((await q("select avg_normal::float a, as_of::text d from sku_sales_avg where sku_code='T-A'"))[0], { a: 10, d: "2026-12-21" }, "nạp lại thì ghi đè"); n++;
    await call("fn_sku_safety_set", [admin, "8000", j([{ sku: "T-A", qty: 5 }])]);
    const r = (await call("fn_stock_by_sku", [admin, "8000", "T-A", null, 1, 20])).rows.find((x: { sku: string }) => x.sku === "T-A");
    assert.deepEqual([Number(r.avg_normal), Number(r.avg_7d), r.sales_as_of, r.total_qty], [10, 9, "2026-12-21", r.total_qty], "thẻ Tồn theo SKU trả TB bán và ngày số liệu"); n++;
  }
  { // gộp hai kho (migration 038): 'ALL' = SG2 + 8000
    const t = async (fn: string, wh: string) => (await call(fn, fn === "fn_stock_list" ? [admin, wh, "", 1, 20000] : [admin, wh, "", 1, 20000])).total as number;
    assert.equal(await t("fn_stock_list", "ALL"), (await t("fn_stock_list", "8000")) + (await t("fn_stock_list", "6000")), "tồn theo vị trí gộp = tổng hai kho"); n++;
    assert.equal(await t("fn_movement_list", "ALL"), (await t("fn_movement_list", "8000")) + (await t("fn_movement_list", "6000")), "thẻ kho gộp = tổng hai kho"); n++;
    assert.ok((await call("fn_stock_list", [admin, "ALL", "", 1, 20])).rows.every((x: { wh: string }) => ["8000", "6000"].includes(x.wh)), "mỗi dòng có mã kho"); n++;
    const free = (await q("select l.code from lanes l where l.wh='6000' and l.zone='PL' and l.sku_code is null and not exists (select 1 from stock s join bins b on b.wh=s.wh and b.code=s.bin_code where b.wh=l.wh and b.lane_code=l.code) order by l.code limit 1"))[0].code as string;
    await call("fn_assign_slots", [admin, "ALL", j([{ lane: "PL-E-01-01-05", sku: "T-A" }, { lane: free.toLowerCase(), sku: "T-B" }])]);
    assert.deepEqual((await q("select wh, sku_code s from lanes where code in ('PL-E-01-01-05', $1) order by wh", [free])).map((r) => `${r.wh}:${r.s}`), ["6000:T-B", "8000:T-A"], "gán ô tự nhận kho theo mã ô"); n++;
    await fails("fn_assign_slots", [admin, "ALL", j([{ lane: "KHONG-CO-O", sku: "T-A" }])], /Không có hàng/);
    await call("fn_assign_slots", [admin, "ALL", j([{ lane: free, sku: null }])]);
    await call("fn_sku_safety_set", [admin, "6000", j([{ sku: "T-A", qty: 3 }])]);
    const sf = async () => Number((await call("fn_stock_by_sku", [admin, "ALL", "T-A", null, 1, 20])).rows.find((x: { sku: string }) => x.sku === "T-A").safety);
    assert.equal(await sf(), 8, "tồn an toàn gộp = cộng hai kho (5 + 3)"); n++;
    await call("fn_sku_safety_set", [admin, "ALL", j([{ sku: "T-A", qty: 77 }])]);
    assert.deepEqual((await q("select wh, qty from sku_safety where sku_code='T-A'")).map((r) => `${r.wh}:${r.qty}`), ["8000:77"], "đặt mức chung lưu ở kho 8000, bỏ dòng kho khác"); n++;
    assert.equal(await sf(), 77); n++;
    await call("fn_sku_safety_set", [admin, "ALL", j([{ sku: "T-A", qty: null }])]);
    assert.equal((await q("select count(*)::int c from sku_safety where sku_code='T-A'"))[0].c, 0, "bỏ khai báo xóa ở mọi kho"); n++;
  }
  console.log(`ĐẠT ${n} kiểm tra`);
} finally { await c.query("rollback"); await c.end(); }
