"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
type Prompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
// Trình duyệt bắn sự kiện cài đặt rất sớm và chỉ một lần, nên giữ ở mức module.
let deferred: Prompt | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as Prompt; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; emit(); });
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Đăng ký service worker và báo mất mạng trên mọi trang. */
export function Pwa() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
    const sync = () => setOffline(!navigator.onLine);
    sync(); window.addEventListener("online", sync); window.addEventListener("offline", sync);
    return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); };
  }, []);
  return offline ? <div className="offline noprint" role="alert"><b>Mất mạng.</b> Dữ liệu chưa gửi được. Đừng tải lại trang; có mạng thì bấm xác nhận lại.</div> : null;
}

/** Nút cài lên màn hình chính; trình duyệt không cho cài bằng nút thì hiện hướng dẫn. Ẩn khi đã mở dạng ứng dụng. */
export function InstallApp() {
  const prompt = useSyncExternalStore(subscribe, () => deferred, () => null);
  const [env, setEnv] = useState<"ios" | "other">();
  useEffect(() => { if (!isInstalled()) setEnv(isIos() ? "ios" : "other"); }, []);
  if (!env) return null;
  if (prompt) return <button type="button" className="btn alt wide install" onClick={async () => { await prompt.prompt(); await prompt.userChoice; deferred = null; emit(); }}>Cài ứng dụng</button>;
  return (<details className="install"><summary>Cài ứng dụng lên màn hình chính</summary>
    {env === "ios"
      ? <ol><li>Mở trang này bằng <b>Safari</b>.</li><li>Bấm nút <b>Chia sẻ</b> (ô vuông có mũi tên lên).</li><li>Chọn <b>Thêm vào MH chính</b>, rồi bấm <b>Thêm</b>.</li></ol>
      : <ol><li>Mở trang này bằng <b>Chrome</b>.</li><li>Bấm menu <b>⋮</b> ở góc trên.</li><li>Chọn <b>Cài đặt ứng dụng</b> hoặc <b>Thêm vào màn hình chính</b>.</li></ol>}
  </details>);
}
