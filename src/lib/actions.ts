import { z } from "zod";
import { WH_CODES, ROLES, type Role } from "./const";
import { call } from "./db";
import { hashPassword, randomPassword } from "./password";

const page = z.number().int().min(1).max(100000).default(1);
const q = z.string().max(100).default("");
const code = z.string().trim().min(1).max(40);
const count = z.number().int().min(0).max(10_000_000);
const day = z.iso.date();
/** Số lô không bắt buộc: "" = không ghi lô. */
const lot = z.string().trim().max(40).default("");
const wh = z.enum(WH_CODES);
const whAll = z.enum([...WH_CODES, "ALL"]); // "ALL" = gộp cả hai kho (tab Dữ liệu)
const shiftNo = z.union([z.literal(1), z.literal(2)]);
function act<S extends z.ZodType>(schema: S, run: (me: number, input: z.infer<S>) => Promise<unknown>) { return { schema, run: (me: number, i: unknown) => run(me, i as z.infer<S>) }; }

export const actions: Record<string, ReturnType<typeof act>> = {
  overview: act(z.object({ wh }), (me, i) => call("fn_overview", [me, i.wh])),
  capacity: act(z.object({}), (me) => call("fn_capacity", [me])),
  map: act(z.object({ wh }), (me, i) => call("fn_map", [me, i.wh])),
  "stock.locate": act(z.object({ wh, sku: code }), (me, i) => call("fn_stock_locate", [me, i.wh, i.sku])),
  "lane.stock": act(z.object({ wh, lane: code }), (me, i) => call("fn_lane_stock", [me, i.wh, i.lane])),
  "lane.info": act(z.object({ wh, lane: code }), (me, i) => call("fn_lane_info", [me, i.wh, i.lane])),
  "sku.list": act(z.object({ q, page, cat: z.string().max(60).optional() }), (me, i) => call("fn_sku_list", [me, i.q, i.page, i.cat ?? null])),
  "stock.bysku": act(z.object({ wh: whAll, q, status: z.enum(["OUT", "LOW", "OK"]).optional(), page, all: z.boolean().default(false) }), (me, i) => call("fn_stock_by_sku", [me, i.wh, i.q, i.status ?? null, i.page, i.all ? 20000 : 100])),
  "sku.sales": act(z.object({ asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), rows: z.array(z.object({ sku: code, normal: z.number().min(0).max(10_000_000), d7: z.number().min(0).max(10_000_000), d30: z.number().min(0).max(10_000_000), all: z.number().min(0).max(10_000_000) })).min(1).max(2000) }), (me, i) => call("fn_sku_sales_set", [me, i.asOf, JSON.stringify(i.rows)])),
  "sku.safety": act(z.object({ wh: whAll, rows: z.array(z.object({ sku: code, qty: z.number().int().min(0).max(10_000_000).nullable() })).min(1).max(2000) }), (me, i) => call("fn_sku_safety_set", [me, i.wh, JSON.stringify(i.rows)])),
  "sku.groups": act(z.object({}), (me) => call("fn_sku_groups", [me])),
  "sku.category": act(z.object({ codes: z.array(z.string().max(40)).min(1).max(500), cat: z.string().max(60).nullable() }), (me, i) => call("fn_sku_set_category", [me, JSON.stringify(i.codes), i.cat])),
  "sku.import": act(z.object({ rows: z.array(z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/), name: z.string().trim().min(1).max(200), pack_spec: z.string().trim().max(100).optional(), uom: z.string().max(20).optional(),
    units_per_case: z.number().int().min(1).max(100000).optional(), cases_per_pallet: z.number().int().min(1).max(100000).nullish(), shelf_life_days: z.number().int().min(1).max(36500).nullish(),
  })).min(1).max(2000) }), (me, i) => call("fn_sku_import", [me, JSON.stringify(i.rows)])),
  "slot.assign": act(z.object({ wh: whAll, rows: z.array(z.object({ lane: code, sku: z.string().max(40).nullable() })).min(1).max(600) }), (me, i) => call("fn_assign_slots", [me, i.wh, JSON.stringify(i.rows)])),
  "count.submit": act(z.object({ wh, lane: code, requestId: z.uuid(), lines: z.array(z.object({
    depth: z.number().int().min(1).max(100), sku: code, lot, mfg: day.nullable(), exp: day.nullable().default(null), pallets: count, loose: count,
  })).max(100), rev: z.number().int().min(0).optional(), kind: z.enum(["COUNT", "EDIT"]).default("COUNT") }),
    (me, i) => call("fn_count_submit", [me, i.wh, i.lane, JSON.stringify(i.lines), i.requestId, i.rev ?? null, i.kind])),
  "rack.skus": act(z.object({ wh, rack: z.string().trim().max(40).default("") }), (me, i) => call("fn_rack_skus", [me, i.wh, i.rack])),
  "pl.board": act(z.object({ wh }), (me, i) => call("fn_pl_board", [me, i.wh])),
  "pl.set": act(z.object({ wh, bin: code, sku: z.string().trim().max(40).nullable(), fill: z.union([z.literal(0), z.literal(50), z.literal(100)]) }), (me, i) => call("fn_pl_slot_set", [me, i.wh, i.bin, i.sku, i.fill])),
  "pl.allow": act(z.object({ wh, lane: code, skus: z.array(z.string().trim().min(1).max(40)).max(9) }), (me, i) => call("fn_pl_allow_set", [me, i.wh, i.lane, JSON.stringify(i.skus)])),
  "lane.items": act(z.object({ wh, lane: code }), (me, i) => call("fn_lane_items", [me, i.wh, i.lane])),
  "lane.lock": act(z.object({ wh, lane: code, locked: z.boolean(), note: z.string().trim().max(200).default("") }), (me, i) => call("fn_lane_lock", [me, i.wh, i.lane, i.locked, i.note])),
  "lane.depth": act(z.object({ wh, lane: code, depth: z.number().int().min(1).max(30) }), (me, i) => call("fn_lane_depth", [me, i.wh, i.lane, i.depth])),
  "bin.pillar": act(z.object({ wh, lane: code, depth: z.number().int().min(1).max(100), pillar: z.boolean() }), (me, i) => call("fn_bin_pillar", [me, i.wh, i.lane, i.depth, i.pillar])),
  "sku.get": act(z.object({ code }), (me, i) => call("fn_sku_get", [me, i.code])),
  "sku.search": act(z.object({ q: z.string().trim().max(100) }), (me, i) => call("fn_sku_search", [me, i.q])),
  "slot.suggest": act(z.object({ wh, sku: code, lot: z.string().trim().max(40).default("") }), (me, i) => call("fn_slot_suggest", [me, i.wh, i.sku, i.lot])),
  "stock.move": act(z.object({ wh, fromBin: code, sku: code, lot, toLane: code, toDepth: z.number().int().min(1).max(100), pallets: count, loose: count, all: z.boolean(), requestId: z.uuid() }),
    (me, i) => call("fn_move", [me, i.wh, i.fromBin, i.sku, i.lot, i.toLane, i.toDepth, i.pallets, i.loose, i.all, i.requestId])),
  "stock.receive": act(z.object({ wh, lane: code, depth: z.number().int().min(1).max(100), sku: code, lot, mfg: day.nullable(), exp: day.nullable().default(null), pallets: count, loose: count, source: z.enum(["FACTORY", "OEM"]), ref: z.string().trim().max(100).default(""), requestId: z.uuid() }),
    (me, i) => call("fn_putaway", [me, i.wh, i.lane, i.depth, i.sku, i.lot, i.mfg, i.exp, i.pallets, i.loose, i.source, i.ref, i.requestId])),
  "stock.receiveMany": act(z.object({ wh, spots: z.array(z.object({ lane: code, depth: z.number().int().min(1).max(100), pallets: count.optional(), loose: count.optional() })).min(1).max(60), sku: code, lot, mfg: day.nullable(), exp: day.nullable().default(null), pallets: count, loose: count, source: z.enum(["FACTORY", "OEM"]), ref: z.string().trim().max(100).default(""), requestId: z.uuid() }),
    (me, i) => call("fn_putaway_many", [me, i.wh, JSON.stringify(i.spots), i.sku, i.lot, i.mfg, i.exp, i.pallets, i.loose, i.source, i.ref, i.requestId])),
  "movement.list": act(z.object({ wh: whAll, q, page, all: z.boolean().default(false) }), (me, i) => call("fn_movement_list", [me, i.wh, i.q, i.page, i.all ? 20000 : 100])),
  "count.list": act(z.object({ wh, status: z.enum(["SUBMITTED", "APPROVED", "REJECTED"]), page }), (me, i) => call("fn_count_list", [me, i.wh, i.status, i.page])),
  "count.decide": act(z.object({ id: z.number().int().positive(), approve: z.boolean(), note: z.string().max(500).default("") }), (me, i) => call("fn_count_decide", [me, i.id, i.approve, i.note])),
  "selfApprove.get": act(z.object({}), (me) => call("fn_self_approve_get", [me])),
  "selfApprove.set": act(z.object({ on: z.boolean() }), (me, i) => call("fn_self_approve_set", [me, i.on])),
  "stocktake.list": act(z.object({ wh }), (me, i) => call("fn_stocktake_list", [me, i.wh])),
  "stocktake.get": act(z.object({ id: z.number().int().positive() }), (me, i) => call("fn_stocktake_get", [me, i.id])),
  "stocktake.create": act(z.object({ wh, name: z.string().trim().min(1).max(120), racks: z.array(code).min(1).max(100) }), (me, i) => call("fn_stocktake_create", [me, i.wh, i.name, JSON.stringify(i.racks)])),
  "stocktake.assign": act(z.object({ id: z.number().int().positive(), lanes: z.array(code).min(1).max(2000), user: z.number().int().positive().nullable() }), (me, i) => call("fn_stocktake_assign", [me, i.id, JSON.stringify(i.lanes), i.user])),
  "count.approveAll": act(z.object({ wh }), (me, i) => call("fn_count_approve_all", [me, i.wh])),
  "stocktake.approveMatched": act(z.object({ id: z.number().int().positive() }), (me, i) => call("fn_stocktake_approve_matched", [me, i.id])),
  "stocktake.close": act(z.object({ id: z.number().int().positive(), note: z.string().trim().max(500).default("") }), (me, i) => call("fn_stocktake_close", [me, i.id, i.note])),
  "stocktake.tasks": act(z.object({ wh }), (me, i) => call("fn_stocktake_tasks", [me, i.wh])),
  "stock.list": act(z.object({ wh: whAll, q, page, all: z.boolean().default(false) }), (me, i) => call("fn_stock_list", [me, i.wh, i.q, i.page, i.all ? 20000 : 100])),
  labels: act(z.object({ wh, rack: code }), (me, i) => call("fn_labels", [me, i.wh, i.rack])),
  "audit.list": act(z.object({ page, user: z.number().int().positive().nullable().default(null), action: z.string().max(40).nullable().default(null), from: day.nullable().default(null), to: day.nullable().default(null) }),
    (me, i) => call("fn_audit_list", [me, i.page, i.user, i.action, i.from, i.to])),
  "shift.list": act(z.object({ wh, page, day: day.nullable().default(null) }), (me, i) => call("fn_shift_list", [me, i.wh, i.page, i.day])),
  "shift.close": act(z.object({ wh, requestId: z.uuid(), data: z.object({
    day, no: z.union([z.literal(1), z.literal(2)]), sale: z.boolean(),
    handed: count, not_scanned: count, not_shipped: count, kdpp_waiting: count, kdpp_overdue: count, kdpp_soon: count,
    kdpp_overdue_ids: z.array(z.string().max(40)).max(300), by_carrier: z.record(z.string().max(80), count),
    note: z.string().max(1000).default(""), file_name: z.string().max(200).default(""), file_rows: count, file_orders: count,
    data_until: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
  }) }), (me, i) => call("fn_shift_close", [me, i.wh, JSON.stringify(i.data), i.requestId])),
  "plan.board": act(z.object({ day, no: shiftNo }), (me, i) => call("fn_plan_board", [me, i.day, i.no])),
  "plan.get": act(z.object({ id: z.number().int().positive() }), (me, i) => call("fn_plan_get", [me, i.id])),
  "plan.list": act(z.object({ from: day, to: day }), (me, i) => call("fn_plan_list", [me, i.from, i.to])),
  "plan.save": act(z.object({ file: z.string().max(200).default(""), plan: z.object({
    day, no: shiftNo,
    lines: z.array(z.object({ no: z.number().int().min(1).max(99), label: z.string().max(40).nullable(), flagged: z.boolean() })).max(99),
    items: z.array(z.object({ sku: z.string().trim().min(1).max(40), name: z.string().max(200), qc: z.number().int().min(1).max(100000).nullable(), total: z.number().min(0).max(1e8).nullable(),
      cells: z.array(z.object({ line: z.number().int().min(1).max(99), qty: z.number().int().min(1).max(10_000_000), red: z.boolean() })).max(99) })).min(1).max(500),
    warnings: z.array(z.object({ key: z.string().max(120), code: z.string().max(40), message: z.string().max(300) })).max(300),
    gifts: z.array(z.object({ name: z.string().trim().max(100), combo: z.string().trim().max(100).nullable(),
      cells: z.array(z.object({ line: z.number().int().min(1).max(99), qty: z.number().int().min(1).max(10_000_000) })).max(99) })).max(30).default([]),
  }) }), async (me, i) => {
    const { gifts, ...plan } = i.plan;
    const r = await call<{ id: number }>("fn_plan_save", [me, JSON.stringify(plan), i.file]);
    if (gifts.length) await call("fn_plan_gifts", [me, r.id, JSON.stringify(gifts)]);
    return r;
  }),
  "plan.publish": act(z.object({ id: z.number().int().positive(), ack: z.array(z.string().max(120)).max(400) }), (me, i) => call("fn_plan_publish", [me, i.id, JSON.stringify(i.ack)])),
  "output.report": act(z.object({ day, no: shiftNo, sku: code, line: z.number().int().min(1).max(99), qty: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0),
    note: z.string().trim().max(300).default(""), requestId: z.uuid() }), (me, i) => call("fn_output_report", [me, i.day, i.no, i.sku, i.line, i.qty, i.note, i.requestId])),
  "line.stop": act(z.object({ line: z.number().int().min(1).max(99), reason: z.enum(["MAY_HU", "NGUYEN_LIEU", "DIEN", "CHAT_LUONG", "KHAC"]), note: z.string().trim().max(300).default(""), requestId: z.uuid() }),
    (me, i) => call("fn_line_stop", [me, i.line, i.reason, i.note, i.requestId])),
  "line.resume": act(z.object({ id: z.number().int().positive(), note: z.string().trim().max(300).default("") }), (me, i) => call("fn_line_resume", [me, i.id, i.note])),
  "line.hours": act(z.object({ day, no: shiftNo, line: z.number().int().min(1).max(99), hours: z.number().min(0).max(12).nullable() }),
    (me, i) => call("fn_line_hours", [me, i.day, i.no, i.line, i.hours])),
  "combo.list": act(z.object({}), (me) => call("fn_combo_list", [me])),
  "combo.set": act(z.object({ sku: code, combo: z.boolean().nullable(), note: z.string().trim().max(300).default(""),
    gifts: z.array(z.object({ name: z.string().trim().max(100), qty: z.number().positive().max(1000).nullable() })).max(20).default([]) }),
    (me, i) => call("fn_combo_set", [me, i.sku, i.combo, JSON.stringify(i.gifts), i.note])),
  "user.list": act(z.object({}), (me) => call("fn_user_list", [me])),
  "user.save": act(z.object({ emp: z.string().trim().regex(/^[A-Za-z0-9._-]{2,40}$/), name: z.string().trim().min(1).max(100), role: z.enum(Object.keys(ROLES) as [Role, ...Role[]]), active: z.boolean(), reset: z.boolean() }),
    async (me, i) => {
      const pw = i.reset ? randomPassword() : null;
      await call("fn_user_save", [me, i.emp, i.name, i.role, i.active, pw && hashPassword(pw)]);
      return { password: pw };
    }),
};
