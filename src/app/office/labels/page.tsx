"use client";
import { useState } from "react";
import bwipjs from "bwip-js/browser";
import { rpc } from "@/components/api";
import { Err } from "@/components/ui";
import { WAREHOUSES, WH_CODES, type Wh } from "@/lib/const";
type L = { code: string; depth: number; sku: string | null; name: string | null; svg: string; pos?: number };
type Paper = "a5" | "a4" | "s";
const PAPER: Record<Paper, { name: string; page: string; per: number }> = { a5: { name: "A5 ngang (1 tem/tờ)", page: "A5 landscape", per: 1 }, a4: { name: "A4 dọc (2 tem/tờ)", page: "A4 portrait", per: 2 }, s: { name: "Tem nhỏ 100 × 50 mm", page: "100mm 50mm", per: 1 } };
type Raw = Omit<L, "svg" | "pos"> & { bins: string[] };
export default function Labels() {
  const RACKS = WH_CODES.flatMap((w) => WAREHOUSES[w].racks.map((r) => `${w}:${r}`)); // gộp dãy của cả hai kho
  const [sel, setRack] = useState(RACKS[0]), [wh, rack] = sel.split(":") as [Wh, string], [rows, setRows] = useState<L[]>([]), [err, setErr] = useState(""), [perPos, setPerPos] = useState(false), [paper, setPaper] = useState<Paper>("a5");
  return (<>
    <div className="noprint"><style>{`@media print{@page{size:${PAPER[paper].page};margin:0}}`}</style><h1>Tem QR</h1>
      <div className="row"><select aria-label="Dãy" value={sel} onChange={(e) => { setRack(e.target.value); setRows([]); }}>{WH_CODES.map((w) => <optgroup key={w} label={WAREHOUSES[w].name}>{WAREHOUSES[w].racks.map((r) => <option key={w + r} value={`${w}:${r}`}>{r}</option>)}</optgroup>)}</select>
        <select aria-label="Khổ giấy" value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>{(Object.keys(PAPER) as Paper[]).map((k) => <option key={k} value={k}>{PAPER[k].name}</option>)}</select>
        <label className="row"><input type="checkbox" checked={perPos} onChange={(e) => { setPerPos(e.target.checked); setRows([]); }} /> In theo từng vị trí pallet</label>
        <button className="btn" onClick={async () => { setErr(""); try { const d = await rpc<Raw[]>("labels", { wh, rack }), qr = (c: string) => bwipjs.toSVG({ bcid: "qrcode", text: `${wh}:${c}` }); setRows(perPos ? d.flatMap((l) => l.bins.map((b, i) => ({ ...l, code: b, pos: i + 1, svg: qr(b) }))) : d.map((l) => ({ ...l, svg: qr(l.code) }))); } catch (e) { setErr((e as Error).message); } }}>Tạo tem</button>
        <button className="btn alt" disabled={!rows.length} onClick={() => print()}>In {rows.length || ""} tem{rows.length && PAPER[paper].per > 1 ? ` (${Math.ceil(rows.length / PAPER[paper].per)} tờ)` : ""}</button></div><Err e={err} /></div>
    <div className={`labels ${paper}`}>{rows.map((l) => <div className="label" key={l.code}><b className="lc">{l.code}</b><div dangerouslySetInnerHTML={{ __html: l.svg }} style={{ display: "contents" }} /><div className="li">{WAREHOUSES[wh].name} · {l.pos ? `vị trí ${String(l.pos).padStart(2, "0")}/${l.depth}` : `${l.depth} vị trí`}<br />{l.sku ? <><strong>{l.sku}</strong><br /><small>{l.name}</small></> : ""}</div></div>)}</div>
  </>);
}
