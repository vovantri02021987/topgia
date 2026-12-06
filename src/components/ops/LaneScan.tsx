"use client";
import { useState } from "react";
import { useRpc } from "@/components/api";
import { MapView } from "@/components/MapView";
import { Scanner } from "@/components/Scanner";
import { Err } from "@/components/ui";
import type { Lane } from "@/components/WhMap";
import { WAREHOUSES, type Wh } from "@/lib/const";
import { two } from "./common";
import { useHost } from "./host";
/** Chọn vị trí: quét tem, gõ mã, hoặc chạm trên sơ đồ kho. */
export function LaneScan({ wh, label, onScan }: { wh: Wh; label: string; onScan: (tag: string) => void }) {
  const host = useHost(), [open, setOpen] = useState(false);
  return (<>
    <Scanner label={label} onScan={onScan} auto={!host} />
    {host ? <p className="m">Hoặc bấm vào vị trí trên sơ đồ.</p> : <button type="button" className="btn alt wide" onClick={() => setOpen(true)}>Chọn trên sơ đồ</button>}
    {open && <MapPicker wh={wh} title={label} close={() => setOpen(false)} pick={(t) => { setOpen(false); onScan(t); }} />}
  </>);
}
/** Sơ đồ phủ toàn màn hình. Chạm để chọn rồi bấm xác nhận, tránh chạm nhầm hàng bên cạnh. */
function MapPicker({ wh, title, close, pick }: { wh: Wh; title: string; close: () => void; pick: (tag: string) => void }) {
  const { data, error } = useRpc<Lane[]>("map", { wh });
  const [at, setAt] = useState<{ code: string; bin: string }>();
  return (<div className="picker" role="dialog" aria-modal="true" aria-label={"Chọn trên sơ đồ: " + title}>
    <div className="row nw" style={{ justifyContent: "space-between" }}><b>{title} · {WAREHOUSES[wh].name}</b><button type="button" className="btn alt" onClick={close}>Đóng</button></div>
    <Err e={error} />
    <MapView areas wh={wh} lanes={data ?? []} selected={at?.code} cell={at?.bin} onPick={(code, d) => setAt({ code, bin: d ? `${code}-${two(d)}` : code })} />
    {at ? <button type="button" className="btn wide" onClick={() => pick(`${wh}:${at.bin}`)}>Chọn {at.bin}</button> : <p className="m">Chạm vào một vị trí trên sơ đồ.</p>}
  </div>);
}
