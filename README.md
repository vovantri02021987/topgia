# Topgia WMS

Webapp quản lý kho thành phẩm Topgia (Củ Chi). Giai đoạn 1: kho 8000.

- Thiết kế và lộ trình: [docs/THIET-KE.md](docs/THIET-KE.md)
- Kế hoạch giai đoạn 1: [docs/superpowers/plans/2026-12-04-giai-doan-1.md](docs/superpowers/plans/2026-12-04-giai-doan-1.md)

## Giai đoạn 1 có gì

| Chức năng | Đường dẫn |
|---|---|
| Đăng nhập, đổi mật khẩu một lần, khóa 15 phút khi sai 5 lần | `/login` |
| Tiến độ chốt tồn đầu kỳ | `/office` |
| Sơ đồ 2.089 vị trí (335 ô PL/PW) + ô hàng hoàn `QT-HOAN`, gán mã cố định cho ô PL | `/office/map` |
| Nạp mã hàng và gán ô bằng cách dán từ Excel | `/office/skus` |
| Tem QR đầu ô 100 × 50 mm | `/office/labels` |
| Đếm tồn trên PDA/điện thoại (kiểm đếm mù) | `/mobile/count` |
| Duyệt phiếu đếm (người đếm không tự duyệt) | `/office/count` |
| Tồn theo vị trí / lô / HSD, xuất CSV | `/office/stock` |
| Tài khoản, phân quyền 6 vai trò, nhật ký | `/office/users`, `/office/audit` |

## Quy tắc kho được khóa trong database

- Mã vị trí `PL-E-01-05-02` = khu · dãy · ô · vị trí sâu (01 sát lối đi). PL, PW xếp 1 tầng pallet.
- Ô PL chứa tối đa 1 mã hàng; ô đã gán mã chỉ nhận đúng mã đó. Ô PW chứa 1 mã và 1 lô.
- Sổ tồn và nhật ký không sửa, không xóa được. Tồn không âm.

## Chạy và kiểm thử trên máy

```bash
npm ci
cp .env.example .env            # điền DATABASE_URL (Postgres localhost), SESSION_SECRET
export $(grep -v '^#' .env | xargs)
npm run db:migrate
ADMIN_CODE=QT01 ADMIN_PASSWORD='<mật khẩu tạm, >= 8 ký tự>' npm run db:admin
npm run dev
```

Kiểm thử (chỉ chạy trên database trống dành cho thử nghiệm): `npm run db:test`, `npm run typecheck`, `npm run build`, `./scripts/e2e.sh`.
Đối soát sổ và tồn: `npm run db:verify`.

## Đưa lên chạy thật (Neon + Cloudflare Workers)

1. Tạo project Neon, vùng Singapore. Chạy `npm run db:migrate` và `npm run db:admin` với `DIRECT_URL` (bản direct).
2. Dùng Cloudflare Workers gói Paid (gói Free dễ vượt giới hạn CPU, lỗi 1102).
3. `npx wrangler secret put DATABASE_URL` (bản pooled) và `npx wrangler secret put SESSION_SECRET` (chuỗi ngẫu nhiên ≥ 32 ký tự).
4. `npm run cf:deploy`.

Không commit `.env`, `.dev.vars`, chuỗi kết nối hay mật khẩu.
