"use client";
import { useState } from "react";
import bwipjs from "bwip-js/browser";
import { rpc } from "@/components/api";
import { Err } from "@/components/ui";
import { WH } from "@/lib/const";
const RACKS = ["PL-E-01", "PL-E-02", "PL-E-03", "PL-E-04", "PL-E-05", "PL-E-06", "PL-F-01", "PL-F-02", "PL-G-01", "PL-G-02", "PL-H-01", "PL-H-02", "PL-H-04", "PL-H-05", "PL-H-06", "PW-D-01", "PW-D-02", "PW-D-03", "PW-E-01", "PW-E-02", "PW-E-03", "PW-E-04", "PW-E-05", "PW-F-01", "PW-G-01", "QT"];
type L = { code: string; depth: number; sku: string | null; name: string | null; svg: string };
export default function Labels() {
  const [rack, setRack] = useState(RACKS[0]), [rows, setRows] = useState<L[]>([]), [err, setErr] = useState("");
  return (<>
    <div className="noprint"><h1>Tem QR đầu ô (100 × 50 mm)</h1>
      <div className="row"><select aria-label="Dãy" value={rack} onChange={(e) => { setRack(e.target.value); setRows([]); }}>{RACKS.map((r) => <option key={r}>{r}</option>)}</select>
        <button className="btn" onClick={async () => { setErr(""); try { const d = await rpc<L[]>("labels", { rack }); setRows(d.map((l) => ({ ...l, svg: bwipjs.toSVG({ bcid: "qrcode", text: `${WH}:${l.code}` }) }))); } catch (e) { setErr((e as Error).message); } }}>Tạo tem</button>
        <button className="btn alt" disabled={!rows.length} onClick={() => print()}>In {rows.length || ""} tem</button></div><Err e={err} /></div>
    <div className="labels">{rows.map((l) => <div className="label" key={l.code}><div dangerouslySetInnerHTML={{ __html: l.svg }} style={{ display: "contents" }} /><div><b>{l.code}</b>Kho {WH} · sâu {l.depth}<br />{l.sku ? <><strong>{l.sku}</strong><br /><small>{l.name}</small></> : ""}</div></div>)}</div>
  </>);
}
