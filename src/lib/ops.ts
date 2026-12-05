/** Các thao tác cập nhật dữ liệu vị trí, dùng chung cho menu PDA và web. */
export const OPS = [
  { op: "count", label: "Đếm tồn", perm: "count.submit" },
  { op: "move", label: "Chuyển / Châm", perm: "stock.move" },
  { op: "receive", label: "Cất hàng", perm: "stock.receive" },
  { op: "lane", label: "Thông tin ô", perm: "map.view" },
] as const;
export type Op = (typeof OPS)[number]["op"];
