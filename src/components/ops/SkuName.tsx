"use client";
import { useEffect, useState } from "react";
import { rpc } from "@/components/api";
import { Err } from "@/components/ui";
export type SkuHit = { code: string; name: string; packSpec: string | null; uom: string; perPallet: number | null };
type Result = { total: number; rows: SkuHit[] };
const WAIT = 300;
/** Tìm mã hàng sau khi ngừng gõ; chỉ nhận kết quả của lần gõ mới nhất. */
function useSearch(q: string) {
  const [data, setData] = useState<Result & { q: string }>(), [error, setError] = useState("");
  useEffect(() => {
    setError("");
    if (q.length < 2) return;
    let live = true;
    const t = setTimeout(() => rpc<Result>("sku.search", { q }).then((d) => live && setData({ ...d, q })).catch((e) => live && setError(e.message)), WAIT);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return { data: data?.q === q ? data : undefined, error };
}
/** Tra đúng một mã hàng từ chữ vừa gõ hoặc mã vừa quét. */
export async function findSku(text: string): Promise<SkuHit> {
  const q = text.trim().toUpperCase(), r = await rpc<Result>("sku.search", { q });
  const hit = r.rows.find((x) => x.code === q) ?? (r.total === 1 ? r.rows[0] : undefined);
  if (!hit) throw new Error(r.total ? "Có nhiều hàng giống nhau. Chạm vào đúng tên hàng trong danh sách." : `Không có hàng nào mang mã hoặc tên "${text.trim()}"`);
  return hit;
}
/** Tên hàng ứng với mã đang có (mã gõ tay, quét, hoặc hàng PL gán sẵn). */
export function useSkuName(code: string) {
  const c = code.trim().toUpperCase();
  const [known, setKnown] = useState<Record<string, SkuHit>>({});
  const has = !c || c in known;
  const { data } = useSearch(has ? "" : c);
  const found = data?.rows.find((r) => r.code === c);
  const sku = known[c] ?? found;
  useEffect(() => { if (found) setKnown((k) => ({ ...k, [found.code]: found })); }, [found]);
  return { name: sku?.name ?? "", perPallet: sku ? sku.perPallet : undefined, missing: !!c && !has && !!data && !found, remember: (s: SkuHit) => setKnown((k) => ({ ...k, [s.code]: s })) };
}
/**
 * Trường "Tên hàng": gõ một phần tên (có dấu hoặc không), chọn trong danh sách thì ra mã.
 * value = tên của mã đang chọn; sửa lại tên thì bỏ mã cũ (onType) để không gửi nhầm mã.
 */
export function SkuName({ value = "", onPick, onType, readOnly, auto, onError }: { value?: string; onPick: (s: SkuHit) => void; onType?: () => void; readOnly?: boolean; auto?: boolean; onError?: (m: string) => void }) {
  const [q, setQ] = useState("");
  const typing = value ? "" : q.trim();
  const { data, error } = useSearch(typing);
  const pick = (s: SkuHit) => { setQ(""); onPick(s); };
  return (<div className="skuname">
    <label className="lb" htmlFor="skuname">Tên hàng</label>
    <input id="skuname" type="search" autoFocus={auto} autoComplete="off" enterKeyHint="search" readOnly={readOnly} value={value || q} placeholder="Gõ tên hàng, ví dụ: khau trang"
      onChange={(e) => { setQ(e.target.value); onType?.(); }} onKeyDown={(e) => { if (e.key !== "Enter") return; e.preventDefault(); if (data?.total === 1) pick(data.rows[0]); else if (typing) findSku(typing).then(pick).catch((x) => onError?.(x.message)); }} />
    <Err e={error} />
    {typing.length >= 2 && !error && <div className="hits" aria-live="polite">
      {!data ? <p className="m">Đang tìm…</p> : !data.total ? <p className="msg">Không thấy hàng nào khớp. Gõ ít chữ hơn, hoặc quét mã trên thùng.</p> : <>
        {data.rows.map((r) => <button type="button" key={r.code} className="item" onClick={() => pick(r)}><b>{r.name}</b><span className="m">{r.code}{r.packSpec ? ` · ${r.packSpec}` : ""} · {r.uom}</span></button>)}
        {data.total > data.rows.length && <p className="m">Còn {data.total - data.rows.length} mã khác, gõ thêm chữ để thu hẹp.</p>}</>}
    </div>}
  </div>);
}
