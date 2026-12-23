/** Trạng thái và đề xuất phương án cho thẻ "Tồn kho theo SKU". Hàm thuần: số liệu do fn_stock_by_sku cấp. */
export type SkuStatus = "OUT" | "LOW" | "OK";
export type SkuStockRow = { sku: string; name: string; uom: string; per_pallet: number | null; qty: number; safety: number | null; plan_qty: number; assigned: boolean; status: SkuStatus; avg_normal: number | null; avg_7d: number | null; sales_as_of: string | null; total_qty: number };
export const STATUS_LABEL: Record<SkuStatus, string> = { OUT: "Hết tồn", LOW: "Dưới tồn an toàn", OK: "Bình thường" };
const n = (v: number) => v.toLocaleString("vi-VN");
const pallets = (qty: number, per: number | null) => (per ? ` (≈ ${n(Math.ceil(qty / per))} pallet)` : "");

export function suggest(r: Pick<SkuStockRow, "status" | "qty" | "safety" | "plan_qty" | "per_pallet" | "assigned">): string {
  const safety = r.safety ?? 0, need = Math.max(safety - r.qty, 0), gap = Math.max(need - r.plan_qty, 0);
  if (r.status === "OK") return r.safety === null ? "Chưa đặt tồn an toàn: nhập mức an toàn để hệ thống cảnh báo." : "Duy trì, chưa cần hành động.";
  const plan = r.plan_qty > 0 ? `Kế hoạch SX hôm nay và ngày mai có ${n(r.plan_qty)} thùng` : "Chưa có kế hoạch SX hôm nay và ngày mai";
  if (r.status === "OUT") {
    if (!safety) return `Hết tồn nhưng chưa đặt tồn an toàn. ${plan}. Đặt mức an toàn rồi báo kế hoạch bổ sung hàng.`;
    return r.plan_qty >= need
      ? `Hết tồn. ${plan}, đủ bù ${n(need)} thùng${pallets(need, r.per_pallet)}: ưu tiên nhận và cất hàng mã này.`
      : `Hết tồn. ${plan}. Đề nghị bổ sung thêm ≥ ${n(gap)} thùng${pallets(gap, r.per_pallet)} (SX gấp hoặc nhập OEM) để về mức an toàn ${n(safety)}.`;
  }
  return r.plan_qty >= need
    ? `Thiếu ${n(need)} thùng${pallets(need, r.per_pallet)}. ${plan}, đủ bù: ưu tiên nhận và cất hàng mã này.`
    : `Thiếu ${n(need)} thùng${pallets(need, r.per_pallet)}. ${plan}. Đề nghị bổ sung thêm ≥ ${n(gap)} thùng${pallets(gap, r.per_pallet)} để về mức an toàn ${n(safety)}.`;
}

/** Số ngày bán được = tồn cả hai kho / TB bán bình thường mỗi ngày. null khi chưa có số bán hoặc bán 0. Làm tròn 1 số lẻ. */
export function daysOfCover(r: Pick<SkuStockRow, "total_qty" | "avg_normal">): number | null {
  return r.avg_normal && r.avg_normal > 0 ? Math.round((r.total_qty / r.avg_normal) * 10) / 10 : null;
}
