"use client";
import { useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";

/** Nút bật camera và khung quét. */
export function Camera({ onScan, label = "Quét bằng camera" }: { onScan: (code: string) => void; label?: string }) {
  const [cam, setCam] = useState(false), [err, setErr] = useState("");
  const cb = useRef(onScan); cb.current = onScan;
  useEffect(() => {
    if (!cam) return;
    let s: Html5Qrcode | undefined, stopped = false;
    const started = import("html5-qrcode").then(async ({ Html5Qrcode }) => {
      if (stopped) return;
      s = new Html5Qrcode("scan-region");
      await s.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, (c) => cb.current(c), () => {});
    }).catch((e) => { setErr("Không mở được camera: " + (e?.message ?? e)); setCam(false); });
    return () => { stopped = true; started.then(async () => { if (s?.isScanning) await s.stop(); s?.clear(); }).catch(() => {}); };
  }, [cam]);
  return (<>
    <button type="button" className="btn alt wide" onClick={() => { setErr(""); setCam(!cam); }}>{cam ? "Tắt camera" : label}</button>
    {cam && <div id="scan-region" />}
    {err && <p className="msg bad">{err}</p>}
  </>);
}

/** Camera + đầu đọc PDA (gõ rồi Enter) + nhập tay. Chống quét lặp 1,5 giây. */
/** auto = false khi đứng cạnh sơ đồ: không tự bật bàn phím điện thoại che mất sơ đồ. */
export function Scanner({ label, onScan, auto = true }: { label: string; onScan: (code: string) => void; auto?: boolean }) {
  const [v, setV] = useState("");
  const last = useRef({ code: "", at: 0 });
  function submit(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    if (last.current.code === code && Date.now() - last.current.at < 1500) return;
    last.current = { code, at: Date.now() }; setV(""); navigator.vibrate?.(40); onScan(code);
  }
  const submitRef = useRef(submit); submitRef.current = submit;
  return (
    <div>
      <label className="lb" htmlFor="scan">{label}</label>
      <div className="row nw"><input id="scan" autoFocus={auto} autoComplete="off" autoCapitalize="characters" value={v} placeholder="Quét hoặc nhập mã" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit(v)} />
        <button type="button" className="btn" onClick={() => submit(v)}>OK</button></div>
      <Camera onScan={(c) => submitRef.current(c)} />
    </div>
  );
}
