"use client";
import { createContext, useContext, useEffect } from "react";
/** Khi thao tác nằm cạnh sơ đồ kho: sơ đồ chuyển cú bấm vào đây, thao tác báo lại hàng nào cần tô và khi dữ liệu đổi. */
export type Host = { pick: { current: ((tag: string) => void) | null }; dirty: { current: boolean }; mark: (from?: string, to?: string, spots?: string[]) => void; changed: () => void };
const C = createContext<Host | null>(null);
export const HostProvider = C.Provider;
export const useHost = () => useContext(C);
export function useMapPick(fn: (tag: string) => void) {
  const h = useHost();
  useEffect(() => { if (!h) return; h.pick.current = fn; return () => { h.pick.current = null; }; });
}
export function useMapMarks(from?: string, to?: string, spots?: string[]) {
  const mark = useHost()?.mark, key = spots?.join(",") ?? "";
  useEffect(() => { mark?.(from, to, key ? key.split(",") : undefined); return () => mark?.(); }, [mark, from, to, key]);
}
export function useMapDirty(v: boolean) {
  const h = useHost();
  useEffect(() => { if (!h) return; h.dirty.current = v; return () => { h.dirty.current = false; }; }, [h, v]);
}
export function useMapChanged() { const h = useHost(); return () => h?.changed(); }
