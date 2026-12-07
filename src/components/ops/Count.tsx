"use client";
import { useState } from "react";
import { fmt, rpc } from "@/components/api";
import { useWh } from "@/components/Wh";
import type { Wh } from "@/lib/const";
import { Done, DepthChips, Problem, ProductCard, ProductPick, QtyGrid, Steps } from "./flow";
import { useHost, useMapChanged, useMapDirty, useMapMarks, useMapPick } from "./host";
import { LaneScan } from "./LaneScan";
import { useSkuName } from "./SkuName";
import { Tasks } from "./Tasks";
import { depthIn, LaneHead, loadLane, lotText, QtyFields, qtyError, totalQty, two, UNIT, useInitial, useLockWh, useRequestId, useTag, Where } from "./common";
type Info = { wh: Wh; code: string; zone: string; depth: number; sku: string | null; skuName: string | null; locked: string | null; pending: boolean; rev: number; canEdit: boolean };
type Line = { depth: number; name?: string; perPallet?: number | null; sku: string; lot: string; mfg: string; exp: string | null; pallets: string; loose: string };
const STEPS = ["Quét hàng", "Nhập hàng hóa trong hàng", "Kiểm tra và gửi"];
/** Hàng PL gán sẵn mã thì không phải chọn hàng. */
const fixed = (i: Info) => (i.zone === "PL" && i.sku ? i.sku : "");
/** depth = 0: người đếm phải tự chạm chọn, không đoán thay. */
const blank = (i: Info, depth = 0): Line => ({ depth: depth || (i.depth === 1 ? 1 : 0), sku: fixed(i), lot: "", mfg: "", exp: null, pallets: "", loose: "" });
/** Đếm mù một hàng, hoặc (người được xem tồn) nạp tồn hiện tại rồi sửa. Cả hai đều chờ người khác duyệt mới đổi tồn. */
export function Count({ initial, edit }: { initial?: string; edit?: boolean }) {
  const { wh, setWh } = useWh(), tag = useTag(), req = useRequestId();
  const [info, setInfo] = useState<Info>(), [lines, setLines] = useState<Line[]>([]), [f, setF] = useState<Line>(), [at, setAt] = useState(-1), [kind, setKind] = useState<"COUNT" | "EDIT">("COUNT");
  const [view, setView] = useState<"form" | "review" | "empty">("form"), [bulk, setBulk] = useState(false), [grid, setGrid] = useState<Record<number, { pallets: string; loose: string }>>({});
  const [err, setErr] = useState(""), [done, setDone] = useState(""), [busy, setBusy] = useState(false);
  const host = useHost(), changed = useMapChanged(), product = useSkuName(f?.sku ?? "");
  useLockWh(!!info); useMapMarks(info?.code); useMapDirty(lines.length > 0);
  async function current(i: Info) {
    const l = await loadLane(i.wh, i.code);
    setLines(l.items.map((x) => ({ depth: x.depth, name: x.name, sku: x.sku, lot: x.lot, mfg: x.mfg ?? "", exp: x.exp, perPallet: x.perPallet, pallets: x.perPallet ? String(Math.floor(x.qty! / x.perPallet)) : "", loose: String(x.perPallet ? x.qty! % x.perPallet : x.qty) })));
    setKind("EDIT"); setView("review"); setErr("");
  }
  async function open(raw: string, load = false) {
    setErr(""); setDone("");
    try {
      const t = tag(raw), i = { ...(await rpc<Omit<Info, "wh">>("lane.info", { wh: t.wh, lane: t.code })), wh: t.wh };
      if (t.wh !== wh) setWh(t.wh);
      setInfo(i); setBulk(false); setGrid({}); setLines([]); setKind("COUNT"); setView("form"); setAt(-1); setF(blank(i, depthIn(t.code, i.code))); req.clear();
      if (load && i.canEdit && !i.pending) await current(i);
    } catch (e) { setErr((e as Error).message); }
  }
  useInitial(initial, (r) => open(r, edit));
  // Bấm sơ đồ: cùng hàng thì chọn vị trí pallet đang đếm, khác hàng thì mở hàng mới.
  useMapPick((raw) => {
    const code = raw.slice(raw.indexOf(":") + 1);
    if (info && (code === info.code || code.startsWith(info.code + "-"))) { const d = depthIn(code, info.code); if (d && info.depth >= d) { if (view === "form") setF((v) => v && { ...v, depth: d }); else write(blank(info, d)); } return; }
    if (lines.length && !confirm("Bỏ các dòng chưa gửi?")) return;
    open(raw, edit);
  });
  function leave() { if (!lines.length || confirm("Bỏ các dòng chưa gửi?")) { setInfo(undefined); setLines([]); setErr(""); } }
  function keep() {
    setErr("");
    const sku = f!.sku, lot = f!.lot.trim().toUpperCase();
    if (!sku) return setErr("Chọn hàng trước: gõ tên hàng rồi chạm vào đúng tên");
    if (!f!.depth) return setErr("Chạm chọn vị trí pallet số mấy");
    const bad = qtyError(f!.pallets, f!.loose, product.perPallet);
    if (bad) return setErr(bad);
    if (+f!.pallets && product.perPallet === undefined) return setErr(product.missing ? "Chưa có mã hàng này trong danh mục" : "Đang tra quy cách pallet, bấm lại sau giây lát");
    const others = lines.filter((_, j) => j !== at);
    if (info!.zone === "PL" && others.some((l) => l.sku !== sku)) return setErr("Hàng thuộc khu nhặt hàng (PL) chỉ được chứa 1 loại hàng hóa");
    if (others.some((l) => l.depth === f!.depth && l.sku === sku && l.lot === lot)) return setErr(`Vị trí pallet ${two(f!.depth)} đã nhập hàng này${lot ? ", lô này" : ""} rồi. Bấm Quay lại để sửa dòng đó.`);
    const line = { ...f!, sku, lot, name: product.name, perPallet: product.perPallet };
    setLines(at < 0 ? [...lines, line] : lines.map((l, j) => (j === at ? line : l))); setView("review"); setAt(-1);
  }
  /** Nhập nhiều vị trí một lượt: mỗi vị trí có số lượng riêng, ô bỏ trống = vị trí đó không có hàng này. */
  function keepBulk() {
    setErr("");
    const sku = f!.sku, lot = f!.lot.trim().toUpperCase();
    if (!sku) return setErr("Chọn hàng trước: gõ tên hàng rồi chạm vào đúng tên");
    const rows = Array.from({ length: info!.depth }, (_, i) => i + 1).map((d) => ({ d, q: grid[d] ?? { pallets: "", loose: "" } })).filter((r) => r.q.pallets.trim() || r.q.loose.trim());
    if (!rows.length) return setErr("Nhập số lượng cho ít nhất một vị trí pallet");
    for (const r of rows) { const bad = qtyError(r.q.pallets, r.q.loose, product.perPallet); if (bad) return setErr(`Vị trí ${two(r.d)}: ${bad}`); }
    if (rows.some((r) => +r.q.pallets) && product.perPallet === undefined) return setErr(product.missing ? "Chưa có mã hàng này trong danh mục" : "Đang tra quy cách pallet, bấm lại sau giây lát");
    if (info!.zone === "PL" && lines.some((l) => l.sku !== sku)) return setErr("Hàng thuộc khu nhặt hàng (PL) chỉ được chứa 1 loại hàng hóa");
    const mine = new Set(rows.map((r) => r.d));
    const keepOld = lines.filter((l) => !(mine.has(l.depth) && l.sku === sku && l.lot === lot));
    setLines([...keepOld, ...rows.map((r) => ({ depth: r.d, sku, lot, mfg: f!.mfg, exp: f!.exp, pallets: r.q.pallets, loose: r.q.loose, name: product.name, perPallet: product.perPallet }))]);
    setGrid({}); setBulk(false); setView("review"); setAt(-1);
  }
  function write(line: Line, index = -1) { setF(line); setAt(index); setView("form"); setErr(""); }
  async function send() {
    setBusy(true); setErr("");
    const body = { wh: info!.wh, lane: info!.code, rev: info!.rev, kind, lines: lines.map((l) => ({ depth: l.depth, sku: l.sku, lot: l.lot, mfg: l.mfg || null, exp: l.exp, pallets: +l.pallets || 0, loose: +l.loose || 0 })) };
    try { const r = await rpc("count.submit", { ...body, requestId: req.of(body) }); setDone(`Đã gửi ${r.docNo} cho hàng ${info!.code}. Chờ thủ kho duyệt.`); setInfo(undefined); setLines([]); changed(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  // Đổi lô / NSX thì bỏ hạn dùng đã nạp kèm dòng cũ.
  const set = (p: Partial<Line>) => { setErr(""); setF((v) => v && { ...v, ...p }); };
  if (!info) return (<>{done && <Done>{done}</Done>}<Steps names={STEPS} at={1} /><LaneScan wh={wh} label="Quét tem đầu hàng cần đếm" onScan={open} /><Problem e={err} />{!host && <Tasks wh={wh} onPick={open} />}</>);
  if (info.pending) return (<><LaneHead l={info} /><p className="msg bad">Hàng này đang có phiếu chờ duyệt, chưa đếm lại được.</p><button className="btn wide" onClick={leave}>Quét hàng khác</button></>);
  return (<>
    <Steps names={STEPS} at={view === "form" ? 2 : 3} />
    <LaneHead l={info} />
    <Where wh={info.wh} lane={info.code} open={false} />
    {kind === "EDIT" && <p className="msg">Đang sửa tồn của hàng: sửa hoặc xóa dòng sai, thêm dòng thiếu rồi gửi. Tồn chỉ đổi sau khi người khác duyệt.</p>}
    {view === "form" && f && <>
      {!f.sku ? <div className="card"><ProductPick auto={!host} onPick={(s) => { product.remember(s); set({ sku: s.code, exp: null }); }} onError={setErr} /></div> : <>
        <ProductCard code={f.sku} name={product.name || f.name || ""} note={fixed(info) ? "hàng hóa cố định của hàng này" : undefined} change={fixed(info) ? undefined : () => set({ sku: "", exp: null, name: undefined })} />
        <div className="card">
          {info.depth > 1 && at < 0 && <label className="chk"><input type="checkbox" checked={bulk} onChange={(e) => { setBulk(e.target.checked); setErr(""); }} /> Nhập nhiều vị trí pallet cùng lúc <span className="m">(mỗi vị trí một số lượng riêng)</span></label>}
          {info.depth > 1 && !bulk && <DepthChips depth={info.depth} value={f.depth} set={(d) => set({ depth: d })} />}
          <label className="lb" htmlFor="lot">Số lô (không bắt buộc)</label><input id="lot" placeholder="Không thấy số lô thì bỏ trống" value={f.lot} onChange={(e) => set({ lot: e.target.value, exp: null })} autoCapitalize="characters" autoComplete="off" />
          <details className="more" open={!!f.mfg}><summary>Thêm ngày sản xuất (không bắt buộc)</summary><label className="lb" htmlFor="mfg">Ngày sản xuất</label><input id="mfg" type="date" value={f.mfg} onChange={(e) => set({ mfg: e.target.value, exp: null })} /></details>
          {bulk ? <><p className="m">Nhập số lượng ở từng vị trí pallet (01 sát lối đi). Vị trí không có hàng này thì để trống.</p>
            <QtyGrid rows={Array.from({ length: info.depth }, (_, i) => i + 1).map((d) => ({ id: String(d), label: two(d), pallets: grid[d]?.pallets ?? "", loose: grid[d]?.loose ?? "" }))} per={product.perPallet}
              onChange={(id, p) => { setErr(""); setGrid({ ...grid, [+id]: { pallets: grid[+id]?.pallets ?? "", loose: grid[+id]?.loose ?? "", ...p } }); }} />
            <p className="total"><span className="lb">Tổng các vị trí đã nhập</span> <output>{fmt(Object.values(grid).reduce((n, q) => n + (/^\d*$/.test(q.pallets) && /^\d*$/.test(q.loose) ? totalQty(q.pallets, q.loose, product.perPallet) ?? 0 : 0), 0))} {UNIT}</output></p></>
            : <QtyFields pallets={f.pallets} loose={f.loose} per={product.perPallet} onPallets={(v) => set({ pallets: v })} onLoose={(v) => set({ loose: v })} />}</div></>}
      <Problem e={err} />
      {f.sku && <button className="btn wide big" onClick={bulk ? keepBulk : keep}>Tiếp: kiểm tra lại →</button>}
      {lines.length ? <button className="btn alt wide" onClick={() => { setView("review"); setErr(""); }}>← Quay lại, bỏ phần đang nhập</button> : <>
        {kind === "COUNT" && <button className="btn alt wide" onClick={() => { setView("empty"); setErr(""); }}>Hàng này không có hàng hóa</button>}
        {info.canEdit && kind === "COUNT" && <button className="link" onClick={() => current(info).catch((e) => setErr(e.message))}>Sửa số đang ghi trên máy</button>}</>}</>}
    {view === "review" && <>
      {lines.map((l, i) => <div className="card counted" key={i}><div className="pname">{l.name}</div><div className="m">Mã {l.sku} · {lotText(l.lot)}</div>
        <p>Vị trí pallet <b>{two(l.depth)}</b><br /><span className="qty">{fmt(totalQty(l.pallets, l.loose, l.perPallet) ?? 0)} {UNIT}</span><br /><span className="m">{fmt(+l.pallets || 0)} pallet nguyên + {fmt(+l.loose || 0)} lẻ</span></p>
        <div className="two"><button className="btn alt" onClick={() => write(l, i)}>Sửa</button><button className="btn alt danger" onClick={() => confirm(`Xóa dòng ${l.name} ở vị trí pallet ${two(l.depth)}?`) && setLines(lines.filter((_, j) => j !== i))}>Xóa</button></div></div>)}
      {!lines.length && <p className="msg">Không còn dòng nào. Nếu hàng thực sự trống, bấm "Hàng này không có hàng hóa".</p>}
      <Problem e={err} />
      <button className="btn alt wide" onClick={() => write(blank(info))}>+ Hàng này còn hàng hóa khác</button>
      {lines.length ? <button className="btn wide big" disabled={busy} onClick={send}>{busy ? "Đang gửi…" : `Đúng rồi, gửi phiếu (${lines.length} dòng)`}</button>
        : <button className="btn alt wide" onClick={() => setView("empty")}>Hàng này không có hàng hóa</button>}</>}
    {view === "empty" && <>
      <div className="card ask"><p>Bạn đã nhìn kỹ cả hàng <b>{info.code}</b> và <b>không có hàng hóa nào</b>?</p></div>
      <Problem e={err} />
      <button className="btn wide big" disabled={busy} onClick={send}>{busy ? "Đang gửi…" : "Đúng, hàng trống. Gửi"}</button>
      <button className="btn alt wide" onClick={() => { setView(kind === "EDIT" ? "review" : "form"); setErr(""); }}>← Quay lại</button></>}
    <button className="link" onClick={leave}>Hủy, quét hàng khác</button>
  </>);
}
