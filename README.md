# Topgia WMS

Webapp quản lý kho thành phẩm Topgia (Củ Chi). Giai đoạn 1: kho 8000 và Kho SG 2 (mã 6000) (chọn kho ở đầu trang).

- Thiết kế và lộ trình: [docs/THIET-KE.md](docs/THIET-KE.md)
- Kế hoạch giai đoạn 1: [docs/superpowers/plans/2026-12-04-giai-doan-1.md](docs/superpowers/plans/2026-12-04-giai-doan-1.md)

## Giai đoạn 1 có gì

| Chức năng | Đường dẫn |
|---|---|
| Đăng nhập, đổi mật khẩu một lần, khóa 15 phút khi sai 5 lần | `/login` |
| Tiến độ chốt tồn đầu kỳ | `/office` |
| Sơ đồ kho 8000: 2.089 vị trí (335 ô PL/PW) + ô hàng hoàn `QT-HOAN`. Kho SG 2 (mã 6000): 3.296 vị trí (459 ô, 21 dãy). Gán mã cố định cho ô PL | `/office/map` |
| Mặt bằng trên sơ đồ: tường, cửa (ra vào / nhận hàng / xuất), lối đi, khu đóng hàng - xuất OB, băng chuyền, cột; thu phóng; PDA có bản đồ nhỏ chỉ vị trí ô đang đếm. Tường bao kho 8000 suy ra từ ranh sơ đồ | `/office/map`, `/mobile/count` |
| Nạp mã hàng (kèm quy cách đóng gói) và gán ô bằng cách dán từ Excel | `/office/skus` |
| Tem QR đầu ô 100 × 50 mm | `/office/labels` |
| Đếm tồn trên PDA/điện thoại (kiểm đếm mù) | `/mobile/count` |
| Duyệt phiếu đếm (người đếm không tự duyệt) | `/office/count` |
| Tồn theo vị trí / lô / HSD, xuất CSV | `/office/stock` |
| Tài khoản, phân quyền 6 vai trò, nhật ký | `/office/users`, `/office/audit` |
| Chuyển vị trí, châm hàng PW → PL: quét ô đi, chọn mã/lô, số lượng, quét ô đến; gợi ý ô nhận, nhắc FEFO | `/mobile/move`, `/office/ops` |
| Cất hàng mới nhập (nhà máy/OEM): mã, lô, NSX/HSD, số phiếu giao, ô cất; chưa có bước QC | `/mobile/receive`, `/office/ops` |
| Sửa tồn một ô (đếm lại hoặc sửa mã/lô/HSD/số lượng), người khác duyệt chênh lệch | `/mobile/count`, `/office/ops` |
| Thông tin ô: gán/đổi mã cố định, khóa ô hỏng, đánh dấu sát cột, đổi số vị trí sâu | `/mobile/lane`, `/office/ops` |
| Cập nhật trực tiếp trên sơ đồ: bấm vị trí rồi cất, chuyển, đếm/sửa tồn, sửa ô tại chỗ; chọn ô đến bằng cách bấm sơ đồ | `/office/map`, `/mobile/map` |
| Mọi ô quét vị trí có nút "Chọn trên sơ đồ" | `/mobile/*`, `/office/ops` |
| Thẻ kho: mọi biến động theo vị trí/mã/lô/số phiếu, xuất CSV | `/office/moves` |

## Quy tắc kho được khóa trong database

- Tem QR ghi `MÃ_KHO:Ô` (ví dụ `6000:PL-A-01-01-01`); PDA tự chuyển sang kho in trên tem. Tồn, phiếu đếm, mã gán ô tách theo kho; danh mục mã hàng dùng chung.
- Mã vị trí `PL-E-01-01-05-02` = khu · dãy · ô · vị trí sâu (01 sát lối đi). PL, PW xếp 1 tầng pallet.
- Ô PL chứa tối đa 1 mã hàng; ô đã gán mã chỉ nhận đúng mã đó. Hàng PW chứa tối đa 2 mã hàng cùng nhóm hàng, mỗi mã 1 lô.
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

Database: project Neon `topgia-wms` (Singapore). Web: Worker `topgia-wms`. Dùng Cloudflare Workers gói Paid (gói Free dễ vượt giới hạn CPU, lỗi 1102).

1. Repo → Settings → Secrets and variables → Actions → New repository secret, tạo 4 secret:

| Tên | Lấy ở đâu |
|---|---|
| `DATABASE_URL` | Neon → project `topgia-wms` → Connect → chép chuỗi kết nối |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → Create Token → mẫu "Edit Cloudflare Workers" |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare → Workers & Pages → Account ID |
| `ADMIN_PASSWORD` | Tự đặt, ≥ 8 ký tự. Bắt đổi ở lần đăng nhập đầu |

2. Actions → "Triển khai" → Run workflow (nhánh `main`). Địa chỉ web hiện ở phần tóm tắt của lần chạy.
3. Đăng nhập bằng mã `QT01`, đổi mật khẩu, rồi xóa secret `ADMIN_PASSWORD`.

Không commit `.env`, `.dev.vars`, chuỗi kết nối hay mật khẩu.

## Cài lên điện thoại và PDA (05/12/2026)
- Android / PDA Android (Chrome): nút "Cài ứng dụng" ở màn đăng nhập hoặc cuối màn PDA, hoặc menu ⋮ → Cài đặt ứng dụng.
- iPhone / iPad (Safari): Chia sẻ → Thêm vào MH chính.
- Ứng dụng đã cài mở toàn màn hình vào `/mobile`.
- Không làm việc ngoại tuyến: `public/sw.js` chỉ hiện trang báo mất mạng, không lưu đệm trang hay dữ liệu kho.

## Tìm hàng theo tên (05/12/2026)
- Cất hàng, Đếm tồn / Sửa tồn, Gán mã cố định cho ô PL: ô "Tên hàng", gõ từ 2 ký tự, có dấu hoặc không dấu, không cần đúng thứ tự từ; chọn trong danh sách thì mã tự điền.
- Gõ hoặc quét mã thì tên hiện ra. Sửa tên đã chọn thì mã cũ bị bỏ.
- Hàm `fn_sku_search` (db/007), tối đa 20 kết quả, quyền `sku.view`.

## Nhập theo pallet nguyên và thùng/kiện lẻ (05/12/2026)
- Cất hàng, Đếm tồn / Sửa tồn, Chuyển hàng: "Số pallet nguyên", "Số thùng/kiện lẻ", "Tổng số lượng" tự tính = pallet nguyên × quy cách xếp pallet (`skus.cases_per_pallet`) + thùng/kiện lẻ.
- Số tồn tính bằng thùng/kiện (db/008). `units_per_case` không còn dùng để tính tồn.
- Mã chưa có quy cách xếp pallet: khóa ô pallet, chỉ nhập thùng/kiện lẻ. Nạp quy cách ở cột "Quy cách xếp pallet" khi nạp danh mục.
- Ẩn ô Hạn sử dụng, không bắt buộc. Nếu có NSX và mã có khai hạn dùng (ngày) thì hệ thống tự suy ra; không có thì để trống (không xếp FEFO, không cảnh báo cận date cho dòng đó).

## Giao diện Sáng/Tối (05/12/2026)

Nút Sáng/Tối ở góc trên bên phải mọi màn hình (đăng nhập, văn phòng, PDA). Chưa bấm thì theo cài đặt của máy; đã bấm thì nhớ trên trình duyệt/thiết bị đó. Bản in (tem ô, phiếu) luôn dùng bảng màu sáng.

## Kế hoạch sản xuất theo ca (15/12/2026)
- Văn phòng `/office/ke-hoach` (nhóm Vận hành → Kế hoạch SX), điện thoại `/mobile/ke-hoach` (thẻ "Kế hoạch ca").
- File nhà máy "Xây KH" (17/12): mỗi ngày một trang "KH dd.mm", CA 1 (cột G:U) và CA 2 (V:AJ) cạnh nhau. App đọc trang đang mở khi lưu (chọn được trang khác), ra cả 2 ca, người tải chọn ca cần cập nhật rồi phát hành một lần. Dòng bị lọc ẩn không có số thùng thì bỏ (kể cả dòng cũ trùng mã), QC pallet 0/1 coi như thiếu, dừng đọc ở dòng nhãn line (bảng phụ bên dưới bỏ qua), tổng ngày tính lại từ các ô vì cột Tổng của file (=SUM(G:AG)) không cộng line 13-15 của ca 2. Tên trang khác ngày tiêu đề thì cảnh báo.
- Nhân viên kế hoạch chọn file Excel kế hoạch của ca (mẫu bảng CA 2 ngày 15/12). File đọc ngay trên trình duyệt (`src/lib/ke-hoach.ts`), không gửi lên máy chủ: ngày dd/mm/yyyy và ô "CA 1/CA 2" ở dòng tiêu đề, dãy số line 1..n, cột QC PALLET, cột Tổng (chỉ lưu để đối chiếu), dòng nhãn line dưới cùng. Chữ đỏ = điều chỉnh, tiêu đề line nền vàng = line lưu ý. Ô "-" hoặc trống = 0.
- Lưu bản nháp → app cảnh báo (thiếu QC pallet, pallet lẻ, mã chưa có trong danh mục, ca đã có bản phát hành, tải lên sau giờ vào ca, mã lặp, ô không phải số) → người tải tích xác nhận từng cảnh báo → Phát hành. Mỗi ngày/ca chỉ một bản đang dùng; bản mới thay bản cũ, ô đổi số hoặc chữ đỏ hiện đỏ trên màn hình kho.
- Kho thấy theo ca: kế hoạch (thùng, pallet = thùng / QC pallet), line đã báo ra, kho đã nhận, % nhận, pallet còn phải nhận; tự cập nhật mỗi 15 giây và báo khi kế hoạch đổi phiên bản.
- "Đã nhận" không nhập lại: cộng phiếu cất hàng nguồn Nhà máy có giờ cất trong khung ca (ca nhà máy: ca 1 7h-19h, ca 2 19h-7h sáng hôm sau, mang ngày bắt đầu ca), mọi kho, theo mã hàng.
- Line báo "đã ra" là tùy chọn (Quản trị, Thủ kho, Tổ trưởng, Kế hoạch); báo nhầm thì trừ bớt kèm lý do, không sửa xóa bản ghi cũ.
- Vai trò mới "Kế hoạch sản xuất" (PLAN): tải lên, phát hành, báo sản lượng, xem mã hàng. Nhân viên data cũng tải lên, phát hành được. Mọi vai trò xem được.
- Giờ chạy line (16/12): hàng "Giờ chạy" dưới bảng kế hoạch và bảng "Giờ chạy line": đã chạy = thời gian đã qua của ca − thời gian dừng trong ca; giờ chạy kế hoạch mặc định cả ca 12 giờ, Kế hoạch/Data/Quản trị sửa được từng line.
- Dừng chuyền (16/12): nút "⛔ Dừng chuyền" (mọi vai trò) chọn line + lý do (máy hư hỏng, thiếu nguyên liệu, mất điện/khí nén, lỗi chất lượng, khác) + ghi chú. Mọi màn hình Kế hoạch ca hiện báo động đỏ, chuông + rung, tiêu đề tab đổi, đến khi có người bấm "Chạy lại line n". Mỗi line chỉ một lần dừng mở; lịch sử dừng không sửa/xóa được, ghi nhật ký LINE_STOP / LINE_RESUME.
- QC pallet (17/12): mã nào file để trống/0/1 thì lấy QC trong danh mục mã hàng WMS khi lưu bản nháp (Cappy 0201011500011 = 30 thùng/pallet theo anh Trí).
- Combo quà (18/12): line chạy mã combo có dấu 🎁 trên cột line, thẻ line và bảng "Line chạy combo quà" (line, mã, thùng, quà kèm, số quà cần = số quà/thùng × thùng). Quà lấy từ "Danh mục quà combo" (Kế hoạch/Data/Quản trị khai báo, nhật ký COMBO_GIFTS); mã chưa khai báo thì đoán từ tên trong file (chữ "+", "quà", "tặng", "kèm", "combo"), ghi "Đoán từ tên mã". Đánh dấu "Không phải combo" để tắt nhận diện theo tên.
- Quà trong file (18/12): khối dưới dòng nhãn line, mỗi dòng một món quà: cột B tên quà, C tổng số quà (phải bằng tổng các ô line), D combo (gộp được nhiều dòng), các cột line = số quà của line ở ca đó. Lưu theo bản kế hoạch; line có quà trong file thì lấy số quà theo file, không tính theo danh mục.
- Thanh tiêu đề "Kế hoạch sản xuất theo ca" cố định khi cuộn (dưới thanh đầu trang), nút "Tải kế hoạch" ở góc phải thanh (bấm mở/đóng khung tải file), bảng "Giờ chạy line" thu gọn được (nhớ trạng thái theo máy).
- Sửa kế hoạch trực tiếp (18/12): mục "Sửa kế hoạch trực tiếp" trên màn Kế hoạch (ADMIN/DATA/PLAN, quyền plan.manage). Mã chính chọn bằng tìm kiếm rồi bấm; QC, số lượng từng line và bảng quà (tên, combo, số quà từng line) nhập tay. Lưu thành bản nháp, qua cùng bước xác nhận cảnh báo và phát hành như khi tải file.
- Database `db/030_ke_hoach_san_xuat.sql`, `db/031_ca_nha_may_dung_chuyen.sql`, `db/032_qc_tu_danh_muc.sql`, `db/033_combo_qua.sql`, `db/034_qua_trong_file.sql`. Kiểm thử: `npm run test:ke-hoach` (đọc file, không cần DB), `npm run db:test:ke-hoach` (nghiệp vụ, ROLLBACK).
