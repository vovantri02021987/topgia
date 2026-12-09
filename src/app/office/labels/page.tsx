"use client";
import { useState } from "react";
import bwipjs from "bwip-js/browser";
import { rpc } from "@/components/api";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
type L = { code: string; depth: number; sku: string | null; name: string | null; svg: string; pos?: number };
type Raw = Omit<L, "svg" | "pos"> & { bins: string[] };
export default function Labels() {
  const { wh } = useWh(), RACKS = WAREHOUSES[wh].racks;
  const [rack, setRack] = useState(RACKS[0]), [rows, setRows] = useState<L[]>([]), [err, setErr] = useState(""), [perPos, setPerPos] = useState(false);
  return (<>
    <div className="noprint"><h1>Tem QR (100 × 50 mm)</h1>
      <div className="row"><select aria-label="Dãy" value={rack} onChange={(e) => { setRack(e.target.value); setRows([]); }}>{RACKS.map((r) => <option key={r}>{r}</option>)}</select>
        <label className="row"><input type="checkbox" checked={perPos} onChange={(e) => { setPerPos(e.target.checked); setRows([]); }} /> In theo từng vị trí pallet</label>
        <button className="btn" onClick={async () => { setErr(""); try { const d = await rpc<Raw[]>("labels", { wh, rack }), qr = (c: string) => bwipjs.toSVG({ bcid: "qrcode", text: `${wh}:${c}` }); setRows(perPos ? d.flatMap((l) => l.bins.map((b, i) => ({ ...l, code: b, pos: i + 1, svg: qr(b) }))) : d.map((l) => ({ ...l, svg: qr(l.code) }))); } catch (e) { setErr((e as Error).message); } }}>Tạo tem</button>
        <button className="btn alt" disabled={!rows.length} onClick={() => print()}>In {rows.length || ""} tem</button></div><Err e={err} /></div>
    <div className="labels">{rows.map((l) => <div className="label" key={l.code}><div dangerouslySetInnerHTML={{ __html: l.svg }} style={{ display: "contents" }} /><div><b>{l.code}</b>{WAREHOUSES[wh].name} · {l.pos ? `vị trí ${String(l.pos).padStart(2, "0")}/${l.depth}` : `${l.depth} vị trí`}<br />{l.sku ? <><strong>{l.sku}</strong><br /><small>{l.name}</small></> : ""}</div></div>)}</div>
  </>);
}
