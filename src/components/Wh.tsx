"use client";
import { usePathname } from "next/navigation";
import { createContext, Fragment, useContext, useState } from "react";
import { WAREHOUSES, WH_CODES, type Wh } from "@/lib/const";
type Ctx = { wh: Wh; whq: Wh | "ALL"; all: boolean; setWh: (w: Wh) => void; locked: boolean; lock: (v: boolean) => void };
/** Tab Dữ liệu và Cài đặt gộp cả hai kho (SG2 + 8000), không lọc theo kho. Tổng quan và Vận hành lọc theo kho đang chọn. */
export const ALL_WH_PATHS = ["/office/stock", "/office/moves", "/office/labels", "/office/skus", "/office/users", "/office/audit"];
export const isAllWh = (path: string) => ALL_WH_PATHS.some((p) => path === p || path.startsWith(p + "/"));
const C = createContext<Ctx | null>(null);
export const useWh = () => useContext(C)!;
/** Kho đang chọn của tab này; cookie chỉ để nhớ cho lần mở sau. Mỗi yêu cầu gửi mã kho tường minh. */
export function WhProvider({ initial, children }: { initial: Wh; children: React.ReactNode }) {
  const [wh, set] = useState(initial), [locked, lock] = useState(false), all = isAllWh(usePathname());
  const setWh = (w: Wh) => { set(w); document.cookie = `wh=${w}; path=/; max-age=31536000; samesite=lax`; };
  return <C.Provider value={{ wh, whq: all ? "ALL" : wh, all, setWh, locked, lock }}>{children}</C.Provider>;
}
export function WhSelect() {
  const { wh, setWh, locked, all } = useWh();
  if (all) return <select aria-label="Kho" value="ALL" disabled title="Tab này gộp số liệu của cả hai kho"><option value="ALL">Cả 2 kho: SG2 + 8000</option></select>;
  return <select aria-label="Kho" value={wh} disabled={locked} onChange={(e) => setWh(e.target.value as Wh)}>{WH_CODES.map((c) => <option key={c} value={c}>{WAREHOUSES[c].name}</option>)}</select>;
}
/** Đổi kho thì dựng lại trang, không để sót dữ liệu của kho trước. Trang thao tác tự giữ kho của hàng đang quét (quét tem kho khác không mất hàng). */
export function WhScope({ children }: { children: React.ReactNode }) {
  const { wh, all } = useWh(), path = usePathname();
  return <Fragment key={all ? "all" : path === "/office/ops" ? "ops" : wh}>{children}</Fragment>;
}
