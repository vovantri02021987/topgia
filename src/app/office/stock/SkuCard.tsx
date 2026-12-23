"use client";
import { useState } from "react";
import { downloadCsv, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WAREHOUSES } from "@/lib/const";
import { STATUS_LABEL, daysOfCover, suggest, type SkuStatus, type SkuStockRow } from "@/lib/ton-an-toan";
type Data = { total: number; qty: number; counts: { all: number } & Record<SkuStatus, number>; rows: SkuStockRow[] };
const SIZE = 100;
const TONE: Record<SkuStatus, string> = { OUT: "cc-bad", LOW: "cc-warn", OK: "cc-ok" };
// Dán từ Excel (tab) hoặc CSV dùng dấu ";": mã · số lượng. Để trống số lượng = bỏ khai báo.
function parse(text: string) {
  return text.split(/\r?\n/).map((l) => l.split(l.includes("\t") ? "\t" : ";").map((c) => c.trim())).filter((r) => r.some(Boolean)).map((r, i) => {
    if (!r[0]) throw new Error(`Dòng ${i + 1}: thiếu mã hàng`);
    if (r[1] && !/^\d+$/.test(r[1])) throw new Error(`Dòng ${i + 1}: tồn an toàn phải là số nguyên không âm, nhận được "${r[1]}"`);
    return { sku: r[0], qty: r[1] ? +r[1] : null };
  });
}
const num = (v: string) => +v.replace(",", ".");
function parseSales(text: string) {
  return text.split(/\r?\n/).map((l) => l.split(l.includes("\t") ? "\t" : ";").map((c) => c.trim())).filter((r) => r.some(Boolean)).map((r, i) => {
    if (!r[0]) throw new Error(`Dòng ${i + 1}: thiếu mã hàng`);
    const v = r.slice(1, 5).map(num);
    if (v.length < 4 || v.some((x) => !Number.isFinite(x) || x < 0)) throw new Error(`Dòng ${i + 1}: cần 4 số bán/ngày không âm sau mã hàng`);
    return { sku: r[0], normal: v[0], d7: v[1], d30: v[2], all: v[3] };
  });
}
export function SkuCard({ canManage }: { canManage: boolean }) {
  const { wh } = useWh();
  const [q, setQ] = useState(""), [status, setStatus] = useState<SkuStatus | "">(""), [page, setPage] = useState(1);
  const [sales, setSales] = useState(""), [asOf, setAsOf] = useState(""), [text, setText] = useState(""), [msg, setMsg] = useState(""), [bad, setBad] = useState(""), [busy, setBusy] = useState(false);
  const { data, error, reload } = useRpc<Data>("stock.bysku", status ? { wh, q, status, page } : { wh, q, page });
  async function save(rows: { sku: string; qty: number | null }[], ok: string) {
    setBusy(true); setMsg(""); setBad("");
    try { await rpc("sku.safety", { wh, rows }); setMsg(ok); reload(); return true; } catch (e) { setBad((e as Error).message); return false; } finally { setBusy(false); }
  }
  const pick = (s: SkuStatus | "") => { setStatus(s); setPage(1); };
  const c = data?.counts;
  return (<section className="card skucard"><h2>Tồn kho theo SKU · {WAREHOUSES[wh].name}</h2>
    <p className="m">Số lượng tính bằng thùng/kiện. Hết tồn: tồn bằng 0 với mã đã đặt tồn an toàn hoặc đang gán hàng PL. Dưới tồn an toàn: còn hàng nhưng thấp hơn mức an toàn.</p>
    <div className="row"><input placeholder="Tìm mã, tên hàng" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <button className="btn alt" onClick={async () => { setBad(""); try { const d = await rpc<Data>("stock.bysku", { wh, q, ...(status ? { status } : {}), page: 1, all: true });
        downloadCsv(`ton-theo-sku-${wh}.csv`, [["Mã hàng", "Tên", "Tồn (thùng/kiện)", "Tồn an toàn", "Bán TB/ngày", "Đủ bán (ngày)", "Trạng thái", "Đề xuất phương án"], ...d.rows.map((r) => [r.sku, r.name, r.qty, r.safety, r.avg_normal, daysOfCover(r), STATUS_LABEL[r.status], suggest(r)])]); } catch (e) { setBad((e as Error).message); } }}>Xuất CSV</button></div>
    <div className="chips skuchips" role="group" aria-label="Lọc theo trạng thái">
      <button type="button" className={"chip" + (status === "" ? " on" : "")} aria-pressed={status === ""} onClick={() => pick("")}>Tất cả <span className="m">{c?.all ?? "–"}</span></button>
      {(["OUT", "LOW", "OK"] as const).map((s) => <button key={s} type="button" className={"chip" + (status === s ? " on" : "")} aria-pressed={status === s} onClick={() => pick(s)}>{STATUS_LABEL[s]} <span className="m">{c?.[s] ?? "–"}</span></button>)}</div>
    <Err e={bad || error} />{msg && <p className="msg" role="status">{msg}</p>}
    <div className="sc"><table><thead><tr><th>Mã</th><th>Tên hàng</th><th className="num">Tồn</th><th className="num">Tồn kho an toàn</th><th className="num" title="Số Đã phát trung bình mỗi ngày, bỏ ngày cao điểm">Bán TB/ngày</th><th className="num" title="Tồn cả hai kho chia TB bán/ngày">Đủ bán (ngày)</th><th>Trạng thái</th><th>Đề xuất phương án</th></tr></thead>
      <tbody>{data?.rows.map((r) => <tr key={r.sku}><td><b>{r.sku}</b></td><td>{r.name}</td><td className="num">{fmt(r.qty)}</td>
        <td className="num">{canManage ? <input className="n skusafe" inputMode="numeric" aria-label={`Tồn an toàn của ${r.sku}`} defaultValue={r.safety ?? ""} disabled={busy} key={r.sku + ":" + (r.safety ?? "")}
          onBlur={(e) => { const v = e.target.value.trim(); if (v === String(r.safety ?? "")) return; if (v !== "" && !/^\d+$/.test(v)) { setBad(`Tồn an toàn của ${r.sku} phải là số nguyên không âm`); e.target.value = String(r.safety ?? ""); return; } void save([{ sku: r.sku, qty: v === "" ? null : +v }], `Đã lưu tồn an toàn của ${r.sku}`); }} /> : r.safety === null ? "–" : fmt(r.safety)}</td>
        <td className="num">{r.avg_normal === null ? "–" : fmt(r.avg_normal)}</td><td className="num">{daysOfCover(r) ?? "–"}</td>
        <td><span className={"cc-pill " + TONE[r.status]}>{STATUS_LABEL[r.status]}</span></td><td className="skusug">{suggest(r)}</td></tr>)}</tbody></table>
      {data?.total === 0 && <p className="m">{status || q ? "Không có mã nào khớp." : "Chưa có mã nào có tồn hoặc tồn an toàn. Tồn xuất hiện sau khi phiếu đếm được duyệt hoặc cất hàng mới nhập."}</p>}</div>
    {data && <Pager page={page} total={data.total} size={SIZE} set={setPage} />}
    {canManage && <details className="skuimp"><summary><b>Nạp tồn kho an toàn hàng loạt</b></summary>
      <p className="m">Mỗi dòng: Mã hàng · Tồn an toàn (thùng/kiện) cho {WAREHOUSES[wh].name}. Để trống số lượng để bỏ khai báo. Sai một dòng thì không dòng nào được lưu.</p>
      <textarea aria-label="Danh sách tồn an toàn" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn" disabled={busy || !text.trim()} onClick={async () => { let rows; try { rows = parse(text); } catch (e) { setBad((e as Error).message); return; } if (await save(rows, `Đã lưu tồn an toàn của ${rows.length} mã`)) setText(""); }}>Lưu</button></details>}

    {canManage && <details className="skuimp"><summary><b>Nạp trung bình bán/ngày</b></summary>
      <p className="m">Mỗi dòng 5 cột: Mã hàng · TB/ngày bình thường · TB 7 ngày gần nhất · TB 30 ngày gần nhất · TB toàn kỳ (đơn vị cùng đơn vị với tồn). Dán từ Excel hoặc CSV dấu ";". Cột Đủ bán dùng TB bình thường. Sai một dòng thì không dòng nào được lưu.</p>
      <label>Số liệu đến ngày <input type="date" aria-label="Số liệu bán đến ngày" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
      <textarea aria-label="Danh sách trung bình bán" rows={5} value={sales} onChange={(e) => setSales(e.target.value)} />
      <button className="btn" disabled={busy || !sales.trim() || !asOf} onClick={async () => { let rows; try { rows = parseSales(sales); } catch (e) { setBad((e as Error).message); return; } setBusy(true); setMsg(""); setBad("");
        try { await rpc("sku.sales", { asOf, rows }); setMsg(`Đã lưu TB bán/ngày của ${rows.length} mã`); setSales(""); reload(); } catch (e) { setBad((e as Error).message); } finally { setBusy(false); } }}>Lưu</button></details>}
  </section>);
}
