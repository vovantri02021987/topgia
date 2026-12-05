"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { THEME_KEY } from "@/lib/theme";

type Theme = "light" | "dark";
const system = () => window.matchMedia("(prefers-color-scheme: dark)");
function saved(): Theme | null {
  try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : null; } catch { return null; }
}
function paint(t: Theme) {
  document.documentElement.dataset.theme = t;
  // Thanh trạng thái của điện thoại/PDA đổi màu theo giao diện.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", t === "dark" ? "#2A2623" : "#F5F1EA"));
}
const current = (): Theme => saved() ?? (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function ThemeToggle() {
  const path = usePathname();
  useEffect(() => { paint(current()); }, [path]);
  useEffect(() => {
    const m = system();
    const follow = () => paint(saved() ?? (m.matches ? "dark" : "light"));
    m.addEventListener("change", follow); window.addEventListener("storage", follow);
    return () => { m.removeEventListener("change", follow); window.removeEventListener("storage", follow); };
  }, []);
  return (
    <button type="button" className="theme noprint" title="Đổi giao diện Sáng/Tối" onClick={() => {
      const next: Theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(THEME_KEY, next); } catch { /* trình duyệt chặn lưu: vẫn đổi cho lần mở này */ }
      paint(next);
    }}>
      <span className="to-dark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z" /></svg><b>Tối</b></span>
      <span className="to-light"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg><b>Sáng</b></span>
    </button>
  );
}
