"use client";
import { areaView, inArea } from "@/lib/areas";
import { WAREHOUSES, type Wh } from "@/lib/const";
import type { Kind, Mark } from "@/lib/map-types";
export type Bin = { n: number; x: number | null; y: number | null; p: boolean; q: number | null; g?: number | null };
export type Lane = { code: string; zone: string; rack: string; depth: number; sku: string | null; count: string | null; locked?: string | null; bins: Bin[] };
/** Màu theo tồn thực: có hàng (xanh ngọc), chưa có hàng (màu nhạt theo khu), đang khóa (xám). Ai không xem được tồn (đếm mù) thì chỉ thấy đã đếm hay chưa. */
export function statusFill(l: Lane, b: Bin, byGroup = false) {
  if (l.locked) return "var(--locked)";
  if (byGroup && b.q !== null && b.q > 0 && b.g != null) return `var(--g${b.g})`;
  if (b.q !== null) return b.q > 0 ? "var(--full)" : l.zone === "PL" ? "var(--pl)" : "var(--pw)";
  if (l.count === "APPROVED") return "var(--done)";
  return l.zone === "PL" ? "var(--pl)" : "var(--pw)";
}
function box(bs: Bin[]) {
  const xs = bs.map((b) => b.x!), ys = bs.map((b) => b.y!);
  return { x0: Math.min(...xs), x1: Math.max(...xs) + 1, y0: Math.min(...ys), y1: Math.max(...ys) + 1 };
}
const ORDER: Kind[] = ["aisle", "area", "return", "staging", "conveyor", "column", "wall", "door", "door-in", "door-out"];
function Label({ t, x, y, w, h, cls }: { t: string; x: number; y: number; w: number; h: number; cls?: string }) {
  const tall = h > w * 2, size = Math.min(1.35, (tall ? h : w) / (t.length * 0.56), (tall ? w : h) * 0.85);
  return size < 0.45 ? null : <text className={"mt " + (cls ?? "")} fontSize={size} textAnchor="middle" dominantBaseline="central" transform={`translate(${x + w / 2} ${y + h / 2})${tall ? " rotate(-90)" : ""}`}>{t}</text>;
}
function Shape({ m: [k, t, x, y, w, h], bottom }: { m: Mark; bottom: number }) {
  const horiz = w >= h;
  if (k === "wall") return <rect className="k-wall" x={x} y={y} width={w} height={h} />;
  if (k === "aisle") return (<g><rect className="k-aisle" x={x} y={y} width={w} height={h} />
    {Math.max(w, h) >= 4 && <line className="k-lane" x1={horiz ? x + 0.3 : x + w / 2} y1={horiz ? y + h / 2 : y + 0.3} x2={horiz ? x + w - 0.3 : x + w / 2} y2={horiz ? y + h / 2 : y + h - 0.3} />}
    {t && Math.max(w, h) >= 12 && <Label t={t} x={x} y={y} w={w} h={h} cls="halo" />}</g>);
  if (k === "conveyor") return (<g><rect className="k-conveyor" x={x} y={y} width={w} height={h} /><rect x={x} y={y} width={w} height={h} fill="url(#belt)" /><Label t={t} x={x} y={y} w={w} h={h} cls="halo" /></g>);
  if (k === "column") { const n = Math.max(2, Math.round(Math.max(w, h) / 2.5));
    return <g><title>{t}</title>{Array.from({ length: n }, (_, i) => <rect key={i} className="k-column" x={horiz ? x + (i * (w - 0.7)) / (n - 1) : x + (w - 0.7) / 2} y={horiz ? y + (h - 0.7) / 2 : y + (i * (h - 0.7)) / (n - 1)} width={0.7} height={0.7} />)}</g>; }
  if (k === "door" || k === "door-in" || k === "door-out") {
    const top = y < 7, low = y + h > bottom - 6, cx = x + w / 2;
    // Cửa ở mép trên/dưới: ghi tên ra phía ngoài tường kèm mũi tên chiều đi.
    const out = horiz && (top || low), arrow = k === "door-in" ? "▼" : k === "door-out" ? (top ? "▲" : "▼") : "⇅";
    return (<g className={"k-" + k}><title>{t}</title><rect x={x} y={y} width={w} height={h} rx={0.2} />
      {out ? <text className="dl" x={cx} y={top ? y - 0.7 : y + h + 1.3} fontSize={w < 3 ? 0.9 : 1.15} textAnchor="middle">{arrow} {w >= 3 ? t : k === "door-out" ? "Xuất" : "Cửa"}</text> : <Label t={Math.max(w, h) / (t.length * 0.56) < 0.6 || w / (t.length * 0.56) < 0.45 && w >= h / 2 ? "Cửa" : t} x={x} y={y} w={w} h={h} cls="on" />}</g>);
  }
  return (<g><rect className={"k-" + k} x={x} y={y} width={w} height={h} rx={0.25} /><Label t={t} x={x} y={y} w={w} h={h} /></g>);
}
/** Tô màu và chú thích riêng cho từng vị trí pallet (module vận hành khu PL); trả { fill, tip } thay cho màu mặc định. */
export type Paint = (l: Lane, b: Bin) => { fill: string; tip?: string };
type Props = { wh: Wh; lanes: Lane[]; selected?: string; to?: string; spots?: string[]; cell?: string; find?: string; hits?: Set<string>; byGroup?: boolean; paint?: Paint; mini?: boolean; zoom?: number; area?: string; onPick?: (code: string, depth?: number) => void };
/** Mặt bằng kho: tường, cửa, lối đi, khu chức năng và các vị trí chứa pallet. */
export function WhMap({ wh, lanes: all, selected, to, spots, cell, find = "", hits, byGroup, paint, mini, zoom = 1, area = "", onPick }: Props) {
  const cfg = WAREHOUSES[wh], vb = cfg.viewBox.split(" ").map(Number), bottom = vb[1] + vb[3];
  const lanes = area ? all.filter((l) => inArea(l, area)) : all, view = area ? areaView(wh, lanes) : null;
  const racks = new Map<string, Bin[]>();
  lanes.forEach((l) => l.bins.forEach((b) => b.x !== null && racks.set(l.rack, [...(racks.get(l.rack) ?? []), b])));
  const chosen = spots?.length ? new Set(spots) : null, hit = find.trim().toUpperCase();
  const on = (l: Lane) => l.code === selected || (!!hit && (l.code.includes(hit) || l.sku === hit));
  const target = mini ? lanes.find((l) => l.code === selected) : undefined;
  const tb = target?.bins.some((b) => b.x !== null) ? box(target.bins.filter((b) => b.x !== null)) : null;
  const ret = cfg.returnLane && lanes.some((l) => l.code === cfg.returnLane) ? cfg.marks.find((m) => m[0] === "return") : undefined;
  return (
    <svg className={(mini ? "map mini" : view ? "map focus" : "map" + (vb[2] > 90 ? " lg" : "")) + (hits?.size ? " finding" : "")} style={mini ? undefined : zoom === 1 ? { maxHeight: view ? "calc(100vh - 330px)" : "max(720px, calc(100vh - 230px))" } : { width: `${zoom * 100}%` }} viewBox={view ? `${view.x} ${view.y} ${view.w} ${view.h}` : cfg.viewBox} role="img" aria-label={(mini ? "Vị trí pallet " + selected + " trên sơ đồ " : "Sơ đồ vị trí ") + cfg.name}>
      <defs><pattern id="belt" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M0 .5H1" className="k-belt" /></pattern>
        {/* Ô đầy một nửa: nửa dưới tô màu đầy, nửa trên để màu chưa có hàng (nhìn được không chỉ bằng màu). */}
        <linearGradient id="fill-half" x1="0" y1="1" x2="0" y2="0"><stop offset="50%" style={{ stopColor: "var(--f100)" }} /><stop offset="50%" style={{ stopColor: "var(--fhalf)" }} /></linearGradient></defs>
      <g pointerEvents="none">{ORDER.flatMap((k) => cfg.marks.filter((m) => m[0] === k).map((m) => <Shape key={m.join("|")} m={m} bottom={bottom} />))}
        {cfg.arrows.map(([x, y, d]) => <path key={x + "-" + y} className="k-arrow" d="M-.8 -.55 .8 0 -.8 .55Z" transform={`translate(${x} ${y}) rotate(${d})`} />)}
        {!mini && cfg.widths.map(([t, x, y]) => <text key={x + "-" + y} className="mt halo" x={x} y={y} fontSize={0.7} textAnchor="middle">{t}</text>)}</g>
      {ret && onPick && <rect className={"k-hit" + (selected === cfg.returnLane ? " sel" : "")} data-area={cfg.returnLane} x={ret[2]} y={ret[3]} width={ret[4]} height={ret[5]} onClick={() => onPick(cfg.returnLane)}><title>{cfg.returnLane}</title></rect>}
      {lanes.flatMap((l) => l.bins.filter((b) => b.x !== null).map((b) => { const p = !mini && paint ? paint(l, b) : null;
        return <rect key={l.code + b.n} data-lane={l.code} data-bin={`${l.code}-${String(b.n).padStart(2, "0")}`} className={"c" + (l.count === "SUBMITTED" && !paint ? " wait" : "") + (hits?.has(`${l.code}-${String(b.n).padStart(2, "0")}`) ? " hit" : "") + (l.code === to || chosen?.has(`${l.code}-${String(b.n).padStart(2, "0")}`) ? " sel to" : on(l) ? " sel" : "")} x={b.x!} y={b.y!} width={0.94} height={0.94} fill={p ? p.fill : mini ? (l.code === selected ? "var(--brand)" : l.zone === "PL" ? "var(--pl)" : "var(--pw)") : statusFill(l, b, byGroup)} onClick={onPick && (() => onPick(l.code, b.n))}><title>{p?.tip ?? `${l.code}-${String(b.n).padStart(2, "0")}${l.sku ? " · " + l.sku : ""}${b.p ? " · sát cột" : ""}${l.locked ? " · đang khóa: " + l.locked : ""}`}</title></rect>; }))}
      {!mini && hits?.size ? <g pointerEvents="none">{lanes.flatMap((l) => l.bins.filter((b) => b.x !== null && hits.has(`${l.code}-${String(b.n).padStart(2, "0")}`)).map((b) => <circle key={"h" + l.code + b.n} className="hitring" cx={b.x! + 0.47} cy={b.y! + 0.47} r={0.95} />))}</g> : null}
      {!mini && lanes.flatMap((l) => l.bins.filter((b) => b.p && b.x !== null).map((b) => <circle key={"p" + l.code + b.n} className="pillar" cx={b.x! + 0.47} cy={b.y! + 0.47} r={0.17} pointerEvents="none" />))}
      {lanes.flatMap((l) => (l.code === selected || l.code === to ? l.bins.filter((b) => b.x !== null && `${l.code}-${String(b.n).padStart(2, "0")}` === cell) : []).map((b) => <circle key="cell" className="cell" cx={b.x! + 0.47} cy={b.y! + 0.47} r={0.38} pointerEvents="none" />))}
      <g pointerEvents="none">{[...racks].map(([r, bs]) => { const b = box(bs); const tall = b.y1 - b.y0 > (b.x1 - b.x0) * 2;
        // Hai dãy đặt lưng nhau: nhãn của dãy dưới/phải đưa ra phía ngoài để không đè lên dãy kia.
        const touch = [...racks.values()].map(box).some((o) => (tall ? o.x1 === b.x0 && o.y0 < b.y1 && o.y1 > b.y0 : o.y1 === b.y0 && o.x0 < b.x1 && o.x1 > b.x0));
        // Dãy sát tường bên trái: nhãn đưa sang phải (lối đi) để không chìm vào tường.
        const right = touch || cfg.labelRight.includes(r);
        return <text key={r} className="rk halo" fontSize={0.85} textAnchor="middle" transform={tall ? `translate(${right ? b.x1 + 0.85 : b.x0 - 0.25} ${(b.y0 + b.y1) / 2}) rotate(-90)` : `translate(${(b.x0 + b.x1) / 2} ${touch ? b.y1 + 0.8 : b.y0 - 0.15})`}>{r}</text>; })}</g>
      {tb && <g pointerEvents="none"><rect className="here" x={tb.x0 - 0.6} y={tb.y0 - 0.6} width={tb.x1 - tb.x0 + 1.2} height={tb.y1 - tb.y0 + 1.2} rx={0.6} /><circle className="here" cx={(tb.x0 + tb.x1) / 2} cy={(tb.y0 + tb.y1) / 2} r={vb[2] / 14} /></g>}
    </svg>);
}
/** Chú giải mặt bằng, chỉ liệt kê loại có trên sơ đồ của kho đang xem. */
export function MapLegend({ wh }: { wh: Wh }) {
  const has = new Set(WAREHOUSES[wh].marks.map((m) => m[0]));
  const all: [Kind, string][] = [["wall", wh === "8000" ? "Tường bao (suy ra)" : "Tường"], ["aisle", "Lối đi"], ["door", "Cửa ra vào"], ["door-in", "Cửa nhận hàng"], ["door-out", "Cửa xuất"], ["staging", wh === "8000" ? "Đóng hàng - bàn giao" : "Xuất hàng OB"], ["conveyor", "Băng chuyền"], ["column", "Cột"], ["return", "Hàng hoàn"], ["area", "Khu khác"]];
  return <div className="legend">{all.filter(([k]) => has.has(k)).map(([k, t]) => <span key={k} className="m"><i className={"sw sw-" + k} />{t}</span>)}</div>;
}
