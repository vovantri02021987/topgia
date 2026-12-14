// Kiểm thử phần tính chốt ca TMĐT (src/lib/chot-ca.ts) và bộ đọc file JST (public/jst-parser.js) trên file xlsx mẫu nhỏ.
// Chạy: npm run test:chot-ca. Không cần database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { compute, currentShift, shiftWindow, tVN, type Order } from "../src/lib/chot-ca";
import { xlsx } from "../src/lib/xlsx";
let n = 0;
const H = 3600e3, t = (s: string) => tVN(s)!;

// Khung ca
assert.deepEqual(shiftWindow("2026-12-14", 1, false), { start: t("2026-12-14 07:00"), end: t("2026-12-14 16:00") }); n++;
assert.deepEqual(shiftWindow("2026-12-14", 2, false), { start: t("2026-12-14 16:00"), end: t("2026-12-15 00:00") }); n++;
assert.deepEqual(shiftWindow("2026-12-12", 2, true), { start: t("2026-12-12 19:00"), end: t("2026-12-13 07:00") }); n++;
assert.deepEqual(currentShift(t("2026-12-14 06:59"), false), { day: "2026-12-13", no: 2 }, "trước 7h sáng là ca 2 hôm trước"); n++;
assert.deepEqual(currentShift(t("2026-12-14 15:59"), false), { day: "2026-12-14", no: 1 }); n++;
assert.deepEqual(currentShift(t("2026-12-14 17:00"), true), { day: "2026-12-14", no: 1 }, "ngày sale ca 1 tới 19h"); n++;

// Tính tỷ lệ
const S = shiftWindow("2026-12-14", 1, false), now = t("2026-12-14 15:00");
const o = (id: string, st: string, vc: string, created: string, shipped = "", shop = "", dv = "J&T"): Order => [id, st, vc, dv, shop, created, shipped, 1];
const r = compute([
  o("A", "Đã phát hàng", "ĐVVC đã lấy hàng", "2026-12-14 08:00", "2026-12-14 09:00"), // bàn giao trong ca
  o("B", "Đã phát hàng", "Đã giao hàng", "2026-12-13 08:00", "2026-12-13 20:00"), // bàn giao ca trước: không tính
  o("C", "Đã phát hàng", "Chờ ĐVVC lấy hàng", "2026-12-14 01:00", "2026-12-14 10:00", "KD online - FANI"), // chờ ĐVVC, KDPP quá 12h
  o("D", "Đã phát hàng", "", "2026-12-14 04:30", "2026-12-14 11:00", "", "GHN"), // chưa có tình trạng = chờ ĐVVC
  o("E", "Chờ phát hàng", "", "2026-12-14 03:30", "", "Kênh MT"), // chưa xuất, KDPP hạn 15:30, còn dưới 2 giờ
  o("F", "Đã hủy", "", "2026-12-14 05:00"), // đơn hủy không tính
  o("G", "Chờ phát hàng", "", "2026-12-14 16:30"), // tạo sau giờ kết ca: không tính
  o("H", "Đã phát hàng", "Chờ ĐVVC lấy hàng", "2026-12-14 14:00", "2026-12-14 17:00"), // xuất sau kết ca: không tính
], S, now);
assert.deepEqual([r.handed, r.notScanned, r.notShipped, r.total, r.rate], [1, 2, 1, 4, 0.25]); n++;
assert.deepEqual(r.kdpp.map((k) => k.id), ["C", "E"]); n++;
assert.deepEqual([r.kdppOverdue, r.kdppSoon], [["C"], 1]); n++;
assert.equal(r.kdpp[1].left, 0.5 * H, "E còn 30 phút lúc 15:00"); n++;
assert.deepEqual(r.carriers.map(([k, v]) => [k, v.notScanned, v.notShipped, v.handed]), [["J&T", 1, 1, 1], ["GHN", 1, 0, 0]]); n++;
assert.equal(compute([], S, now).rate, null); n++;

// Bộ đọc file JST trên xlsx mẫu (có cột PII để chắc chắn không bị đọc ra)
const head = ["Mã đơn hàng nội bộ", "Trạng thái", "Tên người nhận", "Địa chỉ", "Tình trạng vận chuyển", "Đơn vị vận chuyển", "Tên cửa hàng", "Kho", "Ngày tạo", "Ngày xuất kho", "Số lượng sản phẩm"];
const rows: (string | number)[][] = [head,
  ["SO1", "Đã phát hàng", "Nguyễn Văn A", "12 Lê Lợi", "ĐVVC đã lấy hàng", "J&T", "Shop X", "Kho Tổng miền Nam 1", "2026-12-14 08:00:00", "2026-12-14 09:00:00", 2],
  ["SO1", "Đã phát hàng", "Nguyễn Văn A", "12 Lê Lợi", "ĐVVC đã lấy hàng", "J&T", "Shop X", "Kho Tổng miền Nam 1", "2026-12-14 08:00:00", "2026-12-14 09:00:00", 3],
  ["SO2", "Chờ phát hàng", "Trần B", "Q1", "", "GHN", "KD online - FANI", "Kho Tổng miền Nam 1", "2026-12-14 01:00:00", "", 1],
  ["SO3", "Chờ phát hàng", "C", "Q3", "", "GHN", "Shop X", "Kho khác", "2026-12-14 01:00:00", "", 1]];
const bytes = xlsx([{ name: "Sheet1", widths: head.map(() => 12), rows }]);
const ctx: Record<string, unknown> = { module: { exports: {} }, TextDecoder, TextDecoderStream, TransformStream, DecompressionStream, DataView, Uint8Array, Map, Object, String, Number, Math, Error };
vm.runInNewContext(readFileSync("public/jst-parser.js", "utf8"), ctx);
const { parseJst } = (ctx.module as { exports: { parseJst: (f: Blob) => Promise<{ orders: Order[]; rows: number; khac_kho: number }> } }).exports;
const p = JSON.parse(JSON.stringify(await parseJst(new Blob([bytes])))) as { orders: Order[]; rows: number; khac_kho: number };
assert.deepEqual([p.rows, p.khac_kho, p.orders.length], [4, 1, 2]); n++;
assert.deepEqual(p.orders[0], ["SO1", "Đã phát hàng", "ĐVVC đã lấy hàng", "J&T", "", "2026-12-14 08:00:00", "2026-12-14 09:00:00", 5], "gộp dòng cùng đơn, cộng số lượng"); n++;
assert.equal(p.orders[1][4], "KD online - FANI"); n++;
assert.ok(!JSON.stringify(p).includes("Nguyễn") && !JSON.stringify(p).includes("Lê Lợi"), "không đọc tên, địa chỉ người nhận"); n++;
console.log(`ĐẠT ${n} kiểm tra chốt ca`);
