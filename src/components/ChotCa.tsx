"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { dt, fmt, rpc, useRpc } from "@/components/api";
import { Err, Pager } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { compute, currentShift, dur, H, hm, iso, KDPP_SHOPS, nowVN, shiftWindow, tVN, type Order } from "@/lib/chot-ca";

type Parsed = { orders: Order[]; rows: number; khac_kho: number; cols_thieu: string[] };
type Row = {
  id: number; day: string; no: 1 | 2; sale: boolean; starts_at: string; ends_at: string; closed_at: string; by: string;
  handed: number; not_scanned: number; not_shipped: number; total: number; rate: string | null;
  kdpp_waiting: number; kdpp_overdue: number; kdpp_soon: number; kdpp_overdue_ids: string[]; by_carrier: Record<string, number>; note: string | null; file_name: string | null; file_orders: number | null; data_until: string | null;
};
type List = { can: { close: boolean }; total: number; rows: Row[] };
const pf = new Intl.NumberFormat("vi-VN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const tone = (r: number | null) => (r === null ? "" : r >= 0.95 ? "ok" : r >= 0.85 ? "warn" : "bad");
const caLabel = (no: number, sale: boolean, day: string) => `Ca ${no}${sale ? " (sale)" : ""} ${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Lịch sử chốt ca của kho đang chọn. */
function History({ wh, tick }: { wh: string; tick: number }) {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useRpc<List>("shift.list", { wh, page });
  useEffect(() => { if (tick) reload(); }, [tick, reload]);
  return (<section className="card"><h2>Lịch sử chốt ca</h2><Err e={error} />
    {data && !data.rows.length && <p className="m">Chưa có lần chốt ca nào.</p>}
    {!!data?.rows.length && <div className="sc"><table><thead><tr><th>Ca</th><th>Chốt lúc</th><th>Trưởng ca</th><th>Tỷ lệ</th><th>Đã bàn giao</th><th>Chờ ĐVVC lấy</th><th>Chưa xuất kho</th><th>KDPP quá 12h</th><th>Ghi chú</th></tr></thead>
      <tbody>{data.rows.map((r) => { const rate = r.rate === null ? null : Number(r.rate); return <tr key={r.id}><td>{caLabel(r.no, r.sale, r.day)}</td><td>{dt(r.closed_at)}</td><td>{r.by}</td>
        <td><b className={"cc-" + tone(rate)}>{rate === null ? "–" : pf.format(rate)}</b></td><td>{fmt(r.handed)}</td><td>{fmt(r.not_scanned)}</td><td>{fmt(r.not_shipped)}</td>
        <td>{r.kdpp_overdue ? <details><summary className="cc-bad">{fmt(r.kdpp_overdue)}</summary><span className="m">{r.kdpp_overdue_ids.join(", ")}</span></details> : 0}</td><td className="m">{r.note}</td></tr>; })}</tbody></table></div>}
    {data && data.total > 50 && <Pager page={page} total={data.total} size={50} set={setPage} />}
  </section>);
}

/** Chốt ca TMĐT: đọc file JST ngay trên máy (không gửi file lên máy chủ), tính tỷ lệ bàn giao ĐVVC của ca, cảnh báo đơn KDPP quá 12h, trưởng ca xác nhận để lưu. */
export function ChotCa() {
  const { wh } = useWh();
  const [sale, setSale] = useState(false), [day, setDay] = useState(""), [no, setNo] = useState<1 | 2>(1);
  const [data, setData] = useState<Parsed | null>(null), [file, setFile] = useState(""), [readAt, setReadAt] = useState(0);
  const [progress, setProgress] = useState<number | null>(null), [msg, setMsg] = useState(""), [bad, setBad] = useState("");
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [saved, setSaved] = useState(""), [tick, setTick] = useState(0);
  const [now, setNow] = useState(0), worker = useRef<Worker | null>(null), requestId = useRef("");
  const list = useRpc<List>("shift.list", { wh, page: 1 });
  const canClose = !!list.data?.can.close;

  useEffect(() => {
    let s = false; try { s = localStorage.getItem("cc-sale") === "1"; } catch { /* trình duyệt chặn lưu */ }
    const n = nowVN(), c = currentShift(n, s);
    setSale(s); setDay(c.day); setNo(c.no); setNow(n);
    const t = setInterval(() => setNow(nowVN()), 60000);
    return () => { clearInterval(t); worker.current?.terminate(); };
  }, []);
  function toggleSale(v: boolean) {
    setSale(v); try { localStorage.setItem("cc-sale", v ? "1" : "0"); } catch { /* bỏ qua */ }
    const c = currentShift(nowVN(), v); setDay(c.day); setNo(c.no);
  }
  const S = useMemo(() => (day ? shiftWindow(day, no, sale) : null), [day, no, sale]);
  const res = useMemo(() => (data && S && now ? compute(data.orders, S, now) : null), [data, S, now]);
  const range = useMemo(() => {
    if (!data) return null;
    let lo = Infinity, hi = -Infinity;
    for (const o of data.orders) { const t = tVN(o[5]); if (t !== null) { if (t < lo) lo = t; if (t > hi) hi = t; } }
    return lo <= hi ? [lo, hi] : null;
  }, [data]);

  function load(f?: File) {
    if (!f) return;
    setBad(""); setSaved("");
    if (!/\.xlsx$/i.test(f.name)) { setBad("Cần file .xlsx xuất từ JST (Quản lý phiếu phát hàng)."); return; }
    worker.current?.terminate();
    const w = new Worker("/jst-parser.js"); worker.current = w;
    const t0 = Date.now(); setProgress(0); setMsg(`Đang đọc ${f.name} (${fmt(Math.round(f.size / 1e6))} MB) ngay trên máy này…`);
    w.onmessage = (e: MessageEvent<{ p?: number; ok?: Parsed; err?: string }>) => {
      const d = e.data;
      if (d.p !== undefined) { setProgress(d.p); return; }
      setProgress(null); w.terminate(); worker.current = null;
      if (d.err) { setBad(d.err); setMsg(""); return; }
      if (d.ok) {
        setData(d.ok); setFile(f.name); setReadAt(nowVN()); setNow(nowVN()); requestId.current = crypto.randomUUID();
        setMsg(`Đã đọc xong trong ${Math.round((Date.now() - t0) / 1000)} giây.${d.ok.cols_thieu.length ? " File thiếu cột: " + d.ok.cols_thieu.join(", ") + "." : ""}`);
      }
    };
    w.onerror = (e) => { setProgress(null); setBad("Không đọc được file: " + (e.message || "lỗi trình duyệt") + "."); };
    w.postMessage(f);
  }

  async function confirm() {
    if (!res || !data || busy) return;
    setBusy(true); setBad(""); setSaved("");
    const by_carrier: Record<string, number> = {};
    for (const [k, v] of res.carriers.slice(0, 60)) if (v.notScanned + v.notShipped) by_carrier[k.slice(0, 80)] = v.notScanned + v.notShipped;
    try {
      const r = await rpc<{ id: number; repeat: boolean }>("shift.close", { wh, requestId: requestId.current, data: {
        day, no, sale, handed: res.handed, not_scanned: res.notScanned, not_shipped: res.notShipped,
        kdpp_waiting: res.kdpp.length, kdpp_overdue: res.kdppOverdue.length, kdpp_soon: res.kdppSoon, kdpp_overdue_ids: res.kdppOverdue.slice(0, 300).map((x) => x.slice(0, 40)),
        by_carrier, note: note.trim().slice(0, 1000), file_name: file.slice(0, 200), file_rows: data.rows, file_orders: data.orders.length, data_until: iso(readAt) } });
      setSaved(r.repeat ? "Lần chốt này đã được lưu trước đó." : `Đã lưu xác nhận bàn giao ${caLabel(no, sale, day)} lúc ${hm(nowVN())}.`);
      setNote(""); requestId.current = crypto.randomUUID(); setTick((t) => t + 1);
    } catch (e) { setBad((e as Error).message); } finally { setBusy(false); }
  }

  const k = res;
  const w = (n: number) => (k && k.total ? (100 * n) / k.total + "%" : "0");
  const shops = k ? KDPP_SHOPS.map((s) => { const l = k.kdpp.filter((x) => x.shop === s); return [s, l.length, l.filter((x) => x.left < 0).length, l.filter((x) => x.left >= 0 && x.left < 2 * H).length] as const; }) : [];
  return (<div className="cc">
    <h1>Chốt ca TMĐT</h1>
    <section className="card">
      <div className="row cc-pick">
        <label>Ngày <input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <span className="chips" role="group" aria-label="Chọn ca">{([1, 2] as const).map((c) => <button key={c} type="button" className={"btn " + (no === c ? "" : "alt")} aria-pressed={no === c} onClick={() => setNo(c)}>Ca {c}</button>)}</span>
        <label className="chk"><input type="checkbox" checked={sale} onChange={(e) => toggleSale(e.target.checked)} /> Ngày sale</label>
      </div>
      {S && <p className="m">Khung ca: {hm(S.start)} đến {hm(S.end)}. Ngày thường ca 1 07–16h, ca 2 16–24h; ngày sale ca 1 07–19h, ca 2 19h–07h sáng hôm sau.</p>}
      <label className="cc-drop">
        <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
        <b>Chọn file JST</b><span className="m">Quản lý phiếu phát hàng → tab Toàn bộ → Xuất. Nên xuất đơn tạo trong 2 ngày gần nhất. File chỉ đọc trên máy này, không gửi lên máy chủ.</span>
      </label>
      {progress !== null && <div className="cc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><span style={{ width: progress * 100 + "%" }} /></div>}
      {msg && <p className="m" aria-live="polite">{msg}</p>}
      <Err e={bad} />
    </section>

    {k && data && <>
      <section className="card">
        <h2>{caLabel(no, sale, day)}: tỷ lệ bàn giao ĐVVC</h2>
        <div className="cc-kpi">
          <div><div className={"cc-big cc-" + tone(k.rate)}>{k.rate === null ? "–" : pf.format(k.rate)}</div><div className="m">{fmt(k.handed)} trên {fmt(k.total)} đơn</div></div>
          <div><div className="m">Đã bàn giao trong ca</div><div className="n">{fmt(k.handed)}</div></div>
          <div><div className="m">Đã xuất, chờ ĐVVC lấy</div><div className="n">{fmt(k.notScanned)}</div></div>
          <div><div className="m">Chưa xuất kho</div><div className="n">{fmt(k.notShipped)}</div></div>
        </div>
        <div className="cc-stack" aria-hidden="true"><span style={{ width: w(k.handed), background: "var(--cc-ok)" }} /><span style={{ width: w(k.notScanned), background: "var(--cc-warn)" }} /><span style={{ width: w(k.notShipped), background: "var(--cc-bad)" }} /></div>
        <p className="m">File {file}: {fmt(data.rows)} dòng, {fmt(data.orders.length)} đơn{range ? `, ngày tạo từ ${hm(range[0])} đến ${hm(range[1])}` : ""}. Đơn đã hủy không tính.
          {range && S && range[0] > S.start - 24 * H ? ` Lưu ý: file chỉ có đơn tạo từ ${hm(range[0])}, đơn tồn từ trước có thể bị thiếu.` : ""}{data.khac_kho ? ` Đã bỏ ${fmt(data.khac_kho)} dòng của kho khác.` : ""}</p>
      </section>

      <section className="card">
        <h2>Đơn KDPP chưa bàn giao (hạn 12 giờ từ lúc tạo)</h2>
        <p className="m">{k.kdpp.length ? `${fmt(k.kdpp.length)} đơn: ${fmt(k.kdppOverdue.length)} đã quá hạn, ${fmt(k.kdppSoon)} còn dưới 2 giờ. Tính tới ${hm(now)}.` : "Không có đơn KDPP (KD online - FANI, Kênh MT) nào đang chờ bàn giao."}</p>
        {!!k.kdpp.length && <>
          <div className="sc"><table><thead><tr><th>Cửa hàng</th><th>Chờ</th><th>Quá hạn</th><th>Dưới 2 giờ</th></tr></thead><tbody>{shops.map(([s, a, b, c]) => <tr key={s}><td>{s}</td><td>{fmt(a)}</td><td>{fmt(b)}</td><td>{fmt(c)}</td></tr>)}</tbody></table></div>
          <div className="sc"><table><thead><tr><th>Mã đơn nội bộ</th><th>Hạn</th><th>Còn lại</th><th>Tình trạng</th><th>ĐVVC</th><th>SL</th></tr></thead>
            <tbody>{k.kdpp.slice(0, 200).map((o) => <tr key={o.id}><td>{o.id}</td><td>{hm(o.due)}</td><td><span className={"cc-pill cc-" + (o.left < 0 ? "bad" : o.left < 2 * H ? "warn" : "ok")}>{dur(o.left)}</span></td><td>{o.status}</td><td>{o.carrier}</td><td>{fmt(o.qty)}</td></tr>)}
              {k.kdpp.length > 200 && <tr><td colSpan={6} className="m">Còn {fmt(k.kdpp.length - 200)} đơn nữa, hạn muộn hơn.</td></tr>}</tbody></table></div>
        </>}
      </section>

      <section className="card">
        <h2>Chưa bàn giao theo ĐVVC</h2>
        <div className="sc"><table><thead><tr><th>ĐVVC</th><th>Chờ ĐVVC lấy</th><th>Chưa xuất kho</th><th>Đã bàn giao trong ca</th></tr></thead>
          <tbody>{k.carriers.map(([c, v]) => <tr key={c}><td>{c}</td><td>{fmt(v.notScanned)}</td><td>{fmt(v.notShipped)}</td><td>{fmt(v.handed)}</td></tr>)}</tbody></table></div>
        {!!k.statuses.length && <details><summary>Đơn chưa xuất kho theo trạng thái JST</summary><div className="sc"><table><thead><tr><th>Trạng thái</th><th>Số đơn</th><th>Tạo quá 12 giờ</th></tr></thead>
          <tbody>{k.statuses.map(([s, v]) => <tr key={s}><td>{s}</td><td>{fmt(v.n)}</td><td>{fmt(v.over12h)}</td></tr>)}</tbody></table></div></details>}
      </section>

      {canClose && <section className="card">
        <h2>Xác nhận bàn giao ca</h2>
        <p className="m">Bấm xác nhận để lưu số liệu trên với tên của bạn và giờ hiện tại. Có thể chốt lại nhiều lần; lịch sử giữ mọi lần chốt.</p>
        <textarea aria-label="Ghi chú bàn giao" placeholder="Ghi chú cho ca sau (không bắt buộc)" maxLength={1000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn cc-go" disabled={busy} onClick={confirm}>{busy ? "Đang lưu…" : "Xác nhận bàn giao"}</button>
        {saved && <p className="msg" role="status">{saved}</p>}
      </section>}
    </>}
    <History wh={wh} tick={tick} />
  </div>);
}
