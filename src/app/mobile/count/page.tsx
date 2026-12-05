"use client";
import { useEffect, useState } from "react";
import { fmt, rpc } from "@/components/api";
import { Scanner } from "@/components/Scanner";
import { Err } from "@/components/ui";
import { useWh } from "@/components/Wh";
import { WhMap, type Lane } from "@/components/WhMap";
import { asWh, WAREHOUSES, type Wh } from "@/lib/const";
type Info = { wh: Wh; code: string; zone: string; depth: number; sku: string | null; skuName: string | null; pending: boolean };
type Line = { depth: number; sku: string; lot: string; mfg: string; exp: string; cases: string; loose: string };
/** Bản đồ nhỏ "bạn đang ở đâu". Vai trò không xem được sơ đồ thì ẩn, không chặn việc đếm. */
function Where({ wh, lane }: { wh: Wh; lane: string }) {
  const [lanes, setLanes] = useState<Lane[]>();
  useEffect(() => { let live = true; rpc<Lane[]>("map", { wh }).then((d) => live && setLanes(d)).catch(() => {}); return () => { live = false; }; }, [wh]);
  const found = lanes?.find((l) => l.code === lane);
  if (!found?.bins.some((b) => b.x !== null)) return null;
  return <details className="card where" open><summary>Vị trí ô {lane} trong kho</summary><WhMap wh={wh} lanes={lanes!} selected={lane} mini /></details>;
}
const empty = (sku: string): Line => ({ depth: 1, sku, lot: "", mfg: "", exp: "", cases: "", loose: "" });
const newId = () => crypto.randomUUID();
export default function Count() {
  const { wh, setWh, lock } = useWh();
  const [info, setInfo] = useState<Info>(), [lines, setLines] = useState<Line[]>([]), [f, setF] = useState<Line>(empty("")), [reqId, setReqId] = useState("");
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { lock(!!info); return () => lock(false); }, [info, lock]);
  async function open(raw: string) {
    setErr(""); setDone("");
    // Tem ghi "MÃ_KHO:Ô" thì theo kho in trên tem; gõ tay không có mã kho thì theo kho đang chọn.
    const m = raw.match(/^([^:]+):(.*)$/), w = m ? asWh(m[1]) : wh, code = m ? m[2] : raw;
    if (m && w !== m[1]) return setErr(`Tem của kho ${m[1]} chưa được khai báo`);
    try { const i = await rpc<Omit<Info, "wh">>("lane.info", { wh: w, lane: code }); if (w !== wh) setWh(w); setInfo({ ...i, wh: w }); setLines([]); setF(empty(i.sku ?? "")); setReqId(newId()); }
    catch (e) { setErr((e as Error).message); }
  }
  const touch = () => setReqId(newId()); // nội dung phiếu đổi thì dùng mã yêu cầu mới; bấm gửi lại giữ mã cũ
  function add() {
    setErr("");
    const sku = f.sku.trim().toUpperCase(), lot = f.lot.trim().toUpperCase();
    if (!sku || !lot || !f.exp) return setErr("Nhập đủ mã hàng, số lô và hạn sử dụng");
    if (![f.cases, f.loose].every((v) => v === "" || /^\d+$/.test(v)) || !(+f.cases || +f.loose)) return setErr("Nhập số thùng hoặc số lẻ (số nguyên, lớn hơn 0)");
    if (info!.zone === "PL" && lines.some((l) => l.sku !== sku)) return setErr("Mỗi ô PL chỉ chứa tối đa 1 mã hàng");
    if (lines.some((l) => l.depth === f.depth && l.sku === sku && l.lot === lot)) return setErr("Đã có dòng này, xóa dòng cũ nếu cần sửa");
    setLines([...lines, { ...f, sku, lot }]); touch();
    setF({ ...f, depth: Math.min(info!.depth, f.depth + 1), cases: "", loose: "" });
  }
  async function send() {
    if (f.cases || f.loose) return setErr("Còn số lượng chưa bấm Thêm dòng");
    if (!lines.length && !confirm(`Xác nhận ô ${info!.code} KHÔNG có hàng?`)) return;
    setBusy(true); setErr("");
    try {
      const r = await rpc("count.submit", { wh: info!.wh, lane: info!.code, requestId: reqId, lines: lines.map((l) => ({ depth: l.depth, sku: l.sku, lot: l.lot, mfg: l.mfg || null, exp: l.exp, cases: +l.cases || 0, loose: +l.loose || 0 })) });
      setDone(`Đã gửi ${r.docNo} cho ô ${info!.code}. Chờ thủ kho duyệt.`); setInfo(undefined);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const set = (k: keyof Line) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  if (!info) return (<>{done && <p className="msg" role="status">{done}</p>}<Scanner label="Quét tem ô cần đếm" onScan={open} /><Err e={err} /></>);
  return (<>
    <div className="card"><div className="n">{info.code}</div><div className="m">{WAREHOUSES[info.wh].name} · {info.depth} vị trí sâu (01 sát lối đi){info.sku ? ` · Ô dành cho ${info.sku} – ${info.skuName}` : ""}</div></div>
    <Where wh={info.wh} lane={info.code} />
    {info.pending ? <p className="msg bad">Ô này đang có phiếu chờ duyệt, chưa đếm lại được.</p> : <>
      <div className="card">
        <label className="lb" htmlFor="depth">Vị trí sâu</label><select id="depth" value={f.depth} onChange={(e) => setF({ ...f, depth: +e.target.value })}>{Array.from({ length: info.depth }, (_, i) => <option key={i} value={i + 1}>{String(i + 1).padStart(2, "0")}</option>)}</select>
        <label className="lb" htmlFor="sku">Mã hàng</label><input id="sku" value={f.sku} onChange={set("sku")} readOnly={info.zone === "PL" && !!info.sku} autoCapitalize="characters" />
        <label className="lb" htmlFor="lot">Số lô</label><input id="lot" value={f.lot} onChange={set("lot")} autoCapitalize="characters" />
        <div className="two"><div><label className="lb" htmlFor="mfg">NSX (nếu có)</label><input id="mfg" type="date" value={f.mfg} onChange={set("mfg")} /></div><div><label className="lb" htmlFor="exp">Hạn sử dụng</label><input id="exp" type="date" value={f.exp} onChange={set("exp")} /></div></div>
        <div className="two"><div><label className="lb" htmlFor="cases">Số thùng</label><input id="cases" inputMode="numeric" value={f.cases} onChange={set("cases")} /></div><div><label className="lb" htmlFor="loose">Số lẻ</label><input id="loose" inputMode="numeric" value={f.loose} onChange={set("loose")} /></div></div>
        <button className="btn alt wide" style={{ marginTop: 10 }} onClick={add}>+ Thêm dòng</button></div>
      <Err e={err} />
      {lines.map((l, i) => <div className="card row" key={i} style={{ justifyContent: "space-between" }}><span><b>Sâu {String(l.depth).padStart(2, "0")}</b> · {l.sku}<br /><span className="m">Lô {l.lot} · {fmt(+l.cases || 0)} thùng + {fmt(+l.loose || 0)} lẻ</span></span><button className="btn red" onClick={() => { setLines(lines.filter((_, j) => j !== i)); touch(); }}>Xóa</button></div>)}
      <button className="btn wide" disabled={busy} onClick={send}>{busy ? "Đang gửi…" : lines.length ? `Gửi phiếu (${lines.length} dòng)` : "Báo ô trống"}</button></>}
    {info.pending && <Err e={err} />}
    <button className="btn alt wide" onClick={() => { if (!lines.length || confirm("Bỏ các dòng chưa gửi?")) { setInfo(undefined); setErr(""); } }}>Quét ô khác</button>
  </>);
}
