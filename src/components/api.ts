"use client";
import { useCallback, useEffect, useState } from "react";
export async function post<T = any>(path: string, body: unknown = {}): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  let res: Response;
  try { res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error("Mất kết nối. Kiểm tra mạng rồi bấm lại."); }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && !path.endsWith("/login")) { location.href = "/login"; }
  if (!res.ok) throw new Error(data?.error ?? "Lỗi hệ thống");
  return data as T;
}
export const rpc = <T = any>(action: string, body: unknown = {}) => post<T>("/api/rpc/" + action, body); // eslint-disable-line @typescript-eslint/no-explicit-any
export function useRpc<T>(action: string, body: object = {}) {
  const [data, setData] = useState<T>(), [error, setError] = useState("");
  const key = JSON.stringify(body);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true; setError("");
    rpc<T>(action, JSON.parse(key)).then((d) => live && setData(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [action, key, tick]);
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}
export const fmt = (n: number) => n.toLocaleString("vi-VN");
export const dmy = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
export const dt = (d: string) => new Date(d).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
export function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
