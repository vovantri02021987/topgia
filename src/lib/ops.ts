/** Các thao tác cập nhật dữ liệu vị trí, dùng chung cho menu PDA và web. */
export const OPS = [
  { op: "count", label: "Đếm hàng", perm: "count.submit" },
  { op: "move", label: "Chuyển hàng", perm: "stock.move" },
  { op: "receive", label: "Cất hàng mới", perm: "stock.receive" },
  { op: "lane", label: "Xem hàng", perm: "map.view" },
] as const;
export type Op = (typeof OPS)[number]["op"];
