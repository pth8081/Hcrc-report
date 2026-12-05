# Hướng dẫn triển khai gộp — bản 12.9 đến 12.21 (làm 1 lần)

**Mục đích**: gộp các bước triển khai từ bản 12.9 tới bản 12.21 hiện tại
thành **1 lượt làm duy nhất**, cho server đang chạy bản 12.8 (hoặc cũ
hơn) và cần bắt kịp bản mới nhất. Theo yêu cầu người dùng (gộp hướng dẫn
thay vì làm riêng từng bản). Xem đầy đủ chi tiết kỹ thuật/lý do từng bản
ở `VERSION.md` và `deploy/Nhật ký triển khai (từ bản 8.31).md`.

13 bản trong khoảng này rơi vào 3 nhóm:
- **Nhóm A — chỉ code (+ 2 bản cần chạy lại script đăng ký báo cáo,
  KHÔNG đổi schema/VIEW)** (10 bản): 12.9, 12.10, 12.11, 12.15, 12.16,
  12.17, 12.18, 12.19, 12.20, 12.21.
- **Nhóm B — có đổi VIEW/CSDL nguồn + CẦN chạy lại script ETL** (2 bản):
  12.12 (Lợi nhuận + Ngành hàng mua nhiều nhất), 12.14 (**SỬA LỖI THẬT**
  — sai nguồn tra Tên/SĐT khách hàng, ưu tiên làm TRƯỚC các bản khác nếu
  đang gấp).
- **Nhóm C — đổi CSDL `HCRC_ETL` + cấu hình tay trên giao diện** (1 bản):
  12.13 (đăng nhập ETL qua HCRC Workspace).

**Không có bước nào trong khoảng 12.9-12.21 đụng tới dữ liệu lịch sử
domain `doanhthu_chinhanh`/`giaodich_chinhanh`/4 báo cáo "Doanh thu cuối
ngày"** (domain nhạy cảm theo quy ước riêng của dự án) — an toàn làm theo
đúng thứ tự dưới đây, không cần cảnh báo gì thêm ngoài phạm vi.

---

## Tóm tắt những gì thay đổi (12.9 → 12.21)

| Bản | Nội dung | Cần gì trên server? |
|---|---|---|
| 12.9 | "Báo cáo thu hồi Voucher" thêm dòng Tổng cộng + tóm tắt theo mệnh giá. Nút "Xuất Excel gộp sheet" hiện đúng cho Push Sale/Chân dung khách hàng. | Restart `rp-server` + build `rp-user` |
| 12.10 | Ô "Chọn tháng" cho bộ lọc Push Sale. Nút "Xuất PDF gộp tất cả sheet" mới. | Chạy lại 1 script seed + restart `rp-server` + build `rp-user` |
| 12.11 | Thêm dòng "Tổng cộng" cho 8 báo cáo tiền tệ còn thiếu. | Chạy lại 4 script seed + restart `rp-server` |
| 12.12 | "Chân dung khách hàng": thêm Lợi nhuận/%Tỷ lệ lợi nhuận/Ngành hàng mua nhiều nhất. | **CÓ** — xem mục C |
| 12.13 | etl-admin: đăng nhập qua HCRC Workspace (mirror rp-server) + Ma trận quyền Xuất/Nhập Excel + Kích hoạt hàng loạt. | **CÓ** — xem mục D |
| 12.14 | **SỬA LỖI THẬT** — "Chân dung khách hàng" tra Tên/SĐT sai bảng nguồn từ bản 12.8 (`PMCRDCODE` → `CRD_INFO`). | **CÓ** — xem mục C, ƯU TIÊN làm trước nếu đang có sự cố thật |
| 12.15 | etl-admin: ô tìm kiếm người dùng + "Import gán vai trò hàng loạt" (cả 2 app). | Restart 2 service + build 2 frontend |
| 12.16 | Dòng Tổng 2 báo cáo MTD chuyển xuống cuối bảng + sửa lỗi "chọn nhiều rồi xoá không ăn thua" ở 22 trang CRUD (cả 3 app). | Restart `rp-server` + build CẢ 3 frontend |
| 12.17 | "Báo cáo Push Sale" sheet Recap: thêm 2 cột %so Kế hoạch + sửa thứ tự cột. | Restart `rp-server` |
| 12.18 | Đổi nhãn cột "N-1" → "Y-1" (chỉ đổi chữ hiển thị). | Restart `rp-server` |
| 12.19 | `periodLabel` cho báo cáo `directDb` có bộ lọc ngày (Phần 1/2). | Restart `rp-server` |
| 12.20 | **SỬA LỖI THẬT** — file mẫu/xuất "Chỉ tiêu Doanh thu MTD theo kế hoạch" thiếu 7 cột tuỳ chọn (rủi ro mất dữ liệu đã nhập nếu xuất rồi nhập lại). | Restart `etl` |
| 12.21 | `periodLabel` cho 9 báo cáo dùng runner riêng (Phần 3/3, hoàn tất). | Restart `rp-server` |

---

## A. Code — lấy về 1 lần

```bash
git pull origin main
```

---

## B. Nhóm A — chỉ code, không đổi schema/VIEW (12.9/12.10/12.11/12.15/12.16/12.17/12.18/12.19/12.20/12.21)

### B1. Chạy lại script đăng ký báo cáo (nạp cờ mới vào `DefinitionJson` — KHÔNG đổi schema/ETL)

```bash
cd rp-server
node scripts/seedPushSaleReport.js                  # bản 12.10 — cờ monthPicker
# Bản 12.11 — cờ showGrandTotal mới (dòng "Tổng cộng" cho 8 báo cáo):
node scripts/seedBanBuonChiTietReport.js
node scripts/seedCheckLechThueRVOrderReport.js
node scripts/seedDoanhThuSkuNganhHangReports.js
node scripts/seedPurchaseOrderReports.js
```

### B2. Khởi động lại dịch vụ

```bash
pm2 restart hcrc-etl          # nạp etl/server.js (bản 12.20)
pm2 restart hcrc-rp-server    # nạp mọi file lib/*.js đã sửa ở nhóm A
```

### B3. Build lại frontend

```bash
cd etl-admin && npm run build
cd ../rp-user && npm run build
cd ../api-admin && npm run build
```
(Bản 12.9/12.10 chỉ cần build `rp-user`; bản 12.15 cần `etl-admin` +
`rp-user`; bản 12.16 cần CẢ 3 app — build đủ cả 3 1 lần cho gọn, không
ảnh hưởng gì nếu app nào không đổi.)

---

## C. Nhóm B — "Chân dung khách hàng" (bản 12.12 + 12.14, làm CHUNG 1 lượt)

Server ĐÃ CÓ "Báo cáo chân dung khách hàng" sống từ bản 12.8 — làm tiếp
từ đây. Dựng server HOÀN TOÀN MỚI thì làm theo `bc-chan-dung-khach-hang.md`
mục 3 (bước 1-13) trước, rồi mới tới các bước dưới đây.

### C1. DSMART16 — chạy lại/chạy mới 3 VIEW

```sql
-- Chạy trên CSDL DSMART16, theo ĐÚNG thứ tự dưới đây (không bắt buộc,
-- nhưng độc lập nhau nên thứ tự không ảnh hưởng kết quả)

-- 1. SỬA LỖI THẬT (bản 12.14) — đổi nguồn vw_TheKhachHang từ dbo.PMCRDCODE
--    (SAI BẢNG, 0% join được với mã thẻ thật) sang dbo.CRD_INFO (100%
--    join được) — file ĐÃ Ở TRẠNG THÁI CUỐI CÙNG (CRD_INFO), chỉ cần
--    chạy 1 lần, không cần chạy bản PMCRDCODE cũ trước.
-- File: deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql

-- 2. Thêm measure LoiNhuan vào VIEW đã có (bản 12.12)
-- File: deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql

-- 3. VIEW MỚI — Ngành hàng mua nhiều nhất (bản 12.12)
-- File: deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql
```
Cả 3 file đều `CREATE OR ALTER` — an toàn chạy lại nhiều lần. File #1 có
kèm sẵn câu lệnh kiểm tra nhanh (tỷ lệ join với `STRANS`, kiểm tra trùng
`CARD_ID`) — chạy thử trước khi qua bước tiếp theo.

### C2. (TUỲ CHỌN — chỉ nếu server đã đồng bộ dữ liệu lịch sử) DSMART16_EOM

```sql
-- Chạy trên CSDL DSMART16_EOM, CHỈ nếu domain khach_hang_giao_dich/
-- khach_hang_nganh_hang đã có job "Lịch sử (DSMART16_EOM)" chạy trước đây
-- File: deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql
-- File: deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng theo ngành hàng Lịch sử (DSMART16_EOM).sql
```
Không có "Lịch sử" nào cho `vw_TheKhachHang` (bản 12.14) — domain
`the_khach_hang` chỉ có job "Live", không cần bản Lịch sử.

### C3. `etl/` — chạy lại/chạy mới script seed (ĐÚNG THỨ TỰ)

```bash
cd etl
node scripts/seedKhachHangGiaoDichSync.js
# CHỈ chạy dòng dưới nếu đã làm bước C2 cho domain này:
node scripts/seedKhachHangGiaoDichHistorySync.js

node scripts/seedKhachHangNganhHangSync.js          # job MỚI
# CHỈ chạy dòng dưới nếu đã làm bước C2 cho domain này — lượt đầu quét
# TOÀN BỘ ~93 bảng lưu trữ, CHẬM (theo dõi ở etl-admin → Đồng bộ → "Lịch sử"):
node scripts/seedKhachHangNganhHangHistorySync.js
```
⚠️ **BẮT BUỘC chạy lại `seedKhachHangGiaoDichSync.js`** dù job đã tồn tại
— chỉ đổi CẤU HÌNH job (watermark KHÔNG tự lùi lại), nếu bỏ qua thì cột
"Lợi nhuận trong kỳ" ra 0 cho MỌI bill đã đồng bộ TRƯỚC thời điểm chạy
lại này.

### C4. Resync watermark (TUỲ CHỌN — chỉ khi cần số "Lợi nhuận trong kỳ" đúng NGAY cho dữ liệu CŨ đã đồng bộ trước bước C3)

```bash
# dry-run mặc định — xem trước ảnh hưởng, KHÔNG đổi gì
node scripts/resyncKhachHangGiaoDichWatermark.js
# xác nhận đúng ý rồi mới chạy:
node scripts/resyncKhachHangGiaoDichWatermark.js --confirm
```
Script này reset watermark domain `khach_hang_giao_dich` về EPOCH, quét
lại TOÀN BỘ lịch sử đã đồng bộ trước đó để nạp bù measure `LoiNhuan` —
**KHÔNG xoá dữ liệu** (khác hẳn 2 script `resyncDoanhThuChinhanh.js`/
`resyncGiaodichChinhanh.js` của domain "Doanh thu cuối ngày" — 2 script
đó MỚI xoá toàn bộ rồi quét lại). Vẫn là việc NẶNG (quét lại toàn bộ lịch
sử) — nên làm ngoài giờ cao điểm nếu dữ liệu nhiều. KHÔNG bắt buộc —
"Lợi nhuận trong kỳ" vẫn đúng cho MỌI dữ liệu đồng bộ SAU bước C3, chỉ dữ
liệu CŨ hơn mới cần bước này.

### C5. Khởi động lại

```bash
pm2 restart hcrc-etl          # khuyến nghị, không bắt buộc — scheduler tự nạp job mới trong tối đa 60 giây
pm2 restart hcrc-rp-server    # nạp lib/customerProfileCore.js/lib/customerProfileRunner.js
```
KHÔNG cần chạy lại `rp-server/scripts/seedKhachHangChanDungReport.js`
(không đổi đăng ký báo cáo). KHÔNG cần build lại `rp-user` (frontend
không đổi — `DataTable.jsx` tự vẽ cột mới theo `columns` server trả về).

### C6. ⚠️ BẮT BUỘC, KHÔNG được bỏ qua — chạy thử job "Thẻ khách hàng"

Vào etl-admin → "Đồng bộ", tìm job **"Thẻ khách hàng - Live
(DSMART16)"**, bấm **"Chạy thử"** để đồng bộ lại NGAY. Job này chỉ chạy
cron 1 lần/tuần (Chủ nhật 4h20 sáng) — nếu bỏ qua bước này,
`dwh.ReportFacts` vẫn giữ dữ liệu CŨ (sai, từ `PMCRDCODE`) tối đa 7 ngày,
báo cáo tiếp tục hiện "(Chưa xác định)" cho gần như toàn bộ khách hàng dù
VIEW đã sửa đúng từ bước C1. AN TOÀN chạy lại bất kỳ lúc nào (job snapshot
danh mục, không phải dữ liệu lịch sử nhạy cảm).

**KHÔNG cần xoá dữ liệu CŨ trong `dwh.ReportFacts` trước khi chạy bước
này** — ~320.000 dòng tra theo `PMCRDCODE` sai nằm KHÁC không gian khoá
`CardId` (format `AA.../C3.../C4...`) với dữ liệu đúng từ `CRD_INFO`/
`STRANS` (format `E1...`), không đụng/ghi đè lẫn nhau, vô hại.

---

## D. Nhóm C — etl-admin: Đăng nhập qua HCRC Workspace (bản 12.13)

### D1. CSDL `HCRC_ETL`

```bash
# Chạy trên CSDL ETL (HCRC_ETL)
# File: etl-db/schema.sql
```
Thêm cột mới vào `admin.AdminUsers` (`AuthSource`,
`Email`/`Phone`/`Department`/`Position`/`WorkLocation`, `LastSyncedAt`,
`CachedPasswordHash(At)`, `PasswordHash` chuyển NULLable) + bảng mới
`admin.HcrcWorkspaceSettings` — toàn bộ đều IDEMPOTENT (có sẵn guard
`IF COL_LENGTH(...) IS NULL`/`IF OBJECT_ID(...) IS NULL`, chạy lại không
lỗi nếu đã có).

### D2. Khởi động lại

```bash
pm2 restart hcrc-etl          # nạp lib/adminAuth.js/lib/hcrcWorkspaceClient.js/route mới
pm2 restart hcrc-rp-server    # nạp lib/accessMatrixImport.js/lib/usernameListImport.js/route mới
```

### D3. Build lại frontend

```bash
cd etl-admin && npm run build
cd ../rp-user && npm run build
```

### D4. Cấu hình tay trên giao diện (BẮT BUỘC, không có mặc định)

1. etl-admin → "Vai trò" → gán menu **"Xác thực HCRC Workspace"**
   (`system-hcrc-workspace`) cho đúng nhóm quyền Admin hệ thống — menu
   MỚI, chưa vai trò nào có sẵn.
2. etl-admin → "Xác thực HCRC Workspace" — khai Base URL + Khoá API
   (CÙNG thông tin đã khai bên rp-user "Xác thực HCRC Workspace", nhưng
   đây là cấu hình RIÊNG cho ETL, phải khai lại — 2 CSDL khác nhau), bật
   "Bật xác thực HCRC Workspace cho tài khoản ETL", bấm "Kiểm tra kết
   nối" trước khi "Lưu cấu hình".

⚠️ **CẢNH BÁO** (đã sửa trong chính bản 12.13, nêu lại để IT biết nếu gặp
khi vận hành): nếu lần "Đồng bộ tài khoản" nào báo lỗi 502 "Danh bạ HCRC
Workspace trả về RỖNG" — đây là hành vi ĐÚNG Ý (chặn chủ động, không tự
khoá nhầm hàng loạt tài khoản đang hoạt động) khi API HWS trả lỗi tạm
thời kiểu "200 kèm mảng rỗng" thay vì mã lỗi thật — kiểm tra lại kết
nối/cấu hình HWS rồi thử đồng bộ lại, KHÔNG phải lỗi ở phía hệ thống
HCRC-report.

---

## E. Kiểm tra sau khi triển khai

- [ ] **(12.9)** Mở "Báo cáo thu hồi Voucher" — thấy dòng tóm tắt theo
  mệnh giá + dòng "Tổng cộng (N giao dịch)" ở cuối bảng/Excel/PDF. Mở
  "Báo cáo Push Sale" — thấy nút "Xuất Excel gộp tất cả sheet".
- [ ] **(12.10)** "Báo cáo Push Sale" — thấy ô "Chọn tháng" cạnh 2 ô
  ngày; mở 1 trong 3 báo cáo nhiều sheet (BRG Weekly Post/Push
  Sale/Chân dung khách hàng) — thấy đủ 2 nút "Xuất Excel gộp tất cả
  sheet"/"Xuất PDF gộp tất cả sheet", cả 2 tải file đúng.
- [ ] **(12.11)** Mở từng báo cáo trong 8 báo cáo đã sửa (xem danh sách
  VERSION.md mục 12.11) — cuối bảng web có dòng "Tổng cộng"/"Tổng" in
  đậm, số khớp đúng tổng cộng dồn tay; xuất Excel/PDF cũng có dòng này.
- [ ] **(12.12)** Mở "Báo cáo chân dung khách hàng" → sheet "Tổng hợp" —
  thấy 3 cột mới "Ngành hàng mua nhiều nhất"/"Lợi nhuận trong kỳ"/"%Tỷ
  lệ lợi nhuận"; đối chiếu số liệu + phân quyền siêu thị theo đúng hướng
  dẫn chi tiết ở `bc-chan-dung-khach-hang.md` mục 4.1.
- [ ] **(12.13)** rp-user → "Phân quyền" → "Ma trận" → "Theo Người dùng
  (quyền riêng)" — thấy 2 nút "Xuất Excel"/"Nhập Excel"; "Người dùng" —
  thấy nút "Kích hoạt hàng loạt (Excel)". etl-admin → "Phân quyền" —
  thấy đủ 3 nút "Đồng bộ tài khoản (HCRC Workspace)"/"Kích hoạt hàng
  loạt (Excel)"/"Nguồn xác thực". Bấm "Đồng bộ tài khoản" ở etl-admin —
  đối chiếu số thêm/cập nhật/tự khoá với danh bạ HWS thật.
- [ ] **(12.14)** Sau khi job ở bước C6 chạy xong — mở "Báo cáo chân
  dung khách hàng" — cột "Tên khách hàng"/"Số điện thoại" phải ra đúng
  tên thật cho phần lớn khách hàng (không còn trống trơn/"(Chưa xác
  định)" tràn lan), đối chiếu vài khách hàng quen thuộc.
- [ ] **(12.15)** etl-admin → "Phân quyền" — thấy ô tìm kiếm người dùng
  + nút "Import gán vai trò (Excel)"; thử import 1 file nhỏ, xác nhận
  vai trò MỚI được CỘNG THÊM, vai trò CŨ vẫn còn.
- [ ] **(12.16)** "Theo dõi doanh thu MTD theo kế hoạch"/"Doanh thu
  ngành hàng theo MTD" — dòng "Tổng toàn chuỗi"/"NSO"/"LFL"/"Tổng toàn
  ngành hàng" nằm Ở CUỐI bảng. Thử "chọn nhiều rồi xoá" ở bất kỳ trang
  CRUD nào (cả 3 app), cố ý để 1 dòng gây lỗi — các dòng khác vẫn xoá
  được bình thường.
- [ ] **(12.17)** "Báo cáo Push Sale" → sheet "Recap" — thấy đủ 2 cột
  "% Doanh số M so Kế hoạch"/"% Lợi nhuận M so Kế hoạch" đúng vị trí.
- [ ] **(12.18)** 3 báo cáo MTD/Push Sale — mọi cột trước ghi "N-1" nay
  ghi "Y-1".
- [ ] **(12.19/12.21)** Mở vài báo cáo có bộ lọc ngày (`directDb` lẫn
  runner riêng) — thấy dòng chữ nhỏ thể hiện khoảng thời gian ngay dưới
  tiêu đề; xuất Excel/PDF báo cáo đã có `exportTitle` dùng token — tiêu
  đề tài liệu chỉ hiện ngày ĐÚNG 1 LẦN.
- [ ] **(12.20)** etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch" →
  Tải file mẫu — đủ 10 cột; nếu đã nhập dữ liệu trước đó, tải "Xuất" lại
  xác nhận không mất cột nào.

---

Không có bước nào ở nhóm này làm MẤT dữ liệu đã có. Bản 12.12/12.14 chỉ
THÊM measure/đổi nguồn VIEW (không xoá), bản 12.13 chỉ THÊM cột/bảng mới,
bản 12.20 chỉ THÊM cột vào danh sách đọc. Bước C4 (resync watermark) là
TUỲ CHỌN và không xoá dữ liệu, chỉ quét lại để nạp bù — vẫn nên làm ngoài
giờ cao điểm nếu chọn chạy.
