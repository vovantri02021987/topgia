"use client";
import { useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";

/** Camera + đầu đọc PDA (gõ rồi Enter) + nhập tay. Chống quét lặp 1,5 giây. */
/** auto = false khi đứng cạnh sơ đồ: không tự bật bàn phím điện thoại che mất sơ đồ. */
export function Scanner({ label, onScan, auto = true }: { label: string; onScan: (code: string) => void; auto?: boolean }) {
  const [v, setV] = useState(""), [cam, setCam] = useState(false), [err, setErr] = useState("");
  const last = useRef({ code: "", at: 0 }), cb = useRef(onScan); cb.current = onScan;
  function submit(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    if (last.current.code === code && Date.now() - last.current.at < 1500) return;
    last.current = { code, at: Date.now() }; setV(""); navigator.vibrate?.(40); cb.current(code);
  }
  useEffect(() => {
    if (!cam) return;
    let s: Html5Qrcode | undefined, stopped = false;
    const started = import("html5-qrcode").then(async ({ Html5Qrcode }) => {
      if (stopped) return;
      s = new Html5Qrcode("scan-region");
      await s.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, submit, () => {});
    }).catch((e) => { setErr("Không mở được camera: " + (e?.message ?? e)); setCam(false); });
    return () => { stopped = true; started.then(async () => { if (s?.isScanning) await s.stop(); s?.clear(); }).catch(() => {}); };
  }, [cam]);
  return (
    <div>
      <label className="lb" htmlFor="scan">{label}</label>
      <div className="row nw"><input id="scan" autoFocus={auto} autoComplete="off" autoCapitalize="characters" value={v} placeholder="Quét hoặc nhập mã" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit(v)} />
        <button className="btn" onClick={() => submit(v)}>OK</button></div>
      <button className="btn alt wide" onClick={() => { setErr(""); setCam(!cam); }}>{cam ? "Tắt camera" : "Quét bằng camera"}</button>
      {cam && <div id="scan-region" />}
      {err && <p className="msg bad">{err}</p>}
    </div>
  );
}
