import { dt } from "@/components/api";
import { WAREHOUSES, type Wh } from "@/lib/const";
import { downloadXlsx } from "@/lib/xlsx";
import { accuracy, result, STATE, type LaneRow, type Sum } from "./types";
export type Head = { docNo: string; wh: Wh; name: string; status: string; at: string; by: string; closedAt: string | null; closedBy: string | null; closeNote: string | null; sum: Sum; lanes: LaneRow[] };
export function exportStocktake(d: Head) {
  const two = (n: number) => String(n).padStart(2, "0"), at = (v: string | null) => (v ? dt(v) : ""), s = d.sum;
  downloadXlsx(`${d.docNo}.xlsx`, [
    { name: "Tổng hợp", widths: [34, 48], rows: [["Chỉ tiêu", "Giá trị"], ["Số đợt", d.docNo], ["Tên đợt", d.name], ["Kho", WAREHOUSES[d.wh].name], ["Trạng thái", d.status === "OPEN" ? "Đang kiểm" : "Đã chốt"],
      ["Tạo lúc", `${at(d.at)} · ${d.by}`], ["Chốt lúc", d.closedAt ? `${at(d.closedAt)} · ${d.closedBy}` : ""], ["Ghi chú khi chốt", d.closeNote], ["Tổng số hàng", s.lanes], ["Hàng đã duyệt", s.done], ["Hàng chờ duyệt", s.pending], ["Hàng cần đếm lại", s.recount], ["Hàng chưa đếm", s.todo],
      ["Hàng đếm đầu kỳ đã duyệt", s.opening], ["Hàng lệch (không tính đầu kỳ)", s.diff], ["Hàng đã duyệt để tính độ chính xác", s.checked], ["Hàng khớp", s.matched], ["Độ chính xác theo hàng", accuracy(s)]] },
    { name: "Chênh lệch", widths: [14, 16, 16, 40, 14, 14, 14, 10, 12, 14, 20, 20, 20], rows: [["Hàng", "Vị trí", "Mã hàng", "Tên hàng", "Số lô", "Tồn hệ thống", "Số đếm", "Lệch", "Loại", "Trạng thái", "Người đếm", "Lúc đếm", "Người duyệt"],
      ...d.lanes.filter((r) => r.state === "PENDING" || r.state === "DONE").flatMap((r) => (r.lines ?? []).map((l) => [r.lane, `${r.lane}-${two(l.depth)}`, l.sku, l.name, l.lot, l.system, l.count, l.count - l.system, result(r), STATE[r.state], r.by, at(r.at), r.decider]))] },
    { name: "Danh sách hàng", widths: [14, 12, 22, 14, 10, 10, 22, 20, 20, 20, 40], rows: [["Hàng", "Dãy", "Người được giao", "Trạng thái", "Kết quả", "Số lần đếm", "Số phiếu", "Người đếm", "Lúc đếm", "Người duyệt", "Ghi chú"],
      ...d.lanes.map((r) => [r.lane, r.rack, r.assignee, STATE[r.state], result(r), r.rounds, r.docNo, r.by, at(r.at), r.decider, r.note])] },
  ]);
}
