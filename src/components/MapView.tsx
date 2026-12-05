"use client";
import { useEffect, useRef, useState } from "react";
import { WhMap, type Lane } from "@/components/WhMap";
import type { Wh } from "@/lib/const";
type Props = { wh: Wh; lanes: Lane[]; selected?: string; to?: string; cell?: string; onPick: (code: string, depth?: number) => void };
/** Sơ đồ có ô tìm và thu phóng. Màn hình hẹp mở sẵn 300% để chạm trúng ô. */
export function MapView({ wh, lanes, selected, to, cell, onPick }: Props) {
  const [find, setFind] = useState(""), [zoom, setZoom] = useState(1), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (window.innerWidth < 700) setZoom(3); }, []);
  // Cuộn khung sơ đồ (không cuộn cả trang) tới ô đang tìm.
  useEffect(() => {
    const b = box.current, hit = find.trim() ? b?.querySelector(".c.sel") : null;
    if (!b || !hit) return;
    const r = hit.getBoundingClientRect(), o = b.getBoundingClientRect();
    b.scrollBy({ left: r.left - o.left - o.width / 2, top: r.top - o.top - o.height / 2 });
  }, [find, zoom]);
  return (<div className="mapview">
    <div className="row"><input aria-label="Tìm ô hoặc mã hàng" placeholder="Tìm ô hoặc mã hàng" value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="zoom" role="group" aria-label="Thu phóng sơ đồ"><button type="button" className="btn alt" aria-label="Thu nhỏ" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>−</button><span className="m">{zoom * 100}%</span><button type="button" className="btn alt" aria-label="Phóng to" disabled={zoom >= 5} onClick={() => setZoom(zoom + 0.5)}>+</button></div></div>
    <div className="card sc mapbox" ref={box}><WhMap wh={wh} lanes={lanes} selected={selected} to={to} cell={cell} find={find} zoom={zoom} onPick={onPick} /></div>
  </div>);
}
