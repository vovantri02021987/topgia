# Topgia WMS – Thiết kế webapp kho thành phẩm TMĐT Củ Chi (04/12/2026)

Trạng thái: ĐÃ CHỐT (cập nhật 04/12/2026 16:37). Đang làm giai đoạn 1 trong repo github.com/vovantri02021987/topgia.

## 0. Quyết định của anh Trí (04/12/2026) – thay thế mọi chỗ khác ý bên dưới
- PL và PW xếp 1 tầng pallet. Số trong ô trắng là vị trí sâu.
- Mỗi ô PL chứa tối đa 1 SKU; ô PL quy định sẵn mã hàng. Số SKU cập nhật sau khi bổ sung layout kho 1000, kho 4000.
- Đơn lấy từ phần mềm quản lý đơn JST. Nhân viên data kho tổng hợp số lượng của tất cả đơn thành PHIẾU XUẤT TỔNG; nhân viên nhặt hàng lấy tại PL, chuyển sang team đóng gói, dán đơn. App KHÔNG xử lý từng đơn, không tạo wave theo đơn.
- Team châm hàng dựa vào phiếu xuất tổng có vị trí lấy hàng PW để điều chuyển PW sang PL.
- Không có dãy PL-H-03. Kho 8000 có 1 băng chuyền; 3 băng chuyền còn lại ở kho 6000 (sơ đồ cập nhật sau).
- Khu biệt trữ là khu hàng hoàn.
- Hệ thống phải nhiều kho: 8000 (làm trước), 6000, 4000, 1000.
- Kỹ thuật (đội làm quyết): bỏ Prisma, gọi thẳng hàm Postgres qua driver Neon HTTP để giảm CPU Workers (bài học lỗi 1102).
Nguồn: "Layout kho 8000.xlsx"; toàn bộ tài liệu FG-WMS Vipep (Bước 1–8, rà soát e-commerce, đánh giá 100 điểm, lỗi 1102, tự động hóa); quy trình kho Topgia.

## 1. Mục tiêu và ngoài phạm vi
- Quản lý tồn theo vị trí cho kho 80 x 100 m (8.000 m2) và xử lý đơn sàn TikTok, Shopee, Lazada... gồm cả Mega Sale (trên 80.000 đơn/ngày hoặc theo lịch Trưởng phòng công bố).
- Ngoài phạm vi giai đoạn đầu: điều phối xe (TMS Lite của Vipep, vì ĐVVC đến lấy hàng), kế toán, kho MN 3 (xuất sỉ).

## 2. Cách làm đã cân nhắc
| Phương án | Được | Mất | Chọn |
|---|---|---|---|
| A. Sao chép FG-WMS rồi sửa | Nhanh nhất lúc đầu | Mang theo lõi soạn từng đơn/từng pallet, không đạt đơn sàn số lượng lớn | |
| B. Repo mới, tái dùng lõi FG-WMS (sổ cái, QA, FEFO, RBAC, tem, kiểm kê), viết mới mô hình lane và đơn/wave | Giữ phần đã kiểm chứng, tách dữ liệu hai công ty | Phải viết lại outbound | Đề xuất |
| C. Mua WMS/OMS có sẵn | Có kết nối sàn sẵn | Chi phí, phụ thuộc nhà cung cấp, chưa khảo sát giá | |

## 3. Layout số hóa (đếm từ file)
| Khu | Dãy | Ô (lane) x sâu | Vị trí sàn |
|---|---|---|---|
| PL lấy hàng | E-01, E-03, E-05 | 16 x 3 mỗi dãy | 144 |
| PL | E-02, E-04, E-06 | 15 x 3 mỗi dãy | 135 |
| PL | F-01, F-02 | 15 x 3 mỗi dãy | 90 |
| PL | G-01, G-02 | 15 x 4 mỗi dãy | 120 |
| PL | H-01, 02, 04, 05, 06 | 6 x 2 mỗi dãy | 60 |
| PW lưu trữ | F-01 | 35 x 8 | 280 |
| PW | G-01 | 26 x 14 | 364 |
| PW | E-01 | 14 x 14 | 196 |
| PW | E-02 đến E-05 | 14 x 7 mỗi dãy | 392 |
| PW | D-01 | 7 x 14 | 98 |
| PW | D-02, D-03 | 7 x 15 mỗi dãy | 210 |

Tổng: PL 549 vị trí / 183 mặt lấy; PW 1.540 vị trí / 152 lane; toàn kho 2.089 vị trí / 335 lane (khớp 335 ô số tô xanh trong file). 44 vị trí sát hoặc vướng 2 dãy cột. PW hiệu dụng giả định 70% = 1.078 pallet (mỗi tầng).
Khu khác: hàng hoàn (góc trên trái), đóng hàng - bàn giao (phía trên), băng chuyền 1, khu sản xuất (phía dưới), 1 cửa nhận hoàn, 2 cửa xuất, 3 cửa ra vào.

## 4. Quy ước mã và quy tắc vị trí
- Mã BIN: `KHU-BLOCK-DÃY-Ô-SÂU`, ví dụ `PL-E-01-01-05-02`. Mã lane: `PL-E-01-01-05`. Nếu xếp nhiều tầng thêm `-T1`, `-T2`.
- Ô số 01 và vị trí sâu 01 theo đúng hướng đánh số trên layout (vị trí sâu 01 là mặt giáp lối đi).
- PL: 1 lane = 1 SKU cố định (slotting theo ABC, đổi được theo đợt sale).
- PW: 1 lane = 1 SKU + 1 lô. Lane sâu là LIFO bên trong, FEFO áp giữa các lane. Cất từ sâu nhất ra ngoài, lấy từ ngoài vào.
- Quét QR dán đầu lane; chỉ quét tới vị trí sâu khi kiểm kê.

## 5. Phân hệ
| Phân hệ | Từ Vipep | Thay đổi cho Topgia |
|---|---|---|
| Danh mục SKU, ĐVT, lô, HSD | Bước 1 | Quy đổi cái/thùng/pallet; BOM combo |
| Sơ đồ kho số, tem BIN | Sơ đồ kho C, Bước 7 | 2.089 vị trí, khái niệm lane |
| Nhập thành phẩm nhà máy + QA | Bước 2 | Giữ cổng QA; nhận thành pallet LPN |
| Nhập OEM nhập khẩu | Mới | ASN từ invoice/packing list, đếm kiện, QC lấy mẫu ngẫu nhiên theo tỷ lệ cấu hình, biên bản không đạt. QC chỉ 2 người: app chọn mẫu và xếp hàng đợi theo rủi ro |
| Cất hàng, chuyển vị trí | Bước 3 | Gợi ý lane PW theo SKU+lô |
| Châm hàng PW sang PL | Mới | Tự tạo việc khi PL dưới Min hoặc nhu cầu wave vượt tồn PL; làm trước Mega Sale |
| Phiếu xuất tổng | Bước 4 viết lại | Data kho nhập file tổng hợp từ JST; app gộp theo SKU, chỉ ô PL cần lấy, giữ chỗ tồn; thiếu PL thì sinh việc châm từ PW theo FEFO |
| Đóng gói | Mới | (a) nguyên thùng: dán tem, xe nâng bàn giao; (b) đơn 1 SKU: bàn đóng gói; (c) combo từ 2 SKU: 3 dây chuyền độc lập, kiểm số lượng theo BOM |
| Bàn giao ĐVVC | Đồng kiểm Bước 4 | Quét mã vận đơn tại cửa, đếm theo manifest từng ĐVVC, chặn quét trùng/thiếu |
| Hàng hoàn | Phiếu RTN Vipep | Quét mã vận đơn, QC, nhập lại hoặc biệt trữ, biên bản có ảnh/chữ ký |
| Kiểm kê mù, truy xuất, NXT | Bước 5 | Cuốn chiếu PL hằng ngày |
| Phân quyền, nhật ký | Bước 6, 8 | Vai trò theo sơ đồ tổ chức kho |
| Dashboard | Tổng quan | KPI xanh/vàng/đỏ chỉnh được, chế độ Thường/Mega Sale |

Luồng phiếu xuất tổng: Nháp > Đã giữ chỗ > Đang châm / đang nhặt > Đã chuyển đóng gói > Đóng. Trạng thái từng đơn nằm ở JST.

## 6. Vai trò
Trưởng phòng/Admin; Thủ kho; Trưởng ca combo; Trưởng nhóm (xe nâng, châm hàng, nhặt và đóng đơn 1, hàng hoàn, OMMA, nhập và xuất sỉ); Data team; QC; NV in đơn/tem; NV đóng gói; NV nhặt hàng; Lái xe nâng; NV châm hàng; ĐVVC (chỉ màn bàn giao, tùy chọn). Ma trận quyền sửa được trên giao diện, 3 lớp kiểm tra như FG-WMS.

## 7. Quy tắc bắt buộc kế thừa
Sổ cái tồn bất biến; không tồn âm; cổng QA; giữ chỗ nguyên tử; FEFO; kiểm kê mù; người duyệt khác người thực hiện; chênh lệch kiểm kê phải được cấp quản lý duyệt.

## 8. Bài học Vipep đưa vào thiết kế từ đầu
- Cloudflare Workers Paid (5 USD/tháng theo tài liệu 24/11), tránh lỗi 1102.
- Số chứng từ dùng sequence (lỗi cũ: đơn thứ 10.000/ngày bị trùng).
- Phân trang, chỉ mục mọi danh sách; phân vùng sổ giao dịch, nhật ký theo tháng.
- Gửi đúng mã đã quét; timeout 15 giây; request_dedup chống bấm đúp.
- Giờ Việt Nam; thông báo lỗi nghiệp vụ không lộ chuỗi Prisma; kiểm tương phản giao diện tối.
- Toàn bộ hàm DB nằm trong git, db:verify chạy trong CI.

## 9. Kỹ thuật
Next.js 16 + TypeScript, Cloudflare Workers (OpenNext) + Queues (nhập đơn, tạo wave) + Cron (cảnh báo email); Neon PostgreSQL Singapore, project riêng cho Topgia; repo riêng; PWA cho PDA.
Bảng mới: locations, lanes, sku_uom, combo_bom, sales_orders, order_parcels, waves, pick_tasks, replen_tasks, pack_stations, handover_manifests, returns, oem_receipts, qc_samples.
Tải mục tiêu: 80.000 đơn / 20 giờ (giả định) = 4.000 đơn/giờ = 1,1 đơn/giây; thử tải ở 3 lần mức này. Sổ tồn ghi theo lần lấy pallet/wave, trạng thái ghi theo kiện.

## 10. Lộ trình (mỗi giai đoạn nghiệm thu rồi mới sang giai đoạn sau)
| GĐ | Nội dung | Điều kiện đạt |
|---|---|---|
| 1 | Khung, đăng nhập, SKU, 2.089 vị trí, tem lane, kiểm đếm tồn đầu kỳ | Tồn app = tồn đếm; db:verify 0 lỗi |
| 2 | Nhập nhà máy, nhập OEM + QC, cất hàng | Pallet chưa QC đạt không cấp phát được |
| 3 | Nhập file JST, phiếu xuất tổng (vị trí PL), phiếu châm PW sang PL | Chạy thử 1 ca với đơn thật |
| 4 | Đóng gói 3 luồng, bàn giao quét vận đơn | Manifest khớp 100% số quét |
| 5 | Hàng hoàn, kiểm kê, báo cáo, dashboard | Đối soát NXT khớp |
| 6 | API sàn/OMS, thử tải Mega Sale | Đạt 3 lần tải mục tiêu |

## 11. Còn chờ
Danh mục SKU và gán mã hàng cho ô PL; quy cách quy đổi; layout kho 1000, 4000, 6000; mẫu file xuất từ JST; đo 44 vị trí sát cột; cách ĐVVC quét bàn giao (PDA riêng hay dùng app).

## Kho 6000 – SG2 (bổ sung 05/12/2026, db/005_kho_sg2.sql)

Nguồn: file "Layout kho SG2 mới.xlsx". 21 dãy, 459 ô, 3.296 vị trí sàn: PW 286 ô / 2.772 vị trí, PL 173 ô / 524 vị trí. Khu A 1.152, B 1.508, C 476, D 160.

Đã xác nhận (05/12): SG2 là kho 6000; PW-A-03 ô Excel G46 là hàng 42 (dãy có 252 vị trí).

Đang áp dụng:

1. Quy tắc như kho 8000: PL, PW xếp 1 tầng; ô PL 1 mã cố định; ô PW 1 mã 1 lô; vị trí 01 ở phía đánh số.
2. File không có khu hàng hoàn/biệt trữ nên kho 6000 chưa có ô `QT`; chưa đánh dấu vị trí sát cột.

## Cập nhật vị trí lưu kho (05/12/2026, db/006_cap_nhat_vi_tri.sql)

Bốn việc, dùng được trên web văn phòng (`/office/ops`), PDA và điện thoại (`/mobile/*`):

| Việc | Hiệu lực tồn | Số phiếu | Quyền (vai trò) |
|---|---|---|---|
| Chuyển vị trí, châm hàng PW → PL | Ngay | CV- | stock.move: Admin, Thủ kho, Trưởng ca/nhóm, Nhân viên kho |
| Cất hàng mới nhập (nhà máy/OEM) | Ngay | NH- | stock.receive: như trên |
| Đếm lại / sửa tồn ô | Sau khi người khác duyệt | KD- | count.submit; sửa trực tiếp cần thêm stock.view |
| Khóa ô hỏng | Ngay | – | lane.lock: Admin, Thủ kho, Trưởng ca/nhóm |
| Sát cột, số vị trí sâu | Ngay | – | lane.edit: Admin, Thủ kho |
| Gán/đổi mã cố định ô PL | Ngay | – | slot.assign (như cũ, gồm Data kho) |

Quy tắc khóa trong database:

- Mỗi lần chuyển/cất ghi sổ tồn bất biến (`stock_movements`) trong cùng giao dịch; bấm đúp không ghi hai lần (`request_id`).
- Ô PL 1 mã (đúng mã đã gán); ô PW 1 mã, 1 lô, cùng NSX/HSD. Tồn không âm. Hàng hết hạn không vào PL, không cất mới.
- Ô đang có phiếu đếm chờ duyệt không chuyển/cất được. Phiếu sửa tồn bị từ chối nếu ô có biến động sau lúc nạp số.
- Ô khóa không nhận hàng, vẫn lấy ra và đếm được.
- Lấy hàng khỏi khu hàng hoàn cần quyền duyệt kiểm đếm.
- Nhân viên kho không thấy số tồn ở màn chuyển và thông tin ô (giữ kiểm đếm mù); vẫn thấy mã, lô, HSD.
- Chỉ chuyển trong cùng một kho. Chỉ thêm vị trí sâu khi sơ đồ còn chỗ trống; chỉ bớt vị trí trống; đổi xong in lại tem ô.

Chưa gồm: QC đầu vào (giai đoạn 2), chuyển kho 8000 ↔ 6000, hủy/đảo phiếu (sửa sai bằng "Sửa tồn ô").

### Chọn vị trí từ sơ đồ (05/12/2026)

- `/office/map` và `/mobile/map` (tab "Sơ đồ"): bấm một vị trí để xem; các nút Cất hàng, Chuyển hàng, Sửa tồn (hoặc Đếm ô), Sửa ô mở ngay cạnh sơ đồ. Đang thao tác thì cú bấm trên sơ đồ chọn ô đến, ô cất hoặc vị trí sâu.
- Vị trí đã bấm được chấm đỏ; ô đi viền đậm, ô đến viền đỏ. Màn hình hẹp mở sơ đồ 300%.
- Ở các màn quét, "Chọn trên sơ đồ" mở sơ đồ toàn màn hình, chạm rồi bấm xác nhận.
- Không đổi database và quyền. Nhân viên kho vẫn không thấy số tồn (màu "Có hàng" cũng không hiện với họ).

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

Giao diện chọn theo `data-theme` trên `<html>`, đặt bằng script trong `<head>` (`src/lib/theme.ts`) trước khi vẽ trang. Nút ở `src/components/Theme.tsx`, lưu `localStorage.theme`. Biến màu tối trong `@media screen` nên bản in luôn sáng. Không đổi database.

## Lối đi và tên Kho SG 2 (05/12/2026)

Tên hiển thị "Kho SG 2", mã kho vẫn là 6000 (db/009). Thêm lối đi theo vùng anh Trí khoanh (src/lib/sg2-marks.ts): cột x 8–10; ngang giữa PW-A-02 và PW-A-05; dọc giữa PW-B-01 và PW-B-02; ngang giữa PL-A-05/06 và PL-A-03/04; dọc giữa hai nửa khu PL-A; giữa PL-C-02 và PL-D-01; giữa PL-D-02 và PW-C-01. Không vị trí lưu trữ nào bị ảnh hưởng.

Bổ sung tường bao còn thiếu (ô tô xám không ghi chữ): mép trái, mép trên khu PW-A, mép dưới đoạn x 78–93 và 96–109. "Khu vực để xe" giữ là khu chức năng. Trên giao diện và thông báo, chữ "sâu" đổi thành "ô" (db/010).

## Đợt kiểm kê (05/12/2026, migration 011)
- Văn phòng → "Đợt kiểm kê": chọn dãy, tạo đợt (KK-), giao ô cho người đếm, lọc theo trạng thái/dãy/người, yêu cầu đếm lại (từ chối phiếu kèm lý do), duyệt tất cả ô khớp, chốt đợt, xuất Excel (Tổng hợp, Chênh lệch, Danh sách ô).
- PDA → "Đếm tồn": danh sách ô còn phải đếm (giao cho mình hoặc chưa giao), không hiện tồn hệ thống.
- Ô trong đợt đang mở chỉ đếm mù (không sửa tồn trực tiếp). Ô đã giao thì chỉ người được giao hoặc người có quyền duyệt được đếm. Mỗi ô chỉ thuộc một đợt đang mở.
- Tồn hệ thống được chụp lại lúc gửi phiếu để báo cáo. Độ chính xác = ô khớp / ô đã duyệt; ô đếm đầu kỳ không tính.
- Quyền: tạo và giao việc (Quản trị, Thủ kho, Tổ trưởng); duyệt và chốt (Quản trị, Thủ kho). Người đếm không tự duyệt.
- Đếm mù không nhập NSX thì giữ NSX/HSD đang có của đúng mã + lô trong ô (trước đây duyệt phiếu làm mất ngày).
- Chưa gồm: đóng băng giao dịch toàn kho, kiểm kê cuốn chiếu tự lập danh sách theo ABC.

## Thao tác cập nhật vị trí theo từng bước (05/12/2026)

Mục tiêu: lao động phổ thông làm đúng ngay lần đầu. Không đổi database.

- Đếm hàng 3 bước: quét ô → nhập hàng trong ô → kiểm tra và gửi. Chuyển hàng và Cất hàng mới 4 bước, bước cuối là bảng đọc lại trước khi lưu.
- Một ô "Tên hàng" cho cả gõ tên, gõ mã, đầu đọc PDA và camera; bỏ ô "Mã hàng" riêng.
- Vị trí ô khi đếm phải tự chạm chọn (trừ khi tem đã ghi vị trí hoặc ô chỉ có 1 vị trí).
- Báo ô trống tách khỏi nút gửi và có màn hỏi lại.
- Ô đến bị khóa, đang chờ duyệt hoặc sai mã hàng cố định bị báo ngay lúc quét (máy chủ vẫn kiểm tra lại khi lưu).
- Ngày sản xuất, số phiếu giao: mục "không bắt buộc" (ngày sản xuất hiện sẵn nếu mã có hạn dùng theo ngày).

## Số lô không bắt buộc (06/12/2026, migration 012)
- Đếm hàng và Cất hàng mới: ô "Số lô (không bắt buộc)", bỏ trống được. Màn hình ghi "Không ghi lô"; bảng và file xuất để "—" hoặc trống.
- Đếm mù bỏ trống số lô: máy chủ giữ số lô (kèm NSX/HSD) đang ghi của đúng mã hàng trong ô, khi chỉ có đúng 1 lô và người đếm không ghi lô nào cho mã đó trong phiếu. Không đủ chắc thì lưu là không ghi lô và phiếu hiện lệch để người duyệt xem.
- Sửa tồn trực tiếp: giữ đúng như người sửa nhập.
- Hàng PW chứa tối đa 2 mã hàng cùng nhóm hàng (migration 023), mỗi mã 1 lô; "không ghi lô" được tính là khác với lô có số.

## Lọc khu vực khi chọn vị trí trên sơ đồ

Trong thẻ Cập nhật vị trí (và các màn PDA), cửa sổ "Chọn trên sơ đồ" có ô **Khu vực**: Toàn kho, cả khu PL / PW / QT, hoặc từng dãy chữ (PL-E, PW-D…). Chỉ vị trí thuộc khu đã chọn được hiện, khung nhìn thu về khu đó. Lựa chọn được nhớ theo từng kho trên từng thiết bị. Không đổi database.
