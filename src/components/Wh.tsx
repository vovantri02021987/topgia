"use client";
import { usePathname } from "next/navigation";
import { createContext, Fragment, useContext, useState } from "react";
import { WAREHOUSES, WH_CODES, type Wh } from "@/lib/const";
type Ctx = { wh: Wh; setWh: (w: Wh) => void; locked: boolean; lock: (v: boolean) => void };
const C = createContext<Ctx | null>(null);
export const useWh = () => useContext(C)!;
/** Kho đang chọn của tab này; cookie chỉ để nhớ cho lần mở sau. Mỗi yêu cầu gửi mã kho tường minh. */
export function WhProvider({ initial, children }: { initial: Wh; children: React.ReactNode }) {
  const [wh, set] = useState(initial), [locked, lock] = useState(false);
  const setWh = (w: Wh) => { set(w); document.cookie = `wh=${w}; path=/; max-age=31536000; samesite=lax`; };
  return <C.Provider value={{ wh, setWh, locked, lock }}>{children}</C.Provider>;
}
export function WhSelect() {
  const { wh, setWh, locked } = useWh();
  return <select aria-label="Kho" value={wh} disabled={locked} onChange={(e) => setWh(e.target.value as Wh)}>{WH_CODES.map((c) => <option key={c} value={c}>{WAREHOUSES[c].name}</option>)}</select>;
}
/** Đổi kho thì dựng lại trang, không để sót dữ liệu của kho trước. Trang thao tác tự giữ kho của hàng đang quét (quét tem kho khác không mất hàng). */
export function WhScope({ children }: { children: React.ReactNode }) {
  const { wh } = useWh(), path = usePathname();
  return <Fragment key={path === "/office/ops" ? "ops" : wh}>{children}</Fragment>;
}
