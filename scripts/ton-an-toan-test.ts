import assert from "node:assert/strict";
import { suggest, daysOfCover, STATUS_LABEL } from "../src/lib/ton-an-toan";
const base = { qty: 0, safety: 500, plan_qty: 0, per_pallet: 50, assigned: true };
assert.equal(STATUS_LABEL.OUT, "Hết tồn"); assert.equal(STATUS_LABEL.LOW, "Dưới tồn an toàn"); assert.equal(STATUS_LABEL.OK, "Bình thường");
// Hết tồn, không kế hoạch: cần đủ mức an toàn, 500/50 = 10 pallet
let t = suggest({ ...base, status: "OUT" }); assert.match(t, /Chưa có kế hoạch SX/); assert.match(t, /≥ 500 thùng \(≈ 10 pallet\)/);
// Hết tồn, kế hoạch đủ bù
t = suggest({ ...base, status: "OUT", plan_qty: 600 }); assert.match(t, /đủ bù 500 thùng/); assert.doesNotMatch(t, /Đề nghị/);
// Hết tồn, kế hoạch thiếu: bổ sung phần còn lại 500-200 = 300
t = suggest({ ...base, status: "OUT", plan_qty: 200 }); assert.match(t, /≥ 300 thùng \(≈ 6 pallet\)/);
// Hết tồn nhưng chưa đặt tồn an toàn
t = suggest({ ...base, status: "OUT", safety: null }); assert.match(t, /chưa đặt tồn an toàn/);
// Dưới tồn an toàn: tồn 120, an toàn 500 → thiếu 380; làm tròn pallet lên 8
t = suggest({ ...base, status: "LOW", qty: 120 }); assert.match(t, /Thiếu 380 thùng \(≈ 8 pallet\)/); assert.match(t, /≥ 380 thùng/);
t = suggest({ ...base, status: "LOW", qty: 120, plan_qty: 380 }); assert.match(t, /đủ bù/);
// Không có quy cách pallet thì không ghi pallet
t = suggest({ ...base, status: "LOW", qty: 120, per_pallet: null }); assert.doesNotMatch(t, /pallet/);
// Bình thường
assert.match(suggest({ ...base, status: "OK", qty: 900 }), /Duy trì/);
assert.match(suggest({ ...base, status: "OK", qty: 900, safety: null }), /Chưa đặt tồn an toàn/);
// Số ngày bán được
assert.equal(daysOfCover({ total_qty: 1000, avg_normal: 250 }), 4); assert.equal(daysOfCover({ total_qty: 100, avg_normal: 30 }), 3.3);
assert.equal(daysOfCover({ total_qty: 100, avg_normal: null }), null); assert.equal(daysOfCover({ total_qty: 100, avg_normal: 0 }), null);
assert.equal(daysOfCover({ total_qty: 0, avg_normal: 5 }), 0);
console.log("ton-an-toan: ĐẠT");
