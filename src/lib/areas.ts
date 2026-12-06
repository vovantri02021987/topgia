import { WAREHOUSES, type Wh } from "./const";

/** Khu vực lọc trên sơ đồ: "" = toàn kho, "PL"/"PW"/"QT" = cả khu, "PL-E" = một dãy chữ. */
type L = { zone: string; rack: string };
export const rowOf = (rack: string) => rack.replace(/-\d+$/, "");
export const inArea = (l: L, area: string) => !area || l.zone === area || rowOf(l.rack) === area;
const ZONES: Record<string, string> = { PL: "Khu PL · nhặt hàng", PW: "Khu PW · lưu trữ", QT: "QT · hàng hoàn" };
export function areaGroups(lanes: L[]) {
  return Object.keys(ZONES).filter((z) => lanes.some((l) => l.zone === z)).map((zone) => ({
    zone, label: ZONES[zone],
    rows: zone === "QT" ? [] : [...new Set(lanes.filter((l) => l.zone === zone).map((l) => rowOf(l.rack)))].sort(),
  }));
}
/** Khung nhìn ôm sát các vị trí trong khu, chừa lề để còn thấy lối đi và tên dãy. */
export function areaView(wh: Wh, lanes: { zone: string; bins: { x: number | null; y: number | null }[] }[]) {
  const cfg = WAREHOUSES[wh], [vx, vy, vw, vh] = cfg.viewBox.split(" ").map(Number);
  const pts = lanes.flatMap((l) => l.bins.flatMap((b) => (b.x === null ? [] : [[b.x, b.y!, b.x + 1, b.y! + 1]])));
  // Khu hàng hoàn không chia hàng trên mặt bằng: lấy theo hình khu vực.
  if (lanes.some((l) => l.zone === "QT")) cfg.marks.filter((m) => m[0] === "return").forEach(([, , x, y, w, h]) => pts.push([x, y, x + w, y + h]));
  if (!pts.length) return null;
  const fit = (lo: number, hi: number, min: number, from: number, len: number) => {
    const size = Math.min(len, Math.max(min, hi - lo + 4));
    return [Math.min(Math.max((lo + hi - size) / 2, from), from + len - size), size];
  };
  const [x, w] = fit(Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[2])), 14, vx, vw);
  const [y, h] = fit(Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[3])), 12, vy, vh);
  return { x, y, w, h };
}
