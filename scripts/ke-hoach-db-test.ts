// Kiểm thử nghiệp vụ kế hoạch sản xuất theo ca (db/030) trong một giao dịch rồi ROLLBACK: không để lại dữ liệu.
// Chạy: npm run db:test:ke-hoach (chỉ trên database thử nghiệm).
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
const j = JSON.stringify;
type Cell = { line: number; qty: number; red?: boolean };
const plan = (day: string, no: number, items: { sku: string; qc?: number | null; cells: Cell[] }[], warnings: object[] = []) => j({
  day, no, lines: [{ no: 1, label: "GA", flagged: false }, { no: 3, label: "GAĐ", flagged: true }], warnings,
  items: items.map((i) => ({ sku: i.sku, name: "Tên " + i.sku, qc: i.qc === undefined ? 100 : i.qc, total: 999, cells: i.cells })),
});
const keys = (r: { warnings: { key: string }[] }) => r.warnings.map((w) => w.key);
try {
  const [{ today, yest, tmr }] = await q("select fn_today()::text today, (fn_today()-1)::text yest, (fn_today()+1)::text tmr");
  const admin = await user("KH-ADMIN", "ADMIN"), planner = await user("KH-PLAN", "PLAN"), lead = await user("KH-LEAD", "LEAD"), staff = await user("KH-STAFF", "STAFF"), qc = await user("KH-QC", "QC");
  await call("fn_sku_import", [admin, j([{ code: "ZZ-PLAN-1", name: "Khăn 1", cases_per_pallet: 80 }, { code: "ZZ-PLAN-2", name: "Khăn 2" }])]);

  // Quyền
  await fails("fn_plan_save", [staff, plan(tmr, 1, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 100 }] }]), "a.xlsx"], /không có quyền/);
  await fails("fn_plan_save", [lead, plan(tmr, 1, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 100 }] }]), "a.xlsx"], /không có quyền/);
  await call("fn_user_save", [admin, "KH-PLAN2", "Kế hoạch 2", "PLAN", true, "x"]);
  assert.equal((await q("select role from users where emp_code='KH-PLAN2'"))[0].role, "PLAN", "tạo được tài khoản vai trò Kế hoạch"); n++;

  // Lưu bản nháp, phiên bản, cảnh báo
  const s1 = await call("fn_plan_save", [planner, plan(tmr, 1, [{ sku: "zz-plan-1", cells: [{ line: 1, qty: 400 }, { line: 3, qty: 1800, red: true }] }, { sku: "ZZ-NOPE", qc: null, cells: [{ line: 3, qty: 50 }] }],
    [{ key: "MISSING_QC:ZZ-NOPE:", code: "MISSING_QC", message: "Thiếu QC" }]), "ca1.xlsx"]);
  assert.equal(s1.version, 1); n++;
  assert.deepEqual(keys(s1), ["MISSING_QC:ZZ-NOPE:", "UNKNOWN_SKU::"], "giữ cảnh báo từ file, thêm mã chưa có trong danh mục; ca ngày mai không báo trễ"); n++;
  const s2 = await call("fn_plan_save", [planner, plan(tmr, 1, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 400 }, { line: 3, qty: 1800, red: true }] }]), "ca1.xlsx"]);
  assert.equal(s2.version, 2); n++;
  assert.deepEqual((await q("select version, status from production_plans where id in ($1,$2) order by version", [s1.id, s2.id])).map((r) => r.status), ["SUPERSEDED", "DRAFT"], "bản nháp cũ bị thay"); n++;
  await fails("fn_plan_publish", [planner, s1.id, "[]"], /không còn là bản nháp/);
  const late = await call("fn_plan_save", [planner, plan(yest, 2, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 10 }] }]), "x.xlsx"]);
  assert.ok(keys(late).includes("LATE_UPLOAD::"), "ca hôm qua: cảnh báo tải lên sau giờ vào ca"); n++;
  await q("update production_plans set warnings='[]' where id=$1", [late.id]); // giả lập bản nháp lưu trước giờ vào ca
  await fails("fn_plan_publish", [planner, late.id, "[]"], /đã qua giờ vào ca/);
  await fails("fn_plan_save", [planner, plan("2020-01-01", 1, [{ sku: "ZZ-PLAN-1", cells: [] }]), "x.xlsx"], /không nằm trong khoảng/);
  await fails("fn_plan_save", [planner, plan(tmr, 3, [{ sku: "ZZ-PLAN-1", cells: [] }]), "x.xlsx"], /ca 1 hoặc ca 2/);
  await fails("fn_plan_save", [planner, plan(tmr, 1, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: -5 }] }]), "x.xlsx"], /không hợp lệ/);
  await fails("fn_plan_save", [planner, plan(tmr, 1, [{ sku: "ZZ-PLAN-1", cells: [] }, { sku: "zz-plan-1", cells: [] }]), "x.xlsx"], /trùng/);

  // Phát hành
  const p1 = await call("fn_plan_save", [planner, plan(today, 2, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 400 }, { line: 3, qty: 1800, red: true }] }, { sku: "ZZ-PLAN-2", cells: [{ line: 1, qty: 200 }] }],
    [{ key: "FRACTIONAL_PALLET:ZZ-PLAN-1:3", code: "FRACTIONAL_PALLET", message: "Pallet lẻ" }]), "ca2.xlsx"]);
  await fails("fn_plan_publish", [planner, p1.id, "[]"], /Chưa xác nhận cảnh báo/);
  await fails("fn_plan_publish", [staff, p1.id, j(keys(p1))], /không có quyền/);
  const pub1 = await call("fn_plan_publish", [planner, p1.id, j(keys(p1))]);
  assert.deepEqual([pub1.version, pub1.changed], [p1.version, 1], "bản đầu: chỉ ô chữ đỏ là thay đổi"); n++;
  await fails("fn_plan_publish", [planner, p1.id, j(keys(p1))], /không còn là bản nháp/);
  const b1 = await call("fn_plan_board", [staff, today, 2]);
  assert.deepEqual([b1.plan.version, b1.plan.items.length, b1.plan.items[0].cells.map((x: Cell) => x.qty), b1.can], [p1.version, 2, [400, 1800], { manage: false, report: false, stop: true }]); n++;
  assert.equal((await call("fn_plan_board", [staff, tmr, 1])).plan, null, "ca chưa phát hành: không có bảng"); n++;
  await fails("fn_plan_board", [staff, today, 3], /Ca phải/);
  assert.equal((await call("fn_plan_get", [qc, s2.id])).status, "DRAFT", "xem trước được bản nháp"); n++;

  // Bản mới: đổi 1 ô, bỏ ZZ-PLAN-2
  const p2 = await call("fn_plan_save", [planner, plan(today, 2, [{ sku: "ZZ-PLAN-1", cells: [{ line: 1, qty: 400 }, { line: 3, qty: 1600 }] }]), "ca2-sua.xlsx"]);
  assert.ok(keys(p2).includes("ALREADY_PUBLISHED::")); n++;
  const pub2 = await call("fn_plan_publish", [planner, p2.id, j(keys(p2))]);
  assert.deepEqual([pub2.changed, pub2.removed], [1, 1], "ô đổi số là thay đổi, ô bị bỏ được đếm"); n++;
  const b2 = await call("fn_plan_board", [staff, today, 2]);
  assert.deepEqual(b2.plan.items[0].cells.map((x: Cell & { changed: boolean }) => [x.line, x.changed]), [[1, false], [3, true]]); n++;
  assert.deepEqual((await q("select status from production_plans where id=$1", [p1.id]))[0].status, "SUPERSEDED"); n++;
  await c.query("savepoint s");
  await assert.rejects(q("update production_plans set status='PUBLISHED' where id=$1", [p1.id]), /duplicate key|unique/); await c.query("rollback to savepoint s"); n++;
  const list = await call("fn_plan_list", [staff, yest, tmr]);
  assert.deepEqual(list.filter((r: { day: string; no: number }) => r.day === today && r.no === 2).map((r: { version: number; status: string }) => [r.version, r.status]),
    [[p2.version, "PUBLISHED"], [p1.version, "SUPERSEDED"]]); n++;

  // Line báo sản lượng
  const rep = (u: number, sku: string, line: number, qty: number, note: string | null = null, day = today, no = 2, id = randomUUID()) => [u, day, no, sku, line, qty, note, id];
  await fails("fn_output_report", rep(staff, "ZZ-PLAN-1", 3, 500), /không có quyền/);
  const rid = randomUUID();
  assert.equal((await call("fn_output_report", rep(lead, "zz-plan-1", 3, 500, null, today, 2, rid))).total, 500); n++;
  assert.equal((await call("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, 500, null, today, 2, rid))).repeat, true, "bấm gửi hai lần không ghi hai lần"); n++;
  await fails("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, -100), /ghi lý do/);
  assert.equal((await call("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, -100, "Báo nhầm"))).total, 400); n++;
  await fails("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, -999, "sửa"), /sẽ âm/);
  await fails("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, 10, null, tmr, 1), /hôm nay hoặc hôm qua/);
  await fails("fn_output_report", rep(lead, "ZZ-PLAN-1", 3, 10, null, today, 1), /chưa có kế hoạch phát hành/);
  await call("fn_output_report", rep(lead, "ZZ-PLAN-2", 1, 150));
  await c.query("savepoint s");
  await assert.rejects(q("delete from production_outputs"), /không được sửa/); await c.query("rollback to savepoint s"); n++;

  // Đã nhận: phiếu cất hàng nhà máy trong khung ca 2 (19:00 hôm nay đến 07:00 sáng mai giờ VN), cộng mọi kho
  const recv = (sku: string, qty: number, at: string, source = "FACTORY", wh = "8000") => q(
    `insert into stock_ops(doc_no, kind, wh, to_bin, sku_code, lot_code, exp_date, qty, source, request_id, actor_id, at)
     values ($1,'RECEIVE',$2,'X',$3,'L1','2030-01-01',$4,$5,$6,$7,($8::timestamp at time zone 'Asia/Ho_Chi_Minh'))`, ["T-" + randomUUID(), wh, sku, qty, source, randomUUID(), admin, at]);
  await recv("ZZ-PLAN-1", 200, `${today} 19:00:00`);
  await recv("ZZ-PLAN-1", 100, `${tmr} 06:59:00`, "FACTORY", "6000");
  await recv("ZZ-PLAN-1", 7, `${today} 18:59:00`);
  await recv("ZZ-PLAN-1", 9, `${tmr} 07:00:00`);
  await recv("ZZ-PLAN-1", 11, `${today} 20:00:00`, "OEM");
  const b3 = await call("fn_plan_board", [lead, today, 2]);
  assert.deepEqual(b3.received, [{ sku: "ZZ-PLAN-1", qty: 300 }], "chỉ tính hàng nhà máy cất trong khung ca, cộng mọi kho"); n++;
  assert.deepEqual(b3.reported, [{ sku: "ZZ-PLAN-1", line: 3, qty: 400 }, { sku: "ZZ-PLAN-2", line: 1, qty: 150 }], "số báo vẫn giữ cho mã đã bị bỏ khỏi kế hoạch"); n++;
  assert.deepEqual(b3.can, { manage: false, report: true, stop: true }); n++;
  // Khung ca nhà máy
  assert.deepEqual((await q(`select to_char(starts_at,'DD HH24') a, to_char(ends_at,'DD HH24') b from fn_plan_window('2026-12-16', 1)
    union all select to_char(starts_at,'DD HH24'), to_char(ends_at,'DD HH24') from fn_plan_window('2026-12-16', 2)`)).map((r) => [r.a, r.b]),
    [["16 07", "16 19"], ["16 19", "17 07"]], "ca 1 07–19h, ca 2 19h–07h sáng hôm sau"); n++;
  const [pc] = await q("select plan_day::text d, shift_no s, extract(hour from now() at time zone 'Asia/Ho_Chi_Minh')::int h from fn_plan_current()");
  assert.deepEqual([pc.d, pc.s], [pc.h < 7 ? yest : today, pc.h >= 7 && pc.h < 19 ? 1 : 2], "ca hiện tại: trước 7h thuộc ca 2 hôm trước"); n++;

  // Dừng chuyền
  await fails("fn_line_stop", [staff, 3, "KHAC", "", randomUUID()], /ghi rõ/);
  await fails("fn_line_stop", [staff, 3, "XYZ", null, randomUUID()], /lý do/);
  const sid = randomUUID();
  const st = await call("fn_line_stop", [staff, 3, "MAY_HU", "Kẹt dao cắt", sid]);
  assert.equal((await call("fn_line_stop", [staff, 3, "MAY_HU", "Kẹt dao cắt", sid])).repeat, true, "bấm hai lần không ghi hai lần"); n++;
  await fails("fn_line_stop", [lead, 3, "DIEN", null, randomUUID()], /đang dừng/);
  await fails("fn_line_stop", [lead, 3, "DIEN", null, sid], /đã được dùng/);
  const [{ d: cd, s: cs }] = await q("select plan_day::text d, shift_no s from fn_plan_current()");
  // Đẩy giờ dừng về 40 phút trước (giả lập), phải tắt kiểm tra sửa
  await q("alter table line_stops disable trigger t_line_stops_guard"); await q("update line_stops set stopped_at = now() - interval '40 minutes' where id=$1", [st.id]); await q("alter table line_stops enable trigger t_line_stops_guard");
  const bs = await call("fn_plan_board", [staff, cd, cs]);
  assert.deepEqual([bs.open.map((x: { line: number; reason: string }) => [x.line, x.reason]), bs.stops.length], [[[3, "MAY_HU"]], 1], "line đang dừng hiện trong báo động và danh sách dừng của ca"); n++;
  const down = bs.down.find((x: { line: number }) => x.line === 3)?.min ?? 0;
  assert.ok(down >= Math.min(39, bs.elapsed_min - 1) && down <= 41, `phút dừng tính trong ca (${down}, đã qua ${bs.elapsed_min})`); n++;
  const other = await call("fn_plan_board", [staff, cs === 1 ? yest : tmr, 1]);
  assert.deepEqual([other.open.length, other.stops.length], [1, 0], "báo động line đang dừng hiện ở mọi ca, lịch sử dừng chỉ trong ca"); n++;
  const rs = await call("fn_line_resume", [lead, st.id, "Đã thay dao"]);
  assert.ok(rs.minutes >= 39 && rs.repeat === false); n++;
  assert.equal((await call("fn_line_resume", [lead, st.id, null])).repeat, true); n++;
  await c.query("savepoint s"); await assert.rejects(q("update line_stops set note='x' where id=$1", [st.id]), /không được sửa/); await c.query("rollback to savepoint s"); n++;
  await c.query("savepoint s"); await assert.rejects(q("delete from line_stops"), /không được xóa/); await c.query("rollback to savepoint s"); n++;
  assert.equal((await call("fn_plan_board", [staff, cd, cs])).open.length, 0, "chạy lại thì hết báo động"); n++;
  await call("fn_line_stop", [lead, 3, "NGUYEN_LIEU", null, randomUUID()]); n++; // chạy lại rồi thì báo dừng mới được

  // Giờ chạy kế hoạch của line
  await fails("fn_line_hours", [lead, today, 2, 3, 8], /không có quyền/);
  await fails("fn_line_hours", [planner, today, 2, 3, 13], /0 đến 12/);
  await call("fn_line_hours", [planner, today, 2, 3, 8]); await call("fn_line_hours", [planner, today, 2, 3, 9.5]); await call("fn_line_hours", [planner, today, 2, 1, 6]);
  await call("fn_line_hours", [planner, today, 2, 1, null]);
  assert.deepEqual((await call("fn_plan_board", [staff, today, 2])).hours.map((x: { line: number; hours: number }) => [x.line, Number(x.hours)]), [[3, 9.5]], "sửa được, bỏ trống thì về cả ca"); n++;

  // QC trống / 1 trong file: lấy QC pallet trong danh mục
  await call("fn_sku_import", [admin, j([{ code: "ZZ-PLAN-Q", name: "Cappy", cases_per_pallet: 30 }])]);
  const sq = await call("fn_plan_save", [planner, plan(tmr, 2, [{ sku: "ZZ-PLAN-Q", qc: null, cells: [{ line: 1, qty: 700 }, { line: 3, qty: 600 }] }, { sku: "ZZ-PLAN-2", qc: null, cells: [{ line: 1, qty: 10 }] }],
    [{ key: "MISSING_QC:ZZ-PLAN-Q:", code: "MISSING_QC", message: "x" }, { key: "MISSING_QC:ZZ-PLAN-2:", code: "MISSING_QC", message: "x" }]), "q.xlsx"]);
  assert.deepEqual(keys(sq).sort(), ["FRACTIONAL_PALLET:ZZ-PLAN-Q:1", "MISSING_QC:ZZ-PLAN-2:"], "lấy QC 30 từ danh mục, bỏ cảnh báo thiếu QC, báo pallet lẻ theo QC mới; mã không có QC danh mục vẫn cảnh báo"); n++;
  assert.deepEqual((await call("fn_plan_get", [planner, sq.id])).items.map((i: { qc: number | null }) => i.qc), [30, null]); n++;
  const s1q = await call("fn_plan_save", [planner, plan(tmr, 2, [{ sku: "ZZ-PLAN-Q", qc: 1, cells: [{ line: 1, qty: 60 }] }]), "q.xlsx"]);
  assert.equal((await call("fn_plan_get", [planner, s1q.id])).items[0].qc, 30, "QC 1 cũng coi như trống"); n++;

  // Danh mục quà combo: plan.manage khai báo, mọi người xem
  await fails("fn_combo_set", [staff, "ZZ-COMBO", true, j([{ name: "Bình đá", qty: 1 }]), ""], /quyền|permission/i);
  await fails("fn_combo_set", [planner, "ZZ-COMBO", true, j([{ name: " ", qty: null }]), ""], /ít nhất một món quà/);
  await fails("fn_combo_set", [planner, "ZZ-COMBO", true, j([{ name: "Bình", qty: 0 }]), ""], /Số quà/);
  await call("fn_combo_set", [planner, " ZZ-COMBO ", true, j([{ name: "Bình đá 1L", qty: 1 }, { name: "Bao lì xì", qty: 5 }, { name: "", qty: null }]), "Tết"]);
  await call("fn_combo_set", [planner, "ZZ-NOT", false, j([{ name: "x", qty: 1 }]), ""]);
  const cl = await call("fn_combo_list", [staff]);
  assert.deepEqual(cl.filter((r: { sku: string }) => r.sku.startsWith("ZZ-")).map((r: { sku: string; combo: boolean; gifts: unknown; note: string | null }) => [r.sku, r.combo, r.gifts, r.note]),
    [["ZZ-COMBO", true, [{ name: "Bình đá 1L", qty: 1 }, { name: "Bao lì xì", qty: 5 }], "Tết"], ["ZZ-NOT", false, [], null]], "lưu quà, bỏ dòng trống; không phải combo thì không giữ quà"); n++;
  await call("fn_combo_set", [planner, "ZZ-NOT", null, j([]), ""]);
  assert.ok(!(await call("fn_combo_list", [staff])).some((r: { sku: string }) => r.sku === "ZZ-NOT"), "xóa khai báo"); n++;
  assert.ok((await call("fn_audit_list", [admin, 1, planner, null, null, null])).rows.some((r: { action: string }) => r.action === "COMBO_GIFTS"), "ghi nhật ký combo"); n++;

  // Quà ghi trong file kế hoạch: lưu theo bản nháp, trả về trong bản kế hoạch
  const gp = await call("fn_plan_save", [planner, plan(tmr, 1, [{ sku: "ZZ-PLAN-Q", qc: 30, cells: [{ line: 8, qty: 2496 }] }]), "g.xlsx"]);
  await call("fn_plan_gifts", [planner, gp.id, j([{ name: "Ly thủy tinh", combo: "6TH + Bình", cells: [{ line: 8, qty: 2000 }] }, { name: " ", combo: null, cells: [{ line: 8, qty: 1 }] }, { name: "Lì xì", combo: null, cells: [] }])]);
  assert.deepEqual((await call("fn_plan_get", [staff, gp.id])).gifts, [{ name: "Ly thủy tinh", combo: "6TH + Bình", cells: [{ line: 8, qty: 2000 }] }], "bỏ dòng trống / không có số"); n++;
  await fails("fn_plan_gifts", [staff, gp.id, j([])], /quyền/);
  await fails("fn_plan_gifts", [planner, gp.id, j([{ name: "x", combo: null, cells: [{ line: 8, qty: 0 }] }])], /không hợp lệ/);
  await call("fn_plan_publish", [planner, gp.id, j(keys(gp))]);
  await fails("fn_plan_gifts", [planner, gp.id, j([])], /bản nháp/);

  // Nhân viên data kho sửa kế hoạch trên app: tìm mã trong danh mục, lưu nháp + quà, phát hành (cùng quyền plan.manage)
  const dataStaff = await user("KH-DATA", "DATA");
  assert.ok((await call("fn_sku_search", [dataStaff, "zz-plan-q"])).rows.some((r: { code: string; perPallet: number }) => r.code === "ZZ-PLAN-Q" && r.perPallet === 30), "DATA tìm mã và thấy QC pallet trong danh mục"); n++;
  const ed = await call("fn_plan_save", [dataStaff, plan(tmr, 1, [{ sku: "ZZ-PLAN-Q", qc: 30, cells: [{ line: 1, qty: 600 }, { line: 3, qty: 300 }] }]), "Sửa trực tiếp trên app"]);
  await call("fn_plan_gifts", [dataStaff, ed.id, j([{ name: "Bình giữ nhiệt", combo: "Thùng 6TH", cells: [{ line: 1, qty: 600 }] }])]);
  await call("fn_plan_publish", [dataStaff, ed.id, j(keys(ed))]);
  const eb = await call("fn_plan_board", [staff, tmr, 1]);
  assert.deepEqual([eb.plan.id === ed.id, eb.plan.gifts[0].name, eb.plan.items[0].cells.map((c: { qty: number }) => c.qty)], [true, "Bình giữ nhiệt", [600, 300]], "kho thấy bản do data sửa, có quà"); n++;

  const au = await call("fn_audit_list", [admin, 1, planner, null, null, null]);
  assert.ok(au.rows.some((r: { action: string }) => r.action === "PLAN_PUBLISH") && au.rows.some((r: { action: string }) => r.action === "PLAN_UPLOAD"), "ghi nhật ký"); n++;
  console.log(`ĐẠT ${n} kiểm tra kế hoạch sản xuất`);
} finally { await c.query("rollback"); await c.end(); }
