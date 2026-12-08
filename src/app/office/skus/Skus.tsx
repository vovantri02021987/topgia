"use client";
import { useState } from "react";
import { rpc, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
type Sku = { code: string; name: string; pack_spec: string | null; uom: string; units_per_case: number; cases_per_pallet: number | null; shelf_life_days: number | null; category: string | null };
type Group = { name: string; n: number };
// Dán từ Excel (tab) hoặc CSV dùng dấu ";". Chỉ bỏ dòng đầu khi ô đầu đúng là chữ tiêu đề (không bỏ nhầm mã như MASK-01).
const HEADER = ["mã sp (gốc)", "mã sp", "mã", "mã hàng", "mã sku", "sku", "code", "mã ô", "ô"];
const cells = (text: string) => text.split(/\r?\n/).map((l) => l.split(l.includes("\t") ? "\t" : ";").map((c) => c.trim())).filter((r) => r.some(Boolean))
  .filter((r, i) => !(i === 0 && HEADER.includes(r[0].normalize("NFC").toLowerCase())));
const num = (s: string | undefined, line: number, what: string) => { if (!s) return undefined; if (!/^\d+$/.test(s) || +s < 1) throw new Error(`Dòng ${line}: ${what} phải là số nguyên dương, nhận được "${s}"`); return +s; };
export function Skus({ canImport, canAssign }: { canImport: boolean; canAssign: boolean }) {
  const { wh } = useWh();
  const [q, setQ] = useState(""), [page, setPage] = useState(1);
  const [cat, setCat] = useState<string | null>(null); // null = tất cả, "" = chưa phân nhóm
  const { data, error, reload } = useRpc<{ total: number; rows: Sku[]; groups: Group[]; none: number }>("sku.list", cat === null ? { q, page } : { q, page, cat });
  const [text, setText] = useState(""), [slots, setSlots] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<string>) { setBusy(true); setMsg(""); setBad(""); try { setMsg(await fn()); reload(); } catch (e) { setBad((e as Error).message); } setBusy(false); }
  return (<>
    <h1>Mã hàng</h1>
    {(canImport || canAssign) && <div className="g k">{canImport && <div className="card"><h2>Nạp danh mục</h2><p className="m">Dán từ Excel, mỗi dòng: Mã · Tên · Quy cách đóng gói · ĐVT · Số đơn vị/thùng · Quy cách xếp pallet (số thùng-kiện/pallet) · Hạn dùng (ngày). Mã đã có sẽ được cập nhật; cột để trống thì giữ giá trị cũ.</p>
      <textarea aria-label="Danh mục mã hàng" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn" disabled={busy || !text.trim()} onClick={() => run(async () => {
        const rows = cells(text).map((r, i) => { if (!r[0] || !r[1]) throw new Error(`Dòng ${i + 1}: thiếu mã hoặc tên`); return { code: r[0], name: r[1], pack_spec: r[2] || undefined, uom: r[3] || undefined, units_per_case: num(r[4], i + 1, "số đơn vị/thùng"), cases_per_pallet: num(r[5], i + 1, "thùng/pallet"), shelf_life_days: num(r[6], i + 1, "hạn dùng") }; });
        const r = await rpc("sku.import", { rows }); setText(""); return `Đã nạp ${r.count} mã`; })}>Nạp</button></div>}
      {canAssign && <div className="card"><h2>Gán mã cho hàng PL · {WAREHOUSES[wh].name}</h2><p className="m">Mỗi dòng: mã của hàng PL ({WAREHOUSES[wh].sample}) · Mã hàng (SKU). Để trống mã hàng để bỏ gán. Sai một dòng thì không dòng nào được lưu.</p>
        <textarea aria-label="Danh sách gán hàng" rows={6} value={slots} onChange={(e) => setSlots(e.target.value)} />
        <button className="btn" disabled={busy || !slots.trim()} onClick={() => run(async () => { const r = await rpc("slot.assign", { wh, rows: cells(slots).map((r) => ({ lane: r[0], sku: r[1] || null })) }); setSlots(""); return `Đã gán ${r.count} hàng`; })}>Gán</button></div>}</div>}
    {msg && <p className="msg" role="status">{msg}</p>}<Err e={bad || error} />
    <div className="card" style={{ marginTop: 12 }}><div className="row"><input placeholder="Tìm mã, tên, quy cách đóng gói" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></div>
      {data && <div className="chips" role="group" aria-label="Lọc theo nhóm hàng">
        <button type="button" className={"chip" + (cat === null ? " on" : "")} aria-pressed={cat === null} onClick={() => { setCat(null); setPage(1); }}>Tất cả <span className="m">{data.groups.reduce((a, g) => a + g.n, 0) + data.none}</span></button>
        {data.groups.map((g) => <button type="button" key={g.name} className={"chip" + (cat === g.name ? " on" : "")} aria-pressed={cat === g.name} onClick={() => { setCat(g.name); setPage(1); }}>{g.name} <span className="m">{g.n}</span></button>)}
        {data.none > 0 && <button type="button" className={"chip" + (cat === "" ? " on" : "")} aria-pressed={cat === ""} onClick={() => { setCat(""); setPage(1); }}>Chưa phân nhóm <span className="m">{data.none}</span></button>}</div>}
      <div className="sc"><table><thead><tr><th>Mã</th><th>Tên</th><th>Nhóm hàng</th><th>Quy cách đóng gói</th><th>ĐVT</th><th className="num">ĐV/thùng</th><th className="num">Thùng-kiện/pallet</th><th className="num">Hạn dùng (ngày)</th></tr></thead>
        <tbody>{data?.rows.map((s) => <tr key={s.code}><td><b>{s.code}</b></td><td>{s.name}</td><td>{canImport ? <select aria-label={`Nhóm hàng của ${s.code}`} value={s.category ?? ""} disabled={busy} onChange={(e) => run(async () => { await rpc("sku.category", { codes: [s.code], cat: e.target.value || null }); return `Đã đổi nhóm của ${s.code}`; })}><option value="">Chưa phân nhóm</option>{data.groups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}</select> : s.category ?? "—"}</td><td>{s.pack_spec}</td><td>{s.uom}</td><td className="num">{s.units_per_case}</td><td className="num">{s.cases_per_pallet}</td><td className="num">{s.shelf_life_days}</td></tr>)}</tbody></table></div>
      {data && <Pager page={page} total={data.total} size={100} set={setPage} />}</div>
  </>);
}
