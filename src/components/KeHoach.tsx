"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dmy, dt, fmt, rpc } from "@/components/api";
import { Err } from "@/components/ui";
import type { SkuHit } from "@/components/ops/SkuName";
import { nowVN } from "@/lib/chot-ca";
import { buildBoard, comboLines, comboOf, type ComboRow, editWarnings, type Gift, currentPlanShift, hmin, lineTime, lineTotals, parsePlans, PlanError, type PlanLine, planTotals, planWindow, readSheet, type ParsedBook, SHIFT_LABEL, STOP_REASONS, type BoardData, type LineStop, type PlanView, type StopReason, type Warning } from "@/lib/ke-hoach";

const f1 = (n: number | null | undefined) => (n === null || n === undefined ? "–" : n.toLocaleString("vi-VN", { maximumFractionDigits: 1 }));
const pf = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const tone = (p: number | null) => (p === null ? "" : p >= 0.95 ? "cc-ok" : p >= 0.5 ? "cc-warn" : "cc-bad");
type Saved = { id: number; version: number; warnings: Warning[] };
type ListRow = { id: number; day: string; no: number; version: number; status: string; file: string | null; uploaded_by: string; uploaded_at: string; published_by: string | null; published_at: string | null; qty: number; changed: number };
const STATUS: Record<string, string> = { DRAFT: "Bản nháp", PUBLISHED: "Đang dùng", SUPERSEDED: "Đã thay" };

/** Bảng của ca, tự tải lại mỗi 15 giây khi màn hình đang mở; báo khi kế hoạch đổi phiên bản. */
function useBoard(day: string, no: 1 | 2) {
  const [data, setData] = useState<BoardData>(), [error, setError] = useState(""), [changed, setChanged] = useState<string>("");
  const last = useRef<{ key: string; version: number | null } | null>(null), want = useRef("");
  want.current = `${day}-${no}`;
  const load = useCallback(() => {
    if (!day) return;
    const key = `${day}-${no}`;
    rpc<BoardData>("plan.board", { day, no }).then((d) => {
      if (want.current !== key) return; // trả lời của ngày/ca cũ đến muộn: bỏ
      const v = d.plan?.version ?? null;
      if (last.current?.key === key && last.current.version !== null && last.current.version !== v && v !== null) setChanged(`Kế hoạch vừa cập nhật lên phiên bản ${v} lúc ${dt(d.plan!.published_at!)}. Ô chữ đỏ là ô thay đổi.`);
      last.current = { key, version: v }; setData(d); setError("");
    }).catch((e) => { if (want.current === key) setError(e.message); });
  }, [day, no]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 15000);
    const vis = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [load]);
  return { data, error, reload: load, changed, clearChanged: () => setChanged("") };
}

/** Danh mục quà combo (bảng nhỏ, tải một lần, tải lại sau khi sửa). */
function useCombos() {
  const [rows, setRows] = useState<ComboRow[]>([]);
  const load = useCallback(() => { rpc<ComboRow[]>("combo.list", {}).then(setRows).catch(() => setRows([])); }, []);
  useEffect(() => { load(); }, [load]);
  const map = useMemo(() => new Map(rows.map((r) => [r.sku, r])), [rows]);
  return { rows, map, reload: load };
}
const NO_COMBOS = new Map<string, ComboRow>();
const giftText = (g: Gift[]) => g.map((x) => x.name + (x.qty ? ` ×${f1(x.qty)}/thùng` : "")).join(" + ");

/** Bảng mã hàng × line như file kế hoạch, kèm tiến độ nếu có. */
function PlanTable({ plan, board, combos = NO_COMBOS }: { plan: PlanView; board?: BoardData; combos?: Map<string, ComboRow> }) {
  const cl = comboLines(plan, combos);
  const b = useMemo(() => buildBoard(plan, board?.reported ?? [], board?.received ?? []), [plan, board]);
  const used = plan.lines.filter((l) => plan.items.some((i) => i.cells.some((c) => c.line === l.no)));
  const lines = used.length ? used : plan.lines;
  const lineSum = (no: number) => plan.items.reduce((s, i) => s + (i.cells.find((c) => c.line === no)?.qty ?? 0), 0);
  return (<div className="sc kh-scroll"><table className="kh-table"><thead>
    <tr><th>Mã SP</th><th>Tên hàng</th>{lines.map((l) => <th key={l.no} className={"num" + (l.flagged ? " kh-flag" : "") + (cl.has(l.no) ? " kh-combo" : "")} title={[l.flagged ? "Line tô vàng trong file" : "", cl.has(l.no) ? "Line chạy combo quà" : ""].filter(Boolean).join(" · ") || undefined}>{cl.has(l.no) ? "🎁 " : ""}L{l.no}<br /><small>{l.label}</small></th>)}
      <th className="num">Kế hoạch</th><th className="num">Pallet</th>{board && <><th className="num">Đã ra</th><th className="num">Đã nhận</th><th className="num">% nhận</th><th className="num">Còn phải nhận (pallet)</th></>}</tr></thead>
    <tbody>{b.rows.filter((r) => r.planned || r.reported || r.received).map((r) => <tr key={r.sku}>
      <td>{r.sku}{!r.known && <span className="cc-pill" title="Chưa có trong danh mục mã hàng">mới</span>}</td><td>{r.name}{(() => { const c = comboOf(r.sku, r.name, combos); return c ? <><br /><small className="kh-gift">🎁 {giftText(c.gifts)}{c.source === "name" ? " (theo tên mã)" : ""}</small></> : null; })()}</td>
      {lines.map((l) => { const c = r.cells.find((x) => x.line === l.no), rep = r.byLine.get(l.no); return <td key={l.no} className={"num" + (c?.changed ? " kh-red" : "")}>{c ? fmt(c.qty) : "-"}{board && rep ? <><br /><small className="m">ra {fmt(rep)}</small></> : null}</td>; })}
      <td className="num"><b>{fmt(r.planned)}</b></td><td className="num">{f1(r.pallets)}</td>
      {board && <><td className="num">{fmt(r.reported)}</td><td className="num">{fmt(r.received)}</td><td className={"num " + tone(r.pct)}>{pf(r.pct)}</td><td className="num"><b>{f1(r.palletsRemaining)}</b></td></>}
    </tr>)}</tbody>
    <tfoot>{board && <tr className="kh-time"><th colSpan={2}>Giờ chạy (đã chạy / kế hoạch)</th>{lines.map((l) => { const t = lineTime(board, l.no); return <th key={l.no} className={"num" + (t.stopped ? " kh-stopcell" : "")} title={`Dừng ${t.downMin} phút trong ca`}>{t.stopped ? "DỪNG" : hmin(t.runMin)}<br /><small>/ {hmin(t.plannedMin)}{t.downMin ? ` · dừng ${t.downMin}p` : ""}</small></th>; })}<th colSpan={board ? 6 : 2} /></tr>}<tr><th colSpan={2}>Tổng ca</th>{lines.map((l) => <th key={l.no} className="num">{fmt(lineSum(l.no))}</th>)}<th className="num">{fmt(b.totals.planned)}</th><th className="num">{f1(b.totals.pallets)}</th>
      {board && <><th className="num">{fmt(b.totals.reported)}</th><th className="num">{fmt(b.totals.received)}</th><th className="num">{pf(b.totals.planned ? b.totals.received / b.totals.planned : null)}</th><th className="num">{f1(b.totals.palletsRemaining)}</th></>}</tr></tfoot>
  </table>
    {plan.items.some((i) => !i.cells.length) && <p className="m">Ẩn {plan.items.filter((i) => !i.cells.length).length} mã có trong file nhưng không chạy line nào ở ca này.</p>}
    {b.extra.length > 0 && <><h3>Ngoài kế hoạch ca này</h3><table><thead><tr><th>Mã SP</th><th className="num">Đã ra</th><th className="num">Đã nhận</th></tr></thead>
      <tbody>{b.extra.map((x) => <tr key={x.sku}><td>{x.sku}</td><td className="num">{fmt(x.reported)}</td><td className="num">{fmt(x.received)}</td></tr>)}</tbody></table></>}
  </div>);
}

/** Các line đang chạy combo quà trong ca và quà cần chuẩn bị. */
function ComboPanel({ plan, combos, mobile }: { plan: PlanView; combos: Map<string, ComboRow>; mobile?: boolean }) {
  const cl = comboLines(plan, combos);
  if (!cl.size) return null;
  const label = (no: number) => plan.lines.find((l) => l.no === no)?.label;
  const rows = [...cl.entries()].flatMap(([line, xs]) => xs.map((x) => ({ line, ...x })));
  const unknown = rows.some((r) => r.info.source === "name");
  return (<section className="card kh-combocard"><h2>🎁 Line chạy combo quà · {cl.size} line</h2>
    {mobile ? <ul className="kh-skus">{rows.map((r, k) => <li key={`${r.line}-${r.sku}-${k}`}><span><b>L{r.line}</b>{label(r.line) ? ` ${label(r.line)}` : ""} · {r.name}<br /><small className="kh-gift">🎁 {giftText(r.info.gifts)}</small></span>
      <span className="num">{r.qty !== null ? `${fmt(r.qty)} thùng` : ""}{r.need.some((n) => n.qty !== null) ? <><br /><small className="m">{r.need.filter((n) => n.qty !== null).map((n) => `${fmt(n.qty!)} ${n.name}`).join(", ")}</small></> : null}</span></li>)}</ul>
      : <div className="sc"><table><thead><tr><th>Line</th><th>Mã combo</th><th>Combo</th><th className="num">Thùng KH</th><th>Quà kèm (số quà/thùng)</th><th>Quà cần chuẩn bị</th><th>Nguồn</th></tr></thead>
        <tbody>{rows.map((r, k) => <tr key={`${r.line}-${r.sku}-${k}`}><td><b>L{r.line}</b>{label(r.line) ? ` ${label(r.line)}` : ""}</td><td>{r.sku || <span className="m">theo file</span>}</td><td>{r.name}</td><td className="num">{r.qty !== null ? fmt(r.qty) : "-"}</td>
          <td>{r.info.gifts.map((g, i) => <div key={i}>🎁 {g.name}{g.qty ? ` × ${f1(g.qty)}` : ""}</div>)}{r.info.note ? <small className="m">{r.info.note}</small> : null}</td>
          <td>{r.need.map((n, i) => <div key={i}>{n.qty === null ? <span className="m">chưa có số quà/thùng</span> : `${fmt(n.qty)} ${n.name}`}</div>)}</td>
          <td>{r.info.source === "file" ? "File kế hoạch" : r.info.source === "catalog" ? "Danh mục combo" : <span className="cc-warn">Đoán từ tên mã</span>}</td></tr>)}</tbody></table></div>}
    {unknown && <p className="m">Dòng &quot;Đoán từ tên mã&quot;: chưa khai báo trong Danh mục quà combo nên chưa có số quà/thùng.</p>}
  </section>);
}

/** Danh mục quà combo: khai báo quà và số quà mỗi thùng cho từng mã combo (quyền plan.manage). */
function ComboCatalog({ rows, plan, onDone }: { rows: ComboRow[]; plan: PlanView | null; onDone: () => void }) {
  const map = new Map(rows.map((r) => [r.sku, r]));
  // Mã trong ca đang xem có dấu hiệu combo nhưng chưa khai báo.
  const pending = (plan?.items ?? []).filter((i) => !map.has(i.sku) && comboOf(i.sku, i.name, map));
  const blank = { sku: "", combo: true, note: "", gifts: [{ name: "", qty: "" }] };
  const [f, setF] = useState(blank), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const edit = (sku: string, name = "") => {
    const r = map.get(sku), g = r?.gifts.length ? r.gifts : comboOf(sku, name, new Map())?.gifts ?? [];
    setF({ sku, combo: r ? r.combo : true, note: r?.note ?? "", gifts: [...g.filter((x) => !/chưa khai báo/.test(x.name)).map((x) => ({ name: x.name, qty: x.qty === null ? "" : String(x.qty) })), { name: "", qty: "" }] });
    setErr(""); setMsg("");
  };
  async function save(clear = false) {
    if (busy) return;
    if (!f.sku.trim()) { setErr("Nhập mã combo."); return; }
    const gifts = f.gifts.filter((g) => g.name.trim()).map((g) => ({ name: g.name.trim(), qty: g.qty.trim() === "" ? null : Number(g.qty.replace(",", ".")) }));
    if (gifts.some((g) => g.qty !== null && (!Number.isFinite(g.qty) || g.qty <= 0))) { setErr("Số quà mỗi thùng phải là số lớn hơn 0 (hoặc bỏ trống)."); return; }
    if (!clear && f.combo && !gifts.length) { setErr("Nhập ít nhất một món quà."); return; }
    setBusy(true); setErr("");
    try { await rpc("combo.set", { sku: f.sku.trim(), combo: clear ? null : f.combo, gifts: f.combo ? gifts : [], note: f.note }); setMsg(clear ? `Đã xóa khai báo mã ${f.sku}.` : `Đã lưu combo ${f.sku}.`); setF(blank); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const setGift = (i: number, k: "name" | "qty", v: string) => { const g = f.gifts.map((x, j) => (j === i ? { ...x, [k]: v } : x)); if (i === g.length - 1 && v) g.push({ name: "", qty: "" }); setF({ ...f, gifts: g }); };
  return (<details className="card"><summary><b>Danh mục quà combo</b> <span className="m">({rows.filter((r) => r.combo).length} combo đã khai báo{pending.length ? ` · ${pending.length} mã trong ca chưa khai báo` : ""})</span></summary>
    {pending.length > 0 && <p className="m">Chưa khai báo: {pending.map((i) => <button key={i.sku} type="button" className="btn alt" style={{ margin: 2 }} onClick={() => edit(i.sku, i.name)}>{i.sku} · {i.name}</button>)}</p>}
    <div className="kh-comboform">
      <label>Mã combo <input value={f.sku} maxLength={40} onChange={(e) => setF({ ...f, sku: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={!f.combo} onChange={(e) => setF({ ...f, combo: !e.target.checked })} /> Không phải combo (tắt nhận diện theo tên)</label>
      {f.combo && f.gifts.map((g, i) => <div key={i} className="row"><input placeholder={`Quà ${i + 1}`} aria-label={`Tên quà ${i + 1}`} maxLength={100} value={g.name} onChange={(e) => setGift(i, "name", e.target.value)} />
        <input style={{ width: 110 }} inputMode="decimal" placeholder="Số quà/thùng" aria-label={`Số quà mỗi thùng ${i + 1}`} value={g.qty} onChange={(e) => setGift(i, "qty", e.target.value)} /></div>)}
      <input placeholder="Ghi chú (không bắt buộc)" aria-label="Ghi chú combo" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      <div className="row"><button className="btn" disabled={busy} onClick={() => save()}>Lưu combo</button>{map.has(f.sku.trim()) && <button className="btn alt" disabled={busy} onClick={() => save(true)}>Xóa khai báo</button>}</div>
      <Err e={err} />{msg && <p className="msg ok" role="status">{msg}</p>}
    </div>
    {rows.length > 0 && <div className="sc"><table><thead><tr><th>Mã</th><th>Tên WMS</th><th>Quà kèm (số quà/thùng)</th><th>Ghi chú</th><th>Cập nhật</th><th /></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.sku}><td>{r.sku}</td><td>{r.name ?? <span className="m">chưa có trong danh mục</span>}</td><td>{r.combo ? giftText(r.gifts) : <span className="m">Không phải combo</span>}</td><td>{r.note}</td><td className="m">{r.set_by} · {r.set_at ? dt(r.set_at) : ""}</td>
        <td><button type="button" className="btn alt" onClick={() => edit(r.sku)}>Sửa</button></td></tr>)}</tbody></table></div>}
  </details>);
}

function Kpis({ plan, board }: { plan: PlanView; board: BoardData }) {
  const t = buildBoard(plan, board.reported, board.received).totals;
  return (<div className="cc-kpi" style={{ marginBottom: 12 }}>
    <div><div className="m">Kế hoạch ca</div><div className="cc-big">{fmt(t.planned)}</div><div className="m">thùng · {f1(t.pallets)} pallet{t.cellsWithoutQc ? ` (+${t.cellsWithoutQc} ô thiếu QC)` : ""}</div></div>
    <div><div className="m">Kho đã nhận</div><div className={"cc-big " + tone(t.planned ? t.received / t.planned : null)}>{pf(t.planned ? t.received / t.planned : null)}</div><div className="m">{fmt(t.received)} thùng</div></div>
    <div><div className="m">Còn phải nhận</div><div className="cc-big">{f1(t.palletsRemaining)}</div><div className="m">pallet · {fmt(t.remaining)} thùng</div></div>
    <div><div className="m">Line đã báo ra</div><div className="cc-big">{fmt(t.reported)}</div><div className="m">thùng (không bắt buộc)</div></div>
  </div>);
}

type Draft = { draft: PlanView; warnings: Warning[] };

/** Xem lại các bản nháp vừa lưu (từ file hoặc sửa trên app): xác nhận cảnh báo, phát hành cho kho. */
function DraftReview({ saved, onPublished }: { saved: Draft[]; onPublished: (day: string, no: 1 | 2, msg: string) => void }) {
  const [ack, setAck] = useState<Set<string>>(new Set()), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  // Bản nháp lưu trước giờ vào ca nhưng phát hành sau giờ vào ca: thêm cảnh báo trễ (máy chủ cũng kiểm tra lại).
  const [clock, setClock] = useState(0);
  useEffect(() => { setClock(nowVN()); const x = setInterval(() => setClock(nowVN()), 30000); return () => clearInterval(x); }, []);
  const warns = useMemo(() => saved.map(({ draft, warnings }) => {
    const late = clock >= planWindow(draft.day, draft.no).start && !warnings.some((w) => w.code === "LATE_UPLOAD");
    return late ? [...warnings, { key: "LATE_UPLOAD::", code: "LATE_UPLOAD" as const, message: `Đã qua giờ vào ca ${draft.no} (${draft.no === 1 ? "7h" : "19h"}). Kho có thể đã bắt đầu nhận hàng theo bản trước.` }] : warnings;
  }), [saved, clock]);
  const k = (id: number, key: string) => `${id}|${key}`;
  const allAck = saved.length > 0 && saved.every((s, i) => warns[i].every((w) => ack.has(k(s.draft.id, w.key))));
  async function publish() {
    if (!saved.length || busy) return;
    setBusy(true); setErr("");
    const done: string[] = [];
    try {
      for (const [i, s] of saved.entries()) {
        const r = await rpc<{ version: number; changed: number; removed: number }>("plan.publish", { id: s.draft.id, ack: warns[i].filter((w) => ack.has(k(s.draft.id, w.key))).map((w) => w.key) });
        done.push(`ca ${s.draft.no} ngày ${dmy(s.draft.day)} v${r.version} (${r.changed} ô thay đổi${r.removed ? `, ${r.removed} ô bị bỏ` : ""})`);
      }
      const first = saved[0].draft; onPublished(first.day, first.no, `Đã phát hành ${done.join("; ")}.`);
    } catch (e) { setErr((done.length ? `Đã phát hành ${done.join("; ")}. ` : "") + (e as Error).message); } finally { setBusy(false); }
  }
  const all = warns.flatMap((ws, i) => ws.map((w) => k(saved[i].draft.id, w.key)));
  return (<section className="card cc"><h2>Kiểm tra trước khi phát hành</h2>
    {saved.map((s, i) => <div key={s.draft.id} style={{ marginBottom: 14 }}>
      <h3 style={{ margin: "8px 0" }}>Bản nháp v{s.draft.version} · ca {s.draft.no} ngày {dmy(s.draft.day)} <span className="m">· {s.draft.file}</span></h3>
      {warns[i].length ? <fieldset className="kh-warn"><legend>Xác nhận {warns[i].length} cảnh báo của ca {s.draft.no}</legend>
        {warns[i].map((w) => { const id = k(s.draft.id, w.key); return <label key={id} className="check"><input type="checkbox" checked={ack.has(id)} onChange={(e) => { const x = new Set(ack); if (e.target.checked) x.add(id); else x.delete(id); setAck(x); }} /> {w.message}</label>; })}
      </fieldset> : <p className="msg ok">Ca {s.draft.no}: không có cảnh báo.</p>}
      {!!s.draft.gifts?.length && <ComboPanel plan={s.draft} combos={NO_COMBOS} />}
      <details><summary>Xem bảng ca {s.draft.no}</summary><PlanTable plan={s.draft} /></details>
    </div>)}
    <Err e={err} />
    {all.length > 0 && <button type="button" className="btn alt" onClick={() => setAck(new Set(all))}>Đã xem, xác nhận tất cả cảnh báo</button>}{" "}
    <button className="btn cc-go" disabled={busy || !allAck} onClick={publish}>{allAck ? `Phát hành ${saved.map((s) => `ca ${s.draft.no}`).join(" + ")} cho kho` : "Tích đủ các cảnh báo để phát hành"}</button>
  </section>);
}

async function openDraft(id: number, warnings?: Warning[]): Promise<Draft> {
  const p = await rpc<PlanView>("plan.get", { id });
  return { draft: p, warnings: warnings ?? p.warnings };
}

/** Tải file kế hoạch: đọc ngay trên máy (một trang có thể chứa cả CA 1 và CA 2), lưu bản nháp từng ca. */
function Upload({ drafts, hasSaved, onSaved }: { drafts: BoardData["drafts"]; hasSaved: boolean; onSaved: (s: Draft[]) => void }) {
  const [buf, setBuf] = useState<ArrayBuffer | null>(null), [file, setFile] = useState(""), [book, setBook] = useState<ParsedBook | null>(null), [sheets, setSheets] = useState<string[]>([]), [sheet, setSheet] = useState("");
  const [pick, setPick] = useState<Set<number>>(new Set());
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function read(b: ArrayBuffer, name?: string) {
    setErr(""); setBook(null); onSaved([]);
    try {
      const r = await parsePlans(b, name);
      setBook(r); setSheets(r.sheets); setSheet(r.sheet); setPick(new Set(r.plans.filter((p) => p.items.length).map((p) => p.no)));
    } catch (e) {
      setErr(e instanceof PlanError ? e.message : "Không đọc được file: " + (e as Error).message);
      // Trang đang mở không phải bảng kế hoạch: vẫn cho chọn trang khác.
      try { const s = await readSheet(b, name); setSheets(s.names); setSheet(s.name); } catch { setSheets([]); }
    }
  }
  async function load(f?: File) {
    if (!f) return;
    setErr(""); setBook(null); onSaved([]); setSheets([]); setBuf(null);
    if (!/\.xlsx$/i.test(f.name)) { setErr("Cần file Excel .xlsx (file .xls cũ: mở bằng Excel rồi lưu lại dạng .xlsx)."); return; }
    if (f.size > 15e6) { setErr("File kế hoạch lớn hơn 15 MB, kiểm tra lại có đúng file không."); return; }
    const b = await f.arrayBuffer(); setBuf(b); setFile(f.name); await read(b);
  }
  async function save() {
    if (!book || busy) return;
    const plans = book.plans.filter((p) => pick.has(p.no) && p.items.length);
    if (!plans.length) { setErr("Chọn ít nhất một ca có số thùng."); return; }
    setBusy(true); setErr("");
    const name = sheets.length > 1 ? `${file} · ${book.sheet}`.slice(0, 200) : file;
    const out: Draft[] = [];
    try {
      for (const p of plans) { const s = await rpc<Saved>("plan.save", { file: name, plan: p }); out.push(await openDraft(s.id, s.warnings)); }
      setBook(null);
    } catch (e) { setErr((e as Error).message); } finally { onSaved(out); setBusy(false); }
  }
  return (<section className="card cc kh-up"><h2>Tải kế hoạch ca</h2>
    <label className="cc-drop"><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
      <b>Chọn file kế hoạch (.xlsx)</b><span className="m">File nhà máy &quot;Xây KH&quot;: mỗi ngày một trang &quot;KH dd.mm&quot;, CA 1 và CA 2 cạnh nhau, cột MÃ SP, QC PALLET, dãy line 1..15, dòng nhãn line dưới cùng, khối quà khuyến mãi dưới dòng nhãn. File đọc ngay trên máy này.</span></label>
    <Err e={err} />
    {buf && sheets.length > 1 && !hasSaved && <label style={{ display: "block", marginTop: 8 }}>Trang <select value={sheet} onChange={(e) => { setSheet(e.target.value); read(buf, e.target.value); }}>{sheets.map((s) => <option key={s} value={s}>{s}</option>)}</select> <span className="m">mặc định là trang đang mở khi lưu file</span></label>}
    {!book && !hasSaved && drafts.length > 0 && <p className="m">Ca đang xem có bản nháp chưa phát hành: {drafts.map((d) => <button key={d.id} type="button" className="btn alt" style={{ marginLeft: 6 }} onClick={() => openDraft(d.id).then((x) => onSaved([x])).catch((e) => setErr(e.message))}>Mở v{d.version}</button>)}</p>}
    {book && <div style={{ marginTop: 10 }}>
      <p><b>{file}</b>{sheets.length > 1 ? <> · trang <b>{book.sheet}</b></> : null} · ngày {dmy(book.plans[0].day)}</p>
      {book.plans.map((p) => { const t = planTotals(p.items); return <label key={p.no} className="check">
        <input type="checkbox" disabled={!p.items.length} checked={pick.has(p.no)} onChange={(e) => { const s = new Set(pick); if (e.target.checked) s.add(p.no); else s.delete(p.no); setPick(s); }} />{" "}
        <b>Ca {p.no}</b> ({SHIFT_LABEL[p.no]}): {p.items.length ? `${p.items.length} mã · ${fmt(t.qty)} thùng · ${f1(t.pallets)} pallet · ${new Set(p.items.flatMap((i) => i.cells.map((c) => c.line))).size} line chạy${p.gifts.length ? ` · ${p.gifts.length} dòng quà khuyến mãi` : ""}${p.warnings.length ? ` · ${p.warnings.length} cảnh báo` : ""}` : "không có số thùng"}</label>; })}
      <button className="btn" disabled={busy || !pick.size} onClick={save}>Lưu bản nháp và kiểm tra ({pick.size} ca)</button></div>}
  </section>);
}

type ERow = { sku: string; name: string; qc: string; cells: Record<number, string> };
type EGift = { name: string; combo: string; cells: Record<number, string> };
const LINES15: PlanLine[] = Array.from({ length: 15 }, (_, i) => ({ no: i + 1, label: null, flagged: false }));
const digits = (v: string) => v.replace(/\D/g, "").slice(0, 8);
const num = (v: string | undefined) => (v ? Number(v) : 0);

/** Sửa kế hoạch ngay trên app: chọn mã từ danh mục (bấm chọn), nhập tay số thùng từng line và quà khuyến mãi. Lưu thành bản nháp mới rồi phát hành như khi tải file. */
function Editor({ day, no, plan, drafts, combos, onSaved }: { day: string; no: 1 | 2; plan: PlanView | null; drafts: BoardData["drafts"]; combos: ComboRow[]; onSaved: (s: Draft[]) => void }) {
  const [open, setOpen] = useState(false), [base, setBase] = useState<PlanView | null>(null), [baseId, setBaseId] = useState<number | null>(null);
  const [lines, setLines] = useState<PlanLine[]>(LINES15), [rows, setRows] = useState<ERow[]>([]), [gifts, setGifts] = useState<EGift[]>([]);
  const [q, setQ] = useState(""), [hits, setHits] = useState<SkuHit[]>([]), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const draftId = drafts.length ? drafts.reduce((a, d) => (d.version > a.version ? d : a)).id : null;
  const toState = useCallback((p: PlanView | null) => {
    setBase(p); setBaseId(p?.id ?? null);
    setLines(p?.lines.length ? p.lines : LINES15);
    setRows((p?.items ?? []).filter((i) => i.cells.length).map((i) => ({ sku: i.sku, name: i.name, qc: i.qc ? String(i.qc) : "", cells: Object.fromEntries(i.cells.map((c) => [c.line, String(c.qty)])) })));
    setGifts((p?.gifts ?? []).map((g) => ({ name: g.name, combo: g.combo ?? "", cells: Object.fromEntries(g.cells.map((c) => [c.line, String(c.qty)])) })));
    setErr("");
  }, []);
  // Nguồn để sửa: kế hoạch đang dùng; chưa có thì bản nháp mới nhất; chưa có nữa thì bảng trống.
  const load = useCallback(async () => { try { toState(plan ?? (draftId ? await rpc<PlanView>("plan.get", { id: draftId }) : null)); } catch (e) { setErr((e as Error).message); } }, [plan, draftId, toState]);
  useEffect(() => { if (open && baseId === null && !rows.length && !gifts.length) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits([]); return; }
    let live = true; const h = setTimeout(() => rpc<{ rows: SkuHit[] }>("sku.search", { q: t }).then((r) => live && setHits(r.rows)).catch(() => live && setHits([])), 250);
    return () => { live = false; clearTimeout(h); };
  }, [q]);
  const baseQty = useMemo(() => new Map((base?.items ?? []).flatMap((i) => i.cells.map((c) => [`${i.sku}|${c.line}`, c.qty] as const))), [base]);
  const giftNames = useMemo(() => [...new Set([...combos.flatMap((c) => c.gifts.map((g) => g.name)), ...gifts.map((g) => g.name)].filter(Boolean))], [combos, gifts]);
  const stale = plan && baseId !== null && plan.id !== baseId;
  function add(h: SkuHit) {
    if (rows.some((r) => r.sku === h.code)) { setErr(`Mã ${h.code} đã có trong bảng.`); return; }
    setErr(""); setRows([...rows, { sku: h.code, name: h.name, qc: h.perPallet ? String(h.perPallet) : "", cells: {} }]); setQ(""); setHits([]);
  }
  const setCell = (i: number, line: number, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, cells: { ...r.cells, [line]: digits(v) } } : r)));
  const setGiftCell = (i: number, line: number, v: string) => setGifts(gifts.map((g, j) => (j === i ? { ...g, cells: { ...g.cells, [line]: digits(v) } } : g)));
  const rowQty = (r: ERow) => lines.reduce((s, l) => s + num(r.cells[l.no]), 0);
  const lineSum = (no: number) => rows.reduce((s, r) => s + num(r.cells[no]), 0);
  async function save() {
    if (busy) return;
    const items = rows.map((r) => {
      const cells = lines.flatMap((l) => (num(r.cells[l.no]) > 0 ? [{ line: l.no, qty: num(r.cells[l.no]), red: false }] : []));
      const qc = num(r.qc) > 1 ? num(r.qc) : null;
      return { sku: r.sku, name: r.name, qc, total: cells.reduce((s, c) => s + c.qty, 0), cells };
    }).filter((i) => i.cells.length);
    if (!items.length) { setErr("Chưa có mã nào có số thùng. Chọn mã và nhập số thùng ở các line."); return; }
    const gl = gifts.map((g) => ({ name: g.name.trim(), combo: g.combo.trim() || null, cells: lines.flatMap((l) => (num(g.cells[l.no]) > 0 ? [{ line: l.no, qty: num(g.cells[l.no]) }] : [])) }));
    if (gl.some((g) => g.cells.length && !g.name)) { setErr("Có dòng quà đã nhập số lượng nhưng chưa ghi tên quà."); return; }
    setBusy(true); setErr("");
    try {
      const s = await rpc<Saved>("plan.save", { file: "Sửa trực tiếp trên app", plan: { day, no, lines, items, warnings: editWarnings(items), gifts: gl.filter((g) => g.name && g.cells.length) } });
      onSaved([await openDraft(s.id, s.warnings)]);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const total = rows.reduce((s, r) => s + rowQty(r), 0), pallets = rows.reduce((s, r) => s + (num(r.qc) > 1 ? rowQty(r) / num(r.qc) : 0), 0);
  return (<details className="card cc kh-edit" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
    <summary><b>Sửa kế hoạch trực tiếp</b> <span className="m">ca {no} ngày {dmy(day)} · chọn mã, nhập số thùng và quà bằng tay</span></summary>
    {open && <>
      {stale && <p className="msg problem">Kế hoạch ca này vừa có phiên bản mới (v{plan!.version}) hơn bản bạn đang sửa. <button type="button" className="btn alt" onClick={() => { setErr(""); load(); }}>Nạp lại từ bản mới (bỏ phần đang sửa)</button></p>}
      <p className="m">{base ? `Đang sửa từ phiên bản ${base.version} (${base.status === "PUBLISHED" ? "đang dùng" : "bản nháp"}).` : "Ca chưa có kế hoạch: nhập mới."} Ô số thùng khác bản đang dùng được tô đỏ. Lưu xong còn một bước xác nhận cảnh báo rồi mới phát hành cho kho.</p>
      <label className="kh-pick">Thêm mã chính <input placeholder="Gõ mã hoặc tên hàng (ví dụ: cappy 5 bịch)" aria-label="Tìm mã hàng" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {hits.length > 0 && <ul className="kh-hits">{hits.map((h) => <li key={h.code}><button type="button" className="btn alt" onClick={() => add(h)}><b>{h.code}</b> · {h.name}{h.perPallet ? <span className="m"> · {h.perPallet} thùng/pallet</span> : null}</button></li>)}</ul>}
      <div className="sc"><table className="kh-table kh-edit-t"><thead><tr><th>Mã SP</th><th>Tên hàng</th><th className="num">QC pallet</th>
        {lines.map((l) => <th key={l.no} className={"num" + (l.flagged ? " kh-flag" : "")}>L{l.no}<br /><small>{l.label}</small></th>)}<th className="num">Tổng thùng</th><th className="num">Pallet</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.sku}><td>{r.sku}</td><td>{r.name}</td>
          <td className="num"><input className="n" inputMode="numeric" aria-label={`QC pallet ${r.sku}`} value={r.qc} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, qc: digits(e.target.value) } : x)))} /></td>
          {lines.map((l) => { const v = r.cells[l.no] ?? "", was = baseQty.get(`${r.sku}|${l.no}`); return <td key={l.no} className="num"><input className={"n" + ((base && num(v) !== (was ?? 0)) ? " kh-red" : "")} inputMode="numeric" aria-label={`${r.sku} line ${l.no}`} value={v} onChange={(e) => setCell(i, l.no, e.target.value)} /></td>; })}
          <td className="num"><b>{fmt(rowQty(r))}</b></td><td className="num">{num(r.qc) > 1 ? f1(rowQty(r) / num(r.qc)) : <span className="cc-bad">thiếu QC</span>}</td>
          <td><button type="button" className="btn alt" aria-label={`Bỏ mã ${r.sku}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button></td></tr>)}
          {!rows.length && <tr><td colSpan={lines.length + 6} className="m">Chưa có mã nào. Gõ ở ô &quot;Thêm mã chính&quot; rồi bấm chọn.</td></tr>}</tbody>
        <tfoot><tr><th colSpan={3}>Tổng ca</th>{lines.map((l) => <th key={l.no} className="num">{fmt(lineSum(l.no))}</th>)}<th className="num">{fmt(total)}</th><th className="num">{f1(pallets)}</th><th /></tr></tfoot></table></div>
      <h3>Quà khuyến mãi <span className="m">(nhập tay số quà của từng line trong ca này; ca không chạy combo thì để trống)</span></h3>
      <datalist id="kh-gift-names">{giftNames.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="sc"><table className="kh-table kh-edit-t"><thead><tr><th>Tên quà</th><th>Thùng đóng</th>{lines.map((l) => <th key={l.no} className="num">L{l.no}</th>)}<th className="num">Tổng quà</th><th /></tr></thead>
        <tbody>{gifts.map((g, i) => <tr key={i}>
          <td><input list="kh-gift-names" placeholder="Tên quà" aria-label={`Tên quà ${i + 1}`} maxLength={100} value={g.name} onChange={(e) => setGifts(gifts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></td>
          <td><input placeholder="Ví dụ: 6TH + Bình giữ nhiệt" aria-label={`Combo quà ${i + 1}`} maxLength={100} value={g.combo} onChange={(e) => setGifts(gifts.map((x, j) => (j === i ? { ...x, combo: e.target.value } : x)))} /></td>
          {lines.map((l) => <td key={l.no} className="num"><input className="n" inputMode="numeric" aria-label={`Quà ${i + 1} line ${l.no}`} value={g.cells[l.no] ?? ""} onChange={(e) => setGiftCell(i, l.no, e.target.value)} /></td>)}
          <td className="num"><b>{fmt(lines.reduce((s, l) => s + num(g.cells[l.no]), 0))}</b></td>
          <td><button type="button" className="btn alt" aria-label={`Bỏ dòng quà ${i + 1}`} onClick={() => setGifts(gifts.filter((_, j) => j !== i))}>Bỏ</button></td></tr>)}</tbody></table></div>
      <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn alt" onClick={() => setGifts([...gifts, { name: "", combo: gifts[gifts.length - 1]?.combo ?? "", cells: {} }])}>＋ Thêm dòng quà</button></div>
      <Err e={err} />
      <div className="row" style={{ marginTop: 10 }}><button className="btn cc-go" disabled={busy} onClick={save}>Lưu bản nháp và kiểm tra</button><button type="button" className="btn alt" onClick={() => { setErr(""); load(); }}>Nạp lại từ kế hoạch đang dùng</button></div>
    </>}
  </details>);
}

/** Cập nhật kế hoạch ca của nhân viên có quyền: tải file hoặc sửa trực tiếp; cả hai cùng lưu bản nháp rồi qua bước kiểm tra và phát hành. */
function Manage({ day, no, plan, drafts, combos, showUpload, onPublished }: { showUpload: boolean; day: string; no: 1 | 2; plan: PlanView | null; drafts: BoardData["drafts"]; combos: ComboRow[]; onPublished: (day: string, no: 1 | 2) => void }) {
  const [saved, setSaved] = useState<Draft[]>([]), [msg, setMsg] = useState(""), [rev, setRev] = useState(0);
  return (<>
    {msg && <p className="msg ok" role="status">{msg}</p>}
    <div hidden={!showUpload}><Upload drafts={drafts} hasSaved={saved.length > 0} onSaved={(s) => { setSaved(s); if (s.length) setMsg(""); }} /></div>
    <Editor key={`${day}-${no}-${rev}`} day={day} no={no} plan={plan} drafts={drafts} combos={combos} onSaved={(s) => { setSaved(s); setMsg(""); }} />
    {saved.length > 0 && <DraftReview key={saved.map((s) => s.draft.id).join()} saved={saved} onPublished={(d, n, m) => { setSaved([]); setMsg(m); setRev((x) => x + 1); onPublished(d, n); }} />}
  </>);
}

function Versions({ day }: { day: string }) {
  const [rows, setRows] = useState<ListRow[] | null>(null), [err, setErr] = useState("");
  const from = useMemo(() => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 14); return d.toISOString().slice(0, 10); }, [day]);
  const to = useMemo(() => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 14); return d.toISOString().slice(0, 10); }, [day]);
  return (<details className="card" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) rpc<ListRow[]>("plan.list", { from, to }).then(setRows).catch((x) => setErr(x.message)); }}>
    <summary><b>Lịch sử phiên bản</b> <span className="m">(14 ngày quanh ngày đang xem)</span></summary><Err e={err} />
    {rows && !rows.length && <p className="m">Chưa có bản kế hoạch nào.</p>}
    {!!rows?.length && <div className="sc"><table><thead><tr><th>Ngày</th><th>Ca</th><th>Bản</th><th>Trạng thái</th><th className="num">Thùng</th><th className="num">Ô đổi</th><th>Tải lên</th><th>Phát hành</th><th>File</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td>{dmy(r.day)}</td><td>{r.no}</td><td>v{r.version}</td><td>{STATUS[r.status] ?? r.status}</td><td className="num">{fmt(r.qty)}</td><td className="num">{r.changed}</td>
        <td>{r.uploaded_by} · {dt(r.uploaded_at)}</td><td>{r.published_by ? `${r.published_by} · ${dt(r.published_at!)}` : ""}</td><td className="m">{r.file}</td></tr>)}</tbody></table></div>}
  </details>);
}

/** Line báo số thùng đã ra (không bắt buộc). Báo nhầm thì bật "Sửa" để trừ bớt, kèm lý do. */
function Report({ board, onDone, collapsed = false }: { board: BoardData; onDone: () => void; collapsed?: boolean }) {
  const plan = board.plan!;
  const lines = plan.lines.filter((l) => plan.items.some((i) => i.cells.some((c) => c.line === l.no)));
  const [line, setLine] = useState(0), [sku, setSku] = useState(""), [qty, setQty] = useState(""), [fix, setFix] = useState(false), [note, setNote] = useState("");
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), req = useRef("");
  const skus = plan.items.filter((i) => i.cells.some((c) => c.line === line));
  const reported = board.reported.find((r) => r.sku === sku && r.line === line)?.qty ?? 0, planned = skus.find((i) => i.sku === sku)?.cells.find((c) => c.line === line)?.qty ?? 0;
  async function send() {
    const n = Number(qty);
    if (!line || !sku || !Number.isInteger(n) || n <= 0 || busy) { setErr("Chọn line, mã hàng và nhập số thùng là số nguyên lớn hơn 0."); return; }
    if (fix && !note.trim()) { setErr("Sửa số đã báo thì phải ghi lý do."); return; }
    setBusy(true); setErr(""); setMsg(""); req.current ||= crypto.randomUUID();
    try {
      const r = await rpc<{ total: number }>("output.report", { day: board.day, no: board.no, sku, line, qty: fix ? -n : n, note, requestId: req.current });
      setMsg(`Đã ghi: line ${line} mã ${sku} tổng đã ra ${fmt(r.total)} / ${fmt(planned)} thùng.`); setQty(""); setNote(""); setFix(false); req.current = ""; onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (<details className="card cc" open={!collapsed}><summary><b>Báo sản lượng line</b> <span className="m">(không bắt buộc, kho vẫn tính số đã nhận từ phiếu cất hàng nhà máy)</span></summary>
    <div className="chips">{lines.map((l) => <button key={l.no} type="button" className={"btn " + (line === l.no ? "" : "alt")} onClick={() => { setLine(l.no); setSku(""); req.current = ""; }}>L{l.no} {l.label}</button>)}</div>
    {line > 0 && <select aria-label="Mã hàng" value={sku} onChange={(e) => { setSku(e.target.value); req.current = ""; }}><option value="">Chọn mã hàng của line {line}</option>{skus.map((i) => <option key={i.sku} value={i.sku}>{i.sku} · {i.name}</option>)}</select>}
    {sku && <><p className="m">Kế hoạch {fmt(planned)} thùng · đã báo {fmt(reported)} thùng</p>
      <input inputMode="numeric" pattern="[0-9]*" placeholder="Số thùng vừa ra" aria-label="Số thùng" value={qty} onChange={(e) => { setQty(e.target.value.replace(/\D/g, "")); req.current = ""; }} />
      <label className="check"><input type="checkbox" checked={fix} onChange={(e) => { setFix(e.target.checked); req.current = ""; }} /> Sửa: trừ bớt số đã báo nhầm</label>
      {fix && <input placeholder="Lý do sửa" aria-label="Lý do sửa" maxLength={300} value={note} onChange={(e) => { setNote(e.target.value); req.current = ""; }} />}
      <button className="btn cc-go" disabled={busy} onClick={send}>{fix ? "Trừ" : "Báo"} {qty ? fmt(Number(qty)) : ""} thùng</button></>}
    <Err e={err} />{msg && <p className="msg ok" role="status">{msg}</p>}
  </details>);
}

/** Thẻ từng line cho điện thoại: thùng, pallet, các mã chạy line, số đỏ là số điều chỉnh. */
function LineCards({ plan, board, combos }: { plan: PlanView; board: BoardData; combos: Map<string, ComboRow> }) {
  const m = lineTotals(plan), cl = comboLines(plan, combos);
  return (<div className="g">{plan.lines.map((l) => { const x = m.get(l.no)!; return (<section key={l.no} className={"card kh-line" + (l.flagged ? " kh-flagcard" : "") + (board.open.some((s) => s.line === l.no) ? " kh-stopcard" : "") + (cl.has(l.no) ? " kh-combocard" : "")}>
    <h3 style={{ margin: "0 0 6px" }}>Line {l.no} {l.label && <span className="cc-pill">{l.label}</span>}{cl.has(l.no) && <span className="cc-pill kh-combopill">🎁 Combo quà</span>} <span className="m" style={{ float: "right" }}>{x.qty ? `${fmt(x.qty)} thùng · ${f1(x.pallets)} pallet` : ""}</span></h3>
    {cl.get(l.no)?.filter((c) => c.info.source === "file").map((c, i) => <p key={i} className="kh-gift">🎁 {c.name}: {c.need.map((n) => `${n.qty === null ? "" : fmt(n.qty) + " "}${n.name}`).join(" + ")}</p>)}
    {x.qty > 0 && (() => { const t = lineTime(board, l.no); return <p className={"m" + (t.stopped ? " kh-red" : "")}>{t.stopped ? `ĐANG DỪNG từ ${dt(t.stopped.stopped_at)} · ` : ""}Đã chạy {hmin(t.runMin)} / {hmin(t.plannedMin)}{t.downMin ? ` · dừng ${t.downMin} phút` : ""}</p>; })()}
    {!x.qty ? <p className="m">Không chạy ca này.</p> : <ul className="kh-skus">{x.skus.map((s) => { const rep = board.reported.find((r) => r.sku === s.sku && r.line === l.no)?.qty; return <li key={s.sku}>
      <span>{s.name}<br /><small className="m">{s.sku}</small>{(() => { const c = cl.get(l.no)?.find((x) => x.sku === s.sku); return c ? <><br /><small className="kh-gift">🎁 {giftText(c.info.gifts)}</small></> : null; })()}</span><span className={"num" + (s.changed ? " kh-red" : "")}>{fmt(s.qty)}<br /><small className="m">{s.pallets === null ? "thiếu QC" : `${f1(s.pallets)} pl`}{rep ? ` · ra ${fmt(rep)}` : ""}</small></span></li>; })}</ul>}
  </section>); })}</div>);
}

function SkuProgress({ plan, board }: { plan: PlanView; board: BoardData }) {
  const b = buildBoard(plan, board.reported, board.received);
  return (<section className="card"><h2>Nhận hàng theo mã</h2><ul className="kh-skus">{b.rows.filter((r) => r.planned).sort((a, b) => (b.palletsRemaining ?? 0) - (a.palletsRemaining ?? 0)).map((r) => <li key={r.sku}>
    <span>{r.name}<br /><small className="m">{r.sku}</small></span><span className="num">nhận {fmt(r.received)}/{fmt(r.planned)} <b className={tone(r.pct)}>{pf(r.pct)}</b><br /><small className="m">còn {f1(r.palletsRemaining)} pallet</small></span></li>)}</ul>
    {b.extra.length > 0 && <p className="m">Ngoài kế hoạch: {b.extra.map((x) => `${x.sku} (ra ${fmt(x.reported)}, nhận ${fmt(x.received)})`).join("; ")}</p>}</section>);
}

const lineLabel = (board: BoardData, line: number) => board.plan?.lines.find((l) => l.no === line)?.label ?? null;
const sinceMin = (iso: string, until?: string | null) => Math.max(0, Math.floor(((until ? Date.parse(until) : Date.now()) - Date.parse(iso)) / 60000));

/** Chuông + rung khi có line mới dừng (trình duyệt có thể chặn âm thanh nếu chưa chạm vào trang). */
function beep() {
  try {
    navigator.vibrate?.([500, 200, 500, 200, 500]);
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new C(), o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = 880; g.gain.value = 0.15; o.connect(g).connect(ctx.destination);
    o.start(); o.frequency.setValueAtTime(660, ctx.currentTime + 0.4); o.frequency.setValueAtTime(880, ctx.currentTime + 0.8); o.stop(ctx.currentTime + 1.2);
    setTimeout(() => ctx.close(), 1500);
  } catch { /* không có âm thanh thì vẫn còn báo động trên màn hình */ }
}

/** Báo động các line đang dừng (mọi ca), kèm nút Chạy lại. */
function StopAlarm({ board, onDone }: { board: BoardData; onDone: () => void }) {
  const seen = useRef<Set<number> | null>(null), [, tick] = useState(0);
  const [resume, setResume] = useState<number | null>(null), [note, setNote] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (seen.current && board.open.some((s) => !seen.current!.has(s.id))) beep();
    seen.current = new Set(board.open.map((s) => s.id));
  }, [board.open]);
  useEffect(() => {
    if (!board.open.length) return;
    const t = setInterval(() => tick((x) => x + 1), 30000), title = document.title;
    document.title = `⛔ DỪNG CHUYỀN (${board.open.length}) · ${title.replace(/^⛔[^·]*· /, "")}`;
    return () => { clearInterval(t); document.title = title.replace(/^⛔[^·]*· /, ""); };
  }, [board.open]);
  if (!board.open.length) return null;
  async function go(s: LineStop) {
    if (busy) return;
    setBusy(true); setErr("");
    try { await rpc("line.resume", { id: s.id, note }); setResume(null); setNote(""); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (<section className="kh-alarm" role="alert">
    {board.open.map((s) => { const lb = lineLabel(board, s.line); return <div key={s.id} className="kh-alarm-row">
      <div><b>⛔ DỪNG CHUYỀN · Line {s.line}{lb ? ` ${lb}` : ""}</b> · {STOP_REASONS[s.reason]}{s.note ? `: ${s.note}` : ""}<br />
        <small>Dừng lúc {dt(s.stopped_at)} ({hmin(sinceMin(s.stopped_at))}) · {s.stopped_by} báo{s.day !== board.day || s.no !== board.no ? ` · ca ${s.no} ngày ${dmy(s.day)}` : ""}</small></div>
      {board.can.stop && (resume === s.id
        ? <div className="kh-alarm-act"><input placeholder="Đã khắc phục gì (không bắt buộc)" aria-label="Ghi chú chạy lại" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn cc-go" disabled={busy} onClick={() => go(s)}>Xác nhận chạy lại</button><button className="btn alt" onClick={() => setResume(null)}>Thôi</button></div>
        : <button className="btn kh-resume" onClick={() => { setResume(s.id); setNote(""); }}>Chạy lại line {s.line}</button>)}
    </div>; })}
    <Err e={err} />
  </section>);
}

/** Nút Dừng chuyền: chọn line, lý do, ghi chú, báo ngay cho mọi màn hình đang mở. */
function StopLine({ board, onDone }: { board: BoardData; onDone: () => void }) {
  const plan = board.plan;
  const lines = plan ? plan.lines.filter((l) => plan.items.some((i) => i.cells.some((c) => c.line === l.no))).map((l) => ({ no: l.no, label: l.label }))
    : Array.from({ length: 15 }, (_, i) => ({ no: i + 1, label: null as string | null }));
  const [line, setLine] = useState(0), [reason, setReason] = useState<StopReason | "">(""), [note, setNote] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false), req = useRef("");
  const stopped = new Set(board.open.map((s) => s.line));
  async function send() {
    if (!line || !reason || busy) { setErr("Chọn line và lý do dừng."); return; }
    if (reason === "KHAC" && !note.trim()) { setErr("Lý do Khác thì ghi rõ."); return; }
    setBusy(true); setErr(""); setMsg(""); req.current ||= crypto.randomUUID();
    try {
      await rpc("line.stop", { line, reason, note, requestId: req.current });
      setMsg(`Đã báo dừng line ${line}. Mọi màn hình Kế hoạch ca sẽ hiện báo động. Khi máy chạy lại, bấm "Chạy lại line ${line}".`);
      setLine(0); setReason(""); setNote(""); req.current = ""; onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (<details className="card kh-stop"><summary><span className="btn kh-stopbtn">⛔ Dừng chuyền</span> <span className="m">báo động khi máy hư hỏng hoặc line phải dừng</span></summary>
    <p className="m">Chọn line</p>
    <div className="chips">{lines.map((l) => <button key={l.no} type="button" disabled={stopped.has(l.no)} className={"btn " + (line === l.no ? "kh-stopbtn" : "alt")} onClick={() => { setLine(l.no); req.current = ""; }}>L{l.no}{l.label ? ` ${l.label}` : ""}{stopped.has(l.no) ? " (đang dừng)" : ""}</button>)}</div>
    <p className="m">Lý do</p>
    <div className="chips">{(Object.keys(STOP_REASONS) as StopReason[]).map((r) => <button key={r} type="button" className={"btn " + (reason === r ? "kh-stopbtn" : "alt")} onClick={() => { setReason(r); req.current = ""; }}>{STOP_REASONS[r]}</button>)}</div>
    <input placeholder={reason === "KHAC" ? "Ghi rõ lý do (bắt buộc)" : "Ghi chú: máy nào, hư gì (không bắt buộc)"} aria-label="Ghi chú dừng chuyền" maxLength={300} value={note} onChange={(e) => { setNote(e.target.value); req.current = ""; }} />
    <button className="btn kh-stopbtn kh-big" disabled={busy || !line || !reason} onClick={send}>{line ? `Báo dừng line ${line}` : "Chọn line để báo dừng"}</button>
    <Err e={err} />{msg && <p className="msg ok" role="status">{msg}</p>}
  </details>);
}

/** Giờ chạy từng line trong ca (kế hoạch sửa được) và lịch sử dừng chuyền của ca. */
function LineTimes({ plan, board, onDone }: { plan: PlanView; board: BoardData; onDone: () => void }) {
  const lines = plan.lines.filter((l) => plan.items.some((i) => i.cells.some((c) => c.line === l.no)));
  const [edit, setEdit] = useState<Record<number, string>>({}), [err, setErr] = useState("");
  async function save(line: number) {
    const v = (edit[line] ?? "").trim().replace(",", "."), hours = v === "" ? null : Number(v);
    if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 12)) { setErr("Giờ chạy từ 0 đến 12 (bỏ trống = cả ca 12 giờ)."); return; }
    setErr("");
    try { await rpc("line.hours", { day: board.day, no: board.no, line, hours }); setEdit((e) => { const n = { ...e }; delete n[line]; return n; }); onDone(); }
    catch (e) { setErr((e as Error).message); }
  }
  return (<details className="card kh-fold" open={typeof window === "undefined" || localStorage.getItem("kh.linetimes") !== "0"} onToggle={(e) => { try { localStorage.setItem("kh.linetimes", (e.target as HTMLDetailsElement).open ? "1" : "0"); } catch { /* bỏ qua */ } }}><summary><h2>Giờ chạy line · ca {board.no} ({SHIFT_LABEL[board.no]})</h2><span className="btn alt kh-fold-btn" aria-hidden="true" /></summary>
    <div className="sc"><table><thead><tr><th>Line</th><th>Nhóm</th><th className="num">Giờ chạy kế hoạch</th><th className="num">Đã chạy</th><th className="num">Đã dừng</th><th>Trạng thái</th></tr></thead>
      <tbody>{lines.map((l) => { const t = lineTime(board, l.no); return <tr key={l.no} className={t.stopped ? "kh-stoprow" : ""}>
        <td>L{l.no}</td><td>{l.label}</td>
        <td className="num">{board.can.manage ? (edit[l.no] !== undefined
          ? <span className="row" style={{ justifyContent: "flex-end" }}><input style={{ width: 70 }} inputMode="decimal" aria-label={`Giờ chạy line ${l.no}`} value={edit[l.no]} onChange={(e) => setEdit({ ...edit, [l.no]: e.target.value })} /><button className="btn" onClick={() => save(l.no)}>Lưu</button></span>
          : <button type="button" className="btn alt" title="Sửa giờ chạy kế hoạch" onClick={() => setEdit({ ...edit, [l.no]: t.custom ? String(t.plannedMin / 60) : "" })}>{hmin(t.plannedMin)}{t.custom ? "" : " (cả ca)"}</button>)
          : <>{hmin(t.plannedMin)}{t.custom ? "" : " (cả ca)"}</>}</td>
        <td className="num">{hmin(t.runMin)}</td><td className="num">{t.downMin ? `${t.downMin} phút` : "-"}</td>
        <td>{t.stopped ? <b className="kh-red">Đang dừng · {STOP_REASONS[t.stopped.reason]}</b> : board.elapsed_min > 0 ? "Đang chạy" : "Chưa vào ca"}</td></tr>; })}</tbody></table></div>
    <Err e={err} />
    {board.stops.length > 0 && <><h3>Dừng chuyền trong ca ({board.stops.length} lần)</h3><div className="sc"><table><thead><tr><th>Line</th><th>Lý do</th><th>Dừng lúc</th><th>Chạy lại</th><th className="num">Thời gian</th><th>Người báo</th><th>Khắc phục</th></tr></thead>
      <tbody>{board.stops.map((s) => <tr key={s.id} className={s.resumed_at ? "" : "kh-stoprow"}><td>L{s.line}</td><td>{STOP_REASONS[s.reason]}{s.note ? `: ${s.note}` : ""}</td><td>{dt(s.stopped_at)}</td>
        <td>{s.resumed_at ? `${dt(s.resumed_at)} · ${s.resumed_by}` : <b className="kh-red">chưa chạy lại</b>}</td><td className="num">{hmin(sinceMin(s.stopped_at, s.resumed_at))}</td><td>{s.stopped_by}</td><td>{s.resume_note}</td></tr>)}</tbody></table></div></>}
  </details>);
}

/** Thanh tiêu đề dính ngay dưới thanh đầu trang của ứng dụng (đo chiều cao thanh đó). */
function useStickyBar(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    const set = () => { const h = document.querySelector("header"); if (ref.current) ref.current.style.top = `${h ? Math.round(h.getBoundingClientRect().height) : 0}px`; };
    set(); window.addEventListener("resize", set); return () => window.removeEventListener("resize", set);
  }, [on]);
  return ref;
}

/** Màn hình rộng: khung bảng kế hoạch cao đến sát đáy cửa sổ (đo vị trí đầu bảng), bảng cuộn trong khung khi quá dài. */
function useFitHeight(on: boolean, deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    const set = () => {
      const root = ref.current, box = root?.querySelector<HTMLElement>(".kh-plan");
      if (!root || !box) return;
      const wide = window.innerWidth >= 1100 && window.innerHeight >= 560;
      root.style.setProperty("--khy", wide ? `${Math.round(box.getBoundingClientRect().top + window.scrollY)}px` : "0px");
    };
    const raf = requestAnimationFrame(set);
    window.addEventListener("resize", set);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", set); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ...deps]);
  return ref;
}

/** Kế hoạch sản xuất theo ca. Văn phòng: bảng đầy đủ, tải file, phát hành, lịch sử. Điện thoại: thẻ line, nhận hàng theo mã, báo sản lượng. */
export function KeHoach({ mobile = false }: { mobile?: boolean }) {
  const [day, setDay] = useState(""), [no, setNo] = useState<1 | 2>(1);
  useEffect(() => { const c = currentPlanShift(nowVN()); setDay(c.day); setNo(c.no); }, []);
  const { data, error, reload, changed, clearChanged } = useBoard(day, no);
  const combos = useCombos(), [showUp, setShowUp] = useState(false), barRef = useStickyBar(!mobile);
  const plan = data && data.day === day && data.no === no ? data.plan : null;
  const rootRef = useFitHeight(!mobile, [data, plan, showUp, changed]);
  const now = () => { const c = currentPlanShift(nowVN()); setDay(c.day); setNo(c.no); };
  return (<div className={"cc kh" + (mobile ? " kh-m" : " kh-wide")} ref={rootRef}>
    <div className={"kh-bar" + (mobile ? "" : " kh-sticky")} ref={barRef}>
    {!mobile && <div className="kh-bar-top"><h1>Kế hoạch sản xuất theo ca</h1>{data?.can.manage && <button type="button" className="btn" aria-expanded={showUp} onClick={() => setShowUp((v) => !v)}>{showUp ? "Đóng tải file" : "⬆ Tải kế hoạch"}</button>}</div>}
    <div className="row cc-pick">
      <label>Ngày <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
      <label>Ca <select value={no} onChange={(e) => setNo(Number(e.target.value) as 1 | 2)}><option value={1}>Ca 1 (7h-19h)</option><option value={2}>Ca 2 (19h-7h)</option></select></label>
      <button type="button" className="btn alt" onClick={now}>Ca hiện tại</button><button type="button" className="btn alt" onClick={reload}>Tải lại</button>
    </div>
    </div>
    {data && <StopAlarm board={data} onDone={reload} />}
    {changed && <p className="msg problem kh-banner" role="status">{changed} <button type="button" className="btn alt" onClick={clearChanged}>Đã xem</button></p>}
    <Err e={error} />
    {data && !mobile && data.can.manage && <Manage day={day} no={no} plan={plan} drafts={data.day === day && data.no === no ? data.drafts : []} combos={combos.rows} showUpload={showUp} onPublished={(d, n) => { if (d === day && n === no) reload(); else { setDay(d); setNo(n); } }} />}
    {data && !plan && <p className="card m">Ca {no} ngày {dmy(day)} chưa có kế hoạch phát hành.{data.received.length ? ` Kho đã nhận ${fmt(data.received.reduce((s, r) => s + r.qty, 0))} thùng hàng nhà máy trong ca.` : ""}</p>}
    {data && plan && <>
      <p className="m">Phiên bản {plan.version} · phát hành {plan.published_by} lúc {dt(plan.published_at!)} · {plan.file} · tự cập nhật mỗi 15 giây. Đã nhận = phiếu cất hàng nhà máy trong ca {no} ({SHIFT_LABEL[no]}, mọi kho).</p>
      <Kpis plan={plan} board={data} />
      {data.can.stop && <StopLine board={data} onDone={reload} />}
      <ComboPanel plan={plan} combos={combos.map} mobile={mobile} />
      {mobile ? <>{data.can.report && <Report board={data} onDone={reload} collapsed />}<LineCards plan={plan} board={data} combos={combos.map} /><SkuProgress plan={plan} board={data} /></>
        : <><section className="card kh-plan"><PlanTable plan={plan} board={data} combos={combos.map} /></section><LineTimes plan={plan} board={data} onDone={reload} />{data.can.report && <Report board={data} onDone={reload} />}</>}
    </>}
    {data && !plan && data.can.stop && <StopLine board={data} onDone={reload} />}
    {data && !mobile && data.can.manage && <ComboCatalog rows={combos.rows} plan={plan} onDone={combos.reload} />}
    {!mobile && day && <Versions day={day} />}
  </div>);
}
