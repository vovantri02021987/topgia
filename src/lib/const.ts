import { SG2_MARKS } from "./sg2-marks";
import { ARROWS_8000, MARKS_8000, WIDTHS_8000 } from "./marks-8000";
import type { Arrow } from "./map-types";
const racks = (p: string, nos: number[]) => nos.map((n) => `${p}-${String(n).padStart(2, "0")}`);
/** Cấu hình hiển thị theo kho. Vị trí lưu trữ nằm trong database (db/003, db/005). */
export const WAREHOUSES = {
  "8000": {
    name: "Kho 8000", viewBox: "0 1.5 66 81", marks: MARKS_8000, labelRight: [] as string[], arrows: ARROWS_8000, widths: WIDTHS_8000, returnLane: "QT-HOAN", sample: "PL-E-01-01-05",
    racks: [...racks("PL-E", [1, 2, 3, 4, 5, 6]), ...racks("PL-F", [1, 2]), ...racks("PL-G", [1, 2]), ...racks("PL-H", [1, 2, 4, 5, 6]), ...racks("PW-D", [1, 2, 3]), ...racks("PW-E", [1, 2, 3, 4, 5]), "PW-F-01", "PW-G-01", "QT"],
  },
  "6000": {
    name: "Kho SG 2", viewBox: "0 1 114 85", marks: SG2_MARKS, labelRight: ["PW-B-01"], arrows: [] as Arrow[], widths: [] as [string, number, number][], returnLane: "", sample: "PL-A-01-01-01",
    racks: [...racks("PL-A", [1, 2, 3, 4, 5, 6]), "PL-B-01", ...racks("PL-C", [1, 2]), ...racks("PL-D", [1, 2]), ...racks("PW-A", [1, 2, 3, 4, 5]), ...racks("PW-B", [1, 2]), ...racks("PW-C", [1, 2, 3])],
  },
};
export type Wh = keyof typeof WAREHOUSES;
export const WH_CODES = Object.keys(WAREHOUSES) as [Wh, ...Wh[]];
export const asWh = (v: unknown): Wh => (typeof v === "string" && Object.hasOwn(WAREHOUSES, v) ? (v as Wh) : "8000");
export const ROLES = { ADMIN: "Quản trị", KEEPER: "Thủ kho", LEAD: "Tổ trưởng", DATA: "Nhân viên data", QC: "QC", STAFF: "Nhân viên kho", PLAN: "Kế hoạch sản xuất" } as const;
export type Role = keyof typeof ROLES;
