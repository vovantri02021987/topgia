// Chỉ làm một việc: khi mở trang mà mất mạng thì hiện thông báo. KHÔNG lưu đệm trang hay dữ liệu kho, để không bao giờ hiện tồn cũ.
const OFFLINE = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mất mạng · Topgia WMS</title>
<style>body{margin:0;font:16px/1.5 system-ui,Arial,sans-serif;background:#f5f1ea;color:#2a2623;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;text-align:center}a{display:block;margin-top:18px;padding:16px;border-radius:10px;background:#e88838;color:#2a2623;font-weight:700;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#1c1917;color:#f5f1ea}}</style>
<main><h1>Mất mạng</h1><p>Không mở được Topgia WMS. Kiểm tra Wi-Fi hoặc 4G rồi thử lại.</p><a href="">Thử lại</a></main>
<script>addEventListener("online",()=>location.reload())</script></html>`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});
