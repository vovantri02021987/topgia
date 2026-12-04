#!/usr/bin/env bash
# Chạy E2E trên database TRỐNG chỉ dành cho kiểm thử (DATABASE_URL trỏ localhost). Cần npm run build trước.
set -euo pipefail
case "${DATABASE_URL:?}" in *@localhost*|*@127.0.0.1*) ;; *) echo "E2E chỉ chạy với database localhost"; exit 1;; esac
export E2E_PASSWORD="e2e-$(node -e 'console.log(crypto.randomUUID().slice(0,8))')" SESSION_SECRET="$(node -e 'console.log(crypto.randomUUID()+crypto.randomUUID())')"
npm run -s db:migrate
ADMIN_CODE=QT01 ADMIN_PASSWORD="$E2E_PASSWORD" npm run -s db:admin
node node_modules/next/dist/bin/next start -p 3100 > /tmp/e2e-web.log 2>&1 &
WEB=$!; trap 'kill $WEB 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -sf http://localhost:3100/login >/dev/null && break; sleep 1; done
python3 scripts/e2e.py || { tail -30 /tmp/e2e-web.log; exit 1; }
npm run -s db:verify
