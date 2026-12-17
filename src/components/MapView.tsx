"use client";
import { useEffect, useRef, useState } from "react";
import { WhMap, type Lane, type Paint } from "@/components/WhMap";
import { areaGroups, areaView, inArea } from "@/lib/areas";
import type { Wh } from "@/lib/const";
type Props = { wh: Wh; lanes: Lane[]; selected?: string; to?: string; spots?: string[]; cell?: string; hits?: Set<string>; byGroup?: boolean; paint?: Paint; fitBox?: boolean; areas?: boolean; scope?: string; defaultArea?: string; laneFind?: boolean; onPick: (code: string, depth?: number) => void };
const key = (wh: Wh, scope = "") => "khu-vuc" + scope + ":" + wh;
/** Dãy: phóng cho mỗi hàng rộng khoảng 22 px để chạm trúng. Cả khu: tối đa 200% để còn nhìn được bao quát. */
const fitZoom = (width: number, units: number, max: number) => Math.min(max, Math.max(1, Math.ceil((units * 22 * 2) / width) / 2));
/** Sơ đồ có ô tìm và thu phóng. Màn hình hẹp mở sẵn 300% để chạm trúng hàng. */
export function MapView({ wh, lanes, selected, to, spots, cell, hits, byGroup, paint, fitBox, areas, scope, defaultArea = "", laneFind = true, onPick }: Props) {
  const [find, setFind] = useState(""), [zoom, setZoom] = useState(1), [area, setArea] = useState(""), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (window.innerWidth < 700) setZoom(3); }, []);
  // Khung sơ đồ cố định chiều cao (màn hình web): cho CSS biết chiều cao trong khung để sơ đồ 100% vừa khít, không phải cuộn.
  useEffect(() => {
    const b = box.current;
    if (!fitBox || !b) return;
    const set = () => { const c = getComputedStyle(b); b.style.setProperty("--maph", `${Math.max(0, b.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) - 2)}px`); };
    set(); const ro = new ResizeObserver(set); ro.observe(b);
    return () => ro.disconnect();
  }, [fitBox]);
  // Nhớ khu vực đã chọn theo từng kho, nhân viên làm một khu không phải chọn lại mỗi lần.
  useEffect(() => { if (!areas) return; try { setArea(localStorage.getItem(key(wh, scope)) ?? defaultArea); } catch { setArea(defaultArea); } }, [areas, wh, scope, defaultArea]);
  const known = !area || !lanes.length || lanes.some((l) => inArea(l, area)), shown = known ? area : "";
  const view = shown ? areaView(wh, lanes.filter((l) => inArea(l, shown))) : null, units = view?.w;
  useEffect(() => {
    const width = box.current?.clientWidth;
    if (areas && width) setZoom(units ? fitZoom(width, units, shown.includes("-") ? 5 : 2) : window.innerWidth < 700 ? 3 : 1);
    box.current?.scrollTo(0, 0); jump.current = !!units;
  }, [areas, units, shown]);
  // Sau khi đổi khu, cuộn tới vị trí đầu tiên (góc trên trái) để không rơi vào khoảng trống.
  const jump = useRef(false);
  useEffect(() => {
    const b = box.current;
    if (!jump.current || !b) return;
    const t = requestAnimationFrame(() => {
      const rs = [...b.querySelectorAll("rect.c, rect.k-hit")].map((e) => e.getBoundingClientRect()).sort((p, q) => p.left + p.top - q.left - q.top);
      if (!rs[0]) return;
      const o = b.getBoundingClientRect(); jump.current = false;
      b.scrollBy({ left: rs[0].left - o.left - 24, top: rs[0].top - o.top - 36 });
    });
    return () => cancelAnimationFrame(t);
  });
  function pickArea(v: string) { setArea(v); setFind(""); try { localStorage.setItem(key(wh, scope), v); } catch { /* không lưu được thì chỉ giữ trong phiên */ } }
  const hit = find.trim().toUpperCase();
  const outside = !!shown && !!hit && !lanes.some((l) => inArea(l, shown) && (l.code.includes(hit) || l.sku === hit)) && lanes.some((l) => l.code.includes(hit) || l.sku === hit);
  // Cuộn khung sơ đồ (không cuộn cả trang) tới hàng đang tìm.
  useEffect(() => {
    const b = box.current, hit = find.trim() ? b?.querySelector(".c.sel") : null;
    if (!b || !hit) return;
    const r = hit.getBoundingClientRect(), o = b.getBoundingClientRect();
    b.scrollBy({ left: r.left - o.left - o.width / 2, top: r.top - o.top - o.height / 2 });
  }, [find, zoom, shown]);
  // Có mã hàng đang tìm thì cuộn khung sơ đồ tới vị trí đầu tiên của mã đó.
  useEffect(() => {
    const b = box.current, first = hits?.size ? b?.querySelector(".c.hit") : null;
    if (!b || !first) return;
    const r = first.getBoundingClientRect(), o = b.getBoundingClientRect();
    b.scrollBy({ left: r.left - o.left - o.width / 2, top: r.top - o.top - o.height / 2 });
  }, [hits, zoom, shown]);
  return (<div className="mapview"><div className="mapctl">
    {areas && <label className="areapick">Khu vực
      <select aria-label="Khu vực cập nhật" value={shown} onChange={(e) => pickArea(e.target.value)}><option value="">Toàn kho</option>
        {areaGroups(lanes).map((g) => <optgroup key={g.zone} label={g.label}><option value={g.zone}>{g.rows.length ? `Cả khu ${g.zone}` : g.label}</option>{g.rows.map((r) => <option key={r} value={r}>Dãy {r}</option>)}</optgroup>)}</select></label>}
    <div className="row">{laneFind && <input aria-label="Tìm hàng hoặc mã sản phẩm" placeholder="Tìm hàng (vd PL-E-01) hoặc mã sản phẩm" value={find} onChange={(e) => setFind(e.target.value)} />}
      <div className="zoom" role="group" aria-label="Thu phóng sơ đồ"><button type="button" className="btn alt" aria-label="Thu nhỏ" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button><span className="m">{zoom * 100}%</span><button type="button" className="btn alt" aria-label="Phóng to" disabled={zoom >= 5} onClick={() => setZoom(zoom + 0.5)}>+</button></div></div>
    {outside && <p className="m">Không có trong khu đang chọn. <button type="button" className="chip" onClick={() => { setArea(""); try { localStorage.setItem(key(wh, scope), ""); } catch { /* bỏ qua */ } }}>Xem toàn kho</button></p>}
    </div><div className="card sc mapbox" ref={box}><WhMap wh={wh} lanes={lanes} selected={selected} to={to} spots={spots} cell={cell} find={find} hits={hits} byGroup={byGroup} paint={paint} zoom={zoom} area={shown} onPick={onPick} /></div>
  </div>);
}
