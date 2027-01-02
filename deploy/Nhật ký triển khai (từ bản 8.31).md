# Nhật ký triển khai — từ bản 8.31 trở đi

**TỰ ĐỘNG, không cần nhắc**: kể từ khi người dùng yêu cầu (03/10/2026),
MỌI lần merge vào `main` từ bản 8.31 trở đi PHẢI kèm thêm 1 mục MỚI ở
đầu file này (mới nhất lên trên, giống quy ước `VERSION.md`), tóm tắt
đúng CÁC BƯỚC triển khai thật trên server (lệnh chạy, file cần sửa tay,
thứ tự làm) — không chỉ mô tả tính năng. Việc này KHÔNG thay thế từng file
riêng `deploy/Cập nhật bản X.Y — ....md` (vẫn tạo như cũ, tiện khi chỉ cần
đưa đúng 1 bản cho IT) — file NÀY là bản gộp MỘT NƠI DUY NHẤT để xem lại
toàn bộ lịch sử triển khai liên tục, không phải mở nhiều file. TIẾP TỤC
cập nhật file này ở mọi bản sau, cho tới khi người dùng bảo dừng. (File
tạo lần đầu ở bản 8.36 — ghi sẵn 8.34/8.35; sau đó lùi mốc bắt đầu về đúng
bản 8.31 theo yêu cầu người dùng, bổ sung đủ 3 mục 8.31/8.32/8.33.)

---

## 18.3 — Phát voucher: xem hướng dẫn có ảnh ngay trên trang

Không đổi CSDL, không có file SQL, không phải khởi động lại dịch vụ nào. Máy chủ đang chạy bản 18.2 thì chỉ làm 2 bước dưới. Lên từ bản 18.0 hoặc 18.1 thì làm các bước của những bản ở giữa trước (bản 18.1 có 1 file SQL), up code 1 lần là code 18.3.

1. Up code, kiểm tra: `ls /opt/Hcrc-report/rp-user/src/modules/voucher-issue/guide | wc -l` phải ra 28 (27 ảnh và 1 file chữ).
2. `cd /opt/Hcrc-report/rp-user && npm run build`, rồi `cd /opt/Hcrc-report/etl-admin && npm run build`.

Kiểm tra: góc dưới bên trái trang báo cáo hiện v18.3. Mở trang "Phát voucher", bấm "Xem hướng dẫn", mở mục "Phát 1 voucher" thấy ảnh. Làm lại trên điện thoại.

---

## 18.2 — Phát voucher: chỉ ghép bill trong số phút khai ở ETL

Không đổi CSDL, không có file SQL. Lên từ bản 18.0 thì làm đủ các bước của bản 18.1 trước (có 1 file SQL), up code 1 lần là code 18.2.

1. Up code, kiểm tra: `grep -c "const range" /opt/Hcrc-report/rp-server/lib/voucherIssuePending.js` phải ra 1.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại hcrc-etl.
3. `cd /opt/Hcrc-report/rp-user && npm run build`, rồi `cd /opt/Hcrc-report/etl-admin && npm run build`, để góc trang hiện đúng số phiên bản.

Kiểm tra: góc dưới bên trái trang báo cáo hiện v18.2. Báo cáo "Chương trình tặng voucher - tích điểm khách hàng", sheet "Đối chiếu phát voucher" mở bình thường.

---

## 18.1 — Phát voucher: nhập 6 số cuối của bill, đối chiếu theo số phút khai ở ETL

**Làm liền một mạch lúc vắng khách, đúng thứ tự: SQL, up code, khởi động lại, rồi mới build.** Chạy SQL xong mà máy chủ còn code cũ thì 2 quầy bấm cùng giây cho cùng 1 số có thể lọt 2 voucher. Build trước khi khởi động lại thì trang báo "Nhập đủ 8 số cuối" cho tới lúc khởi động lại. Lên từ bản cũ hơn 18.0 thì làm đủ các bước của những bản ở giữa trước.

1. Máy chủ **172.16.70.33**, CSDL **HCRC_RP**, bảng `app.VoucherIssues`: chạy file `18.1-buoc-1-chay-tren-HCRC_RP.sql` (nội dung ở dưới). Chỉ đổi index, không sửa và không xoá dữ liệu. Phải hiện "OK, bản 18.1 đã sẵn sàng".
2. Up code, kiểm tra: `grep -c "IX_VoucherIssues_ChoBill" /opt/Hcrc-report/rp-db/schema.sql` phải ra 2.
3. `sudo -u hcrc -H pm2 restart hcrc-rp-server hcrc-etl`.
4. `cd /opt/Hcrc-report/rp-user && npm run build`, rồi `cd /opt/Hcrc-report/etl-admin && npm run build`.

```sql
-- Bản 18.1, bước 1. Máy chủ 172.16.70.33, CSDL HCRC_RP. Chạy TRƯỚC khi up code.
-- Bảng app.VoucherIssues: đổi index của số bill đang chờ. Không sửa, không xoá dữ liệu. Chạy lại nhiều lần không sao.
USE HCRC_RP;
GO
SET QUOTED_IDENTIFIER ON;
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_ChoBill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    DROP INDEX UX_VoucherIssues_ChoBill ON app.VoucherIssues;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_VoucherIssues_ChoBill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE INDEX IX_VoucherIssues_ChoBill ON app.VoucherIssues (MaDiem, SoBillNhap) WHERE ThuLaiLuc IS NULL AND SoBillNhap IS NOT NULL AND TransNum IS NULL;
GO
SELECT CASE WHEN EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_VoucherIssues_ChoBill') AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_ChoBill') THEN N'OK, bản 18.1 đã sẵn sàng' ELSE N'CHƯA XONG' END AS KetQua;
```

Kiểm tra: thu ngân tải lại trang "Phát voucher", mục 2 ghi "Nhập 6 số cuối của bill" và "bắt buộc", để trống thì nút xác nhận không bấm được. Nhập 6 số của 1 bill vừa mua thì hiện đúng bill. Nhập 6 số của 1 bill mua quá 60 phút thì hiện bill và không bấm xác nhận được.

---

## 18.0 — 4 báo cáo doanh thu theo ngành hàng, theo mã hàng: B2B trong bán lẻ, Ước tháng, MCH3, MCH5

**Phải chạy VIEW trước khi chạy bước 3.** Không đổi bảng nào của HCRC. Không đụng dữ liệu của 4 báo cáo "Doanh thu cuối ngày". Lên từ bản cũ hơn 17.7 thì phải chạy cả 2 bước SQL của bản 17.5 và 17.7 trước.

1. Tạo lại VIEW `dbo.V_HCRC_DONHANG_SKU_CAOGIATRI` (thêm cột lãi gộp `LaiGop`) trên máy chủ **172.16.70.20**, file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql`: phần Script A chạy trên CSDL **DSMART16**, phần từ Script B đến hết file (gồm cả thủ tục `sp_HCRC_RebuildDonHangSkuCaoGiaTriView`) chạy trên CSDL **DSMART16_EOM**. Không chạy cả file một lượt trên 1 CSDL.
2. Up code, kiểm tra có file: `ls /opt/Hcrc-report/rp-server/lib/doanhThuSkuSheets.js`.
3. `cd /opt/Hcrc-report/etl && node scripts/seedDonHangSkuCaoGiaTriSync.js --with-history` (thêm cột lãi gộp vào 2 job).
4. `node scripts/resyncDonHangSkuCaoGiaTriWatermark.js --from=2025-01-01 --confirm` (đọc lại đơn từ 01/01/2025 để có lãi gộp; không xoá số cũ).
5. `cd /opt/Hcrc-report/rp-user && npm run build`, rồi `cd /opt/Hcrc-report/etl-admin && npm run build`.
6. Nginx: ở dòng `location ~ ^/api/reports/(...)/run$` thêm `|bc-doanh-thu-nganhhang|bc-doanh-thu-nganhhang-ldtd|bc-doanh-thu-sku-nganhhang|bc-doanh-thu-sku-nganhhang-ldtd` trước dấu `)`, như `deploy/nginx.conf`. Chạy `nginx -t && systemctl reload nginx`.
7. `sudo -u hcrc -H pm2 restart hcrc-etl`, rồi `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
8. **Chạy SAU khi đã khởi động lại ở bước 7**: `cd /opt/Hcrc-report/rp-server && node scripts/seedNganhHangReports.js && node scripts/seedDoanhThuSkuNganhHangReports.js` (không đổi quyền xem). Chạy trước thì trong lúc chờ, báo cáo theo mã hàng hiện sai tên cột.
9. Lấy lãi gộp đơn cũ: job "Đơn hàng SKU giá trị cao - Lịch sử (DSMART16_EOM)" tự chạy lúc 3 giờ sáng, nên để job tự chạy. Muốn có ngay thì bấm "Chạy thử" ở trang "Job đồng bộ", **ngoài giờ cao điểm** vì job đọc nhiều tháng trên DSMART16_EOM. Job chạy nền từng 7 ngày một, khoảng 100 đoạn, xem tiến độ ở trang "Log".

Trước khi job ở bước 9 chạy xong, lãi gộp "Bán lẻ" và "B2B" của kỳ có đơn cũ để trống kèm câu nhắc. Doanh thu vẫn đúng.

Kiểm tra (làm xong bước 8 thì đợi khoảng 5 phút để máy chủ bỏ kết quả cũ đang nhớ): mở "Báo cáo doanh thu theo ngành hàng", chọn từ đầu tháng đến hôm qua. Bán lẻ + B2B + Bán buôn bằng Tổng. Dòng tổng ở sheet MCH3, MCH5 bằng sheet "Ngành hàng". So thêm cột B2B ở sheet "Ngành hàng" và MCH3 của 1 tháng trước, phải bằng nhau.

---

## 17.9 — Báo cáo tặng voucher: thêm sheet "Tổng hợp voucher đã phát"

**Không đổi CSDL.** Lên từ bản cũ hơn 17.7 thì phải chạy cả 2 bước SQL của bản 17.5 và 17.7 trước.

1. Up code, kiểm tra có file: `ls /opt/Hcrc-report/rp-server/lib/tichDiemDaPhat.js`.
2. `cd /opt/Hcrc-report/rp-server && node scripts/seedTichDiemReport.js` (thêm sheet mới vào ô "Chọn sheet"; không đổi quyền xem).
3. `cd /opt/Hcrc-report/rp-user && npm run build` (bắt buộc, có sửa ô "Cột hiển thị"). Không cần build etl-admin.
4. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

Kiểm tra: mở báo cáo "Chương trình tặng voucher - tích điểm khách hàng", chọn 1 chương trình tặng voucher, sheet "Tổng hợp voucher đã phát". Số ở dòng Tổng cộng bằng Tổng cộng của sheet "Theo người phát".

---

## 17.8 — File chỉ tiêu theo ngày: tự hiểu ngày thiếu số 0

**Không đổi CSDL**, không cần build rp-user. Lên từ bản cũ hơn 17.7 thì phải chạy cả 2 bước SQL của bản 17.5 và 17.7 trước.

1. Up code, kiểm tra có file: `ls /opt/Hcrc-report/etl/lib/shortDates.js`.
2. `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. `sudo -u hcrc -H pm2 restart hcrc-etl`.

Kiểm tra: trang ETL "Chỉ tiêu HCRC", chọn 1 file ghi ngày thiếu số 0 rồi bấm "Nhập chỉ tiêu": hiện câu hỏi tháng. Bấm "Không đúng, để sửa file" thì không nhập gì.

---

## 17.7 — "Phát voucher": khách nhận voucher trong 60 phút sau khi mua

**Chạy SQL trước khi khởi động lại.** Chưa chạy bước 1 của bản 17.5 trên `HCRC_RP` thì chạy cả bước đó.

1. Máy `172.16.70.20`, CSDL `HCRC_DWH`, bảng `dwh.LoyaltyPrograms`: thêm cột `SoPhutNhan` (chạy lại nhiều lần không sao):

```sql
IF COL_LENGTH('dwh.LoyaltyPrograms', 'SoPhutNhan') IS NULL
    ALTER TABLE dwh.LoyaltyPrograms ADD SoPhutNhan INT NOT NULL CONSTRAINT DF_LoyaltyPrograms_SoPhutNhan DEFAULT 60;
GO
SELECT CASE WHEN COL_LENGTH('dwh.LoyaltyPrograms', 'SoPhutNhan') IS NOT NULL THEN N'OK, bản 17.7 đã sẵn sàng' ELSE N'CHƯA XONG' END AS KetQua;
```

2. Up code, kiểm tra ra số lớn hơn 0: `grep -c "SoPhutNhan" /opt/Hcrc-report/etl/lib/loyaltyStore.js`.
3. `cd /opt/Hcrc-report/rp-user && npm run build` và `cd /opt/Hcrc-report/etl-admin && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`.

Kiểm tra: trang ETL "Chương trình tích điểm", sửa chương trình voucher: ô "Khách được nhận voucher trong bao nhiêu phút sau khi mua" đang là 60. Trang "Phát voucher", nhập 8 số cuối của 1 bill mua hơn 1 giờ trước rồi bấm "Tìm bill": báo đã quá 60 phút, nút xác nhận xám.

---

## 17.6 — "Phát voucher": nút xác nhận không chờ nút "Tìm bill"

**Đang ở bản 17.3 hoặc 17.4 thì phải chạy bước 1 của bản 17.5 (ngay bên dưới) trước khi khởi động lại.** Đã chạy rồi thì bỏ qua, bản này không đổi CSDL.

1. Up code, kiểm tra ra số lớn hơn 0: `grep -c "Cần lưu chính xác 8 số cuối" /opt/Hcrc-report/rp-user/src/modules/voucher-issue/VoucherIssuePage.jsx`.
2. `cd /opt/Hcrc-report/rp-user && npm run build`. Đang ở bản 17.3 trở về trước thì build thêm `etl-admin`.
3. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại `hcrc-etl`.

Kiểm tra: mở "Phát voucher", quét 1 voucher, nhập `12999999` (sang tháng 1 thì `01999999`): nút xác nhận sáng. Bấm "Tìm bill": hiện dòng "Cần lưu chính xác 8 số cuối của bill". Đừng bấm xác nhận.

---

## 17.5 — "Phát voucher": chỉ yêu cầu 8 số cuối của bill

Máy chủ phải lên bản 17.3 trở lên trước. Chưa lên bản 17.4 thì lên thẳng bản này, chỉ cần các bước dưới đây. **Bước 1 phải chạy trước khi khởi động lại.**

1. Máy `172.16.70.33`, CSDL `HCRC_RP`, bảng `app.VoucherIssues`: thêm cột `SoBillNhap` nếu chưa có và đổi index (chạy lại nhiều lần không sao):

```sql
SET QUOTED_IDENTIFIER ON;
GO
IF COL_LENGTH('app.VoucherIssues', 'SoBillNhap') IS NULL
    ALTER TABLE app.VoucherIssues ADD SoBillNhap VARCHAR(20) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_SoBillNhap' AND object_id = OBJECT_ID('app.VoucherIssues'))
    DROP INDEX UX_VoucherIssues_SoBillNhap ON app.VoucherIssues;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_ChoBill' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE UNIQUE INDEX UX_VoucherIssues_ChoBill ON app.VoucherIssues (MaDiem, SoBillNhap) WHERE ThuLaiLuc IS NULL AND SoBillNhap IS NOT NULL AND TransNum IS NULL;
GO
SELECT CASE WHEN COL_LENGTH('app.VoucherIssues', 'SoBillNhap') IS NOT NULL AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_ChoBill') THEN N'OK, bản 17.5 đã sẵn sàng' ELSE N'CHƯA XONG' END AS KetQua;
```

2. Up code, kiểm tra ra số lớn hơn 0: `grep -c "Nhập 8 số cuối của bill" /opt/Hcrc-report/rp-user/src/modules/voucher-issue/VoucherIssuePage.jsx`.
3. `cd /opt/Hcrc-report/rp-user && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại `hcrc-etl`.

Kiểm tra: mở "Phát voucher", nhập 8 số cuối của 1 bill có thật trong báo cáo: hiện đúng bill. Nhập 8 số bắt đầu bằng tháng này mà không có thật (vd 12999999): trang báo "Bill chưa về máy chủ" và vẫn cho phát. Đừng bấm xác nhận.

---

## 17.4 — "Phát voucher": bill chưa về máy chủ vẫn phát được

Máy chủ phải lên bản 17.3 trước. **Bước 1 phải chạy trước khi khởi động lại**, thiếu thì trang "Phát voucher" và báo cáo "Chương trình tặng voucher - tích điểm khách hàng" báo lỗi.

1. Máy `172.16.70.33`, CSDL `HCRC_RP`: thêm cột `SoBillNhap` vào bảng `app.VoucherIssues` (chạy lại nhiều lần không sao):

```sql
SET QUOTED_IDENTIFIER ON;
GO
IF COL_LENGTH('app.VoucherIssues', 'SoBillNhap') IS NULL
    ALTER TABLE app.VoucherIssues ADD SoBillNhap VARCHAR(20) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VoucherIssues_SoBillNhap' AND object_id = OBJECT_ID('app.VoucherIssues'))
    CREATE UNIQUE INDEX UX_VoucherIssues_SoBillNhap ON app.VoucherIssues (SoBillNhap) WHERE ThuLaiLuc IS NULL AND SoBillNhap IS NOT NULL AND TransNum IS NULL;
GO
SELECT CASE WHEN COL_LENGTH('app.VoucherIssues', 'SoBillNhap') IS NULL THEN N'CHƯA CÓ' ELSE N'OK, đã có cột SoBillNhap' END AS KetQua;
```

2. Up code, kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/voucherIssuePending.js`.
3. `cd /opt/Hcrc-report/rp-user && npm run build`. Thiếu thư viện thì lệnh này tự chạy `npm install`.
4. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại `hcrc-etl`.

Kiểm tra: mở "Phát voucher", nhập 6 số cuối không có thật (vd 999999) rồi bấm "Tìm bill": trang hiện "Chưa tìm thấy bill" và yêu cầu nhập đủ 18 ký tự. Đừng bấm xác nhận.

---

## 17.3 — Chương trình tặng voucher: bỏ chữ "thu hồi" gây hiểu nhầm

Không đổi CSDL. Máy chủ phải lên bản 17.2 trước. Lên cả 2 bản một lần thì làm đủ các bước của bản 17.2, rồi thêm bước 2 ở dưới trước khi khởi động lại.

1. Up code, kiểm tra ra số lớn hơn 0: `grep -c "Tiền voucher tặng thay đổi" /opt/Hcrc-report/rp-server/lib/tichDiemVoucher.js`.
2. `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại `hcrc-etl`.

Kiểm tra: mở báo cáo "Chương trình tặng voucher - tích điểm khách hàng", sheet "Theo siêu thị", thấy 2 cột "Tiền voucher tặng thay đổi" và "Tiền voucher tặng còn lại".

---

## 17.2 — "Phát voucher": quét bằng camera, bỏ nút "Thu lại voucher"

Máy chủ phải lên bản 17.1 trước. **Bước 1 phải chạy trước khi khởi động lại**, thiếu thì trang "Phát voucher" và báo cáo "Chương trình tặng voucher - tích điểm khách hàng" báo lỗi.

1. Máy `172.16.70.33`, CSDL `HCRC_RP`: thêm cột `CachNhap` vào bảng `app.VoucherIssues` (chạy lại nhiều lần không sao):

```sql
IF COL_LENGTH('app.VoucherIssues', 'CachNhap') IS NULL
    ALTER TABLE app.VoucherIssues ADD CachNhap VARCHAR(10) NULL;
SELECT CASE WHEN COL_LENGTH('app.VoucherIssues', 'CachNhap') IS NULL THEN N'CHƯA CÓ' ELSE N'OK, đã có cột CachNhap' END AS KetQua;
```

2. Up code, kiểm tra: `ls /opt/Hcrc-report/rp-user/src/components/BarcodeCamera.jsx`.
3. `cd /opt/Hcrc-report/rp-user && npm install && npm run build`. **Phải có `npm install`**: bản này thêm thư viện đọc mã vạch.
4. `sudo -u hcrc -H pm2 restart hcrc-rp-server`. Không cần khởi động lại `hcrc-etl`.

Kiểm tra: mở "Phát voucher", không còn nút "Thu lại voucher". Quét 1 voucher khi con trỏ ở ô số điện thoại: mã vào ô voucher. Bấm "Quét bằng camera": trình duyệt hỏi quyền camera, đọc được thì khung tự đóng. Trang phải mở bằng https.

---

## 17.1 — Trang "Phát voucher" dùng tài khoản DSMART riêng của report

Không đổi CSDL của HCRC. Làm bước 1 và 2 trước khi khởi động lại.

1. Máy chủ `172.16.70.20`, CSDL `DSMART16`, tài khoản DBA: mở file `deploy/tai-khoan-doc-dsmart16-cho-report.sql`, thay `DOI-MAT-KHAU` bằng mật khẩu tự đặt, chạy. Đúng thì ra 7 dòng "OK, đọc được". File tạo tài khoản `rp_voucher_reader`, chỉ đọc 4 bảng, và cho tài khoản ETL `etl_reader` đọc 3 bảng bill.
2. Trên máy chủ report, chép 4 dòng kết nối của DWH (cùng máy `172.16.70.20`) sang tên mới, rồi thêm 3 dòng còn lại:
   ```
   cd /opt/Hcrc-report/rp-server
   L=$(grep -E "^DWH_(SERVER|PORT|ENCRYPT|TRUST_CERT)=" .env | sed "s/^DWH_/DSMART_VOUCHER_/")
   grep -q "^DSMART_VOUCHER_" .env || printf "\n%s\nDSMART_VOUCHER_DATABASE=DSMART16\nDSMART_VOUCHER_USER=rp_voucher_reader\nDSMART_VOUCHER_PASSWORD=\n" "$L" >> .env
   nano .env
   ```
   Trong `nano`: kéo xuống cuối file, điền mật khẩu ở bước 1 sau `DSMART_VOUCHER_PASSWORD=`, đặt trong dấu nháy đơn. Lưu.
3. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/voucherIssueDsmart.js` phải ra file.
4. `cd /opt/Hcrc-report/rp-user && npm run build` và `cd /opt/Hcrc-report/etl-admin && npm run build`
5. `sudo -u hcrc -H pm2 restart hcrc-rp-server hcrc-api-server`

Kiểm tra: mở "Phát voucher", quét 1 voucher chưa tiêu thì hiện mệnh giá, nhập số cuối 1 bill hôm nay thì hiện giờ mua và số tiền. Báo lỗi thì gửi `sudo -u hcrc -H pm2 logs hcrc-rp-server --lines 50 --nostream | grep "Phát voucher"`.

## 17.0 — Phát voucher giấy ở quầy, tự đối soát và gửi email cho MKT

**Có đổi CSDL. Chạy bước 1 và 2 TRƯỚC khi up code.**

1. Máy chủ `172.16.70.20`, CSDL `HCRC_DWH`: chạy cả file `dwh/schema.sql` (thêm 5 cột vào bảng `dwh.LoyaltyPrograms`).
2. Máy chủ `172.16.70.33`, CSDL `HCRC_RP`: chạy cả file `rp-db/schema.sql` (thêm bảng `app.VoucherIssues` và menu "Phát voucher"). Chạy bằng SSMS hoặc sqlcmd đều được. Kiểm tra: `SELECT name FROM sys.indexes WHERE object_id = OBJECT_ID('app.VoucherIssues') AND name LIKE 'UX%'` phải ra đủ 2 dòng. Thiếu thì 1 voucher có thể phát 2 lần.
3. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/routes/voucherIssue.js /opt/Hcrc-report/api-server/routes/internal/voucherIssue.js /opt/Hcrc-report/etl/lib/loyaltyRetailBills.js` phải ra đủ 3 file.
4. Build giao diện: `cd /opt/Hcrc-report/etl-admin && npm run build` và `cd /opt/Hcrc-report/rp-user && npm run build`
5. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server`
6. `cd /opt/Hcrc-report/rp-server && node scripts/seedTichDiemReport.js` (đổi tên báo cáo, thêm sheet và ô lọc)
7. Trang báo cáo, Hệ thống → Phân quyền: gán menu "Phát voucher" cho vai trò thu ngân.
8. ETL, "Chương trình tích điểm": mở chương trình tặng voucher, khai dải mã voucher, chọn có bắt buộc nhập số bill hay không. Chương trình đang chạy: sửa "Đối soát phát voucher từ ngày" thành ngày thu ngân bắt đầu dùng trang "Phát voucher", và chỉ khai dải mã của các tờ chưa phát tính tới ngày đó.

**Tài khoản đọc DSMART16:** làm theo bản 17.1 ở trên.

Kiểm tra: đăng nhập tài khoản thu ngân, mở "Phát voucher", quét 1 voucher chưa tiêu thì hiện mệnh giá; nhập số cuối 1 bill hôm nay thì hiện đúng giờ và số tiền. Báo "Chưa tra được trên DSMART" thì gửi `sudo -u hcrc -H pm2 logs hcrc-rp-server --lines 50 --nostream`.

## 16.9 — Nút xoá trên đầu bảng, "Thay toàn bộ" thay đúng cả danh sách

**Không đổi CSDL, không chạy SQL.**

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/bulkDelete.js` phải ra 1 file.
2. Build giao diện: `cd /opt/Hcrc-report/etl-admin && npm run build` và `cd /opt/Hcrc-report/rp-user && npm run build`
3. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server`

Kiểm tra: mở "Cảnh báo hàng tồn" trên etl-admin, tích ô ở đầu bảng: nút "Xoá ... ngưỡng đã chọn" hiện ngay trên bảng (chưa cần bấm). Tải "Xuất tất cả (Excel)" để giữ lại
danh sách cũ trước khi dùng "Thay toàn bộ".

## 16.8 — Tự bỏ số của phiếu đã huỷ còn sót ở tháng vừa chốt sổ

**Không đổi CSDL, không bắt buộc chạy SQL.**

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/closedMonthReconcile.js` phải ra 1 file.
2. `sudo -u hcrc -H pm2 restart hcrc-etl`

Kiểm tra sáng hôm sau: `sudo -u hcrc -H pm2 logs hcrc-etl --lines 20000 --nostream | grep -i "soát phiếu huỷ\|DSMART16_EOM thiếu\|không còn ở DSMART16_EOM\|chưa có dòng nào" | tail -30`. Mỗi job Lịch sử có 1 dòng "Soát phiếu huỷ tháng ...: bỏ ... dòng, ... dòng chờ xác nhận ở đêm sau". Đêm đầu chỉ ghi nhận, đêm thứ 2 mới bỏ. Dòng có ⚠️ thì gửi lại để kiểm tra.

Lưu ý: cần 2 đêm liền không khởi động lại `hcrc-etl`. Lên bản này trong ngày 30 hoặc 31/12/2026 thì tháng 11/2026 được soát xong trước 11/01/2027, sau đó hệ thống chuyển sang soát tháng 12.

## 16.7 — Mọi báo cáo ghi "Số liệu cập nhật đến HH:mm dd/mm/yyyy"

**Không đổi CSDL, không chạy SQL.**

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/readTime.js /opt/Hcrc-report/rp-server/lib/reportDataSources.js` phải ra đủ 2 file.
2. `cd /opt/Hcrc-report/rp-user && npm run build`
3. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`

Kiểm tra: chờ 15 phút, mở "Báo cáo doanh thu cuối ngày HCRC". Dưới tên báo cáo có "Số liệu cập nhật đến ...", cách giờ hiện tại vài phút. Xuất Excel, dòng tiêu đề cũng có giờ đó.

Lưu ý: ngay sau khi khởi động lại, báo cáo ghi "Lấy báo cáo lúc ..." cho tới khi job của báo cáo đó chạy xong lượt đầu: 2 đến 15 phút với doanh thu, tồn kho; tới 4 giờ với danh mục mã hàng; "Báo cáo thẻ khách hàng" tới sáng Chủ nhật.

## 16.6 — Báo cáo doanh thu theo mã hàng ghi rõ "Số liệu cập nhật lúc"

**Không đổi CSDL, không chạy SQL, không build web.**

1. Up code như mọi khi. Kiểm tra: `grep -c describeReadTime /opt/Hcrc-report/rp-server/lib/dataFreshness.js` phải ra 2.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`

Kiểm tra: mở "Báo cáo doanh thu theo ngành hàng - theo mã hàng", chọn hôm nay. Dưới tên báo cáo có "Số liệu cập nhật lúc ...", cách giờ hiện tại không quá khoảng 25 phút.

## 16.5 — ETL: 1 job lỗi không làm ngắt job khác; báo cáo truy xuất lấy tháng gần nhất trước

**Không đổi CSDL, không chạy SQL.**

1. Up code như mọi khi. Kiểm tra: `grep -c renewConnection /opt/Hcrc-report/etl/lib/dataSourcePool.js` phải ra 3.
2. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`

Kiểm tra: sau 1 ngày, trang "Log" ở etl-admin không còn dòng "Connection is closed". Job "Khách hàng giao dịch - Lịch sử (DSMART16_EOM)" chạy đêm báo SUCCESS.

## 16.4 — Web luôn ghi rõ tổng số dòng, xuất Excel lấy đủ mọi dòng

**Không đổi CSDL, không chạy SQL.**

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/largeExport.js`
2. `cd /opt/Hcrc-report/rp-user && npm run build`
3. `sudo -u hcrc -H pm2 restart hcrc-rp-server`

Kiểm tra: mở "Báo cáo doanh thu theo ngành hàng - theo mã hàng", chọn 3 ngày, tất cả siêu thị. Trên bảng phải có câu "Đang hiện 200 dòng đầu, báo cáo có tổng ... dòng". Bấm
"Xuất Excel": số thứ tự dòng cuối phải bằng đúng tổng đó. Sau đó thử chọn cả tháng, có thể mất vài phút.

## 16.3 — Báo cáo mới "Theo dõi doanh thu MTD theo siêu thị"

**CSDL trước, code sau.** Không đụng số liệu cũ.

1. Máy chủ **172.16.70.20**, CSDL **DSMART16**: chạy file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhóm hàng theo SKU (DSMART16).sql`, tạo VIEW `dbo.vw_NhomHangTheoSKU`. Chỉ tạo VIEW, không sửa dữ liệu.
2. Máy chủ **172.16.70.33**, CSDL **HCRC_RP**: chạy cả file `rp-db/schema.sql` (chạy lại nhiều lần không sao).
3. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/doanhThuMtdSieuThiRunner.js`
4. `cd /opt/Hcrc-report/etl && node scripts/seedNhomHangSync.js`
5. `cd /opt/Hcrc-report/rp-server && node scripts/seedDoanhThuMtdSieuThiReport.js`
6. `cd /opt/Hcrc-report/rp-user && npm run build`
7. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`
8. Nginx: trong file cấu hình đang chạy, dòng `location ~ ^/api/reports/(bc-forecast-post|bc-top-200-sale|bc-chan-dung-khach-hang)/run$` thêm `|bc-doanhthu-mtd-sieu-thi` ngay trước dấu `)`. Rồi `sudo nginx -t && sudo systemctl reload nginx`.
   Chưa làm bước này thì khoảng ngày dài có thể báo lỗi "Failed to fetch".
9. etl-admin, trang "Đồng bộ": bấm "Chạy thử" job "Nhóm hàng theo SKU - Live (DSMART16)".
10. rp-user, "Phân quyền": cấp quyền xem báo cáo `bc-doanhthu-mtd-sieu-thi`.

Kiểm tra: mở báo cáo, chọn 1 siêu thị và cả tháng 11/2026. "Tổng cộng" phải bằng "Thực đạt" của siêu thị đó ở "Theo dõi doanh thu MTD theo kế hoạch". Có câu nhắc lệch 0,5% thì chụp gửi lại.

## 16.2 — Dashboard "Top 5 chi nhánh": tiêu đề ghi rõ ngày hay tháng

Không đổi schema, không chạy SQL. Up code cùng bản 16.1 thì khởi động lại 1 lần sau khi build xong.

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/topTileTitle.js`
2. `cd /opt/Hcrc-report/rp-user && npm run build`
3. `sudo -u hcrc -H pm2 restart hcrc-rp-server`

Kiểm tra: mở Dashboard "Top 5 chi nhánh", ô tháng ghi "Top 5 MART có doanh thu tháng cao nhất (Tháng ...)". Còn chữ cũ thì tải lại trang (Ctrl+F5).

## 16.1 — Báo cáo truy xuất hàng hoá: mã mới thêm có đủ bill cũ ngay trong ngày

Không đổi schema, không chạy SQL.

1. Up code như mọi khi. Kiểm tra: `grep -c hasMore /opt/Hcrc-report/etl/sources/truyXuatHangHoa.js` phải ra 5.
2. `cd /opt/Hcrc-report/etl-admin && npm run build`
3. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`
4. etl-admin, "Đồng bộ": bấm "Chạy thử" job "Truy xuất hàng hoá - Lịch sử (DSMART16_EOM)" MỘT lần, nên làm ngoài giờ cao điểm. Không bấm thì 3 giờ sáng job tự chạy.
   Trong lúc job này chạy, bill hôm nay của riêng báo cáo truy xuất có thể lên chậm hơn.

Kiểm tra: trang "Log" có nhiều dòng SUCCESS liên tiếp của job trên. Xong thì mở "Báo cáo truy xuất hàng hoá", chọn 01/11 đến 30/11/2026, sheet "Chi tiết truy xuất" phải có bill.

## 16.0 — Nhà cung cấp hiện đủ cho mã hàng nhập từ các tháng cũ

Không đổi CSDL, không build lại trang nào, không chạy script.

1. Up code như mọi khi. Kiểm tra, phải ra **2 dòng số 2**: `grep -c RECEIPT_HISTORY_DOMAIN /opt/Hcrc-report/etl/lib/supplierLookupEtl.js /opt/Hcrc-report/rp-server/lib/supplierLookup.js`.
2. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`.

**Cách kiểm tra**: ETL, trang "Truy xuất hàng hoá — Mã hàng theo dõi": mã 1002327740 phải hiện nhà cung cấp 251000000064, mã 1002256748 hiện 254000000150. Vẫn trống thì xem log, không được có dòng này: `sudo -u hcrc -H pm2 logs hcrc-etl --lines 500 --nostream | grep "phiếu nhập cũ"`.

---

## 15.9 — Chương trình tặng voucher theo mệnh giá

**CSDL trước, code sau.** Lên code trước thì trang "Chương trình tích điểm", báo cáo và job tích điểm báo lỗi thiếu cột `HinhThuc`.

1. Máy chủ **172.16.70.20**, CSDL **HCRC_DWH**: chạy cả file `dwh/schema.sql` (chạy lại nhiều lần không sao), hoặc chỉ phần "Bản 15.9" ở cuối file. Không cần cấp quyền thêm. Kiểm tra, phải ra **3**: `SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dwh.LoyaltyLedger') AND name IN ('HinhThuc', 'VoucherSau', 'MucVoucherJson')`.
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/tichDiemVoucher.js`.
3. Build lại trang ETL: `cd /opt/Hcrc-report/etl-admin && npm run build`. Không cần build rp-user.
4. `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`.

**Cách kiểm tra**: ETL, trang "Chương trình tích điểm": có ô "Hình thức tặng". Chọn "Tặng voucher theo mệnh giá", khai 1 mức, bấm "Tính thử" phải ra số voucher và tổng mệnh giá (chưa lưu gì). Mở báo cáo của chương trình % đang có: số không đổi.

---

## 15.8 — So và sửa cột Năm của "Báo cáo tổng hợp doanh thu siêu thị"

**Tháng 9/2026 đã sửa xong ngày 28/12/2026** bằng SQL trên HCRC_DWH, cột Năm đã đúng. Không chạy lại bước 4 cho tháng 9. Bảng sao lưu: `dwh.SaoLuu_DoanhThuNganhHang_202609`.

Không đổi CSDL, không build trang nào, không khởi động lại service nào. Không đụng số của 4 báo cáo "Doanh thu cuối ngày".

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/scripts/doiSoatDoanhThuNganhHang.js`.
2. Tìm tháng lệch, chỉ đọc: `cd /opt/Hcrc-report/etl && node scripts/doiSoatDoanhThuNganhHang.js`. Tháng lệch có dấu ⚠️.
3. Xem trước từng tháng lệch, chỉ đọc, ví dụ tháng 9: `node scripts/doiSoatDoanhThuNganhHang.js --thang 2026-09`. Lệnh đọc nặng trên DSMART16_EOM, chạy sau 22h, tránh 3h sáng vì job Lịch sử chạy lúc đó.
4. **Gửi kết quả bước 2 và 3 để xác nhận trước.** Đúng rồi mới sửa: `node scripts/doiSoatDoanhThuNganhHang.js --thang 2026-09 --confirm`. Báo cáo không bị trống. Riêng tháng đó, các báo cáo cùng nguồn cũng đổi về số đúng: "Báo cáo tổng hợp doanh thu siêu thị", MTD theo kế hoạch, Doanh thu theo ngành hàng, Ngành hàng BRG, DIO, Phủ hàng Core.

Lệnh báo "khác Doanh thu cuối ngày ... nên KHÔNG sửa gì" thì dừng, gửi lại kết quả. Bước 4 bị ngắt giữa chừng thì chạy lại đúng lệnh đó tới khi báo "khớp DSMART". Tháng vừa hết thì từ ngày 11 mới sửa được. Bước 2 chỉ so 2 nguồn với nhau: cả 2 cùng sai thì vẫn báo khớp, bước 3 mới so với số gốc DSMART.

**Cách kiểm tra**: chạy lại bước 2, mọi tháng phải khớp. Mở "Báo cáo tổng hợp doanh thu siêu thị": Tổng cộng năm trừ dòng TỔNG KHO phải bằng "Doanh thu cuối ngày" từ 01/01 tới cùng ngày, cùng chọn "Gồm cửa hàng đã đóng cửa".

---

## 15.7 — Báo cáo tự do nhanh hơn, hết lỗi OPENJSON

Không đổi CSDL, không build lại trang nào, không chạy script. Up cùng lúc với 15.6 thì chỉ khởi động lại 1 lần.

1. Up code như mọi khi. Kiểm tra: `grep -c loadFieldNames /opt/Hcrc-report/rp-server/lib/adhocReportEngine.js` phải ra **3**.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "Báo cáo tự do", chọn 1 loại dữ liệu, phải hiện danh sách trường, không báo lỗi `OPENJSON`. Chọn 1 trường nhóm, 1 số liệu, khoảng 7 ngày rồi bấm Chạy. Thử thêm 1 tài khoản chỉ được xem 1 siêu thị: chỉ ra số của siêu thị đó.

---

## 15.6 — Rà các báo cáo đọc dữ liệu lớn: nhanh hơn

Không đổi CSDL, không build lại trang nào, không chạy script. Chỉ up code và khởi động lại service báo cáo.

1. Up code như mọi khi. Kiểm tra: `grep -c fetchInBatches /opt/Hcrc-report/rp-server/lib/reportEngine.js` phải ra **4**.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "DIO theo ngành hàng", "Kế hoạch nhập hàng", "Top 50 mặt hàng tồn kho <=0", "Đơn đặt hàng" từ đầu tháng đến hôm nay, đều phải ra số nhanh hơn trước. Mở 1 trong 4 báo cáo Doanh thu cuối ngày, số không đổi.
Báo cáo nào vẫn quá 30 giây: gửi ảnh màn hình có tên báo cáo, khoảng ngày và số giây.

---

## 15.5 — Báo cáo chân dung khách hàng: hết treo khi xem cả tháng

Không đổi CSDL, không build lại trang nào, không chạy script. Chỉ up code và khởi động lại service báo cáo.

1. Up code như mọi khi. Kiểm tra: `grep -c factsInto /opt/Hcrc-report/rp-server/lib/customerProfileCore.js` phải ra số lớn hơn 0.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "Báo cáo chân dung khách hàng", chọn 1 ngày rồi bấm "Lọc", sau đó chọn từ 01/12 đến hôm nay và bấm "Lọc" lại, ở cả sheet "Chi tiết" và "Tổng hợp". Ô "Siêu thị" phải hiện danh sách, không đứng ở "Đang tải...".
Nếu vẫn quá 1 phút: gửi lại ảnh màn hình có số giây và khoảng ngày đã chọn.

---

## 15.4 — Chương trình tích điểm: chọn danh sách thẻ khách hàng, tự nhận % DSMART của từng thẻ

**CSDL trước, code sau.** Làm bản 15.3 trước nếu chưa làm.

1. Máy chủ **172.16.70.20**, CSDL **HCRC_DWH**: chạy file `15.4-buoc-1-HCRC_DWH.sql` gửi kèm (thêm cột `TheoDanhSach`, bảng `dwh.LoyaltyProgramCards` và quyền; có sẵn trong `dwh/schema.sql`, `dwh/grants.sql`; chạy lại nhiều lần được).
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/loyaltyCards.js` phải thấy file.
3. `cd /opt/Hcrc-report/etl-admin && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl` rồi `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: ETL, "Chương trình tích điểm", tạo chương trình thử, "Khách áp dụng" chọn "Chỉ các thẻ trong danh sách", bấm "Lưu chương trình": khung "Danh sách thẻ" hiện ra, thêm 1 mã thẻ thật, phải hiện trong bảng. Xong thì xoá chương trình thử.
Báo "Chưa kiểm tra được mã thẻ trên DSMART": nhờ DBA cấp quyền `SELECT` bảng `dbo.CSCARD` trên DSMART16 cho tài khoản của nguồn "DSMART16 - Live". Thiếu quyền thì thẻ gõ sai vẫn được nhận.
Muốn chương trình đang chạy tự nhận % DSMART: bấm "Sửa", xoá trống ô "% DSMART đang tự tích", lưu. Phải làm trong tháng chương trình bắt đầu.

---

## 15.3 — Báo cáo các chương trình tích điểm: thêm điểm khách tiêu, điểm trước và sau khi tích; đổi tên báo cáo

**CSDL trước, code sau.** Chạy code trước thì job tích điểm và báo cáo này báo lỗi "Invalid column name".

1. Máy chủ **172.16.70.20**, CSDL **HCRC_DWH**: chạy lệnh dưới (thêm 2 cột vào bảng `dwh.LoyaltyLedger`, có sẵn trong `dwh/schema.sql`, chạy lại nhiều lần được):
   ```sql
   USE HCRC_DWH;
   IF COL_LENGTH('dwh.LoyaltyLedger', 'SoDuTruoc') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD SoDuTruoc BIGINT NULL;
   IF COL_LENGTH('dwh.LoyaltyLedger', 'DiemTieu') IS NULL ALTER TABLE dwh.LoyaltyLedger ADD DiemTieu BIGINT NULL;
   ```
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/loyaltyBalance.js` phải thấy file.
3. `cd /opt/Hcrc-report/etl-admin && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl` rồi `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
5. Đổi tên báo cáo: `cd /opt/Hcrc-report/rp-server && node scripts/seedTichDiemReport.js`. Quyền xem đã gán giữ nguyên.

**Cách kiểm tra**: đợi khoảng 5 phút, mở "Báo cáo các chương trình tích điểm", bỏ trống ngày, bấm "Lọc". 3 cột mới phải có số, và Điểm sau = Điểm trước + Điểm khách được hưởng. Bill các ngày trước được điền dần trong vài lượt đầu.
**Kiểm tra công thức số dư** (1 lần, chỉ đọc): chạy `deploy/kiem-tra-so-du-diem-the.sql` trên 172.16.70.20, CSDL DSMART16, lúc siêu thị đang bán hàng, đợi khoảng 10 phút, gửi lại cột KetQua. Dòng "4. So the co bill moi" phải có số "doi dung bang tich - tieu" gần bằng số thẻ.
Cột trống hết: xem trang "Log" của ETL có dòng "Chưa đọc được số dư thẻ" không. Có thì nhờ DBA cấp quyền `SELECT` bảng `dbo.CRD_INFO` trên DSMART16 cho tài khoản của nguồn "DSMART16 - Live".

---

## 15.2 — Báo cáo tích điểm: chọn ngày quá khứ thì ra số ước tính

Không đổi CSDL, không build lại trang nào, không chạy script. Chỉ up code và khởi động lại service báo cáo.
(Trang ETL chỉ sửa chữ "-0" thành "0" ở phần Tính thử, để lần build sau cũng được.)

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/tichDiemUocTinh.js` phải thấy file.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: "Báo cáo tích điểm", chọn chương trình đang chạy, khoảng ngày 01/01/2026 đến 31/01/2026, bấm "Lọc". Phải ra bill, tiêu đề có chữ "Ước tính". Bỏ trống khoảng ngày thì ra bill thật của chương trình như cũ.
Báo "Kho dữ liệu không có bill quẹt thẻ của ... ngày": xem 2 job "Khách hàng giao dịch" ở trang "Đồng bộ" của ETL.

---

## 15.1 — Tính thử điểm theo dải ngày, dự phóng điểm

Không đổi CSDL. Chỉ up code, build etl-admin, khởi động lại ETL.

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/loyaltyPreview.js` phải thấy file.
2. `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. `sudo -u hcrc -H pm2 restart hcrc-etl`.

**Cách kiểm tra**: ETL → "Chương trình tích điểm", nhập 1 điều kiện, chọn dải ngày của tháng trước, bấm "Tính thử". Phải ra số bill và bảng "Dự phóng điểm chương trình phải trả". Báo "Không có số liệu ... ngày" thì kho dữ liệu
chưa có bill của các ngày đó: xem 2 job "Khách hàng giao dịch" ở trang "Đồng bộ".

---

## 15.0 — Báo cáo tích điểm theo chương trình (tính thử, chưa ghi DSMART)

**CÓ THÊM BẢNG: chạy SQL trước, up code sau.** Có build lại etl-admin và rp-user. Không chạy lại đồng bộ, không đụng báo cáo đang chạy.

(Bước 1, 2 có thể chạy file ngắn `15.0-buoc-1-HCRC_DWH.sql`, `15.0-buoc-2-HCRC_RP.sql` đã gửi trong chat, chỉ gồm phần mới.)

1. SQL Server 172.16.70.20, CSDL `HCRC_DWH`: mở và chạy cả file `dwh/schema.sql` (thêm 2 bảng `dwh.LoyaltyPrograms`, `dwh.LoyaltyLedger`), rồi chạy 2 lệnh:
   `GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.LoyaltyPrograms TO dwh_promo_importer;` và `GRANT SELECT, DELETE ON dwh.LoyaltyLedger TO dwh_promo_importer;`
2. SQL Server 172.16.70.33, CSDL `HCRC_RP`: mở và chạy cả file `rp-db/schema.sql` (thêm bảng `app.LoyaltyMailLog`, thêm loại báo cáo `tichDiem`).
3. Up code như mọi khi. Kiểm tra: `grep -c "loyalty" /opt/Hcrc-report/etl/jobs/runSync.js` phải ra `3`.
4. Build: `cd /opt/Hcrc-report/etl-admin && npm run build`, rồi `cd /opt/Hcrc-report/rp-user && npm run build`.
5. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-etl hcrc-rp-server`.
6. Tạo job (đang tắt, tự bật khi có chương trình): `cd /opt/Hcrc-report/etl && node scripts/seedLoyaltyPointsJob.js`.
7. Tạo báo cáo: `cd /opt/Hcrc-report/rp-server && node scripts/seedTichDiemReport.js`.
8. Phân quyền: report → Hệ thống → Phân quyền, gán "Báo cáo tích điểm". ETL → "Vai trò", gán trang "Chương trình tích điểm".

**Cách kiểm tra**: ETL → "Chương trình tích điểm", nhập 1 điều kiện, bấm "Tính thử 7 ngày gần nhất": phải ra số bill và số điểm. Báo lỗi quyền thì nhờ DBA cấp `SELECT` trên `dbo.CRDTRANS`, `dbo.TRANSHDR`
của DSMART16 cho tài khoản nguồn "DSMART16 - Live". Mở 1 trong 4 báo cáo Doanh thu cuối ngày: số không đổi.

---

## 14.99 — LFL là đúng các ngày đang chọn của năm trước

**Không đổi bảng, không chạy VIEW, không build lại trang nào, không chạy lại đồng bộ.** Lên cùng lúc với 14.98 thì chỉ làm các bước của 14.98, vì cùng 1 file code và cùng service.

1. Up code như mọi khi. Kiểm tra: `grep -c "lastYearOf" /opt/Hcrc-report/rp-server/lib/khachHangTuanRunner.js` phải ra `2`.
2. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "Báo cáo khách hàng theo tuần", chọn 01/01/2026 đến 17/02/2026. Dòng thời gian phải ghi "Cùng kỳ năm trước (LFL): 01/01/2025 – 17/02/2025", "Tỷ lệ W/LFL" không còn mấy trăm %.

---

## 14.98 — Báo cáo khách hàng theo tuần: có số "Giá trị hoá đơn" khi xem ngày cũ

**Không đổi bảng, không build lại trang nào, không chạy lại đồng bộ.** Gồm luôn 14.97 nếu chưa lên: khi đó làm đủ các bước của 14.97 trước, rồi làm bước 1 và bước 4 ở đây.

1. SQL Server 172.16.70.20, CSDL `DSMART16_EOM`, VIEW `dbo.V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU` (VIEW mới): mở và chạy cả file
   "deploy/VIEW DSMART16_EOM/Thiết lập VIEW Hoá đơn theo khoảng giá trị Lịch sử (DSMART16_EOM).sql". Kết quả cuối phải ra SoNgay = 31 và SoHoaDon lớn hơn 0.
2. Up code như mọi khi. Kiểm tra: `grep -c "hoaDonGap" /opt/Hcrc-report/rp-server/lib/khachHangTuanRunner.js` phải ra `4`.
3. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
4. Lấy bù, chạy 1 lần: `cd /opt/Hcrc-report/etl && node scripts/backfillHoaDonKhoangGiaHistory.js --confirm`. Mỗi tháng in 1 dòng, cuối cùng có chữ "Xong". Lỗi giữa chừng thì làm theo dòng
   báo lỗi để chạy tiếp.

**Cách kiểm tra**: mở "Báo cáo khách hàng theo tuần", chọn 01/01/2026 đến 17/02/2026. 2 nhóm "Giá trị hoá đơn" phải có số, dòng thời gian không ghi "thiếu ... ngày".

---

## 14.97 — Sửa các mục của đợt rà soát nghiệp vụ 25/12/2026

**Không đổi bảng. Có tạo lại 6 VIEW trên DSMART16_EOM, build lại cả 3 trang web, chạy 3 script nhỏ. Không chạy lại đồng bộ lịch sử. Nên lên trước 01/01/2027.** Gồm luôn 14.95, 14.96 nếu chưa lên.

**Kiểm tra trước khi lên (chỉ đọc)**

A. Máy 172.16.70.20, CSDL `DSMART16`, và máy chủ Fuji: voucher đang dùng phải có trạng thái 1. Có trạng thái khác 0 và 1 với số lượng lớn thì DỪNG, hỏi lại.
```sql
SELECT STATUS, COUNT(*) SoThe, SUM(CASE WHEN DUE_DATE < CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) QuaHan, MIN(DUE_DATE) HanSomNhat FROM dbo.PMCRDINF GROUP BY STATUS;
```
B. Máy 172.16.70.33, CSDL `HCRC_RP`: các tài khoản này sẽ KHÔNG còn xem được số cho tới khi gán siêu thị ở trang Người dùng.
```sql
SELECT u.Username, u.FullName, u.Department FROM app.Users u
WHERE u.IsActive=1 AND u.WorkLocation=N'Siêu Thị' AND u.StoreScopeManuallySet=0
 AND NOT EXISTS (SELECT 1 FROM app.UserStoreAccess a WHERE a.UserId=u.Id)
 AND NOT EXISTS (SELECT 1 FROM app.DepartmentStoreMapping d WHERE d.DepartmentRaw=u.Department)
 AND NOT EXISTS (SELECT 1 FROM HCRC_ETL.etl.DiemStkMapping m WHERE m.IsActive=1 AND LTRIM(RTRIM(m.TenSieuThi))=LTRIM(RTRIM(u.Department)))
 AND NOT EXISTS (SELECT 1 FROM app.UserRoles ur JOIN app.Roles r ON r.Id=ur.RoleId WHERE ur.UserId=u.Id AND r.IsSystemRole=1);
```
C. Cùng CSDL `HCRC_RP`: các lịch email, cảnh báo này sẽ TỰ DỪNG ở lần chạy đầu vì người tạo đã bị khoá. Quản trị mở lịch, kiểm tra rồi bấm Lưu là chạy lại.
```sql
SELECT 'Email' Loai, s.Name, u.Username NguoiTao FROM app.ReportEmailSchedules s JOIN app.Users u ON u.Id=s.CreatedBy WHERE s.IsActive=1 AND u.IsActive=0
UNION ALL SELECT 'Canh bao', a.Name, u.Username FROM app.AnomalyAlerts a JOIN app.Users u ON u.Id=a.CreatedBy WHERE a.IsActive=1 AND u.IsActive=0;
```

**Các bước**

1. SQL Server 172.16.70.20, CSDL `DSMART16_EOM`: mở và chạy cả file "deploy/VIEW DSMART16_EOM/Vá 6 VIEW Lịch sử không cộng trùng tháng (bản 14.97).sql". File tạo lại 6 VIEW
   `V_HCRC_DOANHTHU_NGANHHANG`, `V_HCRC_NHAPHANG_NGANHHANG`, `V_HCRC_DOANHTHU_SKU_NGANHHANG`, `V_HCRC_DOANHTHU_THE_CHINHANH`, `vw_KhachHangGiaoDich`, `vw_KhachHangNganhHang` và 5 thủ tục dựng lại
   hàng tháng. Không đụng 2 VIEW của "Doanh thu cuối ngày". Bảng kết quả cuối có dòng nào là tháng đó DSMART chưa dọn; trống là tốt.
   Rồi trên 172.16.70.33, CSDL `HCRC_ETL` chạy: `SELECT Name FROM etl.SyncJobs WHERE TargetDomain='nhaphang_nganhhang' AND MeasureColumnsJson NOT LIKE '%317%';` Có dòng nào hiện ra thì làm xong bước 4
   chạy thêm `cd /opt/Hcrc-report/etl && node scripts/seedNganhHangSync.js --with-history`. Trống thì thôi.
2. Up code như mọi khi. Kiểm tra: `grep -c "historyCap" /opt/Hcrc-report/etl/jobs/runSync.js` phải ra `3`, `ls /opt/Hcrc-report/rp-server/lib/storeScope.js /opt/Hcrc-report/api-server/lib/voucherExpiry.js`
   phải thấy đủ 2 file.
3. Build 3 trang web: `cd /opt/Hcrc-report/etl-admin && npm run build`, `cd /opt/Hcrc-report/rp-user && npm run build`, `cd /opt/Hcrc-report/api-admin && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl`, rồi `cd /opt/Hcrc-report/etl && node scripts/seedMaVachSync.js`. Chờ job "Mã vạch theo SKU" chạy xong 1 lượt (xem ở trang ETL).
5. `sudo -u hcrc -H pm2 restart hcrc-api-server`, rồi `cd /opt/Hcrc-report/api-server && node scripts/seedTonKhoReport.js`.
6. `sudo -u hcrc -H pm2 restart hcrc-rp-server`, rồi `cd /opt/Hcrc-report/rp-server && node scripts/seedThayDoiGiaBanKmReport.js`. Báo cáo "BC thay đổi GBKM" đang nằm ở menu khác "Báo cáo Mua hàng" thì thêm mã
   menu đó vào cuối lệnh.
7. Lấy bù chương trình khuyến mại bắt đầu trước tháng 12, chạy 1 lần: `cd /opt/Hcrc-report/etl && node scripts/backfillKhuyenMaiSkuDiemHistory.js --domain=chuong_trinh_khuyen_mai --tu-ngay=2025-01-01 --confirm`.
8. Đẩy bù điểm khách hàng sang CRM (người dùng đồng ý 25/12/2026). Đếm trước: `cd /opt/Hcrc-report/etl && node scripts/soatBuDiemKhachHang.js`. Xem 10 ví dụ thấy hợp lý thì đẩy:
   `node scripts/soatBuDiemKhachHang.js --confirm`, mỗi lần tối đa 1.000 khách, chạy lại tới khi không còn báo "Còn ... khách". Nhóm "Chưa từng đẩy, không có giao dịch" không được đẩy.
9. **Ngày 11 hàng tháng, sau khi DSMART chốt sổ**: chạy lại file SQL ở bước 1. Bảng kết quả cuối phải trống.

**Cách kiểm tra**
- 1 trong 4 báo cáo "Doanh thu cuối ngày" hôm qua: số phải y như trước khi lên bản này.
- "Đơn nhập hàng", 1 ngày của tháng 11: mỗi phiếu và mã hàng chỉ còn 1 dòng.
- Đăng nhập 1 tài khoản siêu thị, mở "Tồn kho chi tiết": chỉ thấy siêu thị của tài khoản đó.
- API tồn kho: không còn dòng của Kho.

---

## 14.96 — Cửa hàng đã đóng cửa có số bill theo mã kho

**Không đổi CSDL, không chạy VIEW, không chạy lại đồng bộ.** Gồm luôn 14.95 nếu chưa lên.

1. Up code như mọi khi. Kiểm tra: `grep -c "loadClosedStoreBills" /opt/Hcrc-report/rp-server/lib/closedStores.js` phải ra `5`.
2. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
3. Build lại etl-admin như mọi khi. Không gấp: chỉ đổi 1 câu nhắc ở trang "Cửa hàng đóng cửa".

**Cách kiểm tra**: mở "Báo cáo tổng hợp doanh thu siêu thị", chọn "Gồm cửa hàng đã đóng cửa". Khối Năm 2026, dòng Như Quỳnh và Nguyễn Đình Chiểu phải có Số Bill và DT bán lẻ BQ/Bill.

---

## 14.95 — Chân dung khách hàng: xem và xuất được cả tháng

**Không đổi CSDL, không chạy VIEW, không build lại trang nào, không chạy lại đồng bộ.**

1. Up code như mọi khi. Kiểm tra: `grep -c "BILL_EXPORT_CAP" /opt/Hcrc-report/rp-server/lib/customerProfileCore.js` phải ra `4`.
2. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
3. Không bắt buộc, chỉ cần khi hay xem từ 3 tháng trở lên: trên máy chủ báo cáo, mở file cấu hình Nginx đang chạy (trong `/etc/nginx/sites-available/`), tìm dòng
   `location ~ ^/api/reports/(bc-forecast-post|bc-top-200-sale)/run$ {` và sửa thành
   `location ~ ^/api/reports/(bc-forecast-post|bc-top-200-sale|bc-chan-dung-khach-hang)/run$ {`. Sau đó `sudo nginx -t`, không báo lỗi thì `sudo systemctl reload nginx`.

**Cách kiểm tra**: mở "Báo cáo chân dung khách hàng", chọn từ đầu tháng tới hôm nay, bấm Lọc. Sheet "Chi tiết" phải ra trong vài giây và ghi tổng số hóa đơn trên 200.000. Bấm "Xuất Excel gộp tất cả
sheet", chờ khoảng 1 tới 3 phút.

---

## 14.94 — Bỏ đơn đã huỷ ở số bán của nhóm báo cáo tồn kho và báo cáo Check lệch thuế

**Có tạo lại 2 VIEW trên DSMART16 (172.16.70.20). Không đổi CSDL, không build lại trang nào.** Làm sau khi đã lên 14.93.

1. SQL Server 172.16.70.20, CSDL `DSMART16`, VIEW `dbo.vw_BanHangTheoSKU`: mở và chạy cả file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Bán hàng theo SKU (DSMART16 trung tâm).sql".
2. SQL Server 172.16.70.20, CSDL `DSMART16`, VIEW `dbo.vw_CheckLechThueRVOrder`: mở và chạy cả file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Check lệch thuế RV_ORDER (DSMART16 trung tâm).sql".
   Kết quả cuối ghi "Da don ... dong khoi kho du lieu". File này xoá trong `HCRC_DWH` các dòng của riêng báo cáo Check lệch thuế, chỉ khi chứng từ đã huỷ hoặc đã sửa hết lệch.
3. Up code như mọi khi. Kiểm tra: `grep -c "check_lech_thue_rvorder" /opt/Hcrc-report/etl/lib/salesDayReconcile.js` phải ra `1`.
4. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-etl`.

**Cách kiểm tra**: trên SQL Server 172.16.70.20 chạy file "deploy/kiem-tra-don-huy.sql" (chỉ đọc). Không còn dòng nào ghi "CHUA BO DON HUY". Sau 1 đêm, các dòng "con giu ... da huy" về 0 hoặc gần 0.

---

## 14.93 — Đơn đã huỷ không còn sót trong báo cáo theo phiếu, theo mã hàng

**Không đổi CSDL, không chạy VIEW, không build lại trang nào, không chạy lại đồng bộ lịch sử.**

1. Up code như mọi khi. Kiểm tra: `grep -c "dropMissingFacts" /opt/Hcrc-report/etl/jobs/runSync.js` phải ra `2`.
2. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-etl`. Chưa lên 14.90 thì thêm `sudo -u hcrc -H pm2 restart hcrc-api-server` và
   `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

Đơn huỷ các ngày cũ trong tháng tự được dọn trong đêm đầu tiên (1 giờ tới khoảng 7 giờ sáng), không phải chạy lệnh nào.

**Còn chờ kiểm tra (không chặn việc triển khai)**: 2 VIEW `dbo.vw_BanHangTheoSKU` và `dbo.vw_CheckLechThueRVOrder`, CSDL `DSMART16`, SQL Server 172.16.70.20, đã bỏ đơn huỷ chưa. Chạy lệnh dưới, tìm điều
kiện `STATUS`. Thiếu thì phải tạo lại VIEW ở bản sau.

```sql
USE DSMART16;
SELECT OBJECT_DEFINITION(OBJECT_ID('dbo.vw_BanHangTheoSKU')) AS BanHangTheoSKU,
       OBJECT_DEFINITION(OBJECT_ID('dbo.vw_CheckLechThueRVOrder')) AS CheckLechThueRVOrder;
```

**Cách kiểm tra**: sáng hôm sau chạy lại lệnh kiểm tra đơn huỷ trên 172.16.70.20, các dòng "con giu bill da huy" phải về 0 hoặc gần 0. Xem nhanh trong ngày:
`sudo -u hcrc -H pm2 logs hcrc-etl --lines 3000 --nostream | grep "Đối soát" | tail -20` phải thấy tên các job khách hàng, voucher, nhập hàng, đặt hàng.

---

## 14.92 — Bán buôn: không bỏ sót phiếu trống loại đối tượng

**Chỉ tạo lại 1 VIEW trên DSMART16 (172.16.70.20). Không up code, không khởi động lại** nếu đã lên 14.91. Chưa lên 14.91 thì làm đủ các bước của 14.91, dùng file
VIEW mới này.

1. Tạo lại VIEW `dbo.vw_BanBuonChiTiet`, CSDL `DSMART16`, trên SQL Server 172.16.70.20: mở và chạy cả file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Bán buôn chi tiết theo khách hàng (DSMART16 trung tâm).sql".
2. Xem trước: `cd /opt/Hcrc-report/etl && node scripts/doiSoatBanBuonChiTiet.js`. Phải thấy dòng "thêm" hoặc "sửa" ở các ngày 04, 05, 09, 10, 14, 21 và 24/12;
   không thấy thì bước 1 chưa được. Đúng thì chạy lại, thêm `--confirm`.

**Cách kiểm tra**: báo cáo "Theo dõi doanh thu MTD theo kế hoạch", dòng "Tổng toàn chuỗi": CTTV + Horeca + Khách buôn bằng cột "Thực đạt (MTD) — B2B".

---

## 14.91 — Báo cáo MTD theo kế hoạch: CTTV + Horeca + Khách buôn khớp cột B2B

**Có tạo lại 1 VIEW trên DSMART16 (172.16.70.20). Không build lại trang nào.** Gồm luôn 14.88 đến 14.90.

1. Trên SQL Server 172.16.70.20, chạy file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Bán buôn chi tiết theo khách hàng (DSMART16 trung tâm).sql".
2. Up code như mọi khi. Kiểm tra: `grep -c "banbuon_chitiet" /opt/Hcrc-report/etl/lib/salesDayReconcile.js` phải ra `1`.
3. Khởi động lại: `sudo -u hcrc -H pm2 restart hcrc-etl`. Chưa lên 14.90 thì thêm `sudo -u hcrc -H pm2 restart hcrc-api-server` và
   `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
4. Xem trước: `cd /opt/Hcrc-report/etl && node scripts/doiSoatBanBuonChiTiet.js`. Dòng cuối ghi số tiền sẽ bỏ.
5. Đúng thì chạy: `cd /opt/Hcrc-report/etl && node scripts/doiSoatBanBuonChiTiet.js --confirm`.

**Cách kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch", dòng "Tổng toàn chuỗi": CTTV + Horeca + Khách buôn bằng cột "Thực đạt (MTD) — B2B".
Vừa có phiếu huỷ hoặc phiếu mới thì có thể lệch nhỏ tới khoảng 2 giờ. Còn lệch nhiều thì xem mục 1.4 của `bc-doanhthu-mtd-ke-hoach.md`.

---

## 14.90 — Số lượng bán theo mã hàng: đối soát từng ngày với DSMART

**Không đổi CSDL, không build lại trang nào, không chạy lại đồng bộ lịch sử.** Gồm luôn 14.88 và 14.89.

1. Up code như mọi khi. Kiểm tra: `grep -c "reconcileSalesDays" /opt/Hcrc-report/etl/jobs/runSync.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-etl`, rồi `sudo -u hcrc -H pm2 restart hcrc-api-server`, rồi `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
3. Chờ 15 đến 20 phút, chạy: `sudo -u hcrc -H pm2 logs hcrc-etl --lines 3000 --nostream | grep "Đối soát.*ngày" | tail -3`. Phải có dòng "Đối soát 8 ngày"
   hoặc "Đối soát 2 ngày" của job "Doanh thu theo Mã hàng-Ngành hàng - Live (DSMART16)".

**Cách kiểm tra**: gọi API "Số lượng bán" cho hôm nay, `capNhatLuc` cộng 7 giờ phải cách hiện tại không quá khoảng 20 phút. Gửi đối tác tài liệu bản 1.3.

---

## 14.89 — 2 báo cáo tổng hợp doanh thu: thêm sheet "Tổng hợp" ở đầu file xuất theo tháng

**Không đổi CSDL, không build lại trang nào, không chạy lại đồng bộ.** Gồm luôn 14.88.

1. Up code như mọi khi. Kiểm tra: `grep -c "buildSummarySheet" /opt/Hcrc-report/rp-server/lib/doanhThuTongHopHcrcMonthlyExport.js` phải ra `3`.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở báo cáo tổng hợp doanh thu siêu thị (HCRC hoặc LĐTĐ), chọn ngày, bấm "Xuất Excel theo tháng (1 sheet/ngày)". Sheet đầu tiên là
"Tổng hợp", cột "Tổng cộng" bằng cột "Tổng cộng" khối Tháng ở sheet ngày cuối.

---

## 14.88 — Báo cáo MTD theo kế hoạch: tách bán lẻ, bán buôn cho tháng trước và cùng kỳ

**Không đổi CSDL, không build lại trang nào, không chạy lại đồng bộ.** Gồm luôn 14.83 đến 14.87: chưa lên 14.85 thì làm đủ các bước của 14.85 ở dưới.

1. Up code như mọi khi. Kiểm tra: `grep -c "fetchBanLeBanBuonMap" /opt/Hcrc-report/rp-server/lib/doanhThuMtdKeHoachRunner.js` phải ra `3`.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch": 4 cột mới có số, bán lẻ + bán buôn gần bằng cột "Thực hiện" của kỳ đó. Cột để
trống kèm cảnh báo nghĩa là dữ liệu quá khứ chưa có số tách bán lẻ, bán buôn.

---

## 14.87 — Mọi báo cáo: siêu thị không có doanh thu thì không tính bill

**Không đổi CSDL, không build lại trang nào, không chạy lại đồng bộ.** Gồm luôn 14.83 đến 14.86: chưa lên 14.85 thì làm đủ các bước của 14.85 ở dưới.

1. Up code như mọi khi. Kiểm tra: `grep -c "hasRevenueOn" /opt/Hcrc-report/rp-server/lib/compositeReportRunner.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: ngoài bước kiểm tra của 14.86, mở báo cáo doanh thu cuối ngày của hôm nay: cột Giao dịch của các siêu thị vẫn có số như trước.

---

## 14.86 — Báo cáo MTD theo kế hoạch: số bill cùng kỳ khớp phạm vi doanh thu

**Không đổi CSDL, không build lại trang nào.** Gồm luôn 14.83, 14.84, 14.85: chưa lên 14.85 thì làm đủ các bước của 14.85 ở dưới.

1. Up code như mọi khi. Kiểm tra: `grep -c "revenueDaysOf" /opt/Hcrc-report/rp-server/lib/doanhThuMtdKeHoachRunner.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: báo cáo "Theo dõi doanh thu MTD theo kế hoạch", lọc 01/12/2026-23/12/2026: cột "(Y-1) Thực hiện - bill" của Tổng toàn chuỗi phải ra
240.435, và ô này của điểm 278 để trống như ô doanh thu cùng kỳ.

---

## 14.85 — Tồn kho luôn đủ dòng khi sang ngày mới

**Không đổi CSDL, không build lại trang nào.** Đối tác không phải sửa gì. Gồm luôn 14.83 và 14.84.

1. Up code như mọi khi. Kiểm tra, cả 2 file phải có:
   `ls -l /opt/Hcrc-report/etl/lib/snapshotDay.js /opt/Hcrc-report/api-server/lib/snapshotDay.js`
2. `sudo -u hcrc -H pm2 restart hcrc-etl`, rồi `sudo -u hcrc -H pm2 restart hcrc-api-server` (tránh lúc đối tác đang áp giá bán buôn hàng loạt),
   rồi `sudo -u hcrc -H pm2 restart hcrc-rp-server`.
3. Chờ job "Tồn kho Chi tiết theo SKU - Live (DSMART16)" chạy xong 1 lượt (15-30 phút), chạy trên `HCRC_DWH` (chỉ đọc):
   `SELECT EventDate, SyncedAt FROM dwh.ReportFacts WHERE Domain = 'ngay_dong_bo_du';` phải ra 1 dòng, `EventDate` là hôm nay. Chưa có dòng này
   thì API vẫn chạy như trước, chỉ là chưa có tác dụng lúc sang ngày.

**Cách kiểm tra**: trang "Lịch sử" ở api-admin, tìm `ton-kho`: thời gian mỗi lần gọi phải thấp hơn trước rõ rệt (trước trung bình hơn 3.000 ms).
Sáng hôm sau chạy lại câu lệnh ở bước 3, `EventDate` phải là ngày mới.

**Nếu phải quay ETL về bản cũ, hoặc tắt "đọc 1 lượt" (`ForceSinglePassExtract`) của job này**: mốc sẽ đứng yên, API vẫn đủ dòng nhưng chậm hơn và lẫn cả mã đã bỏ.
Khi đó xoá dòng mốc trên `HCRC_DWH`: `DELETE FROM dwh.ReportFacts WHERE Domain = 'ngay_dong_bo_du';`

---

## 14.84 — API tồn kho lấy từng trang nhanh hơn

**Không đổi CSDL, không build lại trang nào, không khởi động lại ETL.** Đối tác không phải sửa gì. Gồm luôn 14.83.

1. Up code như mọi khi. Kiểm tra: `grep -c "DISABLE_OPTIMIZER_ROWGOAL" /opt/Hcrc-report/api-server/lib/reportEngine.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-api-server`. Tránh lúc đối tác đang áp giá bán buôn hàng loạt.

**Cách kiểm tra**: trang "Lịch sử" ở api-admin, tìm `ton-kho`: thời gian mỗi lần gọi phải thấp hơn trước rõ rệt (trước trung bình hơn 3.000 ms).
Màn hình tồn kho trên app HCRC Workspace vẫn ra số như cũ.

---

## 14.83 — API giá bán buôn: 1 siêu thị mất mạng không còn làm chậm mọi lần gọi

**Không đổi CSDL, không build lại trang nào, không khởi động lại ETL.** Đối tác không phải sửa gì. Gồm luôn 14.82.

1. Up code như mọi khi. Kiểm tra: `grep -c "UNREACHABLE_MS" /opt/Hcrc-report/api-server/lib/wholesalePriceEngine.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-api-server`. Tránh lúc đối tác đang áp giá hàng loạt: lần gọi dở dang sẽ báo lỗi, áp lại là được.

**Cách kiểm tra**: nhờ đối tác áp thử 1 mã rồi xoá. Trang "Lịch sử" ở api-admin phải có dòng `/wholesale-price/apply` mã 200, thường dưới
2 giây. Lỗi 502 thì xem trang "Log", dòng "[giá bán buôn]" ghi rõ siêu thị nào.

---

## 14.82 — API giá bán trả lời nhanh, giảm "Chưa có giá" do chờ lâu

**Không đổi CSDL, không build lại trang nào, không khởi động lại ETL.** Đối tác không phải sửa gì.

0. Kiểm tra trên `HCRC_DWH` (chỉ đọc), phải ra 1:
   `SELECT COUNT(*) FROM sys.indexes WHERE name = 'IX_ReportFacts_MaHangHienThi' AND is_disabled = 0;`
   Ra 0 thì dừng lại, báo trước khi làm tiếp: không có index này thì API vẫn chậm.
1. Up code như mọi khi. Kiểm tra: `grep -c "STALE_LIMIT_MS" /opt/Hcrc-report/api-server/lib/barcodeLookup.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-api-server`.

**Cách kiểm tra**: quét lại mã `2002306816` trên app, phải ra giá. Trang "Lịch sử" ở api-admin: thời gian của phần lớn lần gọi `gia-ban` phải
giảm từ hơn 2.000 ms xuống dưới 200 ms. Mã nào vẫn không có giá thì xem
`sudo -u hcrc -H pm2 logs hcrc-api-server --lines 2000 --nostream | grep "gia-ban\] 404"`.

---

## 14.81 — Hỏi "Loại trừ dòng trùng?" ở mọi trang nhập file

**Không đổi bảng CSDL.** Gồm luôn 14.80; chưa lên 14.80 thì PHẢI làm bước 1 của 14.80 (chạy lệnh trên `HCRC_DWH`) TRƯỚC khi up code.

1. Up code như mọi khi. Kiểm tra: `grep -c duplicateChecker /opt/Hcrc-report/etl/lib/importPlan.js` phải ra từ 2 trở lên.
2. Build lại trang ETL: `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. Build lại trang báo cáo: `cd /opt/Hcrc-report/rp-user && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl`.
5. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: ở trang chỉ tiêu tháng, nhập 1 file có 1 siêu thị 2 số khác nhau trong cùng tháng: trang phải hỏi "Loại trừ dòng trùng?",
bấm "Huỷ để sửa file" thì không đổi gì.

---

## 14.80 — Weekly Post nhập đủ dòng trùng, Push Sale hỏi loại trừ hay nhập hết

**Có đổi CSDL `HCRC_DWH`: bỏ 2 ràng buộc, PHẢI chạy TRƯỚC khi up code.** Không xoá, không sửa dữ liệu nào. Gồm luôn 14.79. Up từ bản trước
14.78 thì các bước của 14.77 và 14.78 vẫn phải làm, xem các mục bên dưới.

1. Trên BRSERVERDTT, CSDL `HCRC_DWH`, chạy:
   ```sql
   USE HCRC_DWH;
   IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_PromoCampaignSkus_Campaign_MaHang')
       ALTER TABLE dwh.PromoCampaignSkus DROP CONSTRAINT UX_PromoCampaignSkus_Campaign_MaHang;
   IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UX_PushSaleCampaignSkus_Campaign_MaHang_MaDiem')
       ALTER TABLE dwh.PushSaleCampaignSkus DROP CONSTRAINT UX_PushSaleCampaignSkus_Campaign_MaHang_MaDiem;
   SELECT COUNT(*) AS ConLai FROM sys.key_constraints
   WHERE name IN ('UX_PromoCampaignSkus_Campaign_MaHang', 'UX_PushSaleCampaignSkus_Campaign_MaHang_MaDiem');
   ```
   `ConLai` phải bằng 0.
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/promoSkuRows.js /opt/Hcrc-report/etl/lib/campaignLock.js` phải thấy cả 2 file.
3. Build lại trang ETL: `cd /opt/Hcrc-report/etl-admin && npm run build`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl`.
5. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Quên bước 1** thì nhập file có mã trùng sẽ báo lỗi "Violation of UNIQUE KEY constraint", không mất dữ liệu; chạy bước 1 rồi nhập lại.

**Cách kiểm tra**: nhập lại file Push Sale vừa bị chặn, trang phải hiện câu hỏi "Loại trừ dòng trùng?". Nhập thử 1 file Weekly Post có 1 mã
2 giá: nhập được, có cảnh báo, mở báo cáo thấy đủ 2 dòng.

---

## 14.79 — Forecast Post: chỉ bỏ dòng giống hệt 100%, còn lại nhập đủ

**Không đổi bảng CSDL, không cần chạy script nào.** Không phụ thuộc 14.77 và 14.78. Nếu up code từ bản trước 14.78 thì các bước của
14.77 và 14.78 vẫn phải làm, xem 2 mục bên dưới.

1. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/forecastPostRows.js` phải thấy file.
2. Build lại trang ETL: `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. `sudo -u hcrc -H pm2 restart hcrc-etl`.
4. `sudo -u hcrc -H pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: nhập lại file Forecast Post vừa bị chặn. File phải nhập được, mã `1002322410` hiện ở phần cảnh báo. Mở báo cáo
Forecast Post, tìm mã `2002306816`: có đủ dòng "L" và dòng "Thùng/24".

---

## 14.78 — API giá bán: thêm đơn vị tính

**Không đổi bảng nào, không build lại trang nào. Sửa 1 VIEW trên DSMART16, PHẢI chạy TRƯỚC bước 3.** Chưa lên 14.77 thì làm bước 0 và 1
của 14.77 (kiểm tra vùng giá, tạo VIEW khuyến mại) trước, rồi làm các bước dưới đây, xong thì xem thêm dòng log "Khuyến mại:" ở bước 3
của 14.77. Nên làm ngoài giờ bán hàng cao điểm, vì bước 4 có một lượt chạy dài.

1. Trên BRSERVERDTT, chạy file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Giá bán theo SKU (DSMART16).sql`. Bảng kết quả có thêm
   cột `DonViTinh`, chữ bị lỗi phông (`Hép`, `Gãi`) là đúng.
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/api-server/lib/unitName.js` phải thấy file.
3. `cd /opt/Hcrc-report/etl && node scripts/themDonViTinhGiaBan.js`, phải hiện "Đã thêm cột DonViTinh". KHÔNG chạy `seedGiaBanSync.js`.
4. `sudo -u hcrc -H pm2 restart hcrc-etl`. PHẢI làm sau bước 3: khởi động lại trước rồi mới chạy script thì đơn vị tính vẫn trống mà
   không có lỗi nào báo. Chờ job "Giá bán theo SKU - Live" tự chạy, đừng bấm "Chạy thử". Lượt đầu điền đơn vị cho gần
   900.000 dòng giá: thử với 896.000 dòng mất 6 phút, máy thật có thể lâu hơn. Trong lúc đó API vẫn trả giá, nhưng giá vừa đổi trên
   DSMART sẽ lên chậm hơn, và `donViTinh` còn trống ở mã chưa tới lượt. Xong khi lệnh sau có dòng "Đối soát toàn bộ giá: sửa ...":
   `sudo -u hcrc -H pm2 logs hcrc-etl --lines 5000 --nostream | grep "Đối soát toàn bộ giá"`
   Dòng đúng ghi gần 900.000 "dòng tên hàng/mã vạch". Dòng ghi 0 hoặc vài dòng là của lượt trước, chưa xong. Đợi lâu không thấy thì xem
   trang "Log" ở etl-admin có báo lỗi job này không.
5. `sudo -u hcrc -H pm2 restart hcrc-api-server`, rồi `cd /opt/Hcrc-report/api-server && node scripts/seedGiaBanReport.js`, phải hiện
   "Đã cập nhật báo cáo".
6. `sudo -u hcrc -H pm2 restart hcrc-rp-server` (để "Hỏi đáp AI" biết tài liệu giá bán).

**Cách kiểm tra**: gọi API giá mã `1001333876`, mã điểm `010`: `donViTinh` là `Hộp`. Mã `1001254473`: `Kg`. So thêm vài mã với tem giá.

---

## 14.77 — API giá bán: đủ khuyến mại ở mọi siêu thị, đúng giá quầy thu ngân

**Gồm luôn 14.75 và 14.76, chỉ cần làm các bước dưới đây. Có 1 VIEW mới trên DSMART16, PHẢI tạo TRƯỚC khi khởi động lại ETL. Không đổi
bảng nào, không build lại trang nào.**

0. Kho bán hàng nào chưa có vùng giá thì API báo lỗi cho siêu thị đó. Đã kiểm tra số liệu thật 23/12/2026: 18 kho chưa có vùng giá
   đều không phải kho bán hàng đang dùng. Nếu sau đó có mở siêu thị mới thì kiểm tra lại trên `DSMART16`:
   `SELECT RTRIM(STK_ID) AS MaKho, STK_NAME_U FROM dbo.STOCK WHERE STK_ID LIKE '1%' AND RTRIM(ISNULL(ZONE_CODE, '')) = '';`
1. Trên BRSERVERDTT, chạy file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại theo giá (DSMART16).sql`. Bảng kết quả cuối
   phải có đủ vùng 001, 002, 200, 201, mỗi vùng khoảng 3.000 dòng "Cả vùng".
   Chạy thêm `SELECT COUNT(*) FROM dbo.RDISCINF WHERE OBJ_CODE = '05' AND STATUS = 1 AND SOLD_QTY > 0 AND SOLD_QTY <= 1;`, phải ra 0.
   Khác 0 thì báo lại để so vài mã với giá quầy thu ngân.
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/etl/lib/khuyenMaiGiaSync.js /opt/Hcrc-report/api-server/lib/promoPriceLookup.js`
   phải thấy cả 2 file.
3. `sudo -u hcrc -H pm2 restart hcrc-etl`, chờ job "Giá bán theo SKU - Live" chạy xong 1 lượt (tối đa 15 phút, đừng bấm "Chạy thử").
   Xem log: `sudo -u hcrc -H pm2 logs hcrc-etl --lines 5000 --nostream | grep "Khuyến mại:"` phải có từ khoảng 16.000 chương trình trở lên.
4. `sudo -u hcrc -H pm2 restart hcrc-api-server`.
5. `cd /opt/Hcrc-report/api-server && node scripts/seedGiaBanReport.js`, phải hiện "Đã cập nhật báo cáo".
6. `sudo -u hcrc -H pm2 restart hcrc-rp-server` (để "Hỏi đáp AI" biết bộ dữ liệu mới).

**Cách kiểm tra**: gọi API giá mã `1001333876`, mã điểm `010`: `giaKhuyenMai` và `giaApDung` phải là `175900`.

---

## 14.76 — API giá bán: lấy đúng vùng giá của kho bán hàng, thêm trường `giaApDung`

**Không đổi CSDL, không build lại trang nào.** Nên lên cùng 14.75 (bước của 14.75 ở ngay dưới).

0. Kiểm tra trước trên `DSMART16` (chỉ đọc): kho bán hàng nào chưa có vùng giá. Siêu thị đang mở mà có tên ở đây thì sau khi lên
   bản, API giá của siêu thị đó báo lỗi, phải khai vùng giá trên DSMART trước:
   `SELECT RTRIM(STK_ID) AS MaKho, STK_NAME_U FROM dbo.STOCK WHERE STK_ID LIKE '1%' AND RTRIM(ISNULL(ZONE_CODE, '')) = '';`
1. Up code như mọi khi. Kiểm tra: `grep -c "pickSellingZone" /opt/Hcrc-report/api-server/lib/zoneLookup.js` phải ra `2`.
2. `sudo -u hcrc -H pm2 restart hcrc-api-server`. Làm trước bước 3, để `giaApDung` không bị tính theo cách cũ.
3. Thêm trường `giaApDung`: `cd /opt/Hcrc-report/api-server && node scripts/seedGiaBanReport.js`, phải hiện "Đã cập nhật báo cáo".

**Cách kiểm tra**: gọi API giá mã `1001333876`, mã điểm `010` (siêu thị trong ảnh báo lỗi). `giaApDung` phải bằng giá trên tem ở
siêu thị. Trên app của đối tác phải tải lại bảng giá trước khi quét lại.

---

## 14.75 — API giá bán: đổi tên hàng, mã vạch, mã hàng thì cập nhật trong khoảng 1 giờ

**Không đổi CSDL, không cần build lại trang nào so với 14.74. Chưa lên 14.71 đến 14.74 thì làm các bước của các bản đó bên dưới,
up code bản này là gồm tất cả.**

1. Up code như mọi khi. Kiểm tra: `grep -c "updateDimensionsOnly" /opt/Hcrc-report/etl/lib/giaBanReconcile.js` phải ra `2`.
2. `pm2 restart hcrc-etl`.

**Cách kiểm tra**: lượt đầu của job "Giá bán theo SKU - Live" sau khi khởi động sẽ lâu hơn bình thường vì phải đọc tên hàng của
toàn bộ giá. Xong thì trang "Log" trên ETL có dòng "Đối soát toàn bộ giá: sửa ... dòng giá, ... dòng tên hàng/mã vạch". Đổi tên 1 mã
trên DSMART, khoảng 1 giờ sau gọi API giá của mã đó phải ra tên mới.

---

## 14.74 — Doanh thu MTD theo kế hoạch, doanh thu theo ngành hàng: số kỳ so sánh cộng đủ

**Không đổi CSDL, không cần build lại trang nào so với 14.72. Chưa lên 14.71, 14.72 thì làm các bước của 2 bản đó bên dưới, up
code bản này là gồm tất cả.**

Đã lên 14.72 hoặc 14.73 rồi thì chỉ cần:
1. Up code như mọi khi. Kiểm tra: `grep -c "bản 14.74" /opt/Hcrc-report/rp-server/lib/doanhThuMtdKeHoachRunner.js` phải ra `1`.
2. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "Theo dõi doanh thu MTD theo kế hoạch", cộng tay cột năm trước của mọi siêu thị phải bằng "Tổng toàn chuỗi".
Thấy siêu thị đã đóng cửa hẳn hiện ra với cột kỳ này trống thì khai mã kho của siêu thị đó ở ETL → "Cửa hàng đóng cửa".

---

## 14.73 — Doanh thu ngành hàng MTD: tổng tháng trước, năm trước cộng đủ mọi ngành hàng

**Không đổi CSDL, không cần build lại trang nào so với 14.72. Chưa lên 14.71, 14.72 thì làm các bước của 2 bản đó bên dưới, up
code bản này là gồm cả ba.**

Đã lên 14.72 rồi thì chỉ cần:
1. Up code như mọi khi. Kiểm tra: `grep -c "bản 14.73" /opt/Hcrc-report/rp-server/lib/doanhThuNganhHangMtdKeHoachRunner.js` phải ra `1`.
2. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "Doanh thu ngành hàng theo MTD". Ngành hàng kỳ này không bán nhưng năm trước có bán hiện thành dòng, cột kỳ này
để trống. Cộng tay cột năm trước của mọi dòng ngành hàng (không cộng dòng "Trong đó") phải bằng "Tổng toàn ngành hàng".

---

## 14.72 — "Cửa hàng đóng cửa": 1 ô nhận nhiều mã kho, cách nhau bằng dấu phẩy

**Không đổi CSDL so với 14.71. Chưa lên 14.71 thì làm đủ các bước của 14.71 bên dưới, up code bản này là gồm cả hai.**

Đã lên 14.71 rồi thì chỉ cần:
1. Up code như mọi khi. Kiểm tra: `grep -c parseKhoCodes /opt/Hcrc-report/etl/lib/closedStoresImport.js` phải ra `2`.
2. `cd /opt/Hcrc-report/etl-admin && npm run build`.
3. `pm2 restart hcrc-etl hcrc-rp-server`.

**Cách kiểm tra**: ETL → "Cửa hàng đóng cửa", nhập tay 2 mã kho cách nhau bằng dấu phẩy, bấm "Lưu": bảng hiện 2 dòng cùng tên, cùng ngày.

---

## 14.71 — Nhóm "Cửa hàng đóng cửa" cho mọi báo cáo doanh thu, cột % có 2 số thập phân

**Có đổi CSDL `HCRC_ETL` (thêm 1 bảng). Không đụng dữ liệu đã đồng bộ. Không cần chạy lại script seed báo cáo.**

Các bước triển khai:
1. Trên `HCRC_ETL`: chạy `etl-db/schema.sql`, rồi `etl-db/grants.sql`. Lấy 2 file này từ code bản 14.71, file cũ trên server
   chưa có bảng mới.
2. Up code như mọi khi. Kiểm tra: `ls /opt/Hcrc-report/rp-server/lib/closedStores.js` phải thấy file.
3. Build lại `etl-admin` và `rp-user`.
4. `pm2 restart hcrc-etl hcrc-rp-server`.
5. ETL → "Phân quyền" → "Vai trò": cấp quyền **Sửa** trang "Cửa hàng đóng cửa" cho người khai (chỉ quyền xem thì không thấy trang).
6. ETL → "Cửa hàng đóng cửa": khai từng cửa hàng theo mã kho và ngày bán cuối cùng. Chưa khai thì báo cáo chưa đổi gì.

**Cách kiểm tra**: mở "Báo cáo tổng hợp doanh thu siêu thị", dưới tên báo cáo có "Không gồm N cửa hàng đã đóng cửa". Chọn "Gồm cửa
hàng đã đóng cửa" rồi bấm "Lọc": có nhóm "CỬA HÀNG ĐÃ ĐÓNG CỬA" và tổng năm tăng đúng bằng doanh thu nhóm đó. Nếu không thấy gì dù
đã khai: xem Log của trang báo cáo có dòng "Không đọc được etl.ClosedStores" không, có thì chạy lại bước 1.

---

## 14.70 — Giá bán cho đối tác: đủ mã, đúng giá khuyến mại

**Không đổi CSDL, không cần build lại trang nào. Chỉ có 2 câu SQL kiểm tra ở bước 0, không sửa dữ liệu.**

Các bước triển khai:
0. Kiểm tra trước, khác kết quả mong đợi thì gửi lại TRƯỚC khi lên bản:
   - Trên `DSMART16`, phải không ra dòng nào (có dòng nghĩa là các kho đó sẽ bắt đầu có vùng giá):
     `SELECT RTRIM(STK_ID) AS MaKho, STK_NAME_U, ZONE_CODE FROM dbo.STOCK WHERE MODI_DATE IS NULL AND OPEN_DATE IS NULL;`
   - Trên `HCRC_DWH`, phải ra đúng 1 dòng (2 dòng nghĩa là có 2 nguồn cùng ghi giá):
     `SELECT SourceSystem, COUNT(*) FROM dwh.ReportFacts WHERE Domain = 'giaban_zone_sku' GROUP BY SourceSystem;`
1. Up code như mọi khi. Kiểm tra đã có code mới: `ls /opt/Hcrc-report/etl/lib/giaBanReconcile.js` phải thấy file.
2. `pm2 restart hcrc-etl`.
3. Chờ job "Giá bán theo SKU" tự chạy (trong 15 phút), không bấm "Chạy thử". Lượt đầu ghi khoảng 300.000 dòng nên mất nhiều
   phút, bấm tay thì trang web báo lỗi sau 1 đến 2 phút dù job vẫn đang chạy. Đừng khởi động lại ETL lúc này; lỡ khởi động lại
   thì lượt sau tự làm tiếp, không hỏng dữ liệu.

**Cách kiểm tra**: ETL → "Log": job giá "Thành công", số dòng lượt đầu khoảng 300.000 trở lên. Chạy lại câu so giá DSMART với DWH
(đã gửi trong chat 22/12/2026): `ThieuTrenDWH` và `SaiGia` phải bằng 0 hoặc chỉ còn vài dòng vừa đổi.

---

## 14.69 — ASM: bỏ cột "% trên mã quy hoạch" ở Recap 2

**Không đổi CSDL, không cần build lại trang nào, không cần chạy lại script seed.**

Các bước triển khai:
1. Up code như mọi khi (thư mục `/opt/Hcrc-report` trên server không phải thư mục git nên không dùng `git pull`). Kiểm tra
   đã có code mới: `grep -c pctTrenMaQuyHoach /opt/Hcrc-report/rp-server/lib/asmRunner.js` phải ra `0`.
2. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: "Báo cáo ASM" → "Recap 2", sau cột "Số mã QH tạo 80% Doanh số" là "QH đang hết hàng".

---

## 14.68 — Sửa giá bán đứng từ 18/11, thêm bộ lọc cho API tồn kho và số lượng bán

**Không đổi CSDL, không cần build lại trang nào, không cần chạy lại script seed.**

Các bước triển khai (đúng thứ tự):
0. ETL → "Log" của job "Giá bán theo SKU - Live (DSMART16)": lỗi phải bắt đầu bằng "Chặn đồng bộ". Nếu là lỗi khác thì
   vẫn lên bản được, nhưng phần giá chưa được sửa, cần tìm nguyên nhân tiếp.
1. `cd /opt/Hcrc-report && git pull`, rồi `pm2 stop hcrc-etl`.
2. Chạy trên `HCRC_ETL` (chỉ đụng 2 job giá bán và vùng giá, không xoá dữ liệu). Bắt buộc, kể cả khi đã bật "Giữ lịch sử" để
   chạy tạm: job nhớ vị trí đọc dở từ lúc bị kẹt, không đặt lại thì lượt lấy bù có thể sót một số mã mà vẫn báo thành công.
   ```sql
   UPDATE etl.SyncJobs SET KeepHistory = 0 WHERE TargetDomain IN ('giaban_zone_sku', 'vung_gia_stk');
   UPDATE s SET LastOffset = NULL, LastOffsetWindowStart = NULL,
          LastSyncedAt = CASE WHEN s.LastSyncedAt > '2026-11-10' THEN '2026-11-10' ELSE s.LastSyncedAt END
   FROM etl.SyncState s JOIN etl.SyncJobs j ON j.Id = s.SyncJobId
   WHERE j.TargetDomain IN ('giaban_zone_sku', 'vung_gia_stk');
   ```
3. `pm2 start hcrc-etl`, rồi `pm2 restart hcrc-api-server`. Job giá tự chạy trong 15 phút, hoặc bấm "Chạy thử". Lượt đầu
   lấy bù giá đổi từ 10/11 nên lâu hơn bình thường.
4. Gửi đối tác tài liệu `api-san-luong-ban-sku-cho-doi-tac.md` 1.2 và `api-ton-kho-cho-doi-tac.md` 1.4 (BỎ mục nội bộ).

**Cách kiểm tra**: ETL → "Log", job giá bán phải "Thành công". Chạy trên `HCRC_DWH`, phải ra giờ hôm nay:
`SELECT DATEADD(HOUR, 7, MAX(SyncedAt)) FROM dwh.ReportFacts WHERE Domain = 'giaban_zone_sku';`
Gọi `.../ton-kho/run?maDiem=001&pageSize=5`: mọi dòng phải là siêu thị 001.

---

## 14.67 — Loại hết Kho khỏi báo cáo, chặn file có 2 giá cho cùng siêu thị

**Không đổi CSDL, không cần build lại trang nào.** Không đồng bộ lại dữ liệu.

**Báo trước cho người xem**: các báo cáo doanh thu ngành hàng MTD, doanh thu ngành hàng theo mã hàng, bán buôn chi tiết,
chân dung khách hàng, DIO, 4 báo cáo tồn kho, Core stock = 0, Phủ hàng Core, Weekly Post (theo siêu thị), "Báo cáo tự do" và
"Hỏi đáp AI" không còn tính Kho nên số có thể giảm.

**Báo trước cho người nhập file**: ở mọi trang nhập file, 2 dòng trùng mà nội dung khác nhau thì cả file không được nhập,
phải sửa rồi nhập lại. Trước đây hệ thống tự bỏ 1 dòng.

Các bước triển khai (đúng thứ tự):
1. ETL → "Ánh xạ Điểm - STK_ID": kiểm tra mọi Kho đã có Loại chuỗi = `KHO`. Kho chưa khai thì vẫn bị tính.
2. `git pull`.
3. `pm2 restart hcrc-etl hcrc-rp-server`.

**Cách kiểm tra**: mở "Doanh thu theo ngành hàng - theo mã hàng", ô chọn Siêu thị và cột "Mã kho" không còn Kho.
ETL → Forecast Post: nhập file có 2 dòng cùng mã, cùng `All`, 2 giá khác nhau thì báo lỗi và không có gì được nhập.

---

## 14.66 — Bỏ "Hướng dẫn", thêm "Hướng dẫn nghiệp vụ" cho ETL và API

**Có 1 lệnh SQL nhỏ trên HCRC_RP** (chỉ xoá 1 dòng menu, không đổi bảng, chạy trước hay sau code đều được).
**Phải chạy `npm install`** cho `etl-admin` và `api-admin` (có thêm thư viện), thiếu bước này build sẽ lỗi.

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Trang báo cáo → "Phân quyền": vai trò nào chỉ có "Hướng dẫn" mà chưa có "Hướng dẫn nghiệp vụ" thì tick thêm
   "Hướng dẫn nghiệp vụ" (ETL và API không cần làm bước này). Sau đó trên CSDL `HCRC_RP`:
   `DELETE FROM app.MenuItems WHERE Code = 'huong-dan';` (đã có trong `rp-db/schema.sql`).
3. `cd etl-admin && npm install && npm run build`.
4. `cd api-admin && npm install && npm run build`.
5. `cd rp-user && npm run build`.
6. `pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server`.

**Cách kiểm tra**: menu trang báo cáo không còn "Hướng dẫn". ETL và API có "Hướng dẫn nghiệp vụ" cuối menu, bấm
từng mục bên trái ra nội dung, bấm nút tài liệu mở được chi tiết. Đăng nhập bằng quản trị hệ thống không thấy
khung đỏ "Hướng dẫn còn thiếu".

---

## 14.65 — ASM: Recap 1 và Recap 2 đúng màu file mẫu

**KHÔNG đổi schema CSDL nào, KHÔNG cần chạy lại seed script.**

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Build lại `rp-user`: `cd rp-user && npm run build`.
3. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở "ASM" → "Recap 1" → tiêu đề xanh dương, 3 cột cảnh báo
màu cam/xanh lá/đỏ. Mở "Recap 2" → dòng "TỔNG CỘNG" nền xanh nhạt. Xuất Excel
và PDF → màu giống trên web. Nếu web còn màu cũ, bấm Ctrl+F5.

---

## 14.64 — ASM: xuất gộp nhanh hơn nhiều, Recap 2 có đủ số

**KHÔNG đổi schema CSDL nào, KHÔNG cần chạy lại seed script, KHÔNG cần nhập lại file Tồn min ASM.**

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Build lại `etl-admin`: `cd etl-admin && npm run build`.
3. `pm2 restart hcrc-etl hcrc-rp-server`.

**Cách kiểm tra**: mở "ASM" → "Recap 2" → không còn cảnh báo vàng về `DS2026DuKien`; các cột "Doanh số mã Core trong QH", "% Doanh số Core/Doanh số ngành", "Số mã QH tạo 80% Doanh số", "% trên mã quy hoạch" có số (2 cột Core chỉ có số khi
siêu thị đã có mã Core). Bấm "Xuất Excel gộp
tất cả sheet" → nhanh hơn hẳn trước.

---

## 14.63 — API số lượng bán cho đối tác: sửa lỗi quá giờ, dòng trùng, trả rỗng

**KHÔNG đổi schema CSDL nào** — chỉ sửa `api-server`.

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. `pm2 restart hcrc-api-server`.
3. Chạy NGAY sau bước 2: `cd api-server && node scripts/seedSanLuongBanReport.js`. Thiếu bước này API
   vẫn chạy cách cũ và BỎ QUA `from`/`to` (trả số của ngày khác mà không báo lỗi).
4. Gửi lại đối tác tài liệu `deploy/api/api-san-luong-ban-sku-cho-doi-tac.md` bản 1.1 (BỎ mục 9).

**Cách kiểm tra**: gọi bằng API key của đối tác, từ IP đã đăng ký:
`curl "https://api.brgmart.vn/api/v1/reports/san-luong-ban-sku/run?from=<hôm qua>&to=<hôm qua>&pageSize=5" -H "X-API-Key: ..."`
→ có `totalRows` lớn hơn 0 và 5 dòng, `ngay` dạng `YYYY-MM-DD`.

---

## 14.62 — Nhập file chỉ tiêu: tuỳ chọn "Thay toàn bộ", giữ giá trị cũ của cột thiếu

**KHÔNG đổi bảng/cột**, nhưng CẦN cấp thêm 1 quyền trên CSDL `HCRC_DWH`.

Các bước triển khai (đúng thứ tự):
1. Trên CSDL `HCRC_DWH`, chạy (tài khoản quản trị, chạy lại nhiều lần không sao):
   ```sql
   GRANT DELETE ON dwh.SalesTargets TO dwh_target_importer;
   ```
2. `git pull`.
3. Build lại `etl-admin` và `rp-user`: `cd etl-admin && npm run build`, `cd rp-user && npm run build`.
4. `pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server` (cả 3 cùng lúc).

**Cách kiểm tra**: mở 1 trang nhập file bất kỳ, thấy ô "Thay toàn bộ danh sách cũ bằng file này"
(không chọn sẵn). Nhập lại đúng file "Xuất Excel" của trang đó → báo "0 dòng cập nhật, 0 dòng
thêm mới, N dòng không đổi".

**Báo cho người nhập liệu**: Tồn min ASM, Cảnh báo hàng tồn, Danh sách hàng Core trước đây nhập là
thay hẳn; từ bản này mã không có trong file vẫn còn, muốn bỏ thì phải chọn "Thay toàn bộ".

---

## 14.61 — Tồn min ASM: tự điền mã Core từ "Danh sách hàng Core"

**CÓ đổi schema** — thêm cột `etl.AsmTonMinTargets.LaMaCoreNhapTay`.

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (chung 1 lần với bản 14.60).
3. Build lại `etl-admin`: `cd etl-admin && npm run build`.
4. `pm2 restart hcrc-etl hcrc-rp-server`.
5. etl-admin → "Tồn min ASM" → nhập file có điền cột `DS2026DuKien` (nhập file thay
   toàn bộ danh sách của siêu thị có trong file). Dùng file "Xuất tất cả" lấy SAU khi lên
   bản này, hoặc xoá trắng cột `LaMaCore`: file xuất từ bản cũ ghi sẵn số 0 nên hệ thống
   hiểu là "không phải Core" và không tự tra.

**Cách kiểm tra**: sau bước 5 trang báo "Tự điền N mã Core"; báo cáo ASM → sheet "Recap 2"
→ "DS mã quy hoạch", "Mã Core trong QH" có số.

---

## 14.60 — Trang "Bảo trì DWH" trên etl-admin

**CÓ đổi schema** — thêm bảng `etl.DwhMaintenanceRuns`, `etl.DwhMaintenanceSteps`.

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (chạy lại nhiều lần không sao).
3. Build lại `etl-admin`: `cd etl-admin && npm run build`.
4. `pm2 restart hcrc-etl`.
5. Tài khoản admin thấy trang ngay. Vai trò khác: vào "Vai trò" gán quyền "Bảo trì
   DWH" (quyền Xem = theo dõi, quyền Sửa = bấm được "Chạy ngay").

Không đụng tới số liệu báo cáo. Từ bản này lượt ban đêm có thêm phần cập nhật thống kê
(trước đây bị bỏ qua do lỗi) nên chạy lâu hơn trước.

**Cách kiểm tra**: etl-admin → "Bảo trì DWH" → bấm "Chạy ngay" (nên bấm ngoài giờ cao
điểm) → thấy dòng "Đang chạy", bấm "Chi tiết" thấy từng index. Sáng hôm sau có dòng
"Tự động" lúc 23:30.

---

## 14.59 — ASM: cột Sku Tăng giảm; email/file gửi đủ dòng

**CÓ đổi schema** — thêm bảng `dwh.SkuStatusHistory`.

Các bước triển khai (đúng thứ tự):
1. `git pull`.
2. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (chạy lại nhiều lần không sao).
3. Build lại `rp-user`: `cd rp-user && npm run build`.
4. `pm2 restart hcrc-etl hcrc-rp-server`.
5. Vào etl-admin → "Job đồng bộ" → chạy thử job "PMH - Full Barcode - Live
   (DSMART16)" 1 lần để ghi mốc trạng thái ban đầu. Sau đó job tự chạy như cũ.
6. KHÔNG cần chạy lại seed script.

Không đụng tới dữ liệu doanh thu/giao dịch lịch sử.

**Cách kiểm tra**: chạy trên `HCRC_DWH`
`SELECT COUNT(*), MIN(ChangedAt) FROM dwh.SkuStatusHistory` → có dòng. Mở "ASM"
→ "Recap 2" → có cột "Sku Tăng giảm sau quy hoạch gốc" (lúc đầu là 0, có số khi
DSMART khoá/mở mã). 2 cột doanh số nhỏ hơn trước vì chỉ tính mã đang quy hoạch.
Gửi thử 1 email báo cáo trên 5.000 dòng → file đủ dòng.

---

## 14.58 — Mọi báo cáo, mọi sheet đều hiện thời gian lấy số liệu

**KHÔNG đổi schema CSDL nào** — sửa code `rp-server` + `rp-user`.

Các bước triển khai (làm 1 lần cho cả 14.57 và 14.58):
1. `git pull`.
2. Build lại `rp-user`: `cd rp-user && npm run build`.
3. `pm2 restart hcrc-rp-server`.
4. KHÔNG cần chạy lại seed script.

**Cách kiểm tra**: mở "ASM" → "Xuất Excel gộp" → dòng đầu mỗi sheet có thời
gian. Mở "Tồn kho" → bấm Lọc → dưới tiêu đề có "lấy lúc ...".
Tên file tải về có ngày, vd "Báo cáo ASM 22.12.2026.xlsx".

---

## 14.57 — ASM: màu tiêu đề Recap 2 theo file mẫu

**KHÔNG đổi schema CSDL nào** — sửa code `rp-server` + `rp-user`.

Các bước triển khai:
1. `git pull`.
2. Build lại `rp-user`: `cd rp-user && npm run build`.
3. `pm2 restart hcrc-rp-server`.
4. KHÔNG cần chạy lại seed script.

**Cách kiểm tra**: mở báo cáo "ASM" → "Recap 2" → tiêu đề có 3 màu (xanh
lá chữ trắng, cam, xanh nhạt), cột "Tăng/giảm hệ thống DSM" có tên mới;
xuất Excel/PDF ra cùng màu.

---

## 14.56 — ASM: sửa lỗi Recap 2 ra 0 doanh số + bỏ khối B ở Recap 1

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server` + tài liệu.

`loadDoanhThuToanNganh()` thiếu `.trim()` khi đọc StkId/MaNganhHang trả
về từ SQL khiến 2 cột "Doanh số All hệ thống"/"Doanh số Siêu thị Quy
hoạch" ở Recap 2 LUÔN ra 0 dù dữ liệu nguồn có thật. Sheet "Recap 1" bỏ
hẳn khối "B. Theo NGÀNH HÀNG trước..." (xem chi tiết ở `VERSION.md`/
`bc-asm.md`).

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server` (CHỈ service rp-server).
3. KHÔNG cần build lại `rp-user`, KHÔNG cần chạy lại seed script.

**Cách kiểm tra**: mở báo cáo "ASM" → "Recap 1" chỉ còn 1 bảng (không
còn khối B) → "Recap 2" cột "Doanh số All hệ thống"/"Doanh số Siêu thị
Quy hoạch" ra số thật (khác 0) nếu ngành hàng/khoảng ngày đang xem có
phát sinh doanh thu.

---

## 14.55 — Top 200 Sale: sửa lỗi thiếu cột chỉ số chính đang xếp hạng

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server`.

Mỗi sheet Top 200 Sale (cả 4 sheet Mart/Minimart × doanh thu/số lượng)
trước bản này CHỈ có đúng 1 cột số liệu (cột đối chiếu, NGƯỢC với tiêu
chí xếp hạng) — sheet "Top 200 doanh thu cao nhất" KHÔNG hề có cột doanh
thu nào. Thêm cột mới `chainMainMetric` hiện đúng chỉ số CHÍNH đang xếp
hạng (xem công thức đầy đủ ở `VERSION.md`/`bc-top-200-sale.md`).

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server` (CHỈ service rp-server — không cần chạy
   lại seed script, không đổi schema/định nghĩa báo cáo).

**Cách kiểm tra**: mở báo cáo "Top 200 sale" → sheet "Top 200 doanh thu
cao nhất — Mart" → xác nhận thấy ĐỦ 2 cột "Doanh thu bán toàn chuỗi" +
"Số lượng bán toàn chuỗi" ngay sau "Tên mặt hàng".

---

## 14.54 — ASM Recap 2: quay lại 3 cột doanh số tách riêng

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server`.

Sheet "Recap 2 - Quy hoạch ngành hàng" đổi lại 2 cột "DS \<năm\> toàn
ngành"/"% DS giữ lại" thành 3 cột tách riêng "Doanh số All hệ thống"/
"Doanh số Siêu thị Quy hoạch"/"Tỷ trọng DS STQH/ Tổng toàn chuỗi" (xem
chi tiết công thức ở `VERSION.md`/`bc-asm.md`).

Các bước triển khai:
1. `git pull`.
2. `cd rp-server && node scripts/seedAsmReport.js` (chạy lại để cập
   nhật nhãn bộ lọc mới "Khoảng ngày tính doanh số...").
3. `pm2 restart hcrc-rp-server` (CHỈ service rp-server).
4. KHÔNG cần build lại `rp-user`.

**Kiểm tra**: mở báo cáo "Tồn min ASM" → sheet "Recap 2" trên web/Excel/
PDF — xác nhận thấy ĐÚNG 3 cột doanh số mới ở vị trí đúng (sau "Tăng/
giảm", trước "DS mã quy hoạch").

## 14.53 — ASM: đổi đậm 3 màu cảnh báo

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server`.

Đổi 3 hằng số màu `FILL_CAM`/`FILL_XANH`/`FILL_DO` ở
`rp-server/lib/asmRunner.js` sang tông đậm hơn (xem bảng đầy đủ ở
`VERSION.md`) — áp dụng tự động cho cả Excel/PDF/web nhờ cơ chế
`__rowFillColor` dùng chung.

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server` (CHỈ service rp-server).
3. KHÔNG cần build lại `rp-user` (màu đọc trực tiếp từ dữ liệu trả về,
   không hardcode ở frontend).

**Kiểm tra**: mở báo cáo "Tồn min ASM" trên web/Excel/PDF — các dòng
cảnh báo Cam/Xanh lá/Đỏ phải đậm/rõ hơn so với trước.

---

## 14.52 — Tự động hoá bảo trì index HCRC_DWH hàng đêm (job ETL mới)

**CÓ đổi quyền CSDL (dwh/grants.sql) + CÓ thêm biến `.env` MỚI** — PHẢI
làm 2 bước này TRƯỚC khi `git pull`/restart (đúng thứ tự, giống quy
định CLAUDE.md "schema TRƯỚC code" — tránh lặp lại sự cố thứ tự sai bản
12.25).

1. **TRƯỚC HẾT** — mở `dwh/grants.sql`, ĐỔI mật khẩu thật thay cho
   `'DOI-MAT-KHAU-NAY-THANH-GIA-TRI-NGAU-NHIEN-THAT'` ở mục
   `dwh_index_maintainer` (gần cuối file), rồi chạy TAY TOÀN BỘ file
   này qua SSMS trên CSDL `HCRC_DWH` (an toàn chạy lại nhiều lần — đã
   tự kiểm tra `IF NOT EXISTS`, không ảnh hưởng 4 login đã có từ trước).
2. Thêm vào `etl/.env` (xem đúng mẫu + chú thích ở `etl/.env.example`,
   mục "Bảo trì index HCRC_DWH hàng đêm"):
   ```
   DWH_INDEX_MAINTENANCE_CRON=30 23 * * *
   DWH_INDEX_MAINTENANCE_TIMEOUT_MS=0
   DWH_INDEX_MAINTENANCE_WATCHDOG_MS=14400000
   DWH_INDEX_MAINTAINER_SERVER=<đúng server/instance HCRC_DWH>
   DWH_INDEX_MAINTAINER_PORT=1433
   DWH_INDEX_MAINTAINER_DATABASE=HCRC_DWH
   DWH_INDEX_MAINTAINER_USER=dwh_index_maintainer
   DWH_INDEX_MAINTAINER_PASSWORD=<ĐÚNG mật khẩu thật vừa đặt ở bước 1>
   DWH_INDEX_MAINTAINER_ENCRYPT=true
   DWH_INDEX_MAINTAINER_TRUST_CERT=false
   ```
   **LƯU Ý TÊN DỄ NHẦM** — `DWH_INDEX_MAINTENANCE_*` (lịch chạy job,
   KHÔNG liên quan CSDL) khác hẳn `DWH_INDEX_MAINTAINER_*` (tài khoản
   kết nối CSDL) — chỉ khác "MAINTENANCE" với "MAINTAINER", gõ nhầm 1
   chữ là đổi sai nhóm.
3. `git pull`.
4. `pm2 restart hcrc-etl` (CHỈ service ETL, KHÔNG đụng rp-server/
   api-server).
5. KHÔNG cần build lại etl-admin/rp-user.

**Nếu quên bước 1-2 rồi mới restart**: service ETL VẪN khởi động bình
thường (KHÔNG sập, chỉ cảnh báo `console.warn` lúc khởi động) — job bảo
trì index sẽ báo lỗi mỗi đêm (`⛔ Lỗi bảo trì index HCRC_DWH` ở trang
"Log" etl-admin) cho tới khi làm đủ bước 1-2, KHÔNG ảnh hưởng bất kỳ
chức năng ETL nào khác (đồng bộ dữ liệu, API etl-admin vẫn chạy bình
thường).

**Kiểm tra**: sau 23:30 giờ VN, xem trang "Log" (etl-admin) có dòng
"✅ Hoàn tất bảo trì index HCRC_DWH..." không; hoặc chạy tay ngay bằng
`cd etl && node -e "require('./jobs/dwhIndexMaintenance').runDwhIndexMaintenance().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); })"`.

---

## 14.51 — Rà soát chủ động + sửa lỗi THẬT: 3 báo cáo khác lẫn doanh thu Kho (Doanh thu theo ngành hàng BRG, Push Sale, Voucher thu hồi)

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server`.

Tiếp nối bản 14.49 (sửa lỗi Kho ở "Theo dõi doanh thu MTD theo kế
hoạch") — rà soát chủ động 9 file còn lại dùng `lib/diemStkMapping.js`,
phát hiện 3 file lẫn doanh thu/giao dịch Kho thật: "Doanh thu theo ngành
hàng" HCRC/LĐTĐ (`lib/nganhHangBrgRunner.js`, lẫn vào "Tổng cộng toàn hệ
thống BRG" + dropdown "Siêu thị — khối BRG" + Chỉ tiêu ghi đè), "Push
Sale" (`lib/pushSaleCore.js`, mã hàng "Áp dụng = ALL" đọc cả doanh số
Kho), "Báo cáo thu hồi Voucher" (`lib/voucherThuHoiRunner.js`, lẫn vào
danh sách chi tiết + "Tổng cộng"). Thêm hàm dùng CHUNG
`buildKhoStkIdSet()` ở `lib/diemStkMapping.js` (gồm cả STK_ID CŨ lẫn
MỚI của mã Điểm Kho) để loại Kho VÔ ĐIỀU KIỆN ở cả 3 file — xem chi tiết
công thức/lưu ý ở `bc-push-sale.md`, `bc-voucher-thu-hoi.md`, "báo cáo
doanh thu-nhập hàng theo ngành hàng.md".

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server` (CHỈ service rp-server, KHÔNG đụng
   etl/api-server).
3. KHÔNG cần build lại `rp-user`.

**Kiểm tra**: nếu Kho có phát sinh dữ liệu ở đúng domain của 3 báo cáo
trên trong kỳ đang xem, số liệu PHẢI giảm (hoặc bằng, nếu Kho không có
dữ liệu) sau khi deploy. Dropdown "Siêu thị — khối BRG" không còn liệt
kê mã Điểm Kho.

---

## 14.50 — "Báo cáo tổng hợp doanh thu siêu thị" (HCRC/LĐTĐ): chuyển 5 cột Kế hoạch sang đúng nhóm "Khối Tháng"

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server` + tài liệu.

5 cột "Kế hoạch DT/Bill/TB giỏ hàng (tháng)", "Hoàn thành DT luỹ kế
(tháng)", "Dự kiến hoàn thành kế hoạch (tháng)" chuyển từ nhóm cột "Ngày"
sang nhóm "Tháng" (đúng tên cột) ở `buildColumnGroups()` — áp dụng cả 2
báo cáo "(HCRC)"/"(LĐTĐ)" + "Xuất Excel theo tháng". KHÔNG đổi giá trị/
công thức cột nào.

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server`.
3. KHÔNG cần build lại `rp-user`.

**Kiểm tra**: mở lại 2 báo cáo trên web — 5 cột Kế hoạch phải hiện dưới
banner "Tháng YYYY-MM" (xanh dương) thay vì "Ngày YYYY-MM-DD" (xanh lá).

---

## 14.49 — "Theo dõi doanh thu MTD theo kế hoạch": sửa lỗi THẬT lẫn doanh thu Kho vào Tổng toàn chuỗi/NSO/LFL

**KHÔNG đổi schema CSDL nào** — chỉ sửa code `rp-server`.

**Lỗi thật**: dòng "Tổng toàn chuỗi" của báo cáo "Theo dõi doanh thu MTD
theo kế hoạch" lẫn cả doanh thu Kho (lệch 116.883.000đ so với (Khối Mart
+ Khối Minimart) của "Báo cáo doanh thu cuối ngày" cùng kỳ — báo cáo đó
đã loại Kho đúng từ trước). Đã thêm `isKhoMaDiem()` và áp dụng ở 4 nơi
gộp theo mã Điểm trong `rp-server/lib/doanhThuMtdKeHoachRunner.js` —
xem `bc-doanhthu-mtd-ke-hoach.md` mục 1.4b.

Các bước triển khai:
1. `git pull`.
2. `pm2 restart hcrc-rp-server`.
3. KHÔNG cần build lại `rp-user` (chỉ sửa backend).

**Kiểm tra**: mở lại "Báo cáo doanh thu cuối ngày" và "Theo dõi doanh
thu MTD theo kế hoạch" CÙNG 1 khoảng ngày — dòng "Tổng toàn chuỗi" phải
khớp ĐÚNG (Khối Mart + Khối Minimart) của báo cáo doanh thu cuối ngày
(chỉ lệch vài chục đồng do làm tròn).

---

## 14.48 — Forecast Post: sửa lỗi THẬT bỏ sót 113/115 mã hàng Minimart ở sheet Pricing + bổ sung tài liệu công thức MTD

**CÓ đổi schema CSDL `HCRC_DWH`** (bỏ UNIQUE constraint
`UX_ForecastPostPricing_Campaign_MaDiem_MaHang` — PHẢI chạy schema
TRƯỚC `git pull`/restart).

Các bước ĐÚNG THỨ TỰ:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH`.
2. `git pull`.
3. `pm2 restart hcrc-rp-server` (nếu đang chạy chung tiến trình ETL thì
   restart luôn `hcrc-etl`).
4. **Chạy 1 LẦN DUY NHẤT** (bắt buộc nếu đã có campaign Forecast Post cũ
   với cột Mart/Minimart — tức đã deploy từ bản 16/12/2026 trở đi):
   ```
   cd etl
   node scripts/backfillForecastPostPricingScopeCanonical.js            # xem trước
   node scripts/backfillForecastPostPricingScopeCanonical.js --confirm  # thực sự chạy
   ```
5. **Khuyến nghị**: vào etl-admin → "Chiến dịch Forecast Post", mở LẠI
   và nhập LẠI đúng file "Chi tiet sieu thi" của các chiến dịch ĐANG
   CHẠY (nếu nghi ngờ đã từng bị mất dữ liệu Minimart do lỗi này) — dữ
   liệu cũ ĐÃ MẤT (bị loại oan lúc nhập trước đây) KHÔNG tự khôi phục,
   cần nhập lại từ file gốc.

**KHÔNG cần build lại `rp-user`** — bản này chỉ sửa code `etl` (nhập
liệu) + schema `HCRC_DWH`, không đổi giao diện React nào.

Kiểm tra sau khi deploy:
- Nhập lại 1 file chiến dịch Forecast Post có SKU áp dụng CẢ Mart lẫn
  Minimart (cùng "Mã ST"=All, khác Áp dụng Mart/Minimart) ở sheet "Chi
  tiet sieu thi" — PHẢI GIỮ LẠI cả 2 dòng, KHÔNG báo "trùng lặp".
- Nhập LẠI (lần 2) đúng campaign vừa nhập ở bước trên, KHÔNG đổi gì —
  số dòng Pricing trong CSDL KHÔNG được tăng lên (phải UPDATE đúng dòng
  cũ, không tạo dòng trùng mới).

## 14.47 — Forecast Post: ĐÍNH CHÍNH LẦN 2 cột "Phạm vi siêu thị" (quay về đúng mẫu người dùng gửi) + sửa lỗi bỏ sót "Mã điểm loại trừ" chung

**KHÔNG đổi schema CSDL** — chỉ sửa code `rp-server` + tài liệu
`bc-forecast-post.md`.

Các bước:
1. `git pull`.
2. `pm2 restart hcrc-rp-server`.

**KHÔNG cần build lại `rp-user`** — bản này chỉ đổi cách `rp-server`
dựng dữ liệu cột (JSON/Excel/PDF) cho sheet "Ma hang" của báo cáo
Forecast Post, không đổi file giao diện React nào.

Kiểm tra sau khi deploy:
- Mở báo cáo Forecast Post sheet "Ma hang" — KHÔNG còn thấy 2 cột "Áp
  dụng Mart"/"Áp dụng Minimart" của bản 14.46 nữa. Thay vào đó, ngay sau
  "Phạm vi siêu thị" là 1 cột mới **"Siêu thị loại trừ"**.
- Cột "Phạm vi siêu thị" hiện nhãn tóm tắt: "ALL Mart" (Target chỉ bật
  "Áp dụng Mart"), "ALL Mini Mart" (chỉ bật "Áp dụng Minimart"), "ALL
  siêu thị" (không giới hạn trục nào), hoặc "Áp dụng: <mã điểm>" (khai
  cụ thể Mã điểm áp dụng).
- Thử khai 1 Target: "Mã điểm áp dụng"=All, "Mã điểm loại trừ"="004,006"
  (chung), "Áp dụng Mart"=All (để trống "Mã điểm loại trừ Mart") — cột
  "Siêu thị loại trừ" PHẢI hiện đúng "004, 006" (ĐÚNG lỗi vừa sửa qua
  review độc lập — bản thử trước đó sẽ hiện TRỐNG ở trường hợp này, dù
  số liệu TB15/tồn kho vẫn tính đúng, loại trừ đúng 2 mã điểm đó).

---

## 14.46 — Sửa lỗi schema.sql CK_ReportCatalog_SourceType (lỗi thật khi release 14.45) + Forecast Post: tách cột Mart/Minimart + "Loại siêu thị"

**CÓ đổi schema CSDL `HCRC_RP`** (sửa `CK_ReportCatalog_SourceType` cho
ĐÚNG idempotent — PHẢI chạy schema TRƯỚC `git pull`/restart).

Các bước ĐÚNG THỨ TỰ:
1. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` — gộp lại 3 cặp DROP+ADD
   lặp lại cũ của `CK_ReportCatalog_SourceType` thành 1 cặp DUY NHẤT,
   KHÔNG còn lỗi "The ALTER TABLE statement conflicted with the CHECK
   constraint" khi chạy lại toàn bộ file (đúng lỗi thật đã gặp khi
   release bản 14.45 — xem VERSION.md).
2. `git pull`.
3. `pm2 restart hcrc-rp-server` (Forecast Post runner).
4. Build lại `rp-user`: `cd rp-user && npm install && npm run build` —
   **BẮT BUỘC `npm install` TRƯỚC `npm run build`** (lỗi "Rollup failed
   to resolve import marked" gặp khi release 14.45 là do THIẾU bước
   này, KHÔNG phải lỗi code — `package.json` đã khai đủ `marked`/
   `dompurify` từ bản 14.43).

Kiểm tra sau khi deploy:
- Chạy lại TOÀN BỘ `rp-db/schema.sql` 1 lần nữa (giả lập dựng server
  mới) trên CÙNG CSDL — KHÔNG còn báo lỗi CHECK constraint nào (idempotent
  thật).
- `rp-user` build thành công, không còn lỗi "Rollup failed to resolve
  import".
- Mở báo cáo Forecast Post sheet "Ma hang" — thấy 2 cột mới "Áp dụng
  Mart"/"Áp dụng Minimart" ngay sau "Phạm vi siêu thị", hiện "Có"/"Có
  (trừ ...)"/trống đúng theo Target đã khai (1 Target có thể "Có" ở CẢ
  2 cột cùng lúc).
- Sheet "Chi tiết theo siêu thị" — thấy cột mới "Loại siêu thị" ngay sau
  "Tên ST", hiện đúng Mart/Mini Mart/Kho theo từng dòng. Thử khai 1 dòng
  Pricing với "Mã ST" là mã 1 Kho cụ thể (không phải "All") — dòng đó
  KHÔNG còn xuất hiện trong báo cáo (trước đây vẫn lọt qua).

---

## 14.45 — Forecast Post: 1 mã hàng cho phép nhiều dòng Target khác phạm vi

**CÓ đổi schema CSDL `HCRC_DWH`** (`dwh.ForecastPostTargets` BỎ HẲN
UNIQUE constraint cũ (CampaignId, MaHang) — KHÔNG thay bằng constraint
nào khác, cho phép nhiều dòng/mã hàng nếu khác phạm vi Mart/Minimart,
dedup hoàn toàn ở tầng ứng dụng) — PHẢI chạy schema TRƯỚC `git pull`/
restart.

Các bước ĐÚNG THỨ TỰ:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` — xoá UNIQUE constraint
   cũ, KHÔNG mất dữ liệu đã có.
2. `git pull`.
3. `pm2 restart hcrc-etl` (nhập file Targets) + `pm2 restart
   hcrc-rp-server` (báo cáo tra Target theo phạm vi).
4. `cd etl-admin && npm run build` (có sửa `ForecastPostCampaignsPage.jsx`
   — hướng dẫn trên trang).
5. `cd etl && node scripts/backfillForecastPostTargetsScopeCanonical.js --confirm`
   — canonical hoá (sắp xếp lại) thứ tự danh sách Mã Điểm của các dòng
   Target ĐÃ CÓ TỪ TRƯỚC (chạy TRƯỚC khi admin nhập lại BẤT KỲ campaign
   CŨ nào, tránh tạo dòng trùng lặp do lệch thứ tự giữa dữ liệu cũ chưa
   canonical và dữ liệu mới nhập đã canonical — xem VERSION.md).

Kiểm tra: tạo thử 2 dòng Target CÙNG 1 mã hàng, 1 dòng "Áp dụng Mart"=All,
1 dòng "Áp dụng Minimart"=All, giá khác nhau — nhập file, KHÔNG còn bị
báo trùng lặp, cả 2 dòng cùng lưu được. Báo cáo "Ma hang" hiện 2 dòng
riêng cho đúng mã hàng đó. Thử nhập lại CÙNG 2 dòng y hệt (không đổi gì)
— phải UPDATE đúng 2 dòng cũ, KHÔNG tạo thêm dòng mới. Thử nhập 1 dòng
thứ 3 trùng hệt phạm vi 1 trong 2 dòng trên — phải báo lỗi "trùng lặp".

## 14.44 — Forecast Post: cột "HOT" lưu nguyên văn chuỗi, không ép "x"

**CÓ đổi schema CSDL `HCRC_DWH`** (`dwh.ForecastPostTargets.Hot` đổi từ
BIT sang NVARCHAR(50)) — PHẢI chạy schema TRƯỚC `git pull`/restart.

Các bước ĐÚNG THỨ TỰ:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` — tự đổi kiểu cột `Hot` +
   tự quy đổi dữ liệu CŨ (1 → "x", 0 → NULL), KHÔNG mất dữ liệu đã nhập.
2. `git pull`.
3. `pm2 restart hcrc-etl` (route nhập Targets) + `pm2 restart
   hcrc-rp-server` (báo cáo đọc lại cột Hot).
4. Build lại etl-admin (bản này CÓ sửa `ForecastPostCampaignsPage.jsx`,
   admin phục vụ dạng build Vite tĩnh, không rebuild sẽ vẫn thấy "x"/"—"
   cũ): `cd etl-admin && npm run build`. KHÔNG cần build lại rp-user
   (chỉ sửa logic server, không đổi file JSX nào của rp-user).

Kiểm tra: mở lại 1 chiến dịch Forecast Post đã có HOT=bit cũ (bất kỳ) —
cột HOT hiện "x" (nếu trước đó đã đánh dấu HOT) hoặc trống. Nhập lại file
Chỉ tiêu với ô "HOT" gõ 1 chuỗi tuỳ ý (vd "Hot cao điểm") — báo cáo + nút
"Xuất Excel" ở etl-admin hiện ĐÚNG NGUYÊN VĂN chuỗi đó, không còn bị ép
về "x".

## 14.43 — Thêm trang "Hướng dẫn nghiệp vụ" (rp-user)

**CÓ đổi schema CSDL RP** (thêm 1 dòng `app.MenuItems`) — PHẢI chạy
schema TRƯỚC `git pull`/restart (sai thứ tự gây lỗi y hệt sự cố bản
12.25 đã ghi ở CLAUDE.md).

Các bước ĐÚNG THỨ TỰ:
1. Chạy `rp-db/schema.sql` trên CSDL RP (chỉ thêm 1 dòng MenuItems mới,
   không đổi bảng nào đã có — an toàn, idempotent, chạy lại không lỗi).
2. `git pull`.
3. `pm2 restart hcrc-rp-server`.
4. Build lại `rp-user`: `cd rp-user && npm install && npm run build`
   (BẮT BUỘC `npm install` — bản này thêm 2 gói mới `marked`/`dompurify`
   vào `package.json`, thiếu bước này build sẽ lỗi "Cannot find module").
5. Vào "Hệ thống → Phân quyền" (etl-admin hoặc rp-user tuỳ vai trò quản
   trị), gán quyền menu `huong-dan-nghiep-vu` cho các vai trò cần xem
   (menu mới CHƯA tự động cấp cho vai trò nào, kể cả vai trò đang xem
   được "Hướng dẫn" cũ).

Kiểm tra sau deploy:
- Đăng nhập bằng 1 tài khoản ĐÃ được gán quyền menu mới — thấy mục
  "Hướng dẫn nghiệp vụ" (📘) trong sidebar.
- Vào trang đó — thấy đúng cây Nhóm lớn → Nhóm con → Báo cáo (ĐÚNG những
  báo cáo tài khoản đó đang xem được ở trang "Báo cáo").
- Bấm vào 1 báo cáo bất kỳ (vd "Báo cáo ASM") — hiện đúng nội dung file
  `bc-asm.md` (công thức, mô tả cột...), không phải trang trắng/lỗi.
- Bấm vào 1 báo cáo (nếu có) CHƯA kịp thêm vào mục 17 hướng_dẫn_báo_cáo.md
  — hiện đúng thông báo "Báo cáo này chưa có tài liệu nghiệp vụ...", không
  phải lỗi trắng trang.

## 14.42 — BRG Weekly Post: tự tính Mã sản phẩm + Doanh thu kế hoạch, tự cuộn khi mở chi tiết chiến dịch

**KHÔNG đổi schema CSDL** — chỉ sửa code, không có file `.sql` nào cần
chạy.

Các bước:
1. `git pull`.
2. `pm2 restart hcrc-rp-server hcrc-etl` (sửa cả tầng nhập file ETL lẫn
   validate route admin).
3. Build lại `etl-admin`: `cd etl-admin && npm run build`.

Kiểm tra sau deploy:
- Mở "Chiến dịch khuyến mãi" (etl-admin), bấm "Tải file mẫu" sheet "Ma
  hang" — xác nhận CHỈ còn 11 cột (không còn "Mã sản phẩm"/"Doanh thu kế
  hoạch (cả chuỗi)").
- Upload file mẫu đó (xoá dòng ví dụ, điền thật) — xác nhận nhập thành
  công, xem bảng "SKU (chỉ tiêu cả chuỗi)" bên dưới hiện đúng "Mã hiển
  thị"/"DT kế hoạch (cả chuỗi)" đã TỰ TÍNH (không phải 0/trống).
- Bấm "Quản lý SKU/Trọng số" ở 1 dòng chiến dịch bất kỳ — xác nhận trang
  tự cuộn xuống khung chi tiết ngay, không cần kéo tay. Bấm lại ĐÚNG
  dòng đó lần 2 (sau khi cuộn lên xem bảng danh sách) — vẫn phải tự cuộn
  xuống lại.

## 14.41 — BRG Weekly Post: tự động lấy Tên hàng/Mã NCC/Tên NCC từ hệ thống

**KHÔNG đổi schema CSDL** — chỉ sửa code, không có file `.sql` nào cần
chạy.

Các bước:
1. `git pull`.
2. `pm2 restart hcrc-rp-server`.

Kiểm tra sau deploy:
- Mở báo cáo "BRG Weekly Post", chọn 1 chiến dịch, chạy sheet "Mã hàng"
  và "Chi tiết siêu thị" — kiểm tra thấy 2 cột mới "Mã NCC"/"Tên NCC"
  (sheet "Chi tiết siêu thị" đặt ngay sau cột "Mã sản phẩm"; sheet "Mã
  hàng" đặt ngay sau cột "Tên hàng").
- Với 1 mã hàng ĐÃ từng bán (không gõ "Tên sản phẩm" trong file upload) —
  xác nhận cột "Tên hàng" tự hiện đúng tên, không còn trống/mã trần.
- Với 1 mã hàng MỚI (chưa từng bán) — xác nhận cột "Tên hàng" hiện "Không
  có tên hàng trên hệ thống" (không phải lỗi, không phải ô trống).

## 14.40 — ASM: thêm sheet "Recap 2 - Quy hoạch ngành hàng" + 3 sheet "Cảnh báo"

**Bối cảnh**: xem VERSION.md mục 14.40 + `bc-asm.md` cho đầy đủ công
thức/điều kiện. **CÓ đổi schema CSDL — PHẢI chạy schema TRƯỚC khi
`git pull`/restart** (đúng thứ tự bắt buộc — sai thứ tự gây lỗi
`Invalid column name`/`Invalid object name` ngay khi ETL/rp-server đọc
2 cột mới/bảng mới).

**Các bước ĐÚNG THỨ TỰ**:
1. **(SCHEMA — làm TRƯỚC)** Chạy `etl-db/schema.sql` VÀ `etl-db/grants.sql`
   trên CSDL `HCRC_ETL` — thêm 2 cột `DS2026DuKien`/`LaMaCore` vào
   `etl.AsmTonMinTargets` + bảng mới `etl.AsmNganhHangNhom` (đã bọc
   `IF COL_LENGTH(...)`/`IF OBJECT_ID(...) IS NULL` nên chạy lại an toàn,
   không lỗi nếu đã có).
2. `cd /opt/Hcrc-report && git pull origin main`
3. `pm2 restart hcrc-rp-server` (đổi `lib/asmRunner.js`/
   `lib/asmTonMinTargets.js`/`lib/aiReportKnowledge.js`)
4. `pm2 restart hcrc-etl` (đổi `etl/routes/admin/asmTonMinTargets.js`/
   `etl/lib/asmTonMinTargetsImport.js`)
5. `cd rp-server && node scripts/seedAsmReport.js` (BẮT BUỘC — cập nhật
   lại bộ lọc đã khai cho báo cáo `bc-asm`, thêm bộ lọc MỚI "Khoảng ngày
   tính DS toàn ngành ở Recap 2")
6. `cd etl-admin && npm run build`

**Kiểm tra**:
- etl-admin → "Tồn min ASM": tải lại file mẫu, xác nhận file mẫu MỚI có
  2 cột `DS2026DuKien`/`LaMaCore` ở sheet "Ton min ASM" + sheet mới
  "Nhom nganh hang" (MaDiem/MaNganhHang/NhomLon). Upload thử 1 file có cả
  2 sheet — xác nhận kết quả báo "nhomCount" > 0, và khối "Nhóm ngành
  hàng — Recap 2" phía dưới hiện đúng dữ liệu vừa nhập, có checkbox chọn
  nhiều + nút "Xoá N mục đã chọn".
- Mở báo cáo "Báo cáo ASM" trên rp-user — xác nhận bộ "Chọn sheet" giờ
  có 6 lựa chọn: ASM, Recap 1, Recap 2 - Quy hoạch ngành hàng, Cảnh báo
  trạng thái mã hàng, Cảnh báo tồn kho, Cảnh báo cả 2.
- Chọn "Recap 2 - Quy hoạch ngành hàng": thử CẢ 2 trường hợp bộ lọc
  "Siêu thị" — (a) chọn 2-3 siêu thị cụ thể: xác nhận cột "Mã hiện có
  \<tên ST\>" tách riêng đúng số cột bằng số siêu thị đã chọn; (b) để
  trống: xác nhận hiện ĐỦ cột cho MỌI siêu thị đang có quy hoạch. Nếu có
  siêu thị chưa khai "Ánh xạ Điểm - STK_ID", xác nhận cột "Mã hiện có"
  của đúng siêu thị đó hiện "(chưa khai STK)" (kể cả ở dòng "Cộng
  \<Nhóm lớn\>"/"TỔNG CỘNG"), KHÔNG hiện số 0.
- Chọn 3 sheet "Cảnh báo ..." — xác nhận mỗi sheet có 1 cột/siêu thị
  đang xem, màu nền đúng (xanh lá/cam/đỏ theo đúng loại cảnh báo), và
  KHÔNG hiện quá 200 dòng trên web (nếu dữ liệu đủ lớn để kiểm tra).
- Bấm "Xuất Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả sheet" — xác
  nhận file tải về có ĐỦ 6 sheet.

## 14.39 — Sửa ASM hiện quá 200 dòng trên web + thêm "Xuất Excel" cho 3 trang Log

**Bối cảnh**: xem VERSION.md mục 14.39. **KHÔNG đổi schema CSDL.**

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-rp-server` (bắt buộc — đổi `lib/reportCellFormat.js`/
   `lib/asmRunner.js`/`lib/purchaseOrderRunner.js`/`routes/reports.js`/
   `routes/systemLog.js`)
3. `pm2 restart hcrc-etl` (đổi `etl/routes/admin/log.js`)
4. `pm2 restart hcrc-api-server` (đổi `api-server/routes/admin/systemLog.js`)
5. `cd rp-user && npm run build`
6. `cd etl-admin && npm run build`
7. `cd api-admin && npm run build`

**Kiểm tra**:
- Mở báo cáo ASM, lọc ra >200 dòng (vd bỏ trống bộ lọc siêu thị) —
  xác nhận web CHỈ hiện đúng 200 dòng kèm dòng cảnh báo "Chỉ hiện 200
  dòng đầu trên tổng N dòng...". Bấm "Xuất Excel"/"Xuất PDF" — xác
  nhận file xuất vẫn có ĐỦ toàn bộ N dòng (không bị cắt).
- Mở trang "Log" ở CẢ 3 nơi (etl-admin, rp-user, api-admin) — xác nhận
  mỗi nơi có thêm nút "Xuất Excel" cạnh nút "Lọc", bấm thử ra đúng file
  `.xlsx` đúng bộ lọc đang chọn. Nếu lọc ra >5000 dòng, xác nhận file
  có dòng cảnh báo đỏ ngay dưới tiêu đề nói rõ chưa đầy đủ.

## 14.38 — Siết lại quy tắc "mọi báo cáo nhiều sheet PHẢI có Xuất gộp" (tài liệu)

**Bối cảnh**: xem VERSION.md mục 14.38. **CHỈ đổi `CLAUDE.md`** — không
đổi code/schema nào, không ảnh hưởng hệ thống đang chạy.

**Các bước**: `cd /opt/Hcrc-report && git pull origin main` — KHÔNG cần
restart/rebuild gì (file `.md` không được service nào đọc lúc chạy).

**Kiểm tra**: không cần kiểm tra trên hệ thống — chỉ là cập nhật quy
tắc cho các lần làm việc sau này.

## 14.37 — ASM: thêm nút "Xuất gộp" bị thiếu + quy tắc MỚI "mọi báo cáo nhiều sheet"

**Bối cảnh**: xem VERSION.md mục 14.37. **KHÔNG đổi schema CSDL** — chỉ
đổi frontend rp-user.

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `cd rp-user && npm run build`

**Kiểm tra**: mở báo cáo ASM, xác nhận giờ có đủ 4 nút "Lọc"/"Xuất
Excel"/"Xuất PDF" (1 sheet đang chọn) VÀ 2 nút MỚI "Xuất Excel gộp 2
sheet"/"Xuất PDF gộp 2 sheet" — bấm thử, xác nhận file tải về có cả
sheet "ASM (chi tiết)" lẫn "Recap".

## 14.36 — Forecast Post: 6 cột TB 15 ngày/Tổng 15 ngày cao nhất làm tròn xuống

**Bối cảnh**: xem VERSION.md mục 14.36 + `bc-forecast-post.md` mục 1.1
cho đầy đủ quy tắc. **KHÔNG đổi schema CSDL** — chỉ cần `git pull` +
restart, không có thứ tự bắt buộc nào trước/sau.

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-rp-server`
3. `cd rp-user && npm run build` (đổi `rp-user/src/lib/formatCell.js`,
   cần build lại frontend)

**Kiểm tra**: mở báo cáo Forecast Post, lọc 1 mã hàng có số lẻ ở cột "SL
bán"/"Doanh số" nhóm "TB 15 ngày" — xác nhận hiển thị đã cắt bỏ thập
phân (không làm tròn lên), giống nhau trên web lẫn file Excel/PDF xuất
ra; các cột khác (Tồn kho/Giá bán...) vẫn làm tròn nửa-lên như cũ.

## 14.35 — etl-admin: gộp menu "Chỉ tiêu"/"Cấu hình khác" thành nhóm con 2 cấp

**Bối cảnh**: xem VERSION.md mục 14.35. **KHÔNG đổi schema CSDL** — chỉ
đổi frontend etl-admin.

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `cd etl-admin && npm run build`
3. Không cần restart service backend nào (`hcrc-etl`/`hcrc-rp-server`
   không đụng tới) — người dùng F5 lại trang etl-admin là thấy menu mới.

**Kiểm tra**: mở etl-admin, vào nhóm "Cấu hình khác" ở cả desktop lẫn
mobile — chỉ thấy 4 dòng tiêu đề nhóm con (Chiến dịch & MKT/Danh mục &
ánh xạ/Cảnh báo tồn kho/Hệ thống), bấm từng dòng để xác nhận đúng mục
bên trong, không còn mục nào bị che khuất.

## 14.34 — Báo cáo MỚI "ASM" — cảnh báo Tồn min + Trạng thái mã hàng TOÀN HỆ THỐNG

**Bối cảnh**: xem VERSION.md mục 14.34 + `bc-asm.md` cho đầy đủ công
thức/quy tắc. **CÓ đổi schema CSDL** (bảng mới) — PHẢI chạy schema +
grants **TRƯỚC** khi `git pull`/restart.

**Các bước**:
1. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (chỉ thêm bảng mới
   `etl.AsmTonMinTargets`, idempotent qua `OBJECT_ID ... IS NULL`).
2. Chạy `etl-db/grants.sql` trên CSDL `HCRC_ETL` (GRANT SELECT mới cho
   `etl_diem_stk_reader` — THIẾU BƯỚC NÀY sẽ gặp lỗi "SELECT permission
   denied" khi báo cáo "ASM" chạy, giống sự cố đã gặp ở
   TruyXuatHangHoaTargets).
3. **Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP`** (thêm `'asm'` vào
   whitelist `CK_ReportCatalog_SourceType` — SỬA LỖI THẬT phát hiện ngay
   lúc triển khai, THIẾU BƯỚC NÀY sẽ gặp lỗi "The INSERT statement
   conflicted with the CHECK constraint 'CK_ReportCatalog_SourceType'"
   khi chạy script Bước 5 bên dưới).
4. `cd /opt/Hcrc-report && git pull origin main`
5. `pm2 restart hcrc-rp-server` (báo cáo mới) và `pm2 restart hcrc-etl`
   (trang etl-admin "Tồn min ASM" mới).
6. `cd rp-server && node scripts/seedAsmReport.js` (tạo báo cáo
   `bc-asm`, mặc định menu "Mua hàng").

**Kiểm tra**:
1. etl-admin → "Tồn min ASM" — tải file mẫu, điền vài dòng (Mã điểm
   KHÔNG được là Kho), Nhập — xác nhận ghi thành công, xoá được từng
   dòng/nhiều dòng.
2. Hệ thống → Phân quyền (rp-user): tick `bc-asm` cho vai trò cần xem.
   Vai trò (etl-admin): tick `asm-ton-min-targets` cho vai trò cần khai.
3. Mở báo cáo "ASM" trên rp-user — sheet "ASM (chi tiết)" hiện ĐỦ mọi
   dòng đã khai (không ẩn dòng nào), tô đúng màu Cam/Xanh lá/Đỏ theo công
   thức ở `bc-asm.md`. Sheet "Recap" có đủ 2 khối A/B, số đếm khớp đúng
   dòng chi tiết.

## 14.33 — Sửa lỗi THẬT: job "Tồn kho Chi tiết theo SKU" chạy 50-95 phút/lượt, gây timeout API đối tác `ton-kho`

**Bối cảnh**: xem VERSION.md mục 14.33 + `bc-ton-kho-chi-tiet.md` mục
"4b. ⚠️ SỬA LỖI THẬT bản 14.33" cho đầy đủ nguyên nhân/công thức.
**KHÔNG đổi schema CSDL** — cột `ForceLongTimeout`/`ForceSinglePassExtract`
đã có sẵn từ bản 11.81/11.95, chỉ cần chạy lại 4 script seed để cập
nhật cờ cho job đã tồn tại.

**Các bước** (không có thứ tự bắt buộc trước/sau `git pull`, chỉ cần
pull trước khi chạy script):
1. `cd /opt/Hcrc-report && git pull origin main`
2. Chạy lần lượt 4 lệnh sau (mỗi lệnh chỉ UPDATE 1 dòng đã có trong
   `etl.SyncJobs`, an toàn chạy lại nhiều lần):
   ```
   cd etl
   node scripts/seedTonKhoChiTietSync.js
   node scripts/seedTonKhoGtriNganhHangSync.js
   node scripts/seedMaVachSync.js
   node scripts/seedPmhFullBarcodeSync.js
   ```
3. KHÔNG bắt buộc restart (scheduler ETL tự nạp lại cấu hình job mới
   trong tối đa 60 giây theo đúng cơ chế đã dùng cho `ForceLongTimeout`/
   `ForceSinglePassExtract` ở các job khác) — nhưng nếu muốn chắc chắn áp
   dụng ngay, có thể `pm2 restart hcrc-etl`.

**Kiểm tra** (theo dõi khoảng 15-30 phút sau khi chạy):
1. Chạy SQL trên CSDL HCRC_ETL:
   ```sql
   SELECT TOP 5 j.Name, l.Status, l.RowsProcessed, l.StartedAt, l.FinishedAt,
          DATEDIFF(SECOND, l.StartedAt, l.FinishedAt) AS SoGiayChay
   FROM etl.SyncLog l JOIN etl.SyncJobs j ON j.Id = l.SyncJobId
   WHERE j.Name = N'Tồn kho Chi tiết theo SKU - Live (DSMART16)'
   ORDER BY l.StartedAt DESC;
   ```
   Xác nhận lượt chạy MỚI NHẤT (sau khi deploy) chỉ còn VÀI PHÚT
   (`SoGiayChay` dưới vài trăm giây), KHÔNG còn 3000-5700 giây như
   trước.
2. Theo dõi `pm2 logs hcrc-api-server` (hoặc log API đối tác) — xác
   nhận KHÔNG còn dòng lỗi "Timeout: Request failed to complete in
   15000ms" cho `GET /api/v1/reports/ton-kho/run`.

## 14.32 — BRG Weekly Post: 1 SKU được áp chỉ tiêu RIÊNG cho Mart và MiniMart

**Bối cảnh**: xem VERSION.md mục 14.32 + `bc-brg-weekly-post.md` mục ghi
chú "SKU tách Mart/MiniMart" (bổ sung thêm ở dưới công thức "Chỉ tiêu
theo siêu thị"). **CÓ đổi schema CSDL** (4 cột mới, nullable) — PHẢI
chạy schema **TRƯỚC** khi `git pull`/restart (đúng thứ tự bắt buộc, xem
quy tắc đầu CLAUDE.md — sai thứ tự gây lỗi `Invalid column name`).

**Các bước**:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (chỉ thêm 4 cột mới
   `SoLuongKeHoachMart`/`DoanhThuKeHoachMart`/`SoLuongKeHoachMini`/
   `DoanhThuKeHoachMini` vào `dwh.PromoCampaignSkus`, idempotent qua
   `COL_LENGTH ... IS NULL`, an toàn chạy lại nhiều lần).
2. `cd /opt/Hcrc-report && git pull origin main`
3. `pm2 restart hcrc-rp-server` (đọc/tính báo cáo) và `pm2 restart` đúng
   tiến trình `etl` phục vụ etl-admin (nhập/xuất file chiến dịch — kiểm
   tra tên tiến trình thật bằng `pm2 list`, thường là `hcrc-etl`).

**Kiểm tra**:
1. Vào etl-admin → "Chiến dịch khuyến mãi" → mở 1 chiến dịch → "Nhập/
   xuất file" → nhập file có 2 dòng CÙNG "Mã 10 số" nhưng KHÁC "Áp dụng"
   (1 dòng Mart, 1 dòng MiniMart) — xác nhận KHÔNG còn báo "bị bỏ qua"
   cho 2 dòng này, thay vào đó hiện mục "cảnh báo — KHÔNG loại trừ" báo
   đã gộp.
2. Mở báo cáo "BRG Weekly Post" → sheet "Ma hang" — xác nhận mã hàng vừa
   nhập hiện ĐÚNG "Áp dụng"=All, có số liệu ở 4 cột mới "SL/DT kế hoạch
   MART/Mini (nếu tách riêng)" khớp đúng 2 dòng đã nhập, và "Số lượng/
   Doanh thu kế hoạch" (tổng) = TỔNG 2 phần đó.
3. Chuyển sheet "Theo siêu thị" — xác nhận chỉ tiêu CHỈ chia cho ĐÚNG
   nhóm siêu thị (Mart dùng chỉ tiêu Mart, MiniMart dùng chỉ tiêu
   MiniMart), KHÔNG lẫn giữa 2 nhóm — và "Giá trị tồn" ở siêu thị
   MiniMart tính theo "Giá khuyến mại Mini" (KHÁC giá Mart nếu 2 giá
   khai khác nhau).
4. Xác nhận KHÔNG CÒN Kho nào hiện số liệu (Doanh thu/Tồn kho/Chỉ tiêu)
   khác 0 ở bất kỳ sheet nào của báo cáo "BRG Weekly Post" — kể cả với
   SKU khai thẳng "Áp dụng"="All" (không chỉ SKU tách Mart/MiniMart) —
   đây là lỗi THẬT (Kho từng bị tính lẫn vào) vừa sửa trong bản này.

## 14.31 — Truy xuất hàng hoá: thêm dòng "Tổng cộng" cho sheet "Chi tiết truy xuất"/"Top khách theo mã hàng"

**Bối cảnh**: xem VERSION.md mục 14.31. **KHÔNG đổi schema CSDL** — chỉ
đổi code (`rp-server/lib/truyXuatHangHoaRunner.js`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Kiểm tra**: mở báo cáo "Báo cáo truy xuất hàng hoá" — chọn sheet "Chi
tiết truy xuất" hoặc "Top khách theo mã hàng" — xác nhận dòng cuối cùng
là "Tổng cộng" (chữ đậm), đúng tổng Số lượng/Giá trị (và Số bill ở sheet
"Top khách") của các dòng phía trên — kiểm tra CẢ trên web lẫn file xuất
Excel/PDF.

## 14.30 — Sửa lỗi THẬT — job "Truy xuất hàng hoá - Lịch sử (DSMART16_EOM)" FAILED "Maximum call stack size exceeded"

**Bối cảnh**: xem VERSION.md mục 14.30 + `bc-truy-xuat-hang-hoa.md` mục
3b (bổ sung thêm ở dưới). **KHÔNG đổi schema CSDL** — chỉ đổi code
(`etl/jobs/runSync.js`, `etl/sources/truyXuatHangHoa.js`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-etl`

**Kiểm tra**: ở etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" →
trang "Log" → bấm "Chạy thử" job "Truy xuất hàng hoá - Lịch sử
(DSMART16_EOM)" nhiều lần liên tiếp (mỗi lần cách nhau vài giây, đợi lần
trước chạy xong) — xác nhận: (1) KHÔNG còn lỗi "Maximum call stack size
exceeded"; (2) mỗi lần chạy báo "SUCCESS", watermark (`LastSyncedAt` ở
`etl.SyncState`) tiến thêm ~1 năm; (3) sau ~8 lần chạy, `LastSyncedAt`
tiến gần tới hôm nay — xác nhận bằng SQL:
```sql
SELECT s.LastSyncedAt FROM etl.SyncState s
JOIN etl.SyncJobs j ON j.Id = s.SyncJobId
WHERE j.Name = N'Truy xuất hàng hoá - Lịch sử (DSMART16_EOM)';
```
Sau khi bắt kịp, kiểm tra `dwh.ReportFacts` đã có dữ liệu LỊCH SỬ thật
(không chỉ 18 ngày gần đây):
```sql
SELECT MIN(EventDate), MAX(EventDate), COUNT(*) FROM dwh.ReportFacts
WHERE Domain = 'truy_xuat_hang_hoa';
```

## 14.29 — Đính chính tài liệu bản 14.24 — tên đối tác thật trong api-admin là "Tồn kho", không phải "HCRC Workspace"

**Bối cảnh**: xem VERSION.md mục 14.29. **KHÔNG đổi schema/code CSDL —
chỉ sửa tài liệu** (`deploy/api/api-san-luong-ban-sku-cho-doi-tac.md`).

**Các bước**: `git pull origin main` — không cần restart gì, chỉ là sửa
file `.md`.

**Nếu CHƯA làm bước 5 của bản 14.24** (gán quyền báo cáo cho đối tác):
vào `api-admin` → "Đối tác" → đúng hàng tên **"Tồn kho"** (KHÔNG phải
"HCRC Workspace") → nút "Báo cáo được gọi" → tick "Số lượng bán theo mã
hàng" (`san-luong-ban-sku`).

## 14.28 — Sửa lỗi thiếu GRANT khiến "Báo cáo truy xuất hàng hoá" rỗng dù dữ liệu đã đúng

**Bối cảnh**: xem VERSION.md mục 14.28 + `bc-truy-xuat-hang-hoa.md` mục
"3b. ⚠️ SỬA LỖI bản 14.28". **KHÔNG đổi schema CSDL, KHÔNG đổi code** —
chỉ CẤP THÊM 1 QUYỀN (GRANT) trên CSDL `HCRC_ETL` cho login
`etl_diem_stk_reader` (`etl-db/grants.sql` chỉ cập nhật để đúng với
production, không cần chạy lại file này nếu chỉ chạy đúng 1 câu GRANT
bên dưới).

**Các bước** (chạy NGAY, không cần đợi `git pull`/restart gì — lỗi là
thiếu quyền CSDL, không phải code cũ):
1. Chạy trên CSDL `HCRC_ETL` (SQL Server chứa `etl.TruyXuatHangHoaTargets`):
   ```sql
   GRANT SELECT ON etl.TruyXuatHangHoaTargets TO etl_diem_stk_reader;
   ```
2. `cd /opt/Hcrc-report && git pull origin main` (lấy bản cập nhật
   `etl-db/grants.sql`/tài liệu cho lần dựng server MỚI sau này — KHÔNG
   bắt buộc để khắc phục lỗi ngay, bước 1 đã đủ).
3. KHÔNG cần `pm2 restart` gì — SQL Server áp dụng quyền mới ngay cho
   MỌI truy vấn SAU ĐÓ của login này, kể cả pool kết nối rp-server đang
   mở sẵn.

**Kiểm tra**: mở lại "Báo cáo truy xuất hàng hoá" trên web, bấm "Lọc"
(không cần đổi gì khác) — xác nhận: (1) dropdown "Mã hàng"/"Mã nhà cung
cấp" hiện đủ danh sách thay vì "Không có lựa chọn nào"; (2) sheet "Chi
tiết truy xuất"/"Top khách theo mã hàng" hiện đúng dữ liệu cho khoảng
ngày đang chọn.

## 14.27 — BRG Weekly Post: bỏ "Cập nhật số liệu tới ngày", dùng Ngày bắt đầu/Kết thúc CTKM giống Push Sale

**Bối cảnh**: xem VERSION.md mục 14.27 + `bc-brg-weekly-post.md` mục
"Tiêu đề theo tên chiến dịch". **KHÔNG đổi schema CSDL** — chỉ đổi code
(`rp-server/lib/brgWeeklyPostCore.js`,
`etl/routes/admin/promoCampaigns.js`,
`etl-admin/src/pages/PromoCampaignsPage.jsx`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart` đúng tiến trình `hcrc-etl` VÀ `hcrc-rp-server` (cả 2
   service đều có file đổi).
3. `cd etl-admin && npm run build` rồi copy `dist/` lên đúng nơi Nginx
   phục vụ etl-admin (ô "Cập nhật số liệu tới ngày" đã bị xoá khỏi form
   Sửa/Thêm chiến dịch).

**Kiểm tra**: mở etl-admin → "Chiến dịch khuyến mãi" → bấm "Sửa" 1 chiến
dịch bất kỳ — xác nhận KHÔNG còn ô "Cập nhật số liệu tới ngày". Mở lại
báo cáo "BRG Weekly Post" cho chiến dịch "K02T12Y26 Happy New Year 2027"
(đã gặp sự cố ở bản 14.26) — xác nhận dòng "Thời gian cập nhật số liệu"
trên báo cáo hiện đúng khoảng [Ngày bắt đầu CTKM, hôm nay], không còn
rỗng/ngược thứ tự.

## 14.26 — BRG Weekly Post: sửa lỗi THẬT — "Áp dụng Mart/MiniMart" không lọc Doanh số/Tồn kho thực tế

**Bối cảnh**: xem VERSION.md mục 14.26 + `bc-brg-weekly-post.md` mục công
thức "Chỉ tiêu theo siêu thị". **KHÔNG đổi schema CSDL** — chỉ đổi code
(`rp-server/lib/brgWeeklyPostCore.js`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart` đúng tiến trình `hcrc-rp-server`.

**Kiểm tra**: mở lại báo cáo "BRG Weekly Post" cho 1 chiến dịch có SKU
khai "Áp dụng" = Mart hoặc MiniMart (không phải "All") — sheet "Theo
siêu thị" KHÔNG còn hiện Số lượng/Doanh thu/Tồn kho ở các siêu thị KHÁC
loại chuỗi đã khai (vd SKU "Mart" thì mọi dòng Mini Mart phải = 0) — đối
chiếu lại đúng số liệu chiến dịch "K02T12Y26 Happy New Year 2027" đã báo
lỗi.

## 14.25 — BRG Weekly Post: gộp 2 file upload (SKU + Trọng số siêu thị) thành 1 file, 2 sheet

**Bối cảnh**: xem VERSION.md mục 14.25 + `bc-brg-weekly-post.md` mục 2
("⚠️ File upload bản 14.25"). **KHÔNG đổi schema CSDL** — chỉ đổi code
(`etl/lib/promoCampaignImport.js`, `etl/routes/admin/promoCampaigns.js`,
`etl-admin/src/pages/PromoCampaignsPage.jsx`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart` đúng tiến trình `hcrc-etl` (backend route nằm ở đây).
3. `cd etl-admin && npm run build` rồi copy `dist/` lên đúng nơi Nginx
   phục vụ etl-admin (frontend-only, không cần restart service riêng).

**Lưu ý vận hành**: 6 route cũ (`/:id/skus/export|template|import`,
`/:id/store-weights/export|template|import`) đã BỊ XOÁ HẲN, thay bằng 3
route mới (`/sku-store-weights/template|export|import`) — chỉ etl-admin
tự gọi các route này qua UI, không ảnh hưởng gì bên ngoài (không có đối
tác/script khác gọi trực tiếp các route cũ).

**Kiểm tra**: vào etl-admin → "Chiến dịch khuyến mãi" → mở 1 chiến dịch
đang có sẵn SKU/Trọng số từ trước → bấm "Xuất file" ở khung "Nhập/xuất
file" (nút MỚI DUY NHẤT, không còn 2 nút riêng) → mở file tải về, xác
nhận CÓ ĐỦ 2 sheet "Ma hang"/"Trong so sieu thi" với đúng dữ liệu hiện có
→ sửa thử 1 dòng rồi "Nhập file" lại — xác nhận cả 2 bảng SKU/Trọng số
trên trang đều tự load lại đúng số liệu mới, và (nếu chiến dịch đã có
dòng trọng số từ trước) khối "Tính tự động" bên dưới báo đã tính lại.

## 14.24 — API mới: Số lượng bán theo mã hàng (cho đối tác "HCRC Workspace")

**Bối cảnh**: xem VERSION.md mục 14.24 + `deploy/api/api-san-luong-ban-sku-cho-doi-tac.md`
mục 9. **KHÔNG đổi schema CSDL** — chỉ đổi code
(`api-server/lib/diemStkMapping.js`, `api-server/routes/v1/reports.js`)
+ seed script mới (`api-server/scripts/seedSanLuongBanReport.js`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. Chạy `etl-db/grants.sql` trên SQL Server chứa `etl.DiemStkMapping`
   (bỏ qua nếu `api-server` dùng CHUNG login với "ton-kho"/"gia-ban" rồi).
3. `pm2 restart` đúng tiến trình `api-server`.
4. `cd api-server && node scripts/seedSanLuongBanReport.js` — tạo báo
   cáo `san-luong-ban-sku` trong `api.ReportCatalog`.
5. Vào `api-admin` → "Đối tác" → "HCRC Workspace" → nút "Báo cáo được
   gọi" → tick "Số lượng bán theo mã hàng" (`san-luong-ban-sku`).

**Kiểm tra**: `GET /api/v1/reports/san-luong-ban-sku/run?eventDate[from]=2026-12-01&eventDate[to]=2026-12-18&pageSize=5`
kèm header `X-API-Key` của "HCRC Workspace" — xác nhận có dữ liệu VÀ
không dòng nào thuộc Kho (tra `maDiem` trả về qua "Ánh xạ Điểm - STK_ID",
xác nhận `LoaiChuoi` khác `KHO`).

## 14.23 — Truy xuất hàng hoá: bộ lọc Mã hàng/Mã NCC + sửa thiếu nút Xuất gộp

**Bối cảnh**: xem VERSION.md mục 14.23. **KHÔNG đổi schema CSDL** — chỉ
đổi code (`rp-server/lib/truyXuatHangHoaRunner.js`,
`rp-server/routes/reports.js`, `rp-user/src/modules/reports/ReportsPage.jsx`)
+ `DefinitionJson` của báo cáo (cần chạy lại script seed).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `cd rp-server && node scripts/seedTruyXuatHangHoaReport.js` — BẮT BUỘC,
   thêm 2 filter mới "Mã hàng"/"Mã nhà cung cấp" vào `DefinitionJson` đã
   lưu trong CSDL (chỉ sửa code KHÔNG đủ — DefinitionJson cũ không có 2
   filter này).
3. `pm2 restart hcrc-rp-server`
4. Build lại `rp-user` (`npm run build`) rồi deploy (đổi
   `MULTI_SHEET_EXPORT_REPORT_IDS`).

**Kiểm tra**: mở báo cáo "Báo cáo truy xuất hàng hoá" trên web — (1) nút
"Xuất Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả sheet" PHẢI hiện; (2) ô
lọc "Mã hàng" PHẢI hiện đủ watchlist (kể cả mã mới chưa có bill); (3) ô
lọc "Mã nhà cung cấp" PHẢI chỉ hiện NCC của watchlist, không hiện cả danh
mục NCC công ty; (4) chọn 1 Mã hàng cụ thể — xác nhận MỌI dòng kết quả ở
sheet "Chi tiết truy xuất" đều đúng Mã hàng đã chọn.

## 14.22 — Truy xuất hàng hoá: tự động hoá bước backfill khi thêm mã hàng mới

**Bối cảnh**: xem VERSION.md mục 14.22. **KHÔNG đổi schema CSDL** — chỉ
đổi code (`etl/routes/admin/truyXuatHangHoaTargets.js`,
`etl/jobs/runSync.js` thêm export `effectiveSourceSystem`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-etl`

**Kiểm tra**: etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" → tải
lên file có ÍT NHẤT 1 mã hàng MỚI (chưa từng có) — sau khi nhập xong,
PHẢI thấy dòng "⏳ ... hệ thống ĐÃ TỰ ĐỘNG yêu cầu quét lại lịch sử..."
(không còn dòng "nhờ IT/Dev chạy..." như trước). Kiểm tra trang "Log"
(etl-admin) thấy job "Truy xuất hàng hoá - Live (DSMART16)"/"- Lịch sử
(DSMART16_EOM)" tự chạy ngay sau đó, không cần bấm "Chạy thử" tay.

## 14.21 — Truy xuất hàng hoá: hiện Mã NCC/Tên NCC ngay ở trang etl-admin upload watchlist

**Bối cảnh**: xem VERSION.md mục 14.21 + `bc-truy-xuat-hang-hoa.md` mục
9 (kiểm tra). **KHÔNG đổi schema CSDL, KHÔNG cần resync** — chỉ đổi code
(1 file mới `etl/lib/supplierLookupEtl.js` + route
`etl/routes/admin/truyXuatHangHoaTargets.js` + trang
`etl-admin/src/pages/TruyXuatHangHoaTargetsPage.jsx`).

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-etl`
3. Build lại `etl-admin` (`npm run build`) rồi deploy

**Kiểm tra**: mở etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" —
bảng "Danh sách đã khai" phải hiện thêm 2 cột "Mã NCC"/"Tên NCC" (có giá
trị cho mã hàng đã từng nhập hàng trong 730 ngày gần nhất, "—" cho mã
chưa từng nhập).

---

## 14.20 — Nhập hàng theo mã hàng: suy đoán Mã NCC/Tên NCC cho dòng mã 317 (khuyến mại 0 đồng)

**Bối cảnh**: xem VERSION.md mục 14.20 + đầy đủ công thức ở
`bc-nhap-hang-sku-nganhhang.md` mục 2. **KHÔNG đổi schema CSDL
HCRC_DWH, KHÔNG cần chạy lại script seed nào ở rp-server/etl** — NHƯNG
**CÓ đổi 1 file code `rp-server/lib/supplierLookup.js`** (chặn NCC suy
đoán mới của mã 317 không bị 3 báo cáo khác [Forecast Post/Cảnh báo tồn
kho/Truy xuất hàng hoá] hiểu nhầm là NCC THẬT) — **PHẢI `pm2 restart
hcrc-rp-server`**, không chỉ đổi VIEW là đủ.

**Các bước (ĐÚNG THỨ TỰ)**:
1. DBA chạy lại file `.sql` — "deploy/VIEW DSMART16 (trung tâm)/Thiết
   lập VIEW Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql"
   — trên CSDL `DSMART16` (kiểm tra ngay bằng các câu `SELECT` cuối file,
   đặc biệt 2 câu MỚI ở cuối kiểm tra riêng bản 14.20).
2. `cd /opt/Hcrc-report && git pull origin main`
3. `pm2 restart hcrc-rp-server`

**Kiểm tra**: mở lại "Nhập hàng theo ngành hàng - theo mã hàng", lọc
"Kênh mua" = "Nhập khuyến mại giá 0 đồng (317)" — các dòng mã hàng ĐÃ
TỪNG nhập 133/333 trước đó tại đúng kho phải thấy Mã NCC/Tên NCC có giá
trị (không còn trống).

⚠️ **ẢNH HƯỞNG RESYNC (CHỈ CẦN NẾU MUỐN BACKFILL DỮ LIỆU CŨ)**: dòng
`317` của các ngày ĐÃ đồng bộ trước bản này sẽ KHÔNG tự có NCC mới —
ngày MỚI (từ lúc deploy VIEW) tự động có ngay. Nếu cần NCC cho dữ liệu
317 cũ, chạy `node etl/scripts/resyncNhapHangSkuNganhHangLive.js
--confirm` (script ĐÃ CÓ SẴN từ bản 11.74, chỉ domain Live — vài phút).
**LƯU Ý QUAN TRỌNG (phát hiện qua review độc lập)**: script này XOÁ +
quét lại TOÀN BỘ domain `nhaphang_sku_nganhhang` DÙNG CHUNG — trong lúc
chạy, Mã NCC/Tên NCC sẽ TẠM TRỐNG không chỉ ở báo cáo này mà CẢ Ở
**Forecast Post**, **Cảnh báo tồn kho**, và **Truy xuất hàng hoá** (cùng
đọc qua `supplierLookup.js`) — nên chạy ngoài giờ cao điểm, báo trước
cho người xem 3 báo cáo đó, xem chi tiết `bc-nhap-hang-sku-nganhhang.md`
mục 2.

---

## 14.19 — Nhập hàng theo mã hàng: đổi tên "Giá vốn"→"Giá nhập" + thêm cột "Giá vốn hàng nhập" bình quân gia quyền

**Bối cảnh**: xem VERSION.md mục 14.19 + đầy đủ nghiệp vụ/công thức ở
`bc-nhap-hang-sku-nganhhang.md` mục 1.2. **KHÔNG đổi schema CSDL, KHÔNG
cần resync** — nhưng **PHẢI chạy lại 1 script seed sau khi deploy code**
(không chỉ `git pull` + `pm2 restart` là đủ, vì `DefinitionJson` của báo
cáo này lưu CỨNG trong CSDL `app.ReportCatalog`, chỉ đổi code KHÔNG tự
cập nhật lại tên/cấu hình cột).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-rp-server`
3. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js` —
   ghi đè lại `DefinitionJson` (đổi tên cột + thêm cột "Giá vốn hàng
   nhập" mới) vào báo cáo `bc-nhap-hang-sku-nganhhang` đã có sẵn trong
   CSDL.

**Kiểm tra**: mở lại "Báo cáo nhập hàng theo ngành hàng - theo mã hàng"
— phải thấy cột "Giá nhập" (trước đây tên "Giá vốn", công thức không
đổi) VÀ cột "Giá vốn hàng nhập" MỚI (số GIỐNG NHAU ở mọi dòng cùng 1 mã
hàng, khác "Giá nhập" thay đổi theo từng dòng).

---

## 14.18 — Sửa lỗi "lọc/xuất ra mã không ra tên" (Forecast Post, Push Sale, DIO theo ngành hàng)

**Bối cảnh**: xem VERSION.md mục 14.18. **KHÔNG đổi schema CSDL, KHÔNG
cần chạy script nào** — chỉ sửa code hiển thị (cách fallback khi không
tra được tên) ở `rp-server/lib/forecastPostRunner.js`,
`rp-server/lib/pushSaleCore.js`, `rp-server/lib/dioNganhHangRunner.js`.

**Các bước**:
1. `cd /opt/Hcrc-report && git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Kiểm tra**: mở lại Forecast Post (sheet "Chi tiết theo siêu thị") ở
đúng chiến dịch đã thấy lỗi — mã hàng nào CHƯA tra được tên nay hiện
"Không có tên hàng trên hệ thống" (không còn lặp lại mã hàng ở cả 2 cột
"Mã hàng"/"Tên hàng"). Tương tự với Push Sale ("Tên hàng") và DIO theo
ngành hàng ("Tên ngành hàng").

---

## 14.17 — Báo cáo mới: "Báo cáo truy xuất hàng hoá" (phòng MKT)

**Bối cảnh**: xem VERSION.md mục 14.17 + đầy đủ nghiệp vụ/công thức ở
`bc-truy-xuat-hang-hoa.md`. **CÓ ĐỔI SCHEMA CSDL (CẢ 2 CSDL) — PHẢI chạy
schema TRƯỚC khi git pull/restart**.

**Các bước triển khai (ĐÚNG THỨ TỰ)**:
1. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (bảng MỚI
   `etl.TruyXuatHangHoaTargets` — an toàn chạy lại nhiều lần).
2. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (thêm `'truyXuatHangHoa'`
   vào CHECK constraint `CK_ReportCatalog_SourceType` — an toàn chạy lại
   nhiều lần).
3. Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Truy xuất hàng
   hoá - Chi tiết bán lẻ (Script A+B, DSMART16 + DSMART16_EOM).sql" —
   CẢ Script A (trên `DSMART16`) VÀ Script B (trên `DSMART16_EOM`).
4. `git pull origin main`
5. `cd etl && node scripts/seedTruyXuatHangHoaSync.js` (tạo 2 job đồng
   bộ Live + Lịch sử).
6. `cd rp-server && node scripts/seedTruyXuatHangHoaReport.js` (tạo báo
   cáo `bc-truy-xuat-hang-hoa` vào menu "Báo cáo MKT").
7. `pm2 restart hcrc-etl hcrc-rp-server`
8. Build lại `etl-admin` (`npm run build`) rồi deploy — trang MỚI "Truy
   xuất hàng hoá — Mã hàng theo dõi".
9. Vào etl-admin → "Vai trò" → gán quyền menu `truy-xuat-hang-hoa-targets`
   cho vai trò admin/IT phụ trách nhập watchlist (PHẢI làm thủ công, menu
   mới không tự có quyền).
10. Vào etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" → tải lên
    danh sách Mã hàng cần theo dõi — BẮT BUỘC, báo cáo rỗng nếu bỏ qua.
11. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem báo cáo
    `bc-truy-xuat-hang-hoa` cho đúng vai trò (phòng MKT) — mặc định KHÔNG
    ai xem được, kể cả admin (báo cáo chứa dữ liệu khách hàng cá nhân).

**Kiểm tra sau triển khai**: xem đầy đủ mục 4 (8 bước) trong
`bc-truy-xuat-hang-hoa.md`.

## 14.16 — Đồng bộ Điểm khách hàng - Push: sửa lỗi bỏ sót khách đổi điểm TRONG CÙNG 1 ngày

**Bối cảnh**: xem VERSION.md mục 14.16 + chi tiết đầy đủ ở "deploy/VIEW
BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng - Push
(Loyalty_SYNC).md". **CÓ ĐỔI SCHEMA CSDL — PHẢI chạy schema TRƯỚC khi
git pull/restart** (sai thứ tự gây lỗi tương tự sự cố bản 12.25 — job sẽ
lỗi SQL ngay khi tìm bảng `etl.CsPointLastPushed` chưa tồn tại).

**Các bước triển khai (ĐÚNG THỨ TỰ)**:
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN (thêm bảng MỚI
   `etl.CsPointLastPushed` — an toàn chạy lại nhiều lần, KHÔNG xoá/đổi dữ
   liệu đã có).
2. `git pull origin main`
3. `pm2 restart hcrc-etl`

**KHÔNG cần restart `hcrc-rp-server`/`hcrc-api-server`** (job này chỉ
chạy trong tiến trình `hcrc-etl`).

**Kiểm tra sau triển khai**: xem đầy đủ mục 4 trong file tài liệu trên —
tóm tắt nhanh: cho 1 khách TEST đổi điểm 2 lần TRONG CÙNG 1 ngày, xác
nhận `Loyalty_SYNC.dbo.HCRC_CSPOINT` ghi THÊM dòng mới cho CẢ 2 lần
(không chỉ lần đầu — đúng lỗi vừa sửa); đồng thời xác nhận chạy job
nhiều lần liên tiếp khi điểm CHƯA đổi KHÔNG tạo thêm dòng trùng.

## 14.15 — Forecast Post: thêm Mã NCC/Tên NCC (cả 2 sheet) + cột HOT (sheet "Chi tiết theo siêu thị")

**Bối cảnh**: xem VERSION.md mục 14.15. **KHÔNG đổi schema CSDL, KHÔNG
cần resync, KHÔNG cần chạy lại seed script** — chỉ đổi cách TÍNH TOÁN ở
tầng ứng dụng (JS), không đổi VIEW/domain/ETL/cấu trúc sheet đã đăng ký.

**Các bước triển khai (ĐÚNG THỨ TỰ) — CHỈ CẦN UP CODE**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Kiểm tra sau triển khai**: mở "Báo cáo Forecast Post" ở 1 chiến dịch đã
có Chỉ tiêu — sheet "Ma hang" phải hiện thêm 2 cột Mã NCC/Tên NCC (có
giá trị với mã hàng có nhập hàng gần đây, trống nếu không); sheet "Chi
tiết theo siêu thị" phải hiện thêm cột HOT (khớp đúng giá trị HOT đã
khai ở sheet "Ma hang"/Targets của cùng mã hàng đó).

## 14.14 — Top 200 Sale: tách 2 sheet gộp Mart+Minimart thành 4 sheet riêng

**Bối cảnh**: xem VERSION.md mục 14.14. **KHÔNG đổi schema CSDL, KHÔNG
cần resync** — nhưng CẦN chạy lại 1 script seed (xem bước 3 dưới đây,
BẮT BUỘC, không phải tuỳ chọn).

**Các bước triển khai (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`
3. `cd rp-server && node scripts/seedTop200SaleReport.js` — BẮT BUỘC,
   refresh lại danh sách "Chọn sheet" đã lưu trong
   `app.ReportCatalog.DefinitionJson` — thiếu bước này, web vẫn chỉ hiện
   đúng 2 sheet cũ dù code backend đã đổi.

**Kiểm tra sau triển khai**: mở báo cáo "Báo cáo Top 200 sale" → ô "Chọn
sheet" phải hiện ĐỦ 4 lựa chọn ("Top 200 doanh thu cao nhất — Mart/—
Minimart", "Top số 200 SL cao nhất — Mart/— Minimart") — chọn 1 sheet
"— Mart", xác nhận các cột siêu thị CHỈ hiện Mart, không lẫn Minimart nào.

## 14.13 — Doanh thu MTD theo kế hoạch: "Bán lẻ"/"B2B" ở đầu bảng không còn trừ/cộng "B2B trong lẻ"

**Bối cảnh**: xem VERSION.md mục 14.13. **KHÔNG đổi schema CSDL, KHÔNG
cần resync** — chỉ đổi cách tính ở tầng ứng dụng (JS).

**Các bước triển khai**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Kiểm tra sau triển khai**: mở báo cáo "Doanh thu MTD theo kế hoạch" →
sheet "Theo dõi doanh thu" → chọn 1 siêu thị CÓ số ở khối "Doanh số B2B
trong lẻ" (vd mã 255) → xác nhận "Thực đạt (MTD) — Bán lẻ" + "Thực đạt
(MTD) — B2B" ở đầu bảng KHÔNG CÒN cộng/trừ đúng khoản "Doanh số B2B
trong lẻ — Thực đạt M" của dòng đó nữa (so với trước bản này) — khối
"Thực đạt bán lẻ khi trừ B2B trong lẻ" cuối bảng vẫn hiện số ĐÃ trừ như
cũ.

## 14.12 — Doanh thu MTD theo kế hoạch: thêm 3 dòng "Tổng cộng" (M/M-1/Y-1) cho sheet "Mã hàng B2B trong bán lẻ"

**Bối cảnh**: xem VERSION.md mục 14.12. **KHÔNG đổi schema CSDL, KHÔNG
cần resync** — chỉ đổi cách tính ở tầng ứng dụng (JS).

**Các bước triển khai**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Kiểm tra sau triển khai**: mở báo cáo "Doanh thu MTD theo kế hoạch" →
chọn sheet "Mã hàng B2B trong bán lẻ" → cuộn xuống cuối bảng, xác nhận
có đúng 3 dòng "Tổng cộng" (tô đậm) ứng với Hiện tại (M)/Kỳ trước (M-1)/
Cùng kỳ năm trước (Y-1), số liệu khớp đúng tổng cộng dồn (Số lượng/Giá
trị) của các dòng chi tiết cùng kỳ ở trên nó.

## 14.11 — Nhập hàng theo (ngành hàng/mã hàng): thêm giao dịch 317 (khuyến mại giá 0đ) + cột Giá vốn

**Bối cảnh**: xem VERSION.md mục 14.11. **CÓ đổi dữ liệu nguồn (2 VIEW
DSMART16) + CẦN resync 2 domain** — thứ tự BẮT BUỘC dưới đây, KHÔNG được
đảo (chạy VIEW TRƯỚC khi git pull/restart, giống quy định đã có từ sự cố
bản 12.25).

**Các bước triển khai (theo ĐÚNG thứ tự)**:
1. DBA chạy LẠI (CREATE OR ALTER, an toàn chạy lại nhiều lần) trên CSDL
   `DSMART16`:
   - `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Nhập
     hàng theo Ngành hàng (DSMART16 trung tâm).sql`
   - `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng theo Mã
     hàng-Ngành hàng (DSMART16 trung tâm).sql`
2. `git pull origin main`
3. `pm2 restart hcrc-etl` + `pm2 restart hcrc-rp-server`
4. Chạy (cập nhật lại `MeasureColumnsJson` của 4 job đã có — an toàn
   chạy lại, KHÔNG tạo job trùng):
   ```
   node etl/scripts/seedNganhHangSync.js [--with-history]
   node etl/scripts/seedNhapHangSkuNganhHangSync.js
   ```
5. Chạy (cập nhật lại `DefinitionJson` — thêm cột/bộ lọc mới vào 2 báo cáo):
   ```
   node rp-server/scripts/seedNganhHangReports.js
   node rp-server/scripts/seedNhapHangSkuNganhHangReport.js [menuCode]
   ```
6. ⚠️ **PHẢI resync cả 2 domain** (dữ liệu lịch sử sẽ KHÔNG tự có mã
   317 — watermark chỉ quét TIẾN):
   ```
   node etl/scripts/resyncNhapHangNganhHangLive.js --confirm
   node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm
   ```
   (2 script NÀY ĐÃ CÓ SẴN từ bản 11.74/11.88, dùng lại NGUYÊN VẸN —
   KHÔNG phải domain "Doanh thu cuối ngày" nên không thuộc diện phải
   cảnh báo/xác nhận riêng theo quy định CLAUDE.md, nhưng vẫn nên báo
   trước cho người xem báo cáo biết số liệu "Nhập hàng theo ngành
   hàng"/"...theo mã hàng" sẽ tạm trống/thiếu vài phút trong lúc chạy).

**Cách kiểm tra**: mở "Nhập hàng theo ngành hàng" — phải thấy cột "Thực
nhập — KM giá 0đ (317)" mới; mở "Nhập hàng theo ngành hàng - theo mã
hàng" — phải thấy "Kênh mua" có thêm lựa chọn "Nhập khuyến mại giá 0
đồng (317)" và cột "Giá vốn" mới (ra ≈0 ở các dòng mã 317, đúng bản
chất). Đối chiếu tổng "Giá trị nhập" giữa 2 báo cáo cho CÙNG 1 ngày vẫn
PHẢI khớp TUYỆT ĐỐI như trước.

## 14.10 — Forecast Post + Top 200 Sale: cache dữ liệu nặng theo request, sửa timeout "Xuất gộp tất cả sheet"

**Bối cảnh**: xem VERSION.md mục 14.10. **KHÔNG đổi schema CSDL** —
chỉ sửa/thêm code `rp-server/lib/forecastPostRunner.js`/
`rp-server/lib/top200SaleRunner.js`/`rp-server/routes/reports.js` + file
mới `rp-server/lib/reportHeavyDataCache.js`.

**Các bước triển khai (CHỈ cần up code)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: mở Forecast Post (hoặc Top 200 Sale), bấm "Xuất Excel
gộp tất cả sheet" (hoặc "Xuất PDF gộp tất cả sheet") — phải xuất xong
nhanh hơn hẳn so với trước (không còn timeout ở 600000ms/10 phút), file
xuất ra vẫn đủ cả 2 sheet với số liệu đúng.

## 14.9 — Forecast Post: bỏ fallback ×1.5-trung-bình-mã-khác cho "nền" đặt hàng

**Bối cảnh**: xem VERSION.md mục 14.9. **KHÔNG đổi schema CSDL** — chỉ
sửa code `rp-server/lib/forecastPostCore.js` + `rp-server/lib/forecastPostRunner.js`
+ tài liệu `bc-forecast-post.md`.

**Các bước triển khai (CHỈ cần up code)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: mở báo cáo Forecast Post, chọn 1 chiến dịch có mã hàng
CHƯA từng bán (vd hàng mới/hàng mùa vụ) — cột "Số lượng dự kiến phải đặt
hàng trước ngày khuyến mại" phải hiện **"—"** (không còn ra số lớn suy từ
mã hàng khác như trước).

## 14.8 — Sửa lỗi thật: thiếu ReportId trong MULTI_SHEET_EXPORT_REPORT_IDS

**Bối cảnh**: xem VERSION.md mục 14.8. **KHÔNG đổi schema CSDL** — chỉ
sửa code frontend `rp-user/src/modules/reports/ReportsPage.jsx`.

**Các bước triển khai (CHỈ cần build + up code)**:
1. `git pull origin main`
2. `cd rp-user && npm run build` (build lại frontend, tạo `dist/` mới)
3. Copy `dist/` mới lên đúng nơi Nginx phục vụ `rp-user` (ghi đè bản cũ)

**Cách kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" — phải
thấy đủ 2 nút "Xuất Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả sheet"
bên cạnh "Xuất Excel"/"Xuất PDF" thường.

## 14.7 — Đồng bộ Điểm khách hàng: chỉ INSERT, không xoá/update

**Bối cảnh**: xem VERSION.md mục 14.7. **KHÔNG đổi schema CSDL** — chỉ
sửa code `etl/jobs/pushCsPointSync.js`.

**Các bước triển khai (CHỈ cần up code)**:
1. `git pull origin main`
2. `pm2 restart hcrc-etl`

**Cách kiểm tra**: sau khi restart, đợi 1 khách có điểm thay đổi, chạy
`SELECT TOP 20 * FROM Loyalty_SYNC.dbo.HCRC_CSPOINT ORDER BY LAST_UPDATE DESC;`
— dòng mới nhất phải có `ACTION='insert'`, dòng cũ của khách đó (nếu có)
vẫn còn nguyên, không bị xoá.

## 14.6 — Doanh thu MTD theo kế hoạch: thêm sheet "Mã hàng B2B trong bán lẻ"

**Bối cảnh**: xem VERSION.md mục 14.6 + `bc-doanhthu-mtd-ke-hoach.md` mục
2k. **CÓ đổi schema DSMART16** (thêm cột vào 1 VIEW) — PHẢI làm ĐÚNG THỨ
TỰ sau, KHÔNG đảo ngược:

**Các bước triển khai (theo đúng thứ tự)**:
1. Chạy **Script A** (trên CSDL `DSMART16`) VÀ **Script B** (trên CSDL
   `DSMART16_EOM`) của file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập
   VIEW Đơn hàng SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql"
   — file đã sửa cả 2 script + stored procedure
   `sp_HCRC_RebuildDonHangSkuCaoGiaTriView` (thêm cột `TenHang`/`SoBill`/
   `SoLuong`).
2. `git pull origin main`
3. `node etl/scripts/seedDonHangSkuCaoGiaTriSync.js [--with-history]`
   (chạy trên server có `etl/` — đổi cấu hình cột đồng bộ; thêm
   `--with-history` nếu server đã có Script B).
4. `node etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js --confirm`
   (backfill 3 cột mới cho dữ liệu CŨ — tạm trống "B2B trong lẻ" ở cả 2
   sheet trong lúc chạy, vài phút tới vài chục phút — domain này KHÔNG
   thuộc nhóm "doanh thu cuối ngày" được bảo vệ đặc biệt, nhưng vẫn nên
   chạy ngoài giờ cao điểm).
5. `pm2 restart hcrc-rp-server`
6. `pm2 restart hcrc-etl` (áp dụng cấu hình sync job mới từ bước 3).

**Cách kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" →
đổi bộ lọc "Chọn sheet" sang "Mã hàng B2B trong bán lẻ" → kiểm tra 1 mã
hàng đã biết chắc có đơn B2B trong lẻ thật trong tháng, thấy đủ Tên mặt
hàng/Số bill/Siêu thị giao dịch (không trống, trừ đơn đồng bộ TRƯỚC khi
resync xong bước 4).

## 14.5 — Top 200 Sale: đổi nhãn cột chỉ số đối ngược toàn chuỗi

**Bối cảnh**: xem VERSION.md mục 14.5. **KHÔNG đổi schema CSDL** — chỉ
sửa code `rp-server/lib/top200SaleRunner.js` (đổi chữ hiển thị 2 cột).

**Các bước triển khai (CHỈ cần up code)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: vào Top 200 Sale — sheet doanh thu có cột "Số lượng
bán toàn chuỗi", sheet số lượng có cột "Doanh thu bán toàn chuỗi".

## 14.4 — Top 200 Sale: thêm cột chỉ số đối ngược toàn chuỗi

**Bối cảnh**: xem VERSION.md mục 14.4 + `bc-top-200-sale.md` mục 1.
**KHÔNG đổi schema CSDL** — chỉ sửa code `rp-server/lib/top200SaleRunner.js`.

**Các bước triển khai (CHỈ cần up code, KHÔNG có thứ tự bắt buộc)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: vào báo cáo "Top 200 Sale" — sheet "Top 200 doanh thu
cao nhất" phải có cột "Số lượng toàn chuỗi" ngay sau "Tên mặt hàng";
sheet "Top số 200 SL cao nhất" phải có cột "Doanh thu toàn chuỗi".

## 14.3 — Sửa lỗi thật: Forecast Post "Tồn kho ngày TODAY" luôn trống

**Bối cảnh**: xem VERSION.md mục 14.3 cho đầy đủ nguyên nhân (cùng lớp
lỗi bản 14.2, khác file). **KHÔNG đổi schema CSDL** — chỉ sửa code
`rp-server/lib/forecastPostCore.js`.

**Các bước triển khai (CHỈ cần up code, KHÔNG có thứ tự bắt buộc)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: vào báo cáo Forecast Post, chọn 1 chiến dịch đã có
Chỉ tiêu Mã hàng — cột "Tồn kho ngày TODAY" (cả sheet "Ma hang" lẫn "Chi
tiết theo siêu thị") PHẢI hiện số, không còn trống.

## 14.2 — Sửa lỗi thật: Top 200 Sale cột tồn kho mỗi siêu thị luôn trống

**Bối cảnh**: xem VERSION.md mục 14.2 cho đầy đủ nguyên nhân. **KHÔNG
đổi schema CSDL** — chỉ sửa code `rp-server/lib/top200SaleRunner.js`.

**Các bước triển khai (CHỈ cần up code, KHÔNG có thứ tự bắt buộc)**:
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server`

**Cách kiểm tra**: vào báo cáo "Top 200 Sale" (bất kỳ sheet nào), bấm
"Lọc" với 1 khoảng ngày có dữ liệu bán hàng — cột tồn kho của từng siêu
thị PHẢI hiện số (hoặc tô đỏ nếu ≤ 0), KHÔNG còn trống toàn bộ.

## 14.1 — Forecast Post: lọc Mart/Minimart + loại trừ Kho + đổi công thức đặt hàng + mở rộng 3 cột Tồn kho sang sheet "Ma hang"

**Bối cảnh**: xem VERSION.md mục 14.1 + `bc-forecast-post.md` mục 1.2/1.3
cho đầy đủ nghiệp vụ. **CÓ đổi schema CSDL** (thêm cột, an toàn với dữ
liệu đã nhập — guard `IF COL_LENGTH(...) IS NULL`).

**Các bước, ĐÚNG THỨ TỰ** (schema TRƯỚC code — sai thứ tự sẽ gặp lỗi
`Invalid column name` ngay khi mở trang "Chiến dịch Forecast Post"/báo cáo
Forecast Post):
1. `git pull origin main`.
2. **Chạy LẠI `dwh/schema.sql` trên CSDL `HCRC_DWH` TRƯỚC KHI restart bất
   kỳ service nào** — tự thêm 4 cột `ApDungMart`/`MaDiemLoaiTruMart`/
   `ApDungMinimart`/`MaDiemLoaiTruMinimart` vào CẢ `dwh.ForecastPostTargets`
   LẪN `dwh.ForecastPostPricing`.
3. `pm2 restart hcrc-etl` (route admin đổi) + `pm2 restart hcrc-rp-server`
   (báo cáo đổi).
4. Build lại `etl-admin` (trang "Chiến dịch Forecast Post" hiện thêm 4
   cột mới + đoạn giải thích Mart/Minimart) VÀ `rp-user` (sheet "Ma hang"
   hiện thêm 3 cột cuối) rồi deploy cả 2.
5. **KHÔNG cần resync/backfill gì** — dữ liệu Chỉ tiêu CŨ tự hiểu 4 cột
   mới là NULL/trống (= không lọc thêm gì, giữ nguyên hành vi cũ); "luôn
   loại Kho" áp dụng ngay cho MỌI chiến dịch mà không cần cấu hình.
6. Admin tải lại file mẫu/file xuất MỚI NHẤT trước khi nhập tiếp lần sau
   (file mẫu CŨ thiếu 4 cột mới sẽ bị báo lỗi "thiếu cột" khi nhập — đúng
   chủ ý, tránh ghi đè nhầm).
7. Chiến dịch nào đang mở sẵn trên trình duyệt cần bấm "Lọc" lại (hoặc F5).

**Cách kiểm tra nhanh**: mở 1 chiến dịch đang có dữ liệu — sheet "Ma hang"
phải thấy thêm 3 cột cuối (Tồn kho/Sản lượng bán đến ngày KM/Số lượng dự
kiến đặt hàng, tiêu đề kèm đúng ngày); thử 1 dòng "Áp dụng Mart"="All" ở
sheet "Chi tiết theo siêu thị" — chỉ bung ra đúng các điểm MART, không có
Minimart lẫn Kho; bất kỳ dòng nào khác (kể cả CHƯA điền 4 cột mới) cũng
không được có dòng nào ứng với Kho.

---

## 14.0 — Sửa lỗi thật: tên nhóm con/báo cáo dài bị cắt trên điện thoại

**Bối cảnh**: xem VERSION.md mục 14.0 (đổi số từ "13.10" — xem ghi chú sửa số ở VERSION.md). Rule CSS chung `button {
white-space: nowrap }` khiến chip nhóm con/thẻ báo cáo (bản 13.9) không
xuống dòng được, bị `.app-shell { overflow-x: hidden }` cắt mất trên điện
thoại. **KHÔNG đổi schema CSDL** (chỉ sửa `rp-user/src/styles.css`).

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. Build lại `rp-user` rồi deploy `dist/`.

**Cách kiểm tra**: mở trang "Báo cáo" trên điện thoại, vào tab có tên
nhóm con/báo cáo DÀI (vd "Báo cáo Mua hàng") — chữ phải tự xuống dòng
trong chip/thẻ, KHÔNG còn bị cắt mất phần cuối.

## 13.9 — Trang Báo cáo đổi sang tab ngang + màu cam/navy sáng hơn

**Bối cảnh**: xem VERSION.md mục 13.9. Thay sidebar cây dọc (bản 13.2)
bằng tab ngang 4 nhóm lớn + panel full-width (theo demo artifact đã
duyệt), đồng thời đổi `--accent` cam sáng hơn + `--nav-bg` navy sáng hơn.
**KHÔNG đổi schema CSDL, KHÔNG đổi phân quyền/API** (chỉ sửa
`rp-user/src/modules/reports/ReportsPage.jsx`, `styles.css`,
`components/LoginHeroIllustration.jsx`).

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. Build lại `rp-user` (`npm run build` trong thư mục `rp-user`) rồi
   deploy đúng theo quy trình hiện có (copy `dist/` vào nơi Nginx phục vụ).

**Cách kiểm tra**: mở trang "Báo cáo" — thấy 4 tab ngang ở đầu trang
(KHÔNG còn sidebar dọc bên trái); bấm 1 tab xổ xuống panel full chiều
rộng; nhóm CÓ nhóm con (vd "Báo cáo kinh doanh") hiện hàng chip, nhóm
TOÀN báo cáo rời (vd "Báo cáo MKT") hiện thẳng lưới thẻ, KHÔNG có chip
thừa. Màu cam (nút/tab active) sáng hơn, sidebar chính + trang Đăng nhập
navy sáng hơn tông cũ.

## 13.8 — Đính chính Forecast Post: "Tổng 15 ngày cao nhất" (bỏ chia 15) + bung "All" thành từng siêu thị thật

**Bối cảnh**: xem VERSION.md mục 13.8. 2 lỗi: (1) cột "TB 15 ngày cao
nhất" chia nhầm cho 15 (ra bình quân/ngày thay vì tổng 15 ngày), đổi tên
thành "Tổng 15 ngày cao nhất"; (2) sheet "Chi tiết theo siêu thị" hiện
literal "All"/"Tất cả siêu thị (trừ ...)" thay vì bung từng dòng/Mã Điểm
thật. **KHÔNG đổi schema CSDL, KHÔNG cần sửa `.env`** (chỉ sửa
`rp-server/lib/forecastPostCore.js`/`forecastPostRunner.js` + 1 dòng help
text `etl-admin/src/pages/ForecastPostCampaignsPage.jsx`).

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. (Không bắt buộc) Build lại `etl-admin` nếu muốn cập nhật help text ở
   trang "Chiến dịch Forecast Post" cho khớp tên cột mới — không ảnh
   hưởng số liệu nếu bỏ qua bước này.

**Cách kiểm tra**: mở báo cáo Forecast Post — (1) sheet "Ma hang": cột
"Tổng 15 ngày cao nhất" của cùng 1 mã hàng PHẢI ≥ cột "TB 15 ngày"; (2)
sheet "Chi tiết theo siêu thị": 1 mã hàng cấu hình "Mã ST = All" PHẢI
hiện NHIỀU dòng — 1 dòng/mã Điểm thật (đối chiếu `etl.DiemStkMapping`),
KHÔNG còn dòng nào ghi literal "All"/"Tất cả siêu thị (trừ ...)".

## 13.7 — Đính chính bản 13.4: trả lại đúng khoá tra tồn kho Top 200 Sale (mã nội bộ, không phải mã hiển thị)

**Bối cảnh**: xem VERSION.md mục 13.7. Bản 13.4 sửa SAI (đoán không kiểm
chứng) — bản này sửa lại cho ĐÚNG, đã xác minh bằng SQL thật. **KHÔNG đổi
schema CSDL, KHÔNG cần sửa `.env`, KHÔNG cần build lại frontend** (chỉ
sửa `rp-server/lib/top200SaleRunner.js`).

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở Top 200 Sale, bấm "Lọc" — các cột siêu thị PHẢI
hiện số tồn kho cho đúng mã hàng bạn đã xác nhận có tồn kho (vd
"1001290535" ở siêu thị mã điểm "001"/STK "10011").

---

## 13.6 — Sửa lỗi hiệu năng Forecast Post: tách lại truy vấn OR thành 2 câu song song

**Bối cảnh**: xem VERSION.md mục 13.6. **KHÔNG đổi schema CSDL, KHÔNG
cần sửa `.env`, KHÔNG cần build lại frontend** (chỉ sửa
`rp-server/lib/forecastPostCore.js`).

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: mở Forecast Post, chọn chiến dịch đã dùng để test 504
trước đó, bấm "Lọc" — PHẢI ra số liệu trong vài chục giây đến vài phút
(không còn đợi gần 10 phút rồi báo 504). Nếu vẫn chậm/504, báo lại kèm
đúng thời gian đã đợi (xem số giây ở nút "Đang lọc...") để tiếp tục điều
tra đúng hướng.

## 13.5 — Thêm bộ đếm giây cho màn hình "Đang tải..." lúc F5/mở lại app

**Bối cảnh**: xem VERSION.md mục 13.5. **KHÔNG đổi schema CSDL, KHÔNG
cần sửa `.env`.**

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. Build lại frontend rp-user: `cd rp-user && npm install && npm run
   build` (đổi `RequireMenuAccess.jsx`).
3. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra**: F5 lại trang bất kỳ — nếu màn hình "Đang tải..." xuất
hiện, phải kèm số giây (vd "Đang tải... 2s").

---

## 13.4 — Sửa Top 200 Sale 100% cột tồn kho rỗng (sai khoá tra cứu) + bộ đếm giây trang Báo cáo

**Bối cảnh**: xem VERSION.md mục 13.4. **KHÔNG đổi schema CSDL, KHÔNG
cần sửa `.env`.**

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. Build lại frontend rp-user: `cd rp-user && npm install && npm run
   build` (đổi `ReportsPage.jsx` — bộ đếm giây).
3. `pm2 restart hcrc-rp-server`.

**Cách kiểm tra sau khi deploy xong**:
- Mở báo cáo "Top 200 sale", bấm "Lọc" với 1 khoảng ngày có dữ liệu —
  các cột siêu thị PHẢI hiện số tồn kho (hoặc để trống nếu đúng là chưa
  có dữ liệu tồn kho cho siêu thị đó), KHÔNG còn trống trơn ở MỌI cột
  như trước.
- Vào trang "Báo cáo", đổi qua lại giữa các báo cáo trong menu cây — dòng
  "Đang tải báo cáo..."/"Đang tải danh mục báo cáo..."/"Đang tải..." (nếu
  có xuất hiện) PHẢI kèm số giây, vd "Đang tải báo cáo... 3s".

---

## 13.3 — Sửa timeout SQL thật (90s) cho Forecast Post/Top 200 Sale — pool riêng 10 phút

**Bối cảnh**: xem VERSION.md mục 13.3. **KHÔNG đổi schema CSDL, KHÔNG
cần sửa `.env`** — chỉ cần `git pull` + restart.

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

(Không cần build frontend — chỉ sửa code backend.)

**Cách kiểm tra sau khi deploy xong**:
- Mở báo cáo "Forecast Post" hoặc "Top 200 sale", chọn khoảng ngày RỘNG
  (vd 3-7 ngày, nhiều mã hàng) rồi bấm "Lọc" — KHÔNG còn báo lỗi
  "Timeout: Request failed to complete in 90000ms" ở Hệ thống → Log dù
  phải đợi vài phút (tối đa 10 phút trước khi bị cắt).
- Nếu vẫn còn CHẬM (gần/quá 5 phút) nhưng KHÔNG còn báo lỗi timeout nữa —
  đây là vấn đề TỐC ĐỘ truy vấn (khác với lỗi timeout này), báo lại để
  tiếp tục tối ưu (xem Task #105).

---

## 13.2 — Trang "Báo cáo" đổi sang menu cây + trang quản lý Nhóm con

**Bối cảnh**: xem VERSION.md mục 13.2. CÓ đổi schema CSDL (bảng mới
`app.ReportCatalogSubGroups` + cột `app.ReportCatalog.SubGroupId`) —
**PHẢI chạy schema TRƯỚC khi** `git pull`/restart.

**Các bước triển khai, ĐÚNG THỨ TỰ**:
1. Chạy `rp-db/schema.sql` trên CSDL **HCRC_RP** (tạo bảng
   `app.ReportCatalogSubGroups` + cột `SubGroupId`).
2. `git pull origin main`.
3. Build lại frontend rp-user: `cd rp-user && npm install && npm run
   build` (đổi route/component mới).
4. `pm2 restart hcrc-rp-server`.
5. **Chạy 1 lần** `node rp-server/scripts/seedReportCatalogSubGroups.js`
   (từ thư mục `rp-server/`) — tạo sẵn các nhóm con + gán báo cáo hiện có
   vào đúng nhóm (xem danh sách đầy đủ ở VERSION.md mục 13.2). KHÔNG chạy
   bước này thì trang "Báo cáo" vẫn hoạt động bình thường, chỉ là CHƯA có
   nhóm con nào (mọi báo cáo hiện thẳng dưới nhóm lớn, giống trước đây).

**Cách kiểm tra sau khi deploy xong**:
- Vào trang "Báo cáo" — thấy menu cây bên sidebar trái (desktop) thay vì
  Tab + dropdown cũ. Bấm "Báo cáo Mua hàng" (sau khi chạy script seed ở
  bước 5) — thấy 4 nhóm con ("Doanh thu & nhập hàng theo ngành hàng",
  "Giá & khuyến mại", "Đơn đặt hàng / nhập hàng", "Báo cáo chung") bên
  trong, bấm 1 báo cáo bất kỳ mở đúng báo cáo đó ngay.
- Vào Hệ thống → Biểu mẫu → tab "Nhóm con báo cáo" — thấy danh sách nhóm
  con đã tạo kèm số báo cáo trong từng nhóm.
- Mở 1 báo cáo bất kỳ ở tab "Báo cáo" (Biểu mẫu), bấm Sửa — thấy thêm ô
  "Nhóm con" ngay dưới "Trang báo cáo".

**Lưu ý bảo mật đi kèm bản này** (xem chi tiết VERSION.md mục 13.2) — đã
SIẾT CHẶT thêm 1 lớp kiểm tra quyền (nhóm menu) cho việc xem/chạy/xuất
báo cáo qua URL/link trực tiếp — nếu phát hiện có người dùng/vai trò nào
đột nhiên KHÔNG còn xem được 1 báo cáo nào đó sau khi deploy bản này
(trước đó vẫn xem được), rất có thể vai trò đó đã bị thu hồi quyền vào
ĐÚNG NHÓM MENU chứa báo cáo đó từ trước (chỉ còn sót quyền xem riêng báo
cáo) — vào Hệ thống → Phân quyền, cấp lại đúng quyền vào nhóm menu tương
ứng cho vai trò đó.

---

## 13.1 — Thêm script bảo trì index định kỳ cho Data Warehouse

**Bối cảnh**: xem VERSION.md mục 13.1. Chỉ THÊM 1 file mới
`deploy/bao-tri-index-data-warehouse.sql` — KHÔNG đổi code/schema nào.

**Các bước triển khai**:
1. `git pull origin main` — chỉ cần kéo code về để có file script, KHÔNG
   cần `pm2 restart` gì (không đổi code đang chạy).
2. Script này KHÔNG tự chạy — người dùng tự mở SSMS, kết nối CSDL
   `HCRC_DWH`, mở file `deploy/bao-tri-index-data-warehouse.sql`, bấm F5
   để chạy TAY khi cần (không có cron/tự động hoá).

**Khi nào chạy**: định kỳ 1-2 tháng/lần, NGOÀI GIỜ CAO ĐIỂM (đêm/cuối
tuần) — script không xoá/sửa dữ liệu (chỉ REORGANIZE/REBUILD index, an
toàn tuyệt đối về dữ liệu) nhưng bước REBUILD có thể khoá bảng tạm thời
nếu SQL Server không hỗ trợ `ONLINE=ON`. Không có cơ chế tự nhắc — người
dùng tự đặt lịch nhớ (vd lịch máy tính/điện thoại).

**Cách kiểm tra sau khi chạy**: xem tab Messages trong SSMS — script tự
in tiến trình từng index + dòng tổng kết cuối cùng ("HOÀN TẤT... không
có lỗi nào" hoặc liệt kê số lỗi nếu có index nào bị bỏ qua do khoá/lỗi).

---

## 13.0 — Forecast Post: gộp 2 câu truy vấn thành 1 (giảm tải CSDL)

**Bối cảnh**: xem VERSION.md mục 13.0. KHÔNG đổi schema CSDL — chỉ đổi
code `rp-server/lib/forecastPostCore.js`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Lưu ý quan trọng**: bản này CHƯA giải quyết dứt điểm việc chậm của Top
200 Sale/Forecast Post — chỉ là 1 phần tối ưu an toàn (giảm ~một nửa số
câu truy vấn). Nguyên nhân LỚN NHẤT nghi ngờ (thiếu cột trong INCLUDE của
2-3 index trên `dwh.ReportFacts`) cần CHẠY THÊM 1 script ALTER INDEX
riêng trên CSDL — xem cảnh báo + đề xuất cụ thể đã gửi trong chat, CHƯA
chạy tự động, chờ xác nhận người dùng về thời điểm (tránh giờ cao điểm).

---

## 12.99 — "Cảnh báo hàng tồn": tự động tra Nhà cung cấp, sắp lại cột Tên hàng

**Bối cảnh**: xem VERSION.md mục 12.99. KHÔNG đổi schema CSDL — chỉ đổi
code `rp-server/lib/stockAlertRunner.js`, `rp-server/lib/supplierLookup.js`
(mới), `rp-server/lib/forecastPostCore.js`, `rp-server/lib/
stockAlertThresholdsUpload.js`, `etl/lib/stockAlertThresholdsImport.js`,
`etl-admin/src/pages/StockAlertThresholdsPage.jsx`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (bắt buộc — đổi `lib/stockAlertRunner.js`/
   `lib/supplierLookup.js`/`lib/forecastPostCore.js`).
3. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin` (đổi
   trang "Cảnh báo hàng tồn", chỉ đổi 1 dòng ghi chú).

**Kiểm tra**: tải lại file mẫu "Cảnh báo hàng tồn" (etl-admin hoặc
rp-user) — cột "Tên hàng" nằm ngay cạnh "Mã hàng". Mở báo cáo "Cảnh báo
hàng tồn" trên rp-user — cột "Nhà cung cấp" hiện đúng NCC thật dù không
khai gì ở cột đó khi upload ngưỡng.

---

## 12.98 — Sửa trang "Biểu mẫu" không sửa được báo cáo dùng runner riêng

**Bối cảnh**: xem VERSION.md mục 12.98. KHÔNG đổi schema CSDL — chỉ đổi
code `rp-server/routes/reportCatalog.js`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra**: Hệ thống → Biểu mẫu → mở sửa 1 báo cáo dùng runner riêng (vd
`bc-ke-hoach-nhap-hang`) → đổi "Nhóm menu" sang nhóm đúng → Lưu → không
còn báo lỗi "sourceType phải là một trong: ..." nữa, và báo cáo vẫn chạy
ra đúng số liệu như trước (SourceType thật không bị đổi).

---

## 12.97 — Đồng bộ Điểm khách hàng: giới hạn số thẻ/lượt, chuẩn bị backfill an toàn

**Bối cảnh**: xem VERSION.md mục 12.97. KHÔNG đổi schema CSDL — chỉ đổi
code `etl/jobs/pushCsPointSync.js`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl`.
3. **CHỈ SAU KHI muốn bắt đầu backfill toàn bộ lịch sử** (không bắt buộc
   phải làm ngay) — chạy SQL sau trên CSDL HCRC_ETL:
   ```sql
   UPDATE etl.SyncState
   SET LastSyncedAt = '1970-01-01'
   WHERE SyncJobId = (SELECT Id FROM etl.SyncJobs WHERE Name = N'Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)');
   ```

**Kiểm tra sau deploy**: nếu đã chạy bước 3, theo dõi `HCRC_CSPOINT` tăng
dần đều theo thời gian (không cần tăng ngay lập tức — mỗi lượt cron 2
phút chỉ thêm tối đa ~1000 khách). Kiểm tra log `pm2 logs hcrc-etl` thấy
dòng "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)" chạy SUCCESS đều đặn,
không lỗi liên tục.

---

## 12.96 — Top 200 Sale + Forecast Post: sửa lỗi THẬT "Không có dữ liệu" — STK_ID đệm khoảng trắng

**Bối cảnh**: xem VERSION.md mục 12.96. KHÔNG đổi schema CSDL, KHÔNG cần
resync dữ liệu lịch sử — chỉ sửa code đọc dữ liệu, áp dụng ngay cho dữ
liệu đã đồng bộ từ trước.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**:
- Top 200 Sale → bấm "Lọc" với bất kỳ khoảng ngày nào → phải ra đúng
  danh sách mã hàng (không còn "Không có dữ liệu" nếu khoảng ngày đó thực
  sự có doanh thu).
- Forecast Post → mở lại chiến dịch K01T01Y27 (hoặc bất kỳ chiến dịch
  nào) → cột "TB 15 ngày"/"TB 15 ngày cao nhất" phải có số (không còn
  trống), MIỄN LÀ Chỉ tiêu (Giá bán/Giá KM...) đã nhập đúng cho chiến
  dịch đó (nếu Chỉ tiêu vẫn trống, xem lại bản 12.92 — cần nhập lại dữ
  liệu Chỉ tiêu cho chiến dịch đó qua etl-admin).

---

## 12.95 — Top 200 Sale: thêm log chẩn đoán TẠM THỜI

**Bối cảnh**: xem VERSION.md mục 12.95. KHÔNG đổi schema/logic — chỉ thêm
1 dòng ghi log tạm thời để chẩn đoán.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Sau khi deploy**: bấm "Lọc" báo cáo Top 200 Sale (3 ngày 13-15/12,
ngưỡng=1) 1 lần, rồi chạy `pm2 logs hcrc-rp-server --lines 50 --nostream`
tìm dòng bắt đầu `[DEBUG TẠM top200Sale]` — gửi NGUYÊN VĂN dòng đó lại
để tiếp tục chẩn đoán. Dòng log này sẽ được XOÁ ở bản kế tiếp.

---

## 12.94 — Forecast Post: tối ưu hiệu năng sheet "Chi tiết theo siêu thị"

**Bối cảnh**: xem VERSION.md mục 12.94. KHÔNG đổi schema CSDL, KHÔNG đổi
API, KHÔNG đổi giao diện — chỉ đổi code
`rp-server/lib/forecastPostCore.js`/`forecastPostRunner.js`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở lại đúng chiến dịch Forecast Post từng chạy
chậm — chọn sheet "Chi tiết theo siêu thị" (hoặc "Xuất Excel gộp tất cả
sheet") — số liệu từng dòng (SL bán/Doanh số TB 15 ngày/TB 15 ngày cao
nhất) phải GIỮ NGUYÊN y hệt trước khi deploy (đã đối chiếu bằng test tự
động trước khi merge, không đổi công thức), chỉ nhanh hơn rõ rệt.

**Lưu ý**: đây là bước tối ưu ĐẦU TIÊN — nếu vẫn còn chậm/504 với chiến
dịch rất nhiều mã hàng, báo lại để tiếp tục tối ưu thêm (Task #99 chưa
đóng hẳn).

---

## 12.93 — Trang "Báo cáo": sửa lỗi chuyển tab chậm/trống dropdown "Chọn báo cáo"

**Bối cảnh**: xem VERSION.md mục 12.93. KHÔNG đổi schema CSDL, KHÔNG đổi
API — chỉ đổi code frontend `rp-user/src/modules/reports/ReportsPage.jsx`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-user && npm run build`.

(Không cần restart service nào — chỉ build lại frontend tĩnh.)

**Kiểm tra sau deploy**: vào trang "Báo cáo", bấm qua lại nhiều lần giữa 4
tab (Kinh doanh/Vận hành/Mua hàng/MKT) — ô "Chọn báo cáo" phải hiện đúng
danh sách NGAY LẬP TỨC mỗi lần đổi tab, không còn khoảng trống/chờ như
trước.

---

## 12.92 — Forecast Post: sửa lỗi NULL đè dữ liệu + "Mã ST loại trừ" | Top 200 Sale: nút xuất gộp sheet | Form báo cáo: thiếu menu MKT

**Bối cảnh**: xem VERSION.md mục 12.92. **CÓ đổi schema CSDL** (thêm cột
`dwh.ForecastPostPricing.MaDiemLoaiTru`) — **PHẢI chạy TRƯỚC `git
pull`/restart**.

**Các bước**:
1. Chạy LẠI `dwh/schema.sql` trên CSDL `HCRC_DWH` — tự thêm cột
   `MaDiemLoaiTru` vào `dwh.ForecastPostPricing` (an toàn, không xoá/đổi
   kiểu cột cũ, không ảnh hưởng dữ liệu đã nhập).
2. `git pull origin main`.
3. `pm2 restart hcrc-etl` (route admin `forecastPostCampaigns.js` đổi) +
   `pm2 restart hcrc-rp-server` (`forecastPostCore.js`/`forecastPostRunner.js`
   đổi).
4. Build lại `etl-admin` (`cd etl-admin && npm run build`) — trang "Chiến
   dịch Forecast Post" đổi cột hiển thị Pricing + kiểm tra header chặt
   hơn khi nhập.
5. Build lại `rp-user` (`cd rp-user && npm run build`) — nút "Xuất Excel/
   PDF gộp tất cả sheet" ở Top 200 Sale + menu "Báo cáo MKT" ở form "Biểu
   mẫu báo cáo" (Hệ thống → Biểu mẫu báo cáo).

**QUAN TRỌNG — KHÔNG có trong bước deploy code, cần IT/DBA tự tay làm
RIÊNG (xem "LƯU Ý" ở VERSION.md mục 12.92)**: nâng biến môi trường
`DWH_REQUEST_TIMEOUT_MS` trong file `.env` của `rp-server` từ `90000` lên
`600000`, rồi `pm2 restart hcrc-rp-server` — đây là nguyên nhân THẬT của
lỗi "Failed to fetch"/ETIMEOUT khi lọc Top 200 Sale/Forecast Post với
khoảng ngày rộng, KHÔNG sửa được bằng code ở phiên bản thư viện `mssql`
hiện tại (xem giải thích đầy đủ ở VERSION.md).

**Nếu chiến dịch Forecast Post nào từng dính lỗi "thiếu header"** (nhập
nhầm file mẫu cũ khiến Giá/Scheme/HOT của Targets bị xoá về trống) —
admin cần vào lại "Chiến dịch Forecast Post", tải file hiện tại (nút
"Xuất Excel"), kiểm tra đủ cột, điền lại rồi nhập lại.

**Kiểm tra sau khi deploy xong**:
- Nhập thử 1 file Forecast Post thiếu 1 cột Chỉ tiêu bất kỳ → hệ thống
  báo lỗi rõ ràng ngay, KHÔNG cho nhập (trước đây nhập "thành công" âm
  thầm xoá dữ liệu cũ).
- Sheet "Chi tiet sieu thi" nhập 1 dòng Mã ST="All" + Mã ST loại trừ="1
  vài điểm" → báo cáo Forecast Post hiện đúng "Tất cả siêu thị (trừ ...)".
- Báo cáo Top 200 Sale → thấy đủ 4 nút: "Xuất Excel"/"Xuất PDF"/"Xuất
  Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả sheet".
- Hệ thống → Biểu mẫu báo cáo → sửa 1 báo cáo bất kỳ → ô "Menu" thấy đủ 4
  lựa chọn (Kinh doanh/Vận hành/Mua hàng/MKT).

---

## 12.91 — Top 200 Sale: loại hẳn "Kho" khỏi cột siêu thị + xếp hạng

**Bối cảnh**: xem VERSION.md mục 12.91. KHÔNG đổi schema CSDL, KHÔNG đổi
DefinitionJson — chỉ đổi code `rp-server/lib/top200SaleRunner.js`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở "Báo cáo Top 200 sale" — đếm số cột siêu thị
= đúng 34 (KHÔNG còn cột "Kho Trung tâm BRG"/"BRG Retail Center").

---

## 12.90 — Gộp Lọc + Xuất file + thêm bộ đếm giây lúc chạy báo cáo

**Bối cảnh**: xem VERSION.md mục 12.90. KHÔNG đổi schema CSDL, KHÔNG đổi
code backend (`rp-server`) — chỉ đổi code frontend `rp-user`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-user && npm run build`.
3. KHÔNG cần restart service nào (file tĩnh, phục vụ qua Nginx —
   `pm2 restart` chỉ cần cho `rp-server`/`etl`, không áp dụng ở bản này).

**Kiểm tra sau deploy**: mở bất kỳ báo cáo nào trên web (vd "Báo cáo
Forecast Post") — PHẢI thấy nút "Xuất Excel"/"Xuất PDF" hiện NGAY, không
cần bấm "Lọc" trước; bấm "Lọc" hoặc "Xuất" ở báo cáo chạy chậm (Forecast
Post/Top 200 Sale) — PHẢI thấy vòng xoay + số giây tăng dần cạnh chữ
"Đang lọc.../Đang xuất...".

---

## 12.89 — Sửa lỗi THẬT trên production: trùng lặp dữ liệu điểm khách hàng đẩy sang đối tác (Loyalty_SYNC)

**Bối cảnh**: xem VERSION.md mục 12.89. KHÔNG đổi schema CSDL — chỉ đổi
code `etl/jobs/pushCsPointSync.js`. **QUAN TRỌNG**: nguyên nhân gốc thật
sự KHÔNG nằm ở code (là quyền SQL Server) — chỉ sửa code mà KHÔNG cấp
đúng quyền ở bước 2 dưới đây thì job VẪN tiếp tục FAILED.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. **Nhờ DBA cấp quyền SELECT** trên `dbo.HCRC_CSPOINT` (CSDL
   `Loyalty_SYNC`, server BRSERV-DBTG) cho tài khoản đang dùng ở Nguồn dữ
   liệu etl-admin "BRSERV-DBTG - Loyalty_SYNC" (trước đó tài khoản này
   chỉ có INSERT/DELETE) — ví dụ lệnh DBA chạy trên CSDL Loyalty_SYNC:
   `GRANT SELECT ON dbo.HCRC_CSPOINT TO <tên tài khoản>;`
3. `pm2 restart hcrc-etl`.

**Dọn dữ liệu CŨ đã lỡ trùng** (code mới chỉ chặn KHÔNG cho trùng THÊM từ
lúc deploy, KHÔNG tự dọn dòng trùng có từ trước) — chạy trên CSDL
`Loyalty_SYNC`, SAU KHI đã deploy xong bước 1-3 ở trên:
```sql
-- Xem trước những CUST_ID đang bị trùng (để biết quy mô trước khi xoá)
SELECT CUST_ID, COUNT(*) AS SoDongTrung
FROM dbo.HCRC_CSPOINT
GROUP BY CUST_ID
HAVING COUNT(*) > 1
ORDER BY SoDongTrung DESC;

-- Dọn — CHỈ GIỮ LẠI dòng LAST_UPDATE mới nhất của mỗi CUST_ID, xoá các
-- dòng trùng còn lại (an toàn — dòng giữ lại luôn có POINT MỚI NHẤT)
;WITH Ranked AS (
  SELECT ID, CUST_ID,
         ROW_NUMBER() OVER (PARTITION BY CUST_ID ORDER BY LAST_UPDATE DESC, ID DESC) AS rn
  FROM dbo.HCRC_CSPOINT
)
DELETE FROM dbo.HCRC_CSPOINT
WHERE ID IN (SELECT ID FROM Ranked WHERE rn > 1);
```

**Kiểm tra sau deploy**:
1. Vào etl-admin → Đồng bộ → job "Đồng bộ Điểm khách hàng - Push
   (Loyalty_SYNC)" → bấm "Chạy thử" — PHẢI báo thành công (không còn lỗi
   "SELECT permission was denied").
2. Chạy lại câu `SELECT CUST_ID, COUNT(*) ... HAVING COUNT(*) > 1` ở
   trên vài phút sau — PHẢI ra RỖNG (không còn khách nào bị trùng dòng
   mới phát sinh).

---

## 12.88 — Sửa lỗi THẬT trên production: "Failed to fetch" ở nút "Lọc" báo cáo Top 200 sale

**Bối cảnh**: xem VERSION.md mục 12.88. KHÔNG đổi schema CSDL — chỉ đổi
code `rp-server` + cấu hình Nginx (`deploy/nginx.conf`).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. Mở `deploy/nginx.conf` THẬT trên server, tìm đúng block
   `location ~ ^/api/reports/(bc-forecast-post)/run$` đang có — SỬA lại
   đúng regex MỚI từ file vừa pull
   (`^/api/reports/(bc-forecast-post|bc-top-200-sale)/run$`), KHÔNG đổi
   gì khác trong block đó. `sudo nginx -t` kiểm tra cú pháp, rồi
   `sudo systemctl reload nginx` (KHÔNG cần restart hẳn, reload đủ).
3. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở báo cáo "Báo cáo Top 200 sale", chọn dải
ngày rộng (vd 4-6 tuần) như lúc gặp lỗi, bấm "Lọc" — PHẢI ra kết quả
(hoặc "Không có dữ liệu" đúng nghĩa, KHÔNG còn "Failed to fetch") dù
phải đợi lâu hơn bình thường vài chục giây.

---

## 12.87 — Dọn mục 1 nghiệp vụ cho TOÀN BỘ tài liệu `bc-*.md` đã có

**Bối cảnh**: xem VERSION.md mục 12.87. KHÔNG đổi schema CSDL, KHÔNG đổi
code/hành vi báo cáo nào — thuần sửa 21 file tài liệu `.md` ở gốc repo.

**Các bước (ĐÚNG THỨ TỰ)**: chỉ cần `git pull origin main` — không cần
build lại gì, không cần restart service nào (tài liệu không được code
đọc trực tiếp lúc chạy, trừ "Hỏi đáp AI" đọc file tại chỗ mỗi lần hỏi —
không cần restart để nhận nội dung mới).

**Kiểm tra sau deploy**: mở vài file đã sửa (vd `bc-ton-kho-0.md`,
`bc-canh-bao-ton.md`, `bc-doanh-thu-tong-hop-hcrc.md`) — mục 1 "Báo cáo
này làm gì" PHẢI có đủ công thức/giải thích bằng lời cho mọi cột, không
còn phải lục mục 2 kỹ thuật hay các đoạn "Bản X.Y" rải rác mới hiểu được
báo cáo tính như thế nào.

---

## 12.86 — Forecast Post: thu gọn 2 bảng Chỉ tiêu ở etl-admin + dọn lại tài liệu nghiệp vụ

**Bối cảnh**: xem VERSION.md mục 12.86. KHÔNG đổi schema CSDL, KHÔNG đổi
logic tính toán — chỉ đổi giao diện `etl-admin` (thu gọn 2 bảng Chỉ tiêu)
+ sắp xếp lại `bc-forecast-post.md` (không đổi nội dung công thức).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd etl-admin && npm run build`.
3. `pm2 restart hcrc-etl`.

**Kiểm tra sau deploy**: vào etl-admin → "Chiến dịch Forecast Post" → mở
1 chiến dịch — 2 bảng "1. Chỉ tiêu Mã hàng"/"2. Giá/Scheme KM" PHẢI hiện
THU GỌN mặc định (chỉ thấy dòng tiêu đề), bấm vào tiêu đề PHẢI mở ra đúng
bảng + nút "Xoá hàng loạt" (nếu có chọn dòng) của đúng phần đó.

---

## 12.85 — Forecast Post: đổi "Chỉ tiêu" sang Giá/KM/Scheme theo mã hàng + 3 cột Tồn kho/Đặt hàng

**Bối cảnh**: xem VERSION.md mục 12.85. CÓ đổi schema CSDL (thêm cột
MỚI, NULLABLE vào `dwh.ForecastPostTargets`) — PHẢI chạy schema TRƯỚC khi
`git pull`/restart, đúng quy tắc thứ tự bắt buộc (xem sự cố bản 12.25 ở
đầu file này) — dù cột mới là NULLABLE (ít rủi ro hơn 12.25), vẫn làm
đúng thứ tự để code mới không đọc nhầm cột chưa tồn tại.

**Các bước (ĐÚNG THỨ TỰ)**:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (idempotent — chỉ thêm 6
   cột `GiaBan/GiaKM/SchemeKM/MaHangTangKem/Hot/DonViSanPham` vào
   `dwh.ForecastPostTargets` nếu CHƯA có, bỏ qua nếu đã chạy rồi).
2. `git pull origin main`.
3. `cd etl-admin && npm run build` (trang "Chiến dịch Forecast Post" đổi
   cột bảng Chỉ tiêu).
4. `cd rp-user && npm run build` (không bắt buộc — bảng DataTable render
   theo cấu hình chung, nhưng build lại cho chắc, khớp quy ước thường
   làm khi đổi cột báo cáo).
5. `pm2 restart hcrc-etl hcrc-rp-server`.

**Lưu ý dữ liệu cũ**: các chiến dịch Forecast Post đã nhập Chỉ tiêu
TRƯỚC bản 12.85 (SL/Doanh số/Lợi nhuận dự kiến) KHÔNG tự chuyển đổi sang
6 cột mới — 3 cột cũ vẫn còn nguyên trong CSDL (không xoá) nhưng KHÔNG
còn hiển thị/nhập được qua UI mới. Admin cần tải lại mẫu Excel "Ma hang"
MỚI và nhập lại Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản
phẩm cho các chiến dịch đang chạy.

**Kiểm tra sau deploy**: vào etl-admin → "Chiến dịch Forecast Post" →
mở 1 chiến dịch → tab "Chỉ tiêu (Ma hang)" → PHẢI thấy cột Giá bán/Giá
KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị sản phẩm (không còn SL/Doanh
số/Lợi nhuận dự kiến). Tải mẫu Excel mới, điền thử 1 dòng, upload lại —
PHẢI lưu đúng. Mở báo cáo "Forecast Post" trên rp-user, sheet "Chi tiết
theo siêu thị" — PHẢI thấy thêm 3 cột cuối "Tồn kho ngày TODAY"/"Sản
lượng bán đến ngày khuyến mại"/"Số lượng dự kiến phải đặt hàng trước
ngày khuyến mại" có số liệu (không phải toàn bộ "—" — nếu TOÀN BỘ "—" ở
cột Tồn kho dù chắc chắn có tồn kho thật, báo lại ngay).

---

## 12.84 — Top 200 Sale: ngưỡng "tối thiểu N siêu thị" tự điều chỉnh được

**Bối cảnh**: xem VERSION.md mục 12.84. KHÔNG đổi schema CSDL — chỉ đổi
`DefinitionJson` của báo cáo `bc-top-200-sale` (chạy lại script seed).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedTop200SaleReport.js` (hoặc kèm
   đúng tham số menuCode nếu trước đó đã chạy khác `reports-van-hanh`) —
   script tự UPDATE `DefinitionJson`, không tạo trùng báo cáo.
3. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở báo cáo "Báo cáo Top 200 sale" — PHẢI thấy
thêm 1 ô lọc mới "Mã hàng phải bán ở tối thiểu bao nhiêu siêu thị...".
Để trống bấm "Lọc" — tiêu đề hiện "...— Tối thiểu 8 siêu thị có bán"
(đúng mặc định cũ). Nhập `2` bấm "Lọc" lại — tiêu đề đổi thành "...— Tối
thiểu 2 siêu thị có bán" và danh sách mã hàng (nếu trước đó "Không có dữ
liệu") phải xuất hiện nhiều hơn — nếu VẪN "Không có dữ liệu" dù đã hạ về
2 hoặc 0, báo lại ngay — nguyên nhân khi đó KHÔNG phải do ngưỡng này.

---

## 12.83 — Cache danh mục báo cáo theo menu (tiếp tục giảm độ trễ "chuyển báo cáo")

**Bối cảnh**: xem VERSION.md mục 12.83. KHÔNG đổi schema CSDL — chỉ sửa
code `rp-server` (tiếp nối đúng hướng bản 12.82).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: bấm qua lại giữa các tab menu ("Báo cáo kinh
doanh"/"Báo cáo vận hành"/"Báo cáo MKT"...) vài lần liên tiếp trong vòng 1
phút — danh sách "Chọn báo cáo" hiện ra nhanh hơn rõ rệt từ lần bấm thứ 2
trở đi. Vào "Biểu mẫu" tạo/sửa/xoá 1 báo cáo xong, quay lại trang Báo cáo
bấm đúng tab chứa báo cáo đó — PHẢI thấy đúng thay đổi NGAY LẬP TỨC (không
phải chờ tới 60 giây). **Lưu ý riêng cho báo cáo tạo bằng
`node scripts/seed*.js`** (không qua trang "Biểu mẫu"): có thể cần đợi tối
đa 60 giây hoặc `pm2 restart hcrc-rp-server` lại 1 lần nữa mới hiện trong
danh sách — xem lưu ý ở VERSION.md mục 12.83.

---

## 12.82 — Cache định nghĩa báo cáo 60 giây (giảm độ trễ "chuyển báo cáo")

**Bối cảnh**: xem VERSION.md mục 12.82. KHÔNG đổi schema CSDL — chỉ sửa
code `rp-server`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở 1 báo cáo, chuyển sang báo cáo khác rồi quay
lại báo cáo cũ trong vòng 1 phút — bộ lọc hiện ra nhanh hơn rõ rệt so với
trước (không còn round-trip CSDL cho `DefinitionJson`). Vào "Biểu mẫu"
sửa 1 báo cáo, lưu lại, mở ngay báo cáo đó lên xem — PHẢI thấy đúng thay
đổi vừa lưu NGAY LẬP TỨC (không phải chờ tới 60 giây).

---

## 12.81 — Sửa lỗi THẬT: thiếu `'top200Sale'` trong CHECK constraint `CK_ReportCatalog_SourceType`

**Bối cảnh**: xem VERSION.md mục 12.81. Hướng dẫn bản 12.80 bên dưới ghi
SAI "KHÔNG đổi schema CSDL" — bản NÀY sửa đúng thứ tự. Nếu bạn ĐÃ chạy
`node scripts/seedTop200SaleReport.js` ở bản 12.80 và gặp lỗi
`CK_ReportCatalog_SourceType` — làm theo 2 bước dưới đây để chạy lại
thành công, KHÔNG cần làm lại các bước khác của 12.80 (pm2
restart/build/phân quyền vẫn giữ nguyên như đã làm, nếu đã làm).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (an toàn chạy lại nhiều
   lần, chỉ thêm giá trị còn thiếu vào CHECK constraint).
3. `cd rp-server && node scripts/seedTop200SaleReport.js` — chạy lại,
   lần này sẽ qua (báo "Đã tạo báo cáo..." thay vì lỗi constraint).

**Kiểm tra sau deploy**: lệnh ở bước 3 chạy xong KHÔNG còn báo lỗi
`CK_ReportCatalog_SourceType`.

---

## 12.80 — Báo cáo mới "Báo cáo Top 200 sale" (`bc-top-200-sale`)

**Bối cảnh**: xem VERSION.md mục 12.80 + `bc-top-200-sale.md`. **Hướng dẫn
gốc dưới đây ghi SAI "KHÔNG đổi schema CSDL" — xem bản 12.81 ngay trên để
sửa đúng thứ tự (PHẢI chạy `rp-db/schema.sql` TRƯỚC bước 2 dưới đây).**

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedTop200SaleReport.js` — tạo báo cáo
   `bc-top-200-sale` vào menu "Vận hành" (đổi menu: truyền tham số, vd
   `node scripts/seedTop200SaleReport.js reports-mkt`).
3. `pm2 restart hcrc-rp-server`.
4. Build lại `rp-user` (`npm run build`) rồi deploy như quy trình thường
   (có sửa `DataTable.jsx` — thêm khả năng tô đỏ ô "tồn kho ≤0").
5. Vào Hệ thống → Phân quyền, gán quyền xem báo cáo `bc-top-200-sale` cho
   đúng vai trò cần dùng — mặc định KHÔNG ai xem được.
6. Kiểm tra `etl.DiemStkMapping` đã khai đủ `MaStkMoi` cho MỌI siêu thị
   đang hoạt động — siêu thị nào chưa khai sẽ KHÔNG hiện cột trong báo
   cáo này.

**Kiểm tra sau deploy**: mở báo cáo, xác nhận có đủ cột theo đúng số siêu
thị đang hoạt động, ô tồn kho ≤0 tô đỏ (cả web lẫn Excel/PDF xuất ra), và
"Xuất Excel gộp nhiều sheet" ra đúng 1 file có cả 2 sheet.

---

## 12.79 — Đổi tên hiển thị báo cáo `bc-ton-kho-0`

**Bối cảnh**: xem VERSION.md mục 12.79. KHÔNG đổi schema CSDL — CHỈ sửa
code (comment/text hiển thị) + chạy lại 1 script để cập nhật tên đã lưu
trong CSDL.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedTopZeroStockReport.js` — cập nhật lại
   `Title`/`DefinitionJson.title` trong `app.ReportCatalog` (script cũ
   chạy lại AN TOÀN, không tạo trùng — khớp theo ReportId để UPDATE).
3. `pm2 restart hcrc-rp-server`, `pm2 restart hcrc-etl` (etl-admin có đổi
   text ở trang "Danh sách hàng Core").
4. Build lại `rp-user`/`etl-admin` (`npm run build` ở mỗi thư mục) rồi
   deploy file tĩnh như quy trình thường (trang "Hướng dẫn" rp-user/
   "Danh sách hàng Core" etl-admin có đổi text).

**Kiểm tra sau deploy**: menu/tiêu đề báo cáo trên rp-user hiện đúng tên
mới "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)".

---

## 12.78 — Sửa lỗi THẬT: "Top bán chạy đang tồn kho = 0" xếp hạng toàn chuỗi (thay vì từng chi nhánh)

**Bối cảnh**: xem VERSION.md mục 12.78. KHÔNG đổi schema CSDL — CHỈ sửa
code `rp-server` + tài liệu.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở báo cáo "Top bán chạy đang tồn kho = 0" —
bảng có thêm cột "Tổng SL bán (cả chuỗi)" (ngay sau Tên hàng), cột cũ đổi
tên thành "Số lượng bán (trong kỳ, chi nhánh này)"; bộ lọc đổi tên thành
"Số lượng Mã hàng hiển thị (toàn chuỗi)". Thử đổi bộ lọc này — số DÒNG
hiển thị có thể KHÁC hẳn (thường NHIỀU hơn) so với trước, vì giờ giới hạn
số MÃ HÀNG chứ không giới hạn số dòng.

---

## 12.77 — Forecast Post: đổi hẳn sang TB 15 ngày/TB 15 ngày cao nhất (cả 2 sheet)

**Bối cảnh**: xem VERSION.md mục 12.77. KHÔNG đổi schema CSDL, không đổi
cấu hình Nginx — CHỈ sửa code `rp-server` + tài liệu.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở báo cáo Forecast Post — sheet "Ma hang" không
còn "Kỳ trước liền kề"/"Kỳ trước nữa", thay bằng "TB 15 ngày"/"TB 15 ngày
cao nhất" (đủ 3 cột con SL bán/Doanh số/Lợi nhuận mỗi nhóm); sheet "Chi
tiết theo siêu thị" có thêm nhóm "TB 15 ngày cao nhất" (2 cột SL bán/
Doanh số) bên cạnh "TB 15 ngày" cũ.

---

## 12.76 — Sửa lỗi THẬT "Tổng cộng" Báo cáo thu hồi Voucher ra số gấp đôi

**Bối cảnh**: xem VERSION.md mục 12.76. KHÔNG đổi schema CSDL, không đổi
cấu hình Nginx — CHỈ sửa code `rp-server/lib/voucherThuHoiRunner.js` (lỗi
tính toán JS, khác hẳn lỗi bản 12.75).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: xuất lại báo cáo ở đúng khoảng ngày đã nghi ngờ
sai trước đây — cộng tay cột "Giá trị" ở sheet chi tiết, PHẢI khớp CHÍNH
XÁC với dòng "Tổng cộng" (không còn cao gấp đôi); số voucher ở "Tổng cộng
(N voucher)" PHẢI đúng bằng số dòng chi tiết thật (= tổng 3 dòng "Loại"
cộng lại).

---

## 12.75 — Sửa lỗi THẬT "double voucher" ở Báo cáo thu hồi Voucher

**Bối cảnh**: xem VERSION.md mục 12.75. KHÔNG đổi schema CSDL, KHÔNG đổi
cấu hình Nginx — CHỈ sửa code `rp-server/lib/voucherThuHoiRunner.js`
(khử trùng dòng do 2 job ETL "Live"/"Lịch sử" cùng ghi domain
`voucher_thu_hoi`).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp lại `voucherThuHoiRunner.js` đã sửa
   — KHÔNG cần restart `hcrc-etl`/`hcrc-api`, 2 service đó không đổi).

**Kiểm tra sau deploy**: mở "Báo cáo thu hồi Voucher", chọn lại ĐÚNG
khoảng ngày của 1 file đã nghi ngờ bị trùng trước đây (vd ngày
12/12/2026), xuất Excel — kiểm tra: (a) SUM thủ công cột "Giá trị" ở sheet
chi tiết PHẢI khớp CHÍNH XÁC với dòng "Tổng cộng" cuối sheet (trước đây
"Tổng cộng" có thể cao gần gấp đôi SUM chi tiết — đúng dấu hiệu lỗi); (b)
số voucher ở "Tổng cộng (N voucher)" không còn cao bất thường so với số
dòng chi tiết thực tế hiển thị.

---

## 12.74 — ⚠️ Sửa lỗi "Failed to fetch" khi Lọc báo cáo Forecast Post (PHẢI đổi cấu hình Nginx)

**Bối cảnh**: xem VERSION.md mục 12.74. KHÔNG đổi schema CSDL — nhưng
BẮT BUỘC sửa file cấu hình Nginx trên server (`deploy/nginx.conf` chỉ là
FILE MẪU trong repo, server thật có file cấu hình Nginx RIÊNG, thường ở
`/etc/nginx/sites-available/...` — PHẢI tự tay thêm đoạn `location` mới
vào ĐÚNG file đó, `git pull` KHÔNG tự áp dụng vào Nginx thật).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. Mở file cấu hình Nginx THẬT trên server (xem `deploy/nginx.conf` để
   biết tên file mẫu/vị trí), thêm ĐÚNG đoạn `location ~
   ^/api/reports/(bc-forecast-post)/run$ { ... proxy_read_timeout 600s;
   proxy_send_timeout 600s; ... }` mới (copy nguyên từ
   `deploy/nginx.conf` bản vừa pull, đặt vào đúng server block của
   rp-server — nơi có sẵn `location /api/` mặc định 65s).
3. `sudo nginx -t` (kiểm tra cú pháp trước khi áp dụng, tránh gõ sai làm
   sập toàn bộ Nginx).
4. `sudo systemctl reload nginx` (reload, KHÔNG restart — không gián
   đoạn kết nối đang có).
5. `pm2 restart hcrc-rp-server` (nạp `routes/reports.js` đã sửa).

**Kiểm tra sau deploy**: mở báo cáo Forecast Post, chọn 1 chiến dịch có
NHIỀU mã hàng (chục/trăm mã), bấm "Lọc" — không còn báo "Failed to
fetch" dù chờ hơi lâu hơn trước (do quét 365 ngày).

---

## 12.73 — Sửa "nút thu gọn" Chỉ tiêu (gộp cả mục) + Forecast Post xuất nhiều sheet

**Bối cảnh**: xem VERSION.md mục 12.73. KHÔNG đổi schema CSDL nào, KHÔNG
đổi backend nào (Forecast Post multi-sheet export backend đã có sẵn từ
bản 12.65) — chỉ sửa code frontend (etl-admin 3 file, rp-user 1 file).

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build`.
3. `cd rp-user && npm install && npm run build`.
4. KHÔNG cần `pm2 restart` gì (frontend tĩnh, build xong là có hiệu lực
   ngay — trừ khi server cấu hình cache CDN/nginx riêng, lúc đó xoá cache
   theo cách đang dùng).

**Kiểm tra sau deploy**:
1. etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch" — mặc định trang
   chỉ còn 2 dòng tiêu đề ("▸ Chỉ tiêu Doanh thu MTD theo kế hoạch"/"▸
   Danh sách B2B trong lẻ"), bấm vào 1 tiêu đề mới hiện ĐẦY ĐỦ (giải
   thích + nút + bảng) của ĐÚNG mục đó.
2. etl-admin → 1 trong 6 trang "Chỉ tiêu" độc lập khác (vd "Chỉ tiêu
   HCRC") — vẫn hiện bình thường như trước giờ (không thu gọn cả trang),
   chỉ đoạn "Hướng dẫn chi tiết..." thu gọn.
3. rp-user → "Báo cáo Forecast Post" — chạy 1 chiến dịch bất kỳ, phải
   thấy nút "Xuất Excel gộp tất cả sheet"/"Xuất PDF gộp tất cả sheet"
   (trước đây không có).

---

## 12.72 — Forecast Post: công thức TB 15 ngày MỚI + bộ lọc "Ngày lấy báo cáo" + nút thu gọn Chỉ tiêu

**Bối cảnh**: xem VERSION.md mục 12.72. KHÔNG đổi schema CSDL nào — chỉ
sửa code `rp-server` (công thức + bộ lọc Forecast Post) và 2 trang
etl-admin (nút thu gọn). **LƯU Ý QUAN TRỌNG**: báo cáo `bc-forecast-post`
đổi HẲN bộ lọc (bỏ "Chọn khoảng ngày theo", thêm "Ngày lấy báo cáo") —
định nghĩa này lưu trong CSDL (`app.ReportCatalog.DefinitionJson`), PHẢI
chạy lại script seed để cập nhật, KHÔNG tự đổi chỉ bằng `git pull`.

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedForecastPostReport.js` — BẮT BUỘC,
   cập nhật lại bộ lọc báo cáo `bc-forecast-post` trong CSDL.
3. `pm2 restart hcrc-rp-server`.
4. `cd etl-admin && npm install && npm run build` — áp dụng nút thu gọn
   (`<details>`) ở 2 trang Chỉ tiêu MTD/B2B trong lẻ.

**Kiểm tra sau deploy**:
1. Mở "Báo cáo Forecast Post" — ô lọc phải còn ĐÚNG 1 "Chiến dịch Forecast
   Post" + 1 "Ngày lấy báo cáo" (1 ngày, KHÔNG phải khoảng ngày) + "Chọn
   sheet" — KHÔNG còn ô "Chọn khoảng ngày theo".
2. Sheet "Chi tiết theo siêu thị" — cột "SL bán"/"Doanh số" đổi số so với
   trước (công thức mới, quy đổi từ tổng 365 ngày).
3. etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch"/"Danh sách B2B
   trong lẻ" — phần hướng dẫn cột Excel giờ nằm trong 1 ô "▸ Hướng dẫn
   chi tiết... (bấm để xem)" thu gọn mặc định, không còn chiếm hết màn
   hình.

---

## 12.71 — Khôi phục CTTV/Horeca/Khách buôn TỰ ĐỘNG (báo cáo MTD theo kế hoạch)

**Bối cảnh**: xem VERSION.md mục 12.71. Chỉ sửa code rp-server + nội dung
2 file tĩnh (etl/server.js chỉ sửa comment, etl-admin chỉ sửa text) —
KHÔNG đổi schema CSDL nào, KHÔNG cần VIEW/job đồng bộ mới NẾU server đã
từng chạy báo cáo "Bán buôn chi tiết theo khách hàng" (xem cảnh báo bên
dưới nếu KHÔNG).

**Các bước**:
1. `git pull origin main`.
2. `cd rp-user && npm install && npm run build` (nếu đi kèm cùng lượt
   deploy với bản 12.70 — trang "Báo cáo" đã sửa ở bản đó).
3. `pm2 restart hcrc-rp-server`.
4. `pm2 restart hcrc-etl` (nạp `etl/server.js` đã đổi comment
   `targetColumns` — KHÔNG bắt buộc vì chỉ đổi comment, nhưng restart
   cho đồng bộ nếu chưa restart từ bản trước).

⚠️ **CHỈ áp dụng khi dựng lại trên server HOÀN TOÀN MỚI, chưa từng có
domain `banbuon_chitiet`**: PHẢI thiết lập ĐỦ các bước của báo cáo "Bán
buôn chi tiết theo khách hàng" TRƯỚC bản này (xem `bc-ban-buon-chi-tiet.md`
— chạy VIEW `dbo.vw_BanBuonChiTiet` trên DSMART16 + `node etl/scripts/
seedBanBuonChiTietSync.js`), nếu không CTTV/Horeca/Khách buôn sẽ hiện 0
ở MỌI siêu thị mà KHÔNG CÓ cảnh báo nào.

**Kiểm tra sau deploy**: mở "Theo dõi doanh thu MTD theo kế hoạch" — 3
cột "Thực đạt (MTD) — CTTV"/"Horeca"/"Khách buôn" ra số thật (không còn
luôn "—"), đối chiếu 1 mã Điểm bất kỳ với báo cáo "Bán buôn chi tiết theo
khách hàng" (xem bước 11c, `bc-doanhthu-mtd-ke-hoach.md`).

---

## 12.70 — Sửa lỗi thiếu GRANT Forecast Post + chuyển báo cáo chậm/giật

**Bối cảnh**: xem VERSION.md mục 12.70. 2 lỗi độc lập — 1 CSDL (GRANT), 1
frontend rp-user (không đổi schema/API).

**Các bước**:
1. Chạy đoạn SQL sau trên CSDL **HCRC_DWH** (an toàn chạy lại nhiều lần):
   ```sql
   USE HCRC_DWH;
   GO
   GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostCampaigns TO dwh_promo_importer;
   GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostTargets TO dwh_promo_importer;
   GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.ForecastPostPricing TO dwh_promo_importer;
   GO
   ```
   (Đã gộp sẵn 3 dòng này vào `dwh/grants.sql` — nếu DBA chạy lại nguyên
   file đó cũng được, không bắt buộc chỉ chạy đúng 3 dòng trên.)
2. `git pull origin main`.
3. `cd rp-user && npm install && npm run build`, deploy bản build mới
   (sửa trang "Báo cáo" — không build lại sẽ vẫn còn hiện tượng chuyển
   chậm/giật như cũ).
4. Không cần restart service backend nào (etl/rp-server không đổi gì).

**Kiểm tra sau deploy**:
- etl-admin → "Chiến dịch Forecast Post" — mở trang, danh sách chiến dịch
  hiện đúng (không còn "Lỗi máy chủ"), tạo/sửa thử 1 chiến dịch OK.
- rp-user → trang "Báo cáo" — đổi tab nhóm (vd "Báo cáo kinh doanh" sang
  "Báo cáo MKT"), dropdown "Chọn báo cáo" phải về "— Chọn —" ngay, KHÔNG
  còn hiện báo cáo của tab cũ. Chọn 1 báo cáo rồi đổi ngay sang báo cáo
  khác — thấy dòng "Đang tải báo cáo..." rồi chuyển thẳng sang đúng tiêu
  đề/bộ lọc của báo cáo mới, không còn khoảng "lưng chừng" tiêu đề cũ +
  bộ lọc trống.

---

## 12.69 — Sửa lỗi CHECK constraint `CK_ReportCatalog_SourceType` thiếu `forecastPost`/`theKhachHang`

**Bối cảnh**: xem VERSION.md mục 12.69. Chỉ sửa đúng 1 câu
`ALTER TABLE ... ADD CONSTRAINT CK_ReportCatalog_SourceType` trong
`rp-db/schema.sql` (thêm 2 giá trị còn thiếu) — không đổi gì khác.

**Các bước**:
1. Chạy `rp-db/schema.sql` trên CSDL **HCRC_RP** (an toàn chạy lại nhiều
   lần — tự xoá constraint cũ rồi tạo lại với đủ giá trị mới).
2. `git pull origin main`.
3. Nếu bản 12.65 (`seedForecastPostReport.js`)/12.68
   (`seedTheKhachHangReport.js`) chưa chạy được trên server này do đúng
   lỗi CHECK constraint — chạy lại 2 lệnh đó NGAY SAU bước 1
   (`cd rp-server && node scripts/seedForecastPostReport.js` và
   `node scripts/seedTheKhachHangReport.js`), không cần restart gì thêm.

**Kiểm tra sau deploy**: chạy lại đúng lệnh đã báo lỗi trước đó — không
còn báo "conflicted with the CHECK constraint" nữa, báo cáo xuất hiện
đúng trong menu.

---

## 12.68 — Báo cáo mới: "Báo cáo thẻ khách hàng" + Voucher Thu hồi thêm lọc Số voucher

**Bối cảnh**: xem VERSION.md mục 12.68 và `bc-the-khach-hang.md` (đầy đủ
nhất). Có VIEW MỚI trên DSMART16 + domain/job đồng bộ MỚI — PHẢI chạy
VIEW **TRƯỚC**, rồi mới `git pull`/restart.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy file
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng - Số
   dư điểm (DSMART16 trung tâm).sql` trên CSDL **DSMART16** **TRƯỚC**
   (tạo `dbo.vw_TheKhachHangSoDuDiem`) — file có kèm sẵn 3 câu SELECT
   kiểm tra ngay sau khi tạo (TOP 20, kiểm tra trùng lặp phải ra 0 dòng,
   tra cứu mẫu 1 thẻ cụ thể).
2. `git pull origin main`.
3. `pm2 restart hcrc-etl` (nạp script seed job đồng bộ mới).
4. `cd etl && node scripts/seedTheKhachHangSoDuDiemSync.js` (đăng ký job
   đồng bộ domain `the_khach_hang_so_du_diem`, job "Thẻ khách hàng - Số
   dư điểm - Live (DSMART16)", chạy Chủ nhật 4:35 sáng hàng tuần).
5. `pm2 restart hcrc-rp-server` (nạp `lib/theKhachHangRunner.js`, wiring
   `reportRunner.js`, `lib/aiReportKnowledge.js` đã thêm
   `the_khach_hang_so_du_diem` vào `PII_EXCLUDED_DOMAINS`, và
   `lib/voucherThuHoiRunner.js` đã thêm lọc "Tìm theo Số voucher").
6. `cd rp-server && node scripts/seedTheKhachHangReport.js` (đăng ký báo
   cáo `bc-the-khach-hang` vào `app.ReportCatalog`, mặc định vào menu
   "Báo cáo MKT" — chạy SAU khi service đã restart).
7. Vào rp-user/admin → phân quyền xem báo cáo `bc-the-khach-hang` cho
   đúng người dùng cần xem (báo cáo chứa dữ liệu khách hàng, CHỈ cấp cho
   người có nhu cầu thật — xem lưu ý PII trong `bc-the-khach-hang.md`).
8. Đợi job đồng bộ chạy lần đầu (Chủ nhật 4:35 sáng theo lịch, hoặc vào
   etl-admin → "Đồng bộ" → bấm "Chạy thử" job "Thẻ khách hàng - Số dư
   điểm - Live (DSMART16)" để chạy ngay, không cần đợi tới Chủ nhật).

**Kiểm tra sau deploy**:
- Vào "Báo cáo thẻ khách hàng" (menu "Báo cáo MKT") — tìm theo 1 Mã thẻ
  cụ thể biết trước Số dư điểm/ngày đăng ký thật, đối chiếu đúng số liệu.
- Thử lọc theo khoảng Ngày đăng ký thẻ/Ngày tích điểm gần nhất/Số dư
  điểm (lớn hơn/nhỏ hơn)/Kênh App-Thẻ — ra đúng danh sách khớp điều kiện.
- Báo cáo "Thu hồi Voucher" — gõ 1 phần Số voucher thật vào ô "Tìm theo
  Số voucher", ra đúng các dòng chứa chuỗi đó (không phân biệt hoa/thường).
- Vào "Hỏi đáp AI" hỏi về domain `the_khach_hang_so_du_diem` (hoặc hỏi
  chung chung về thẻ khách hàng) — AI phải từ chối/không truy vấn được
  domain này (PII).

---

## 12.67 — Gộp giao diện "Chỉ tiêu MTD kế hoạch" + "B2B trong lẻ"

**Bối cảnh**: xem VERSION.md mục 12.67. Chỉ sửa frontend etl-admin + nhãn
menu — KHÔNG đổi schema CSDL nào, KHÔNG đổi API.

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build`, deploy bản build mới
   (menu "Danh sách B2B trong lẻ" biến mất khỏi sidebar riêng, gộp vào
   "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ" — không build
   lại sẽ vẫn thấy 2 mục menu cũ).
3. `pm2 restart hcrc-etl` (nạp nhãn `MENU_CATALOG` mới ở
   `routes/admin/roles.js`).

**Kiểm tra sau deploy**: etl-admin → sidebar chỉ còn 1 mục "Chỉ tiêu
Doanh thu MTD theo kế hoạch + B2B trong lẻ" (không còn mục riêng "Danh
sách B2B trong lẻ") — mở ra thấy phần "Chỉ tiêu Doanh thu MTD theo kế
hoạch" ở trên, phần "Danh sách B2B trong lẻ" ở dưới, mỗi phần vẫn có nút
"Tải file mẫu"/"Nhập"/"Xuất" riêng như trước. Vào thẳng URL cũ
`/b2b-trongle-skus` phải tự chuyển sang trang gộp, không báo lỗi 404.
Tài khoản chỉ được cấp quyền 1 trong 2 (xem ở trang "Vai trò") chỉ thấy
đúng phần mình được giao.

---

## 12.66 — Forecast Post: gộp 2 file Chỉ tiêu thành 1 file

**Bối cảnh**: xem VERSION.md mục 12.66. Chỉ sửa code etl/etl-admin (gộp
template/import/export của "Chiến dịch Forecast Post" từ 2 file thành 1
file .xlsx 2 sheet) — KHÔNG đổi schema CSDL nào.

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build`, deploy bản build mới
   (trang "Chiến dịch Forecast Post" đổi hẳn khu nhập — không build lại
   sẽ vẫn thấy giao diện 2 khu nhập cũ).
3. `pm2 restart hcrc-etl` (nạp `lib/forecastPostImport.js`/
   `routes/admin/forecastPostCampaigns.js` đã sửa).

**Kiểm tra sau deploy**: etl-admin → "Chiến dịch Forecast Post" → mở 1
chiến dịch — chỉ còn 1 khu "Nhập dữ liệu Forecast Post" (1 nút "Tải file
mẫu"/"Nhập dữ liệu"/"Xuất Excel"), tải file mẫu thấy đúng 2 sheet "Ma
hang"/"Chi tiet sieu thi" trong CÙNG 1 file, nhập thử ra đúng kết quả cho
CẢ 2 sheet.

---

## 12.65 — Báo cáo mới: "Báo cáo Forecast Post"

**Bối cảnh**: xem VERSION.md mục 12.65 và `bc-forecast-post.md` (đầy đủ,
chi tiết nhất — nghiệp vụ, công thức, lưu ý). Tóm tắt nhanh:

Báo cáo mới KHÔNG có VIEW mới trên DSMART16 (tái dùng 3 domain đã có sẵn:
`doanhthu_sku_nganhhang`, `khuyenmai_sku_diem`, `nhaphang_sku_nganhhang`)
— chỉ thêm 3 bảng MỚI trong `dwh` (`ForecastPostCampaigns`/`Targets`/
`Pricing`) + 1 trang etl-admin CRUD mới.

**Các bước (THEO ĐÚNG THỨ TỰ — SCHEMA TRƯỚC, RỒI MỚI `git pull`/restart)**:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` **TRƯỚC** (idempotent, an
   toàn chạy lại nhiều lần) — thêm 3 bảng `dwh.ForecastPostCampaigns`/
   `ForecastPostTargets`/`ForecastPostPricing`.
2. `git pull origin main`.
3. `cd etl-admin && npm install && npm run build`, deploy bản build mới
   (trang "Chiến dịch Forecast Post" mới chỉ là frontend tĩnh — không
   build lại sẽ không thấy trang mới dù đã git pull).
4. `pm2 restart hcrc-etl` (nạp route admin
   `routes/admin/forecastPostCampaigns.js` + `MENU_CATALOG` mới).
5. `pm2 restart hcrc-rp-server` (nạp `lib/forecastPostCore.js`/
   `lib/forecastPostRunner.js`/wiring `reportRunner.js`+`routes/reports.js`).
6. `cd rp-server && node scripts/seedForecastPostReport.js [menuCode]`
   (đăng ký báo cáo `bc-forecast-post` vào `app.ReportCatalog`, mặc định
   vào menu "Báo cáo MKT" theo yêu cầu người dùng — chạy SAU khi service
   đã restart, không bắt buộc nhưng tránh chạy báo cáo trước khi code mới
   đã nạp).
7. Vào etl-admin → phân quyền menu "Chiến dịch Forecast Post" cho đúng
   nhóm admin cần nhập Chỉ tiêu (menu code `forecast-post-campaigns`,
   trang "Vai trò").
8. Vào rp-user/admin phân quyền xem báo cáo `bc-forecast-post` cho đúng
   người dùng cần xem.

**Kiểm tra sau deploy**:
- etl-admin → "Chiến dịch Forecast Post" — tạo 1 chiến dịch test, upload
  file mẫu Mã hàng + Giá-Scheme KM (nút "Tải file mẫu" ngay trên trang).
- Vào báo cáo "Báo cáo Forecast Post" ở rp-user, chọn đúng chiến dịch —
  cả 2 sheet ("Ma hàng"/"Chi tiết theo siêu thị") phải ra số (Chỉ tiêu
  hiện đúng số đã nhập; 2 kỳ liền trước + "cao nhất" ra số thật từ
  `doanhthu_sku_nganhhang`, không phải "—"/lỗi).
- Xem đầy đủ cách đối chiếu số liệu đúng/sai (đối chiếu SQL trực tiếp) ở
  mục "4. Cách kiểm tra" của `bc-forecast-post.md`.

---

## 12.64 — Job ETL Type='push' ĐẦU TIÊN: "Đồng bộ Điểm khách hàng" ra Loyalty_SYNC

**Bối cảnh**: xem VERSION.md mục 12.64 và
"deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng
- Push (Loyalty_SYNC).md" (đầy đủ, chi tiết nhất). Tóm tắt nhanh:

**⚠️ BẮT BUỘC làm TRƯỚC khi chạy seed script** (nếu không job sẽ báo lỗi
quyền ngay lượt chạy đầu tiên):
- Nhờ DBA (`Loyalty_SYNC`) cấp THÊM quyền **INSERT/DELETE** trên bảng
  `dbo.HCRC_CSPOINT` cho đúng tài khoản đang dùng ở Nguồn dữ liệu
  "BRSERV-DBTG - Loyalty_SYNC" (trước đây tài khoản này chỉ cần SELECT để
  đọc `CRM_CSCARD`).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN (thêm cột
   `etl.SyncJobs.DestinationDataSourceId`, an toàn chạy lại nhiều lần).
3. `cd etl && node scripts/seedPushCsPointSync.js` (tạo job "Đồng bộ Điểm
   khách hàng - Push (Loyalty_SYNC)", chạy mỗi 2 phút, idempotent).
4. `pm2 restart hcrc-etl`.

**Kiểm tra sau deploy**:
- etl-admin → "Đồng bộ" — thấy job mới, cột "Loại" = "Đẩy ra ngoài". Bấm
  "Chạy thử" — nếu báo lỗi quyền, quay lại bước cấp quyền DBA ở trên.
- Xem đầy đủ cách đối chiếu số liệu đúng/sai ở mục 4 file tài liệu trên.

---

## 12.63 — Sửa lỗi M-1 lùi lệch ngày + cột "Bán lẻ trừ B2B trong lẻ" + Tổng cộng Push Sale

**Bối cảnh**: xem VERSION.md mục 12.63. CHỈ sửa code (`rp-server`) —
KHÔNG đổi schema CSDL, KHÔNG cần chạy script gì thêm.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**:
- Mở "Doanh thu MTD theo kế hoạch" — đổi "Khoảng ngày áp dụng" sang 1
  dải ngày TRỌN 1 tháng (vd 01-31 của tháng bất kỳ) — dòng `periodLabel`
  "So tháng trước" phải ra ĐÚNG khoảng cùng SỐ NGÀY, kết thúc đúng 1 ngày
  TRƯỚC ngày bắt đầu của kỳ đang xem (KHÔNG còn lấn sang đúng ngày đầu
  kỳ M).
- Cùng báo cáo — cuộn sang phải, phải thấy khối cột MỚI màu đỏ "Thực đạt
  bán lẻ khi trừ B2B trong lẻ" (Thực đạt M/M-1/Y-1 + 2 cột %), nằm ngay
  sau khối "Doanh số B2B trong lẻ" (đã đổi tên từ "So sánh sau khi lọc
  B2B trong lẻ").
- Mở "Doanh thu theo ngành hàng MTD theo kế hoạch" — kiểm tra tương tự
  `periodLabel` "So tháng trước" (đã sửa cùng lỗi).
- Mở "Báo cáo Push Sale" → sheet "Theo mã hàng" — phải thấy dòng "Tổng
  cộng" ở cuối bảng (web), và trong file xuất Excel/PDF.

---

## 12.62 — SỬA LỖI THẬT: job "Đơn hàng SKU giá trị cao - Lịch sử" thiếu ChunkWindowDays (B2B trong lẻ M-1/Y-1 ra 0)

**Bối cảnh**: xem VERSION.md mục 12.62. CHỈ sửa code (`etl`) — KHÔNG đổi
schema CSDL. CÓ 1 bước BẮT BUỘC chạy script để áp dụng ngay cho job đã
tồn tại trên production (job Id có thể khác 119 tuỳ server, script tự
tìm theo tên).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `cd etl && node scripts/seedDonHangSkuCaoGiaTriSync.js --with-history`
   (idempotent — job đã có sẽ được **cập nhật** `ChunkWindowDays=7`,
   KHÔNG tạo job trùng, KHÔNG đụng watermark/dữ liệu đã có).
3. `pm2 restart hcrc-etl` (không bắt buộc — job đọc cấu hình mới ngay từ
   CSDL ở lượt chạy kế tiếp, nhưng restart cho chắc + đồng bộ với code
   mới vừa pull).

**Kiểm tra sau deploy**: chạy lại câu lệnh kiểm tra `etl.SyncJobs` cho
domain `donhang_sku_caogiatri` (đã gửi trong hội thoại) — cột
`ChunkWindowDays` của job "Lịch sử (DSMART16_EOM)" phải ra **7** (không
còn 0). Bấm "Chạy thử" job này ở etl-admin vài lần (hoặc đợi lịch 3h
sáng) — `LastSyncedAt` phải TIẾN DẦN lên (không còn đứng yên ở
1970-01-01). Sau vài lượt chạy (có thể cần nhiều lượt — mỗi lượt chỉ
tiến 1 cửa sổ 7 ngày từ 1970, cần tới ~56 năm mới bắt kịp hiện tại — xem
ghi chú VERSION.md), mở lại báo cáo "Doanh thu MTD theo kế hoạch" —
B2B trong lẻ cột M-1/Y-1 phải bắt đầu ra số, không còn toàn 0 nữa.

---

## 12.61 — Push Sale: đơn giản hoá công thức so sánh theo mẫu Excel người dùng gửi

**Bối cảnh**: xem VERSION.md mục 12.61. CHỈ sửa code backend
(`rp-server`) — KHÔNG đổi schema CSDL, KHÔNG đổi biến `.env`, KHÔNG đổi
frontend (không cần build lại).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: mở báo cáo "Push Sale" → sheet "Theo mã hàng" —
cột "So sánh với Kế hoạch" hiện DẠNG % (vd "18%"), không còn số âm/dương
lớn dạng tiền; cột "So với M-1"/"So với Y-1" chỉ còn ĐÚNG 1 khối con "Bán
thường" (không còn khối "Bán khuyến mại" ở phần so sánh — phần LỊCH SỬ
M-1/Y-1 gốc vẫn tách Bán khuyến mại/Bán thường như cũ, không đổi).

---

## 12.60 — Đổi tên hiển thị "Báo cáo AI" → "Hỏi đáp AI"

**Bối cảnh**: xem VERSION.md mục 12.60. CÓ 1 câu `UPDATE` trên CSDL `HCRC_RP`
để đổi lại `Label` cho các bản ĐÃ chạy schema.sql của bản 12.58 trước đó
(nếu cài MỚI hoàn toàn thì INSERT đã dùng luôn tên mới, không cần bước
này). KHÔNG đổi biến `.env` (chỉ sửa comment, không bắt buộc), KHÔNG cần
build lại gì thêm ngoài build frontend thường.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (chỉ chạy câu `UPDATE
   app.MenuItems SET Label = N'Hỏi đáp AI' WHERE Code = 'ai-report' AND
   Label = N'Báo cáo AI'` — an toàn chạy lại nhiều lần, không ảnh hưởng gì
   nếu trước đó chưa từng chạy bản 12.58).
2. `git pull origin main`.
3. `cd rp-user && npm run build` (đổi tiêu đề trang — cần build lại
   frontend).
4. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**: vào menu bên trái — mục trước đây tên "Báo cáo
AI" giờ hiện "Hỏi đáp AI"; vào trang đó tiêu đề cũng đổi thành "🤖 Hỏi đáp
AI". Chức năng hỏi đáp không đổi gì khác.

---

## 12.59 — "Báo cáo AI": chặn PII cứng + "training" tự động từ bc-*.md

**Bối cảnh**: xem VERSION.md mục 12.59. CHỈ sửa code backend
(`rp-server`) — KHÔNG đổi schema CSDL, KHÔNG đổi biến `.env`, KHÔNG đổi
frontend `rp-user` (không cần build lại).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

(Hết — không có bước nào khác, không cần đổi quyền/schema.)

**Kiểm tra sau deploy**: vào menu "Báo cáo AI", hỏi 1 câu về domain đã
được gán quyền trước đó (vd "doanh thu theo ngành hàng tháng này") — câu
trả lời vẫn ra số liệu như trước, không đổi hành vi với domain thường.
Thử hỏi về 1 domain nhạy cảm (vd "liệt kê khách hàng theo mã thẻ") — phải
bị chặn với thông báo rõ "có dữ liệu khách hàng cá nhân — Báo cáo AI
không được phép truy vấn domain này", không phải lỗi mơ hồ.

---

## 12.58 — "Báo cáo AI": khung ban đầu

**Bối cảnh**: xem VERSION.md mục 12.58 + `tinh-nang-bao-cao-ai.md` (tài
liệu đầy đủ). CÓ đổi schema CSDL (RP — menu + bảng log mới), CÓ biến môi
trường MỚI bắt buộc phải điền mới dùng được (không có vẫn chạy bình
thường cho mọi tính năng khác, chỉ "Báo cáo AI" báo lỗi rõ ràng).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` — thêm `MenuItem` mã
   `ai-report` + bảng `app.AiReportLog`.
2. Thêm vào `rp-server/.env`:
   ```
   ANTHROPIC_API_KEY=<lấy ở console.anthropic.com>
   ANTHROPIC_MODEL=
   ```
   (để trống `ANTHROPIC_MODEL` dùng mặc định).
3. `git pull origin main`.
4. `cd rp-user && npm run build` (build lại frontend — trang mới chỉ là
   React, không cần bước nào khác).
5. `pm2 restart hcrc-rp-server`.
6. **Gán quyền** (Hệ thống → Phân quyền) cho vai trò cần dùng — CẦN CẢ 2:
   (a) menu `ai-report` (mục XEM, giống mọi trang khác), (b) ít nhất 1
   Domain ở mục **"Báo cáo tự do"** — thiếu bước (b) thì vào được trang
   nhưng mọi câu hỏi đều báo "chưa được cấp quyền truy vấn Domain nào".

**Kiểm tra sau deploy**: đăng nhập tài khoản đã gán đủ quyền, vào menu
"Báo cáo AI", hỏi 1 câu về domain đã gán quyền — phải ra số liệu kèm dòng
"Nguồn: domain ... · khoảng ngày". Kiểm tra bảng `app.AiReportLog`
(`HCRC_RP`) có ghi lại đúng câu hỏi vừa hỏi.

## 12.57 — Sửa lỗi triển khai bản 12.56: script backfill OOM crash

**Bối cảnh**: xem VERSION.md mục 12.57. KHÔNG đổi schema CSDL, KHÔNG có
VIEW mới — chỉ sửa lại chính script đã gửi ở bản 12.56.

**Nếu bạn ĐÃ chạy script của 12.56 và bị lỗi "JavaScript heap out of
memory"** (chưa ghi được dòng nào) — làm theo đúng thứ tự:
1. `git pull origin main`.
2. Chạy lại ĐÚNG lệnh cũ:
   ```
   cd etl
   node scripts/backfillKhuyenMaiSkuDiemHistory.js --confirm
   ```
   Không cần làm gì thêm — script bản mới tự đọc theo từng cửa sổ nhỏ,
   không tải hết vào bộ nhớ 1 lần nữa.

**Nếu script bị ngắt giữa chừng lần nữa** (mất mạng VPN...) — chạy LẠI
ĐÚNG lệnh trên (không cần `--restart`) — script tự đọc checkpoint đã lưu,
tiếp tục từ cửa sổ dở dang, không quét lại từ đầu.

**Kiểm tra sau deploy**: script chạy xong in ra dòng `✅ Đã ghi xong — ...`
và tự xoá file `etl/.khuyenmai-backfill-checkpoint.json`. Mở lại báo cáo
Push Sale (sheet "Theo mã hàng") — cột "Bán khuyến mại" M-1/Y-1 phải ra
số.

## 12.56 — Push Sale: sửa "Bán khuyến mại" ở M-1/Y-1 luôn trống (backfill lịch sử domain khuyenmai_sku_diem)

**Bối cảnh**: xem VERSION.md mục 12.56. KHÔNG đổi schema CSDL, KHÔNG có
VIEW mới — chỉ thêm 1 script chạy 1 LẦN DUY NHẤT.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (không bắt buộc — script chạy độc lập qua
   `node`, không qua tiến trình pm2 — nhưng restart cho đồng bộ với bước 3).
3. `pm2 restart hcrc-rp-server` (không đổi code ở service này, restart cho
   chắc chắn — không bắt buộc).
4. Chạy script backfill 1 lần (xem trước rồi mới `--confirm`):
   ```
   cd etl
   node scripts/backfillKhuyenMaiSkuDiemHistory.js           (xem trước, không ghi gì)
   node scripts/backfillKhuyenMaiSkuDiemHistory.js --confirm (thực sự ghi)
   ```
   KHÔNG cần chạy lại nếu đã chạy đúng 1 lần — script không ảnh hưởng job
   "Live" đang chạy mỗi 15 phút, có thể chạy lại an toàn (idempotent, MERGE
   qua `upsertReportFacts()`) nếu nghi ngờ thiếu sót.

**Kiểm tra sau deploy**: mở lại báo cáo Push Sale, sheet "Theo mã hàng",
cho 1 chiến dịch cũ (có M-1/Y-1 đã qua) — cột "Bán khuyến mại" của M-1/Y-1
phải ra số cho các mã hàng THẬT SỰ có khuyến mãi trong kỳ đó, không còn
trống hoàn toàn.

## 12.55 — Báo cáo "BC thay đổi GBKM": thiết kế lại hoàn toàn (RDISCINF + Giá bán thường)

**Bối cảnh**: xem VERSION.md mục 12.55. CÓ VIEW mới trên DSMART16, CÓ job
đồng bộ mới — PHẢI làm ĐÚNG THỨ TỰ dưới đây.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy file sau trên **DSMART16** (SSMS) — DBA:
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Chương trình khuyến
   mại (DSMART16).sql`. Câu `SELECT` kiểm tra ở cuối file phải CÓ dòng.
2. `git pull origin main`.
3. `cd etl && node scripts/seedChuongTrinhKhuyenMaiSync.js` — tạo job
   đồng bộ domain mới `chuong_trinh_khuyen_mai`.
4. `cd rp-server && node scripts/seedThayDoiGiaBanKmReport.js` — cập nhật
   lại cấu hình báo cáo "BC thay đổi GBKM" (đổi nguồn + cột mới).
5. `pm2 restart hcrc-etl`.
6. `pm2 restart hcrc-rp-server`.

**KIỂM TRA LẠI quyền xem** (Hệ thống → Phân quyền, rp-user) cho báo cáo
"BC thay đổi GBKM" — KHÔNG giả định đã gán sẵn từ bản 11.67, xác nhận
thực tế trước khi báo người dùng xem được.

**Kiểm tra sau deploy**: chờ job "Chương trình khuyến mại - Live
(DSMART16)" chạy ít nhất 1 lượt. Mở báo cáo "BC thay đổi GBKM" — phải
thấy cột mới "Giá bán thường (tham khảo)", KHÔNG còn cột "Giá cũ"/"Giá
mới"/"Mô tả đợt" cũ.

## 12.54 — Sửa lỗi triển khai bản 12.53: cột NgayBatDau/NgayKetThuc không tạo được index

**Bối cảnh**: xem VERSION.md mục 12.54. CÓ đổi schema CSDL (DWH) — sửa
LẠI đúng 2 cột đã thêm ở bản 12.53 (lần `dwh/schema.sql` đầu tiên bị lỗi
`Msg 2729`/`Msg 4936` trên production, xem chi tiết ở VERSION.md).

**Nếu bạn ĐÃ chạy `dwh/schema.sql` của bản 12.53 và BỊ lỗi** (chưa tạo
được 2 cột `NgayBatDau`/`NgayKetThuc` + index đi kèm) — chạy TOÀN BỘ khối
sau 1 LẦN trên CSDL `HCRC_DWH` (dọn sạch mọi trạng thái dở từ các lần thử
trước, an toàn chạy lại nhiều lần):
```sql
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReportFacts_NgayBatDau_NgayKetThuc' AND object_id = OBJECT_ID('dwh.ReportFacts'))
    DROP INDEX IX_ReportFacts_NgayBatDau_NgayKetThuc ON dwh.ReportFacts;
GO
IF COL_LENGTH('dwh.ReportFacts', 'NgayBatDau') IS NOT NULL
    ALTER TABLE dwh.ReportFacts DROP COLUMN NgayBatDau;
GO
IF COL_LENGTH('dwh.ReportFacts', 'NgayKetThuc') IS NOT NULL
    ALTER TABLE dwh.ReportFacts DROP COLUMN NgayKetThuc;
GO
ALTER TABLE dwh.ReportFacts
  ADD NgayBatDau AS CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayBatDau'), 127);
GO
ALTER TABLE dwh.ReportFacts
  ADD NgayKetThuc AS CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayKetThuc'), 127);
GO
CREATE INDEX IX_ReportFacts_NgayBatDau_NgayKetThuc
    ON dwh.ReportFacts (Domain, MaHangHienThi, MaDiem, TrangThai, NgayBatDau, NgayKetThuc)
  WITH (SORT_IN_TEMPDB = ON);
GO
```
**Nếu bạn CHƯA chạy `dwh/schema.sql` của bản 12.53 lần nào** — chỉ cần
`git pull` rồi chạy `dwh/schema.sql` bình thường (file đã sửa đúng sẵn,
không cần chạy khối SQL ở trên).

1. `git pull origin main`.
2. `pm2 restart hcrc-etl`, `pm2 restart hcrc-rp-server` (nạp code không
   đổi gì liên quan — restart cho chắc chắn, không bắt buộc).

**Kiểm tra sau deploy**: `SELECT NgayBatDau, NgayKetThuc FROM
dwh.ReportFacts WHERE Domain = 'khuyenmai_sku_diem'` (hoặc
`chuong_trinh_khuyen_mai` nếu đã triển khai bản 12.55) phải chạy được,
không còn lỗi `Invalid column name`/`non-deterministic`.

## 12.53 — Push Sale: sửa lỗi "Bán khuyến mại" luôn ra 0% — đổi nguồn sang RDISCINF

**Bối cảnh**: xem VERSION.md mục 12.53. CÓ đổi schema CSDL (DWH) + CÓ VIEW
mới trên DSMART16 — PHẢI làm ĐÚNG THỨ TỰ dưới đây, KHÔNG `git pull`/restart
trước.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy file sau trên **DSMART16** (SSMS) — DBA:
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại SKU theo
   điểm (DSMART16).sql`. 3 câu `SELECT` kiểm tra ở cuối file phải CÓ dòng.
2. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (chứa `dwh.ReportFacts`) —
   ⚠️ KHÔNG PHẢI `rp-db/schema.sql` (đó là CSDL `HCRC_RP`, sai CSDL — lỗi
   thật đã gặp trên production: "Invalid column name 'NgayKetThuc'" vì
   chạy nhầm file). Thêm 3 cột computed mới `NgayBatDau`/`NgayKetThuc`/
   `TrangThai` (an toàn chạy lại nhiều lần).
3. `git pull origin main`.
4. `cd etl && node scripts/seedKhuyenMaiSkuDiemSync.js` — tạo job đồng bộ
   domain mới `khuyenmai_sku_diem`.
5. `pm2 restart hcrc-etl` (nạp job mới + `tableSyncEngine.js` không đổi
   nhưng an toàn restart luôn).
6. `pm2 restart hcrc-rp-server` (nạp `lib/pushSaleCore.js` đã sửa).

**KHÔNG cần** chạy lại seed script báo cáo Push Sale, **KHÔNG cần** gán lại
quyền xem — domain mới chỉ phục vụ nội bộ, không phải báo cáo riêng.

**Kiểm tra sau deploy**: chờ job "Khuyến mại SKU theo điểm - Live
(DSMART16)" chạy ít nhất 1 lượt (15 phút, xem etl-admin → Đồng bộ → Log).
Mở báo cáo Push Sale, sheet "Theo mã hàng", cho 1 chiến dịch có mã hàng
biết chắc đang khuyến mãi — cột "Bán khuyến mại" (M/M-1/Y-1) phải có số,
không còn 100% "Bán thường" như trước.

Domain cũ `thaydoigia_bankhuyenmai` vẫn còn trong hệ thống, không xoá, chỉ
không còn được báo cáo này đọc nữa — không cần tắt/dọn gì thêm.

## 12.52 — etl-admin: giải thích rõ "Chỉ tiêu" đổ vào báo cáo nào + cột nào

**Bối cảnh**: xem VERSION.md mục 12.52. CHỈ sửa frontend etl-admin — KHÔNG
đổi schema, KHÔNG đổi API/backend.

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build`, deploy bản build mới.

**KHÔNG cần** restart `hcrc-etl`/`hcrc-rp-server` (không đổi code backend
nào).

**Kiểm tra sau deploy**: mở etl-admin → bất kỳ trang "Chỉ tiêu" nào (vd
"Chỉ tiêu Doanh thu MTD theo kế hoạch") — đoạn mở đầu phải ghi rõ tên báo
cáo dùng số liệu + danh sách ĐÚNG cột áp dụng cho CHÍNH trang đó (không
còn liệt kê cả 3 định dạng cột như trước).

## 12.51 — Báo cáo "Chân dung khách hàng": thêm Hạng Kênh="Khách vãng lai"

**Bối cảnh**: xem VERSION.md mục 12.51; chi tiết nghiệp vụ xem
`bc-chan-dung-khach-hang.md` mục 2.4.1/3.5.

⚠️ **CÓ ĐỔI SCHEMA CSDL** — `dwh.CustomerTiers.Kenh` mở rộng CHECK
constraint thêm `'VangLai'` — PHẢI chạy `dwh/schema.sql` TRƯỚC khi `git
pull`/restart code mới (sai thứ tự khiến admin tạo Hạng Kênh="Khách vãng
lai" bị lỗi CHECK constraint ngay khi Lưu).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy `dwh/schema.sql` trên `HCRC_DWH` — DBA.
2. `git pull origin main`.
3. `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileRunner.js` đã
   sửa).
4. `pm2 restart hcrc-etl` (nạp `routes/admin/customerTiers.js` đã sửa).
5. `cd etl-admin && npm install && npm run build`, deploy bản build mới
   (trang "Hạng khách hàng" có thêm lựa chọn Kênh "Khách vãng lai").

**KHÔNG cần** chạy lại seed script báo cáo, **KHÔNG cần** chạy script
resync/ETL nào — chỉ đổi CÁCH ĐỌC dữ liệu đã có sẵn ở tầng ứng dụng.

**Kiểm tra sau deploy**: xem `bc-chan-dung-khach-hang.md` mục "Kiểm tra
bản 12.51" (4 bước — tạo thử 1 Hạng Kênh="Khách vãng lai", xác nhận sheet
"Hạng - X" tương ứng hiện đúng cấu trúc per-bill, không lẫn với các Hạng
Kênh khác).

## 12.50 — Sửa lỗi THẬT: "B2B trong lẻ" luôn ra 0 do VIEW thiếu SKU_CODE

**Bối cảnh**: xem VERSION.md mục 12.50.

⚠️ **BẮT BUỘC chạy đúng thứ tự dưới đây** — thiếu bước 1 (chạy lại VIEW)
thì code mới không có cột để đọc; thiếu bước 4 (resync) thì dữ liệu CŨ
vẫn không có `MaHangHienThi`, "B2B trong lẻ" tiếp tục ra 0 dù mọi thứ
khác đã đúng.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy lại "Script A" (trên `DSMART16`) VÀ "Script B" + stored procedure
   bảo trì (trên `DSMART16_EOM`, nếu đã có job Lịch sử) trong file
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
   cao (Script A+B, DSMART16 + DSMART16_EOM).sql` — DBA.
2. `git pull origin main`.
3. `pm2 restart hcrc-etl` (nạp `dimensionColumns` mới của job đồng bộ).
4. Chạy resync (BẮT BUỘC, sau khi 3 bước trên đã xong):
   ```
   cd etl
   node scripts/resyncDonHangSkuCaoGiaTriWatermark.js            (xem trước, chưa đổi gì)
   node scripts/resyncDonHangSkuCaoGiaTriWatermark.js --confirm  (thực sự chạy)
   ```
   ⚠️ Job "Lịch sử (DSMART16_EOM)" (nếu có) sẽ tự quét lại TOÀN BỘ STRANS
   lịch sử ở lượt chạy kế tiếp (3h sáng, hoặc bấm "Chạy thử" ngay ở
   etl-admin) — CHẬM HƠN HẲN job "Live" (chỉ ~7 ngày), có thể mất vài
   chục phút tới vài giờ tuỳ khối lượng — nên làm ngoài giờ cao điểm nếu
   có thể, theo dõi qua etl-admin → Đồng bộ → Log.
5. `pm2 restart hcrc-rp-server` (nạp code đọc `MaHangHienThi` mới).

**Kiểm tra sau deploy**:
1. etl-admin → Đồng bộ → job "Đơn hàng SKU giá trị cao - Live/Lịch sử" —
   chạy xong không lỗi.
2. Mở báo cáo "Doanh thu MTD theo kế hoạch" — khối "So sánh sau khi lọc
   B2B trong lẻ" phải CÓ SỐ (khác 0) cho những mã hàng/siêu thị thật sự
   có đơn hàng vượt ngưỡng trong kỳ — đối chiếu lại với SQL đã dùng để
   xác nhận lỗi (query trực tiếp VIEW nguồn) nếu còn nghi ngờ.

## 12.49 — Báo cáo Push Sale, sheet "Theo mã hàng": tách M-1/Y-1 theo "Bán khuyến mại"/"Bán thường" + khối "So với M-1/Y-1" quy đổi theo số ngày

**Bối cảnh**: xem VERSION.md mục 12.49.

**KHÔNG đổi schema CSDL, KHÔNG đổi frontend** — chỉ 2 file backend
`rp-server/lib/pushSaleCore.js`/`lib/pushSaleRunner.js` thay đổi. **KHÔNG
cần chạy lại `seedPushSaleReport.js`** — bản này KHÔNG đổi `filters`
(DefinitionJson), chỉ đổi `columns`/`columnGroups` (tự đọc mới mỗi lần
chạy báo cáo, không lưu DB).

**Các bước (CHỈ 2 bước)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**:
1. Mở "Báo cáo Push Sale" → sheet "Recap (theo Ngành hàng)" — PHẢI giữ
   nguyên y hệt trước deploy (sheet này không đổi gì).
2. Mở sheet "Theo mã hàng" — PHẢI thấy bố cục MỚI: "Kế hoạch chương
   trình"/"Thực hiện" (banner đơn) → "M-1"/"Y-1" (tách "Bán khuyến mại"/
   "Bán thường" × Số lượng/Doanh số/Lợi nhuận) → "So sánh với Kế hoạch"
   → "So với M-1"/"So với Y-1 (quy đổi theo số ngày áp dụng bán KM TB)".
   1 mã hàng chỉ CÓ SỐ ở ĐÚNG 1 trong 2 cột "Bán khuyến mại"/"Bán thường"
   mỗi kỳ (cột kia để trống, không phải 0).
3. Xuất Excel — kiểm tra tiêu đề 3 cấp hiện đúng, không lỗi merge cell.

## 12.48 — Báo cáo Push Sale: thêm chế độ "Theo chiến dịch" cho khoảng ngày áp dụng (M)

⚠️ **BẮT BUỘC chạy `dwh/schema.sql` TRƯỚC `git pull`/restart code mới** —
bản này thêm cột `StartDate`/`EndDate` (NULLABLE) vào
`dwh.PushSaleCampaigns` — code mới (SELECT 2 cột này) chạy TRƯỚC khi có
cột sẽ lỗi `Invalid column name` (đúng lớp lỗi đã gặp ở bản 12.25, xem
mục đó) — LÀM ĐÚNG THỨ TỰ dưới đây.

**Bối cảnh**: xem VERSION.md mục 12.48 — thêm bộ lọc "Chọn khoảng ngày
theo" (mặc định "Theo dải ngày" — KHÔNG đổi gì nếu không đụng vào) cho
phép tuỳ chọn lấy "M" theo đúng Ngày bắt đầu/kết thúc đã khai cho chiến
dịch, thay vì luôn phải tự chọn dải ngày mỗi lần xem.

Bản này đụng tới CẢ 4 phần (schema + backend `rp-server` + backend `etl`
+ frontend `etl-admin` + frontend `rp-user`) — làm ĐỦ CẢ các bước dưới
đây, thiếu bước nào cũng có thể khiến tính năng không hiện/hiện lỗi.

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (DBA).
2. `git pull origin main`.
3. `cd etl-admin && npm install && npm run build` (đổi
   `PushSaleCampaignsPage.jsx` — thêm 2 ô Ngày bắt đầu/kết thúc), copy
   `dist/` mới.
4. `cd rp-user && npm install && npm run build` (đổi `FilterForm.jsx` —
   cơ chế ẩn/hiện filter MỚI, dùng chung cho cả hệ thống), copy `dist/`
   mới.
5. `pm2 restart hcrc-etl` (route `etl/routes/admin/pushSaleCampaigns.js`).
6. `pm2 restart hcrc-rp-server` (toàn bộ phần sửa trong `rp-server/`).
7. **BẮT BUỘC chạy lại script seed** (thêm filter mới `periodMode` vào
   `DefinitionJson` — `pm2 restart` KHÔNG tự cập nhật, xem quy tắc chung
   ghi ở bản 12.46):
   ```
   cd rp-server
   node scripts/seedPushSaleReport.js
   ```

**Kiểm tra sau deploy**:
1. etl-admin → "Chiến dịch Push Sale" — mở 1 chiến dịch, bấm "Sửa" —
   phải thấy 2 ô "Ngày bắt đầu"/"Ngày kết thúc" (tuỳ chọn) — điền thử rồi
   Lưu, mở lại thấy đúng ngày đã lưu.
2. Mở "Báo cáo Push Sale" — phải thấy bộ lọc mới "Chọn khoảng ngày theo"
   (mặc định "Theo dải ngày") — để nguyên, chạy báo cáo — số liệu PHẢI
   giống hệt trước khi deploy (không đổi gì ở mặc định).
3. Đổi sang "Theo chiến dịch" — ô "Khoảng ngày áp dụng (M)" phải TỰ ẨN
   đi — chọn 1 chiến dịch ĐÃ khai đủ 2 ngày, chạy báo cáo — "M" phải
   đúng khoảng ngày đã khai, `periodLabel` có thêm "(theo khoảng ngày
   chiến dịch)". Chọn 1 chiến dịch CHƯA khai ngày — phải báo lỗi rõ
   ràng, không chạy ra số liệu sai.
4. Mở lại 1 báo cáo KHÁC có dùng `dateRange`/`select` (vd "Theo dõi
   doanh thu MTD theo kế hoạch") — PHẢI hiện đúng như trước (cơ chế
   `visibleWhen` mới ở `FilterForm.jsx` không ảnh hưởng báo cáo không
   khai field này).

## 12.47 — Chân dung khách hàng: cảnh báo trần an toàn + sửa tận gốc sheet Tổng hợp/Hạng-X

**Bối cảnh**: xem VERSION.md mục 12.47 — (1) hiện cảnh báo rõ ràng (web +
Excel + PDF) khi khoảng ngày đã chọn khiến "Chân dung khách hàng" chạm
trần an toàn 100.000 dòng giao dịch, trước đây chỉ ghi log phía server;
(2) ĐỔI CÁCH TRUY VẤN sheet "Tổng hợp"/"Hạng-X" sang cộng dồn ngay trong
SQL (gần như loại bỏ rủi ro chạm trần, không chỉ cảnh báo). Sheet "Chi
tiết"/"So sánh Thẻ/App/Vãng lai" CHƯA đổi, vẫn như cũ (chỉ có cảnh báo).

**KHÔNG đổi schema** — chỉ sửa 2 file `rp-server/lib/customerProfileCore.js`
và `rp-server/lib/customerProfileRunner.js`.
**KHÔNG cần sửa frontend** (`rp-user`/`etl-admin`) — không có file `.jsx`
nào thay đổi.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**:
1. Mở sheet "Tổng hợp" (hoặc bất kỳ "Hạng - X") — chọn 1-2 khách hàng/kỳ
   CỤ THỂ đã biết số liệu từ TRƯỚC (vd đã xem/lưu số liệu trước khi
   deploy bản này), SO SÁNH lại đúng các cột Doanh số/Số bill/Lợi
   nhuận/Siêu thị mua chính — PHẢI khớp 100% với số liệu cũ (đổi cách
   truy vấn, KHÔNG đổi số liệu).
2. Mở bất kỳ sheet nào, chọn 1 khoảng ngày RẤT RỘNG (vd vài năm) sao cho
   chắc chạm trần 100.000 dòng (sheet "Chi tiết"/"So sánh" dễ chạm hơn
   "Tổng hợp"/"Hạng-X" sau bản này) — phải thấy dòng cảnh báo "⚠️ ĐẠT
   TRẦN AN TOÀN 100.000 DÒNG..." xuất hiện ngay dưới tiêu đề trên web, VÀ
   trong tiêu đề file Excel/PDF xuất ra. Với khoảng ngày bình thường
   (không chạm trần) — không thấy cảnh báo gì.

## 12.46 — Bộ lọc "So sánh tuỳ chỉnh" cho 8 báo cáo đang so sánh kỳ cố định

**Bối cảnh**: xem VERSION.md mục 12.46 — thêm bộ lọc tuỳ chọn cho phép
chọn khoảng ngày so sánh tự do thay vì chỉ có W-1/M-1/Y-1/LFL cố định,
cho 8 báo cáo đã rà soát (CHƯA áp dụng 4 báo cáo "Doanh thu cuối ngày").

**KHÔNG đổi schema** — chỉ thêm `rp-server/lib/customComparisonHelper.js`
(file mới) + sửa logic/filters trong các file `.js` đã có.
**KHÔNG cần sửa frontend** (`rp-user`/`etl-admin`) — không có file `.jsx`
nào thay đổi.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. **BẮT BUỘC chạy lại ĐỦ 8 script dưới đây** (SỬA LỖI THẬT — thiếu bước
   này ở lần viết hướng dẫn đầu tiên, khiến bộ lọc "So sánh tuỳ chỉnh"
   KHÔNG xuất hiện dù đã `pm2 restart` — `restart` chỉ nạp lại CODE, danh
   sách bộ lọc `filters` của mỗi báo cáo lại lưu thành 1 cột JSON
   `DefinitionJson` RIÊNG trong CSDL, CHỈ cập nhật khi chạy lại đúng
   script tạo báo cáo đó — không tự đổi theo code mới):
   ```
   cd rp-server
   node scripts/seedDoanhThuMtdKeHoachReports.js
   node scripts/seedDoanhThuNganhHangMtdKeHoachReport.js
   node scripts/seedKhachHangChanDungReport.js
   node scripts/seedKhachHangTuanReport.js
   node scripts/seedKinhDoanhTuanReport.js
   node scripts/seedNganhHangReports.js
   node scripts/seedPhuHangCoreReports.js
   node scripts/seedPushSaleReport.js
   ```
   Mỗi script in `↻ Đã cập nhật báo cáo "..."` — an toàn, KHÔNG tạo
   trùng (chỉ UPDATE đúng báo cáo đã có sẵn). KHÔNG cần restart lại sau
   bước này (server đọc `DefinitionJson` trực tiếp từ CSDL mỗi lần mở
   báo cáo, không cache) — chỉ cần tải lại trang (F5) trên trình duyệt.

**Kiểm tra sau deploy** (mở bất kỳ 1-2 trong 8 báo cáo sau, để trống bộ
lọc mới trước, rồi điền thử sau):
- Theo dõi doanh thu MTD theo kế hoạch
- Doanh thu theo ngành hàng (HCRC/LDTD)
- Doanh thu ngành hàng theo MTD
- Báo cáo kinh doanh theo tuần
- Báo cáo khách hàng theo tuần
- Báo cáo Push Sale
- Báo cáo chân dung khách hàng (sheet Tổng hợp/Hạng-X)
- Phủ hàng Core (Chi tiết/Recap ST)

1. Mở báo cáo, chưa chọn bộ lọc "So sánh tuỳ chỉnh" — số liệu/cột PHẢI
   giống hệt trước khi deploy (không đổi gì).
2. Điền bộ lọc "So sánh tuỳ chỉnh" (vd khoảng 10 ngày tháng trước) — bấm
   "Lọc" lại — PHẢI thấy xuất hiện thêm 2 cột mới (giá trị kỳ so sánh +
   % so kỳ so sánh), màu header đậm hơn 1 chút so với cột liền kề, và
   dòng mô tả kỳ (dưới tiêu đề) có thêm "Đã thêm cột so sánh theo yêu
   cầu: ...".
3. Xuất Excel/PDF — màu cột mới + dòng mô tả phải hiện ĐÚNG như trên web.

## 12.45 — Push Sale: thêm tên chiến dịch vào tiêu đề; Chân dung khách hàng: sửa lỗi THẬT thiếu khoảng thời gian trên file Excel xuất ra + thêm tiêu chí xếp hạng

**Bối cảnh**: xem VERSION.md mục 12.45 — rà soát toàn bộ báo cáo theo yêu
cầu người dùng, tìm ra 1 lỗi THẬT (không chỉ 2 việc người dùng yêu cầu):
route xuất gộp nhiều sheet âm thầm bỏ qua `periodLabel` khi runner không
có kèm `displayTitle` — khiến cả 4 sheet "Chân dung khách hàng" chưa bao
giờ hiện được khoảng thời gian trên file Excel thật, dù code tính đúng từ
lâu.

**KHÔNG đổi schema, KHÔNG cần resync dữ liệu** — chỉ đổi 2 file
`rp-server/lib/*.js` (cách hiển thị tiêu đề), không đổi logic tính số
liệu nào.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra sau deploy**:
- Mở báo cáo "Push Sale" (`bc-push-sale.md`), xuất Excel — tiêu đề sheet
  "Recap"/"Theo mã hàng" phải có dạng "Báo cáo Push Sale — Chiến dịch:
  &lt;Tên chiến dịch&gt; — ..." (trước đây không có tên chiến dịch).
- Mở báo cáo "Chân dung khách hàng" (`bc-chan-dung-khach-hang.md`), xuất
  Excel — CẢ 4 sheet (Chi tiết/Tổng hợp/So sánh Thẻ-App-Vãng lai/Hạng-X)
  đều phải hiện khoảng ngày lấy dữ liệu trên tiêu đề sheet (trước đây
  KHÔNG sheet nào hiện, dù chọn đúng khoảng ngày khi xuất) — riêng sheet
  "Hạng - X" phải thêm hiện tiêu chí xếp hạng (vd "Doanh số ≥
  50.000.000đ · Số bill ≥ 10 · Kênh: Dùng App") ngay sau khoảng ngày.

---

## 12.44 — Thêm StrictClosingLag: chỉ 4 domain "Doanh thu cuối ngày" giữ độ trễ mùng 6-10

**Bối cảnh**: xem VERSION.md mục 12.44 — mọi domain có `ExcludeCurrentMonth=1`
(bản 12.42) bị trống "% so M-1"/tuần trước-tuần sau đúng 10 ngày đầu mỗi
tháng; người dùng yêu cầu CHỈ giữ độ trễ này cho 4 domain "Doanh thu cuối
ngày". **CÓ ĐỔI SCHEMA** (`etl-db/schema.sql` — cột mới
`etl.SyncJobs.StrictClosingLag`, mặc định 0).

⚠️ **LƯU Ý QUAN TRỌNG VỀ THỨ TỰ**: chạy xong `etl-db/schema.sql`, MỌI
domain (kể cả 4 domain "Doanh thu cuối ngày") sẽ TẠM THỜI bỏ qua độ trễ
mùng 6-10 (mặc định cột = 0) cho tới khi chạy xong câu UPDATE ở bước 3 —
nếu đang trong khoảng mùng 1-10 của tháng, có 1 khoảng ngắn (giữa bước 1
và bước 3) 4 domain "Doanh thu cuối ngày" cũng đọc sớm tháng vừa đóng —
**làm liền 3 bước dưới đây trong CÙNG 1 lượt, không để cách quãng** để
giảm thiểu khoảng hở này.

**Các bước**:
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN.
2. `git pull origin main`.
3. Chạy SQL sau trên CSDL ETL/ADMIN (bật lại đúng 4 domain cần giữ độ
   trễ — xem trước bằng câu SELECT nếu muốn kiểm tra phạm vi trước khi
   UPDATE):
   ```sql
   -- Xem trước
   SELECT Id, Name, TargetDomain, StrictClosingLag
   FROM etl.SyncJobs
   WHERE Name LIKE N'%Lịch sử%'
     AND TargetDomain IN ('doanhthu_chinhanh','giaodich_chinhanh','doanhthu_chinhanh_thanhvien','giaodich_chinhanh_thanhvien');

   -- Cập nhật thật (phải ra đúng 4 dòng ở câu trên trước khi chạy)
   UPDATE etl.SyncJobs SET StrictClosingLag = 1
   WHERE Name LIKE N'%Lịch sử%'
     AND TargetDomain IN ('doanhthu_chinhanh','giaodich_chinhanh','doanhthu_chinhanh_thanhvien','giaodich_chinhanh_thanhvien');
   ```
4. `pm2 restart hcrc-etl`.

**Kiểm tra**:
```sql
SELECT Id, Name, TargetDomain, ExcludeCurrentMonth, StrictClosingLag
FROM etl.SyncJobs
WHERE Name LIKE N'%Lịch sử%' AND ExcludeCurrentMonth = 1
ORDER BY TargetDomain;
```
Đúng 4 dòng (`doanhthu_chinhanh`/`giaodich_chinhanh`/2 domain Thành viên)
có `StrictClosingLag=1`, các dòng còn lại (`doanhthu_nganhhang`,
`doanhthu_sku_nganhhang`, `doanhthu_the_chinhanh`, `don_dat_hang`,
`khach_hang_giao_dich`, `khach_hang_nganh_hang`, `nhaphang_nganhhang`,
`voucher_thu_hoi`, `donhang_sku_caogiatri`...) đều `StrictClosingLag=0`.
Sau đó mở báo cáo liên quan tới 1 trong các domain KHÔNG giữ độ trễ (vd
MTD B2B trong lẻ, domain `donhang_sku_caogiatri`) — bấm "Chạy thử" job
"Lịch sử" của domain đó, xác nhận watermark TIẾN ĐƯỢC qua tháng 11 ngay
hôm nay (không còn kẹt ở 01/11 chờ tới mùng 11).

---

## 12.43 — Sửa lỗi THẬT: VIEW "Đơn hàng SKU giá trị cao" thiếu RTRIM, khiến "B2B trong lẻ" luôn = 0

**Bối cảnh**: xem VERSION.md mục 12.43 — sự cố thật, khối "So sánh sau
khi lọc B2B trong lẻ" trên báo cáo "Theo dõi doanh thu MTD theo kế
hoạch" luôn hiện 0 cho mọi siêu thị. **KHÔNG đổi schema, KHÔNG đổi code
`rp-server`/`etl`** — thuần sửa VIEW nguồn, chạy tay trên CSDL.

**Các bước** (chạy tay trên SSMS, KHÔNG cần `git pull`/restart service
nào):
1. Trên `DSMART16` — chạy lại Script A (đã thêm `RTRIM()`) trong file
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
   cao (Script A+B, DSMART16 + DSMART16_EOM).sql`.
2. Trên `DSMART16_EOM` — chạy lại khối `CREATE OR ALTER PROCEDURE
   dbo.sp_HCRC_RebuildDonHangSkuCaoGiaTriView` (đã thêm `RTRIM()`), rồi
   `EXEC dbo.sp_HCRC_RebuildDonHangSkuCaoGiaTriView;`.

**Kiểm tra**: đợi ~15-20 phút (job "Live" tự quét lại 7 ngày gần nhất
theo `RescanLookbackDays=7` đã có từ bản 12.42) rồi mở báo cáo "Theo dõi
doanh thu MTD theo kế hoạch" — cột "Thực đạt M" của khối "So sánh sau
khi lọc B2B trong lẻ" phải có số (khác 0) cho siêu thị có đơn hàng đủ
điều kiện trong kỳ.

⚠️ Dữ liệu NGOÀI phạm vi 7 ngày gần nhất (vd ngày đầu tháng) có thể cần
resync tay riêng — báo lại nếu sau khi kiểm tra vẫn còn sai.

⚠️ **CẢNH BÁO RIÊNG cho ai định chạy BẤT KỲ script `resync*Live.js` nào**
(cho 1 trong 12 domain đã đổi `RescanLookbackDays=7` ở bản 12.42) — xem
mục "PHÁT HIỆN THÊM" ở VERSION.md 12.43: script KHÔNG còn kéo lại được
dữ liệu quá đầu tháng đang mở/tháng vừa đóng sổ nữa (dù tài liệu script
nói "resync toàn bộ"). TRƯỚC khi chạy `--confirm`, kiểm tra `SourceSystem`
của job "Lịch sử" CÙNG domain còn đủ dữ liệu các kỳ cũ không (câu SQL
mẫu — thay đúng domain/SourceSystem):
```sql
SELECT COUNT(*), MIN(EventDate), MAX(EventDate) FROM dwh.ReportFacts
WHERE Domain='<domain>' AND SourceSystem='<ds của job Lịch sử>';
```
Nếu job "Lịch sử" đã catch up đầy đủ (như domain `doanhthu_nganhhang` —
1.300.707 dòng, 2019-2026), an toàn để resync Live (dedupe tự lấy đúng
dữ liệu Lịch sử cho phần Live không còn đọc tới). Nếu job "Lịch sử" CHƯA
catch up đầy đủ (vd vẫn đang kéo lịch sử dở như domain
`doanhthu_sku_nganhhang`), KHÔNG resync Live cho tới khi xác nhận lại.

---

## 12.42 — Sửa lỗi THẬT: job "Lịch sử" (DSMART16_EOM) ghi đè sai dữ liệu tháng chưa đóng sổ cho 12 domain

**Bối cảnh**: xem VERSION.md mục 12.42 — sự cố thật, báo cáo "Doanh thu
theo ngành hàng"/"(LDTD)" thiếu ~1,35 tỷ so với "Doanh thu cuối ngày"
cùng kỳ, do dedupe chọn nhầm dữ liệu từ job "Lịch sử (DSMART16_EOM)" thay
vì "Live" cho tháng ĐANG MỞ. Ảnh hưởng 12 domain, không chỉ 1 báo cáo.
**CÓ ĐỔI SCHEMA** (`etl-db/schema.sql` — cột mới `etl.SyncJobs.ExcludeCurrentMonth`,
AN TOÀN/additive, mặc định 0).

⚠️ **LƯU Ý QUAN TRỌNG (theo đúng quy ước CLAUDE.md)**: bước 3 dưới đây
ĐỔI CẤU HÌNH ĐỒNG BỘ của domain `doanhthu_chinhanh`/`giaodich_chinhanh`
(nằm trong 12 domain, là 2/4 domain nguồn của báo cáo "Doanh thu cuối
ngày") — nhưng CHỈ đổi `RescanLookbackDays`/`ExcludeCurrentMonth` của
JOB ĐỒNG BỘ (job Live tự quét lại 7 ngày gần nhất, job Lịch sử không ghi
đè tháng đang mở), **KHÔNG xoá/reset watermark, KHÔNG resync lại lịch sử**
— không có bước nào làm trống số liệu hiện có. Vẫn nên áp dụng ngoài giờ
ít tải (như các lần đổi cấu hình trước) để tiện theo dõi ngay nếu có bất
thường.

**BẮT BUỘC chạy `etl-db/schema.sql` TRƯỚC** bước 3 (tạo cột
`ExcludeCurrentMonth` — thiếu cột, bước 3 báo lỗi "Invalid column name").

**Các bước** (ĐÚNG THỨ TỰ):
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN.
2. `git pull origin main`.
3. Chạy 2 câu SQL sau trên CSDL ETL/ADMIN (đã được xem trước và xác nhận
   đúng phạm vi 12 domain — xem trước bằng câu SELECT tương tự nếu muốn
   kiểm tra lại trước khi UPDATE):
   ```sql
   UPDATE j SET j.ExcludeCurrentMonth = 1
   FROM etl.SyncJobs j
   WHERE j.Name LIKE N'%Lịch sử%'
     AND EXISTS (SELECT 1 FROM etl.SyncJobs j2 WHERE j2.TargetDomain = j.TargetDomain AND j2.Id <> j.Id AND j2.Name NOT LIKE N'%Lịch sử%');

   UPDATE j SET j.RescanLookbackDays = 7
   FROM etl.SyncJobs j
   WHERE j.RescanLookbackDays = 0 AND j.Name NOT LIKE N'%Lịch sử%'
     AND EXISTS (SELECT 1 FROM etl.SyncJobs j2 WHERE j2.TargetDomain = j.TargetDomain AND j2.Id <> j.Id AND j2.Name LIKE N'%Lịch sử%');
   ```
4. `pm2 restart hcrc-etl`.
5. `pm2 restart hcrc-rp-server` (các báo cáo đọc `dwh.ReportFacts` cần
   chạy lại để lấy đúng dữ liệu mới nếu có cache trong tiến trình — an
   toàn, không bắt buộc cứng nhưng nên làm cùng lượt).

**Kiểm tra**:
- Chạy lại `SELECT Id, Name, ExcludeCurrentMonth, RescanLookbackDays FROM etl.SyncJobs WHERE TargetDomain = 'doanhthu_nganhhang'` — job "Lịch sử" phải có `ExcludeCurrentMonth=1`, job "Live" phải có `RescanLookbackDays=7`.
- Đợi job "Lịch sử" chạy lượt kế tiếp (cron `0 3 * * *` hoặc bấm "Chạy
  thử") — xác nhận nó KHÔNG còn ghi dữ liệu cho tháng đang mở (log không
  còn dòng ghi domain này cho ngày thuộc tháng hiện tại).
- Mở lại báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" cho kỳ 01-08/12 —
  tổng doanh thu phải khớp (hoặc rất gần, lệch dưới sai số làm tròn) với
  "Doanh thu cuối ngày" cùng kỳ (~16,3 tỷ), không còn thiếu ~1,35 tỷ.

---

## 12.41 — Báo cáo "Theo dõi doanh thu MTD theo kế hoạch": thêm Bill M-1/Y-1, tạm để trống CTTV/Horeca/Khách buôn

**Bối cảnh**: xem VERSION.md mục 12.41. **KHÔNG đổi schema** — thuần đọc
thêm domain `giaodich_chinhanh` đã có sẵn cho Bill M-1/Y-1; CTTV/Horeca/
Khách buôn chỉ đổi cách TÍNH (không còn đọc `target.CTTV`/`.Horeca`/
`.KhachBuon`), không đụng bảng/cơ chế nhập tay hiện có.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" — thấy
thêm cột "(M-1) Thực hiện - bill"/"(Y-1) Thực hiện - bill" + % so sánh ở
khối Thực đạt chính; 3 cột "CTTV"/"Horeca"/"Khách buôn" vẫn còn trên báo
cáo nhưng giờ LUÔN hiện "—" (không còn hiện số nhập tay cũ, kể cả nếu
file Excel chỉ tiêu vẫn còn cột đó) — đây là THAY ĐỔI CÓ CHỦ Ý, không
phải lỗi.

---

## 12.40 — Báo cáo "Doanh thu theo ngành hàng"/"(LDTD)": thêm "% so cùng M-1"

**Bối cảnh**: xem VERSION.md mục 12.40 + mục 21 trong "báo cáo doanh thu-nhập
hàng theo ngành hàng.md". **KHÔNG đổi schema** — thuần đọc thêm 1 lần domain
`doanhthu_nganhhang` đã có sẵn trong `dwh.ReportFacts`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra**: mở lại báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — thấy 2
cụm cột mới "Doanh thu — % so cùng M-1"/"Lãi gộp — % so M-1" (3 cột con
Total/Bán lẻ/Bán buôn mỗi cụm) đúng vị trí: Doanh thu M-1 sau "% so chỉ
tiêu", Lãi gộp M-1 sau "Giá trị" — xem mục 21 của tài liệu để đối chiếu số
liệu mẫu.

---

## 12.39 — Sửa lỗi THẬT (tiếp bản 12.38): job "Lịch sử" (DSMART16_EOM) vẫn đứng yên dù đã có cơ chế lưu offset

**Bối cảnh**: xem VERSION.md mục 12.39 — bản 12.38 chỉ sửa đúng "mất tiến
độ giữa 2 lượt chạy", KHÔNG giúp gì nếu CHÍNH câu truy vấn đầu tiên (từ
watermark tới vô hạn trên) đã quá nặng để hoàn thành dù 1 lô. Bằng chứng
thật: 3 lượt chạy liên tiếp sau khi deploy đủ bản 12.38 vẫn đứng yên NGUYÊN
ở watermark 2020-04-02 (ECONNRESET ngay lô đầu). **CÓ ĐỔI SCHEMA**
(`etl-db/schema.sql` — cột mới `etl.SyncJobs.ChunkWindowDays`, AN TOÀN/
additive, mặc định 0 không ảnh hưởng job nào khác).

⚠️ **BẮT BUỘC chạy `etl-db/schema.sql` TRƯỚC `git pull`/restart code mới**
— cùng nguyên tắc như mọi bản đổi schema khác.

⚠️ **BẮT BUỘC chạy script seed (bước 3) TRƯỚC `pm2 restart hcrc-etl`
(bước 4) — NGƯỢC THỨ TỰ với cảm giác thông thường** (phát hiện qua review
độc lập trước merge, CHƯA xảy ra thật): `jobs/scheduler.js` chỉ nạp lại
lịch chạy (đăng ký lại closure trong bộ nhớ) khi **`CronExpression`** của
1 job đổi — MỌI cột KHÁC (kể cả `ChunkWindowDays`) đổi thẳng dưới CSDL
(như script seed làm) sẽ KHÔNG được tiến trình `hcrc-etl` ĐANG CHẠY nạp
lại cho tới khi tiến trình đó KHỞI ĐỘNG LẠI. Nếu lỡ `pm2 restart` TRƯỚC
khi chạy script seed — tiến trình khởi động lại sẽ đọc `ChunkWindowDays`
CŨ (vẫn = 0, vì DB chưa kịp cập nhật) và "đóng băng" giá trị SAI đó cho
lượt cron đêm sau, dù script seed chạy SAU ĐÓ có cập nhật đúng xuống DB —
tái diễn CHÍNH XÁC triệu chứng "job đứng yên" mà bản vá này định sửa, chỉ
khác là giờ do sai thứ tự deploy chứ không phải do code.

**Các bước**:
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN.
2. `git pull origin main`.
3. `cd etl && node scripts/seedDoanhThuSkuNganhHangSync.js --with-history`
   (BẮT BUỘC — bước này đặt `ChunkWindowDays = 30` cho ĐÚNG job "Doanh thu
   theo Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" đang gặp sự cố; job
   đã tồn tại từ trước nên lệnh này chỉ CẬP NHẬT, không tạo trùng — job
   "Lịch sử" của domain khác KHÔNG bị đụng tới, vẫn `ChunkWindowDays = 0`
   như cũ). Script này chỉ cần code MỚI (bước 2) đã có trên đĩa — KHÔNG
   cần `hcrc-etl` đã restart, chạy độc lập như 1 tiến trình Node riêng.
4. `pm2 restart hcrc-etl` — LÀM SAU CÙNG, để lúc khởi động lại, tiến
   trình đọc ĐÚNG `ChunkWindowDays = 30` đã có sẵn dưới CSDL từ bước 3.

**Kiểm tra**: theo dõi etl-admin → "Log"/"Đồng bộ" sau lượt chạy kế tiếp
(cron `0 3 * * *`, hoặc bấm "Chạy thử" ngay) — `LastSyncedAt` của job
"Doanh thu theo Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" phải TIẾN
RÕ RÀNG (không còn đứng yên ở 2020-04-02) trong CÙNG 1 lượt chạy (không
cần chờ nhiều đêm như bản 12.38 — mỗi khung 30 ngày giờ là 1 câu truy vấn
nhanh, nhiều khung có thể hoàn thành ngay trong 1 lượt). Nếu vẫn đứng yên
y hệt sau lượt chạy này, báo lại ngay kèm log mới nhất.

---

## 12.38 — Sửa lỗi THẬT: job "Lịch sử" (DSMART16_EOM) kẹt ở watermark nhiều ngày liền

**Bối cảnh**: xem VERSION.md mục 12.38 — sự cố thật, job "Doanh thu theo
Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" đứng yên ở watermark
2020-04-02 nhiều ngày liền. **CÓ ĐỔI SCHEMA** (`etl-db/schema.sql` — 2
cột mới, AN TOÀN/additive).

⚠️ **BẮT BUỘC chạy `etl-db/schema.sql` TRƯỚC `git pull`/restart code mới**
— thiếu bước này job vẫn chạy được bình thường (có xử lý phòng hờ, không
sập job khác) nhưng CHƯA có tác dụng sửa lỗi (vẫn quét lại từ đầu mỗi lượt
như trước) cho tới khi chạy schema.

**Các bước**:
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN.
2. `git pull origin main`.
3. `pm2 restart hcrc-etl`.

**Kiểm tra**: theo dõi etl-admin → "Log"/"Đồng bộ" — job "Doanh thu theo
Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)" sau vài lượt chạy (vài đêm,
cron `0 3 * * *`) phải thấy `LastSyncedAt` TIẾN DẦN thay vì đứng yên ở
cùng 1 ngày — log có dòng "Tiếp tục đọc từ vị trí đã lưu (offset=...)"
xác nhận tính năng mới đang hoạt động. Nếu sau vài lượt vẫn đứng yên y
hệt, báo lại ngay (có thể lỗi nguồn khác, không phải lỗi offset).

---

## 12.37 — Báo cáo "Doanh thu MTD theo kế hoạch": tách doanh thu "B2B trong lẻ"

**Bối cảnh**: xem VERSION.md mục 12.37 + `bc-doanhthu-mtd-ke-hoach.md` mục
2f/3/4 (đầy đủ hơn). **CÓ ĐỔI SCHEMA** (`etl-db/schema.sql` — bảng
`etl.B2BTrongLeSkus`).

⚠️ **BẮT BUỘC chạy `etl-db/schema.sql` + `etl-db/grants.sql` TRƯỚC
`git pull`/restart code mới** — sai thứ tự gây lỗi "Invalid object name
'etl.B2BTrongLeSkus'" ngay khi mở trang "Danh sách B2B trong lẻ" (giống
hệt lớp sự cố bản 12.25 đã rút kinh nghiệm).

**Các bước**:
1. Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN.
2. Chạy `etl-db/grants.sql` (GRANT SELECT thêm cho `etl_diem_stk_reader`).
3. Chạy Script A trong `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   Đơn hàng SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql`
   trên `DSMART16`.
4. (TUỲ CHỌN, cho "(M-1)"/"(Y-1)" của khối B2B trong lẻ) — chạy Script B
   (CÙNG file) trên `DSMART16_EOM` + thêm 1 step gọi
   `sp_HCRC_RebuildDonHangSkuCaoGiaTriView` vào job SQL Agent đã có.
5. `git pull origin main`.
6. `pm2 restart hcrc-rp-server`.
7. `pm2 restart hcrc-etl`.
8. `cd etl-admin && npm install && npm run build`, deploy bản build mới.
9. `cd etl && node scripts/seedDonHangSkuCaoGiaTriSync.js` (thêm
   `--with-history` nếu đã làm bước 4).
10. Vào etl-admin → "Vai trò", gán quyền menu "Danh sách B2B trong lẻ".
11. Vào etl-admin → "Danh sách B2B trong lẻ", upload file danh sách mã
    hàng B2B trong lẻ (điền "Giá trị điều kiện" nếu muốn khác 5.000.000đ
    mặc định — đổi ngưỡng sau này CHỈ cần sửa số ở cột này rồi nhập lại
    file, KHÔNG cần ai đụng tới VIEW/deploy lại gì cả).

**Kiểm tra**: mở báo cáo "Theo dõi doanh thu MTD theo kế hoạch" — có khối
cột mới "So sánh sau khi lọc B2B trong lẻ" ở cuối bảng; siêu thị có mã
hàng B2B trong lẻ đủ điều kiện trong kỳ phải thấy "Thực đạt — Bán lẻ"
giảm/"— B2B" tăng tương ứng — xem đầy đủ mục 4 của
`bc-doanhthu-mtd-ke-hoach.md`.

## 12.36 — VIEW doanh thu chi nhánh Lịch sử: tự loại trừ `STRANS_EOM` của tháng đã archival

**Bối cảnh**: xem VERSION.md mục 12.36 — sự cố thật tháng 11/2026 "Doanh
thu cuối ngày"/"Doanh thu MTD theo kế hoạch" tăng gấp đôi bất thường, xác
minh do DSMART archival dữ liệu tháng 11 sang `STRANS_202611` nhưng chưa
xoá khỏi `STRANS_EOM`, VIEW Lịch sử cộng trùng cả 2 nơi.

**KHÔNG đổi schema, KHÔNG đổi code `rp-server`/`etl`** — chỉ sửa VIEW
nguồn trên `DSMART16_EOM`. **KHÔNG cần** `git pull`/`pm2 restart` gì để
"áp dụng" bản này — nhưng BẮT BUỘC chạy lại VIEW trên đúng CSDL nguồn thì
mới hết lỗi.

**Các bước** (bạn/DBA DSMART tự làm, tôi không có kết nối production):
1. **TRƯỚC KHI chạy lại VIEW**: DBA xác nhận `STRANS_202611` đã có ĐẦY ĐỦ
   đúng dữ liệu tháng 11/2026 (không thiếu so với `STRANS_EOM`), rồi
   **XOÁ dữ liệu tháng 11/2026 khỏi `STRANS_EOM`** (giữ nguyên
   `STRANS_202611`) — làm bước này TRƯỚC, vì VIEW mới chỉ NGĂN lỗi LẶP LẠI
   ở các tháng SAU, không tự sửa dữ liệu tháng 11 đã bị trùng từ trước.
2. Chạy lại **Script B** (phần `DECLARE @sql...EXEC sp_executesql`) trong
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Giao dịch
   chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql` trên `DSMART16_EOM`
   — dựng lại CẢ 2 VIEW `V_HCRC_DOANHTHU_CHINHANH`/`V_HCRC_GIAODICH_CHINHANH`.
3. Nếu đã có SQL Server Agent Job tự động (`HCRC - Cap nhat lai VIEW
   V_HCRC_DOANHTHU_CHINHANH`, chạy ngày 2 hàng tháng) — chạy lại thủ công
   `EXEC dbo.sp_HCRC_RebuildDoanhThuView;` ngay sau bước 1-2 để job tháng
   sau dùng đúng bản procedure đã sửa (không cần tạo lại job, chỉ
   `CREATE OR ALTER PROCEDURE` đã tự cập nhật nội dung).
4. ⚠️ **SAU KHI** bước 1-3 xong (VIEW đã đúng + `STRANS_EOM` đã sạch) —
   **MỚI** resync đúng phạm vi tháng 11/2026 cho domain `doanhthu_chinhanh`
   (KHÔNG chạy resync TRƯỚC bước 1, dữ liệu sẽ vẫn bị kéo trùng y hệt) —
   đây là domain nhạy cảm, tôi sẽ cảnh báo rõ + xin xác nhận giờ chạy
   riêng khi bạn báo bước 1-3 đã xong.

**Kiểm tra**: sau bước 1-3, chạy lại câu SQL đối chiếu
(`SELECT STK_ID,WORK_DATE,SUM(doanhThu),COUNT(*) FROM
V_HCRC_DOANHTHU_CHINHANH WHERE STK_ID='10011' AND WORK_DATE='2026-11-15'
GROUP BY STK_ID,WORK_DATE`) — phải ra đúng ~271.473.240đ (không còn
~542.946.481đ như trước).

## 12.35 — Cột "Kênh" + lọc Hạng theo Kênh + biểu đồ Excel

**Bối cảnh**: xem VERSION.md mục 12.35 + `bc-chan-dung-khach-hang.md` mục
3.4/4.3 (đầy đủ hơn). **CÓ ĐỔI SCHEMA** `dwh.CustomerTiers` (thêm cột
`Kenh`).

⚠️ **BẮT BUỘC chạy `dwh/schema.sql` TRƯỚC `git pull`/restart code mới** —
sai thứ tự gây lỗi "Invalid column name 'Kenh'" ngay khi mở trang "Hạng
khách hàng"/sheet "Tổng hợp" của báo cáo "Chân dung khách hàng" (giống hệt
lớp sự cố bản 12.25 đã rút kinh nghiệm).

**Các bước**:
1. Chạy `dwh/schema.sql` trên `HCRC_DWH`.
2. `git pull origin main`.
3. `pm2 restart hcrc-rp-server`.
4. `pm2 restart hcrc-etl`.
5. `cd etl-admin && npm install && npm run build`, deploy bản build mới.

**Kiểm tra**: sheet "Chi tiết" có cột "Kênh" + có cả dòng "Khách vãng lai";
etl-admin → "Hạng khách hàng" có ô "Kênh" + nhãn "từ"/"đến"; "Xuất Excel
gộp tất cả sheet" có thêm tab ảnh biểu đồ ngay sau sheet "So sánh Thẻ-App-
Vãng lai" — xem đầy đủ mục 4.3.

## 12.34 — "Báo cáo chân dung khách hàng": sheet "So sánh Thẻ/App/Vãng lai" + biểu đồ

**Bối cảnh**: xem VERSION.md mục 12.34 + `bc-chan-dung-khach-hang.md` mục
2.5/3.3/4.2 (hướng dẫn ĐẦY ĐỦ, chi tiết hơn bản tóm tắt dưới đây). CÓ đổi
VIEW nguồn (DSMART16 + DSMART16_EOM) VÀ cần tạo Nguồn dữ liệu/job đồng bộ
MỚI (máy chủ KHÁC — `BRSERV-DBTG`/`Loyalty_SYNC`).

⚠️ **Thao tác sửa VIEW + resync lịch sử (bước 3-4, 9 dưới đây) không nằm
trong danh sách 4 domain "Doanh thu cuối ngày" bị ràng buộc cảnh báo bắt
buộc của dự án, nhưng VẪN chạm dữ liệu lịch sử production — chọn giờ ít
người xem "Báo cáo chân dung khách hàng", báo trước phòng MKT.**

**Các bước**:
1. `git pull origin main`.
2. Chạy LẠI `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng
   giao dịch (DSMART16 trung tâm).sql` trên `DSMART16`.
3. **(Nếu đã có job "Lịch sử")** Chạy LẠI `deploy/VIEW DSMART16_EOM/Thiết
   lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql` trên
   `DSMART16_EOM`.
4. Chạy `deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử
   dụng App (Loyalty_SYNC).sql` trên máy chủ `BRSERV-DBTG`, CSDL
   `Loyalty_SYNC`.
5. etl-admin → "Nguồn dữ liệu" → "Thêm" — tạo Nguồn dữ liệu tên ĐÚNG
   `BRSERV-DBTG - Loyalty_SYNC` (trỏ máy chủ/CSDL ở bước 4, tài khoản chỉ
   cần quyền `SELECT`).
6. `node etl/scripts/seedTheSuDungAppSync.js` (thư mục `etl/`).
7. `node rp-server/scripts/seedKhachHangChanDungReport.js` (thư mục
   `rp-server/`, KHÔNG truyền tham số — cập nhật `DefinitionJson` thêm
   `visualizationBySheet`).
8. `pm2 restart hcrc-etl` (nạp job mới ở bước 6).
9. `cd rp-server && npm install && pm2 restart hcrc-rp-server`.
10. `cd rp-user && npm install && npm run build`, deploy bản build mới.
11. `node etl/scripts/resyncKhachHangGiaoDichWatermark.js` (xem trước) rồi
    `--confirm` — resync lịch sử domain `khach_hang_giao_dich` (bù dữ liệu
    khách vãng lai) — **CHỈ chạy SAU bước 2-3**, có thể làm SAU bước 4-6
    (2 nhóm việc không bắt buộc đúng thứ tự lẫn nhau).

**Kiểm tra**: xem đầy đủ `bc-chan-dung-khach-hang.md` mục 4.2 — tóm tắt:
mở báo cáo → sheet "So sánh Thẻ/App/Vãng lai" → mặc định hiện biểu đồ
đường 3 nhóm theo tuần, nút "Xem bảng chi tiết" chuyển qua bảng; 3 sheet
cũ (Chi tiết/Tổng hợp/Hạng-X) KHÔNG có nút biểu đồ nào (không đổi gì).
Nhóm "Dùng App" hiện 0 cho tới khi job ở bước 6 chạy xong lượt đầu — không
phải lỗi.

## 12.33 — Tách tài liệu API "Kiểm tra voucher" riêng khỏi tài liệu check+redeem

**Bối cảnh**: xem VERSION.md mục 12.33 — tài liệu THUẦN TUÝ (`.md`), KHÔNG
đổi code/schema, KHÔNG cần restart gì.

**Các bước**: `git pull origin main`. (Không có bước nào khác.)

**Kiểm tra**: file `deploy/api/api-voucher-kiem-tra-gui-doi-tac.md` tồn
tại, chỉ có mục `/check` (không có `/redeem`); `deploy/api/Mục lục tài
liệu API.md` có dòng mới trỏ đúng file này.

## 12.32 — Báo cáo "Kế hoạch nhập hàng": nhóm Mart/Minimart + TỔNG LFL/Tổng chuỗi

**Bối cảnh**: xem VERSION.md mục 12.32 — KHÔNG đổi schema CSDL, KHÔNG cần
chạy script seed lại (không đổi `DefinitionJson`/cấu trúc cột khai báo,
chỉ đổi cách dựng DÒNG trong runner).

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/kehoachNhapHangCore.js`/
   `lib/kehoachNhapHangRunner.js` mới).

**Kiểm tra**: mở "Báo cáo Kế hoạch nhập hàng" — phải thấy tiêu đề nhóm
"MART"/"MINIMART" + dòng "TỔNG MART"/"TỔNG MINIMART" sau mỗi nhóm, và 2
dòng cuối bảng "TỔNG LFL"/"Tổng chuỗi (N siêu thị)". Siêu thị chưa khai
`LoaiChuoi` ở "Ánh xạ Điểm - STK_ID" rơi vào nhóm "CHƯA PHÂN LOẠI
MART/MINIMART" (không bị ẩn). "TỔNG LFL" ≤ "Tổng chuỗi".

## 12.31 — Mở rộng "quyền hẹp": thêm gán quyền xem báo cáo riêng

**Bối cảnh**: xem VERSION.md mục 12.31 — KHÔNG đổi schema CSDL (dùng lại
CHÍNH cờ `CanManageUserAccounts` đã có từ bản 12.29).

**Các bước**:
1. `git pull origin main`.
2. `cd rp-user && npm run build`, copy `dist/` mới (nhãn checkbox "Quyền
   hẹp" đổi; modal "Gán quyền riêng" + tab "Ma trận phân quyền" ẩn/hiện
   đúng phần theo quyền).
3. `pm2 restart hcrc-rp-server` (nạp `routes/users.js` mới).

**Kiểm tra**: đăng nhập bằng tài khoản có "quyền hẹp" (xem bản 12.29) —
vào "Người dùng" → "Gán quyền riêng" cho 1 tài khoản khác → tick 1 báo
cáo → Lưu — THÀNH CÔNG (không còn báo "Chỉ Admin hệ thống mới sửa được
quyền này"), KHÔNG thấy khối "Dashboard được xem thêm". Vào "Ma trận
phân quyền" — CHỈ thấy tab "Theo Người dùng" (không thấy "Theo Nhóm"/"Ma
trận Dashboard") — tick được 1 ô báo cáo của 1 người dùng, lưu ngay
thành công.

## 12.30 — Chuyển "Báo cáo Kế hoạch nhập hàng" sang menu "Báo cáo vận hành"

**Bối cảnh**: xem VERSION.md mục 12.30 — KHÔNG đổi schema CSDL, KHÔNG cần
restart service nào.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedKeHoachNhapHangReport.js` (KHÔNG
   truyền tham số — mặc định đã đổi sang `reports-van-hanh`) — script
   idempotent, chỉ `UPDATE MenuItemId` của báo cáo `bc-ke-hoach-nhap-hang`
   đã có sẵn, không tạo báo cáo mới, không ảnh hưởng quyền xem đã gán.

**Kiểm tra**: tải lại trang báo cáo (F5) — "Báo cáo Kế hoạch nhập hàng"
chuyển sang hiện ở tab "Báo cáo vận hành", KHÔNG còn ở "Báo cáo Mua hàng".

---

## 12.29 — "Quyền hẹp" mới: kích hoạt tài khoản + gán vai trò thường

**CÓ ĐỔI SCHEMA** (`rp-db/schema.sql`, cột mới `app.Roles.CanManageUserAccounts`)
**PHẢI chạy TRƯỚC `git pull`/restart** — xem chi tiết tính năng ở
VERSION.md mục 12.29.

**Các bước, ĐÚNG THỨ TỰ**:

1. **DBA** — Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (thêm cột
   `app.Roles.CanManageUserAccounts BIT NOT NULL DEFAULT 0`, migrate
   idempotent, KHÔNG xoá/đổi dữ liệu đã có — mặc định `0`, không ảnh
   hưởng vai trò nào đang có).
2. **IT/Dev** — `git pull origin main`.
3. **IT/Dev** — `cd rp-user && npm run build`, copy `dist/` mới (trang
   "Vai trò" thêm checkbox cấp quyền hẹp, trang "Người dùng" thêm nút
   "Kích hoạt"/"Khoá" riêng + ẩn vai trò Admin hệ thống khỏi màn "Gán vai
   trò" khi người xem không phải Admin hệ thống thật).
4. **IT/Dev** — `pm2 restart hcrc-rp-server` (nạp
   `lib/auth.js`/`lib/permissions.js`/`routes/users.js`/`routes/roles.js`/
   `routes/me.js` mới).

**Không cần đổi gì ở `etl`/`etl-admin`/`api-server`/`api-admin` — bản này
CHỈ ảnh hưởng `rp-server`/`rp-user`.**

**Cách kiểm tra sau khi deploy**:
1. Vào "Vai trò" (Admin hệ thống) → Thêm 1 vai trò test (vd "Test quản lý
   TK") → "Gán quyền" → tick "Cho phép kích hoạt tài khoản + gán vai trò
   thường" → Lưu.
2. Vào "Người dùng" → Tạo/chọn 1 tài khoản test → "Gán vai trò" → tick
   ĐÚNG vai trò test vừa tạo (không tick Admin) → Lưu.
3. Đăng xuất, đăng nhập bằng tài khoản test đó (cần có menu "Phân quyền"
   — gán thêm nếu tài khoản test chưa có). Xác nhận:
   - Thấy nút "Kích hoạt"/"Khoá" ở mỗi dòng tài khoản (khác nút "Sửa" —
     "Sửa" vẫn KHÔNG hiện, chỉ Admin hệ thống thật mới thấy).
   - Bấm "Kích hoạt"/"Khoá" cho 1 tài khoản khác — THÀNH CÔNG, và tài
     khoản đó KHÔNG bị đổi Email/Phòng ban/... gì khác.
   - Mở "Gán vai trò" cho 1 tài khoản khác — KHÔNG thấy vai trò "Admin"
     (Hệ thống) trong danh sách tick. Gán được 1 vai trò THƯỜNG khác —
     THÀNH CÔNG.
   - (Tuỳ chọn, kiểm tra server chặn thật) Gọi thẳng
     `PUT /api/system/users/:id/roles` với `roleIds` chứa Id vai trò Admin
     bằng tài khoản test này (vd qua DevTools) — PHẢI trả lỗi 403, KHÔNG
     ghi gì vào CSDL.

---

## 12.26 + 12.27 + 12.28 — TRIỂN KHAI GỘP (cả 3 bản CHƯA lên server, làm 1 LƯỢT theo đúng thứ tự dưới đây)

**Bối cảnh**: 3 bản merge liên tiếp (12.26/12.27/12.28) chưa bản nào được
deploy — theo yêu cầu người dùng, gộp chung 1 lượt hướng dẫn triển khai
thay vì làm riêng từng bản. Xem chi tiết tính năng ở VERSION.md các mục
tương ứng. **ĐỔI SCHEMA CẢ 2 CSDL** (`HCRC_RP` + `HCRC_ETL`) — PHẢI chạy
schema TRƯỚC `git pull`/restart (sai thứ tự gây lỗi `Invalid column
name`/CHECK constraint ngay khi dùng tính năng liên quan — xem sự cố thật
đã xảy ra ở bản 12.25, không được lặp lại).

**Các bước, ĐÚNG THỨ TỰ**:

1. **DBA** — Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (thêm giá trị
   `'kehoachNhapHang'` vào CHECK constraint `CK_ReportCatalog_SourceType`
   — bản 12.28, migrate idempotent, KHÔNG xoá/đổi dữ liệu đã có).
2. **DBA** — Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (tạo bảng mới
   `etl.HubStores` — bản 12.28, idempotent).
3. **DBA** — Chạy Script B trong "deploy/VIEW DSMART16 (trung tâm)/Thiết
   lập VIEW Doanh thu theo Mã hàng-Ngành hàng (Script A+B, DSMART16 +
   DSMART16_EOM).sql" trên CSDL `DSMART16_EOM` (bản 12.27 — VIEW Lịch sử
   cho domain `doanhthu_sku_nganhhang`).
4. **DBA** — Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập
   hàng chi nhánh (DSMART16 trung tâm).sql" trên CSDL `DSMART16` (VIEW
   MỚI `V_HCRC_NHAPHANG_CHINHANH` — bản 12.28).
5. **IT/Dev** — `git pull origin main`.
6. **IT/Dev** — Áp lại nội dung MỚI của `deploy/nginx.conf` vào file cấu
   hình Nginx thật trên server (bản 12.26 — thêm 1 `location` riêng cho 5
   route export, timeout 600s), rồi:
   ```
   nginx -t && systemctl reload nginx
   ```
7. **IT/Dev** — `pm2 restart hcrc-etl` (nạp route `/admin/hub-stores`,
   `/admin/sales-targets-kehoach-nhap-hang` mới — bản 12.28).
8. **IT/Dev** — `cd etl-admin && npm run build`, copy `dist/` mới (2
   trang mới "Siêu thị HUB"/"Kế hoạch nhập hàng" — bản 12.28).
9. **IT/Dev hoặc Admin etl-admin** — Chạy
   `node etl/scripts/seedDoanhThuSkuNganhHangSync.js --with-history`
   (thư mục `etl/`) — tạo job đồng bộ Lịch sử cho `doanhthu_sku_nganhhang`
   (bản 12.27, CẦN bước 3 đã chạy xong trước).
10. **IT/Dev hoặc Admin etl-admin** — Chạy
    `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm`
    (thư mục `etl/`) — reset watermark CẢ 2 job (Live + Lịch sử) của
    domain `doanhthu_sku_nganhhang` để quét lại từ đầu, lấy dữ liệu Y-1
    (bản 12.27). ⚠️ Domain NÀY KHÔNG thuộc nhóm "Doanh thu cuối ngày"
    (`doanhthu_chinhanh`/`giaodich_chinhanh`...) nên KHÔNG cần tuân theo
    quy trình cảnh báo riêng của nhóm đó — vẫn nên chạy ngoài giờ cao
    điểm nếu thuận tiện (domain này có khối lượng dữ liệu tương đối nhỏ,
    không phải lịch sử ~93 tháng).
11. **IT/Dev hoặc Admin etl-admin** — Chạy
    `node etl/scripts/seedNhapHangChinhanhSync.js` (thư mục `etl/`) — tạo
    job đồng bộ domain MỚI `nhaphang_chinhanh` (bản 12.28, cần bước 4 đã
    chạy xong trước).
12. **Admin etl-admin** — Vào "Siêu thị HUB", khai đúng 5 Mã Điểm là kho
    HUB (bản 12.28).
13. **Admin etl-admin** — Vào "Kế hoạch nhập hàng", upload Excel kế
    hoạch tháng hiện tại (MaSieuThi/Thang/KeHoachNhap) — có thể làm SAU,
    báo cáo vẫn chạy được, chỉ thiếu cột "Kế hoạch" (bản 12.28).
14. **IT/Dev** — `pm2 restart hcrc-rp-server` (nạp toàn bộ thay đổi
    `lib/reportEngine.js`/`lib/adhocReportEngine.js`/`lib/pushSaleCore.js`/
    `lib/brgWeeklyPostCore.js`/`lib/phuHangCoreRunner.js`/
    `lib/reportFactsHelpers.js`/`lib/compositeReportRunner.js` (bản
    12.27) + `routes/reports.js`/`routes/dashboards.js` (bản 12.26) +
    SourceType `kehoachNhapHang` mới/`lib/kehoachNhapHangCore.js`/
    `lib/kehoachNhapHangRunner.js`/`lib/hubStores.js` (bản 12.28)).
15. **IT/Dev** — Restart `api-server` KHÔNG bắt buộc (bản 12.27 chỉ thêm
    cờ tuỳ chọn ở `api-server/lib/reportEngine.js`, mặc định tắt) — nên
    restart luôn cho nhất quán nếu tiện.
16. **IT/Dev** — Chạy
    `node rp-server/scripts/seedKeHoachNhapHangReport.js [menuCode]`
    (thư mục `rp-server/`, mặc định menu `reports-mua-hang`) — tạo báo
    cáo MỚI `bc-ke-hoach-nhap-hang` (bản 12.28).
17. **Admin rp-user** — Gán quyền xem báo cáo `bc-ke-hoach-nhap-hang`
    (Hệ thống → Phân quyền) (bản 12.28).

**Kiểm tra sau khi deploy xong (combined)**:
- **12.26**: mở 1 báo cáo nhiều dòng từng báo lỗi (vd Doanh thu ngành
  hàng/Mã hàng, chọn khoảng thời gian dài) → "Xuất Excel" → chờ xong bình
  thường, KHÔNG còn báo lỗi mạng giữa chừng. Thử tương tự với "Xuất Excel"
  toàn bộ 1 Dashboard nhiều Ô.
- **12.27**: mở báo cáo Push Sale 1 chiến dịch có dữ liệu → "Số lượng"
  khác 0; với chiến dịch cách đây >1 năm → "Y-1" phải có số liệu (sau khi
  job Lịch sử quét xong — theo dõi etl-admin → Log). Đối chiếu lại 1 ngày
  cụ thể trong 40 ngày gần nhất ở "Doanh thu theo ngành hàng - theo mã
  hàng"/BRG Weekly Post/"Phủ hàng Core" — số liệu KHÔNG tăng gấp đôi.
- **12.28**: xem đầy đủ mục "4. Cách kiểm tra" trong `bc-ke-hoach-nhap-hang.md`
  — mở báo cáo "Báo cáo Kế hoạch nhập hàng" (menu "Mua hàng"), kiểm tra cả
  4 cột có số liệu đúng, cột "Là kho HUB" đúng 5 siêu thị đã khai.

---

## 12.27 — Push Sale "Số lượng"/"Y-1" + sửa lỗi tính gấp đôi khi job Live/Lịch sử chồng lấn

**Bối cảnh**: xem VERSION.md mục 12.27. KHÔNG đổi schema CSDL. Việc 1
(DBA tạo VIEW Lịch sử) PHẢI làm TRƯỚC việc 2 (chạy --with-history).

**Các bước**:
1. (Nếu chưa làm — sửa "Số lượng" = 0) Chạy lại
   `node etl/scripts/seedDoanhThuSkuNganhHangSync.js` rồi
   `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm`
   (xem hướng dẫn chi tiết đã gửi riêng khi phát hiện lỗi này).
2. DBA chạy Script B trong "deploy/VIEW DSMART16 (trung tâm)/Thiết lập
   VIEW Doanh thu theo Mã hàng-Ngành hàng (Script A+B, DSMART16 +
   DSMART16_EOM).sql" trên CSDL `DSMART16_EOM`.
3. `git pull origin main`.
4. `node etl/scripts/seedDoanhThuSkuNganhHangSync.js --with-history`
   (thư mục `etl/`) — tạo job đồng bộ Lịch sử.
5. `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm` —
   reset watermark CẢ 2 job (Live + Lịch sử) để quét lại từ đầu, lấy dữ
   liệu Y-1.
6. `pm2 restart hcrc-rp-server` (nạp `lib/reportEngine.js`/
   `lib/adhocReportEngine.js`/`lib/pushSaleCore.js`/
   `lib/brgWeeklyPostCore.js`/`lib/phuHangCoreRunner.js`/
   `lib/reportFactsHelpers.js`/`lib/compositeReportRunner.js` mới).
7. Restart `api-server` KHÔNG bắt buộc (đổi `api-server/lib/reportEngine.js`
   chỉ thêm cờ tuỳ chọn, mặc định tắt — nhưng restart luôn cho nhất quán
   nếu tiện).

**Kiểm tra**: mở báo cáo Push Sale 1 chiến dịch có dữ liệu → "Số lượng"
khác 0 ở M/M-1; với chiến dịch có khoảng ngày cách đây >1 năm → "Y-1"
cũng phải có số liệu khác 0 (sau khi job Lịch sử quét xong — theo dõi
etl-admin → Log, domain nhiều dòng có thể mất lâu). Mở lại báo cáo "Doanh
thu theo ngành hàng - theo mã hàng"/BRG Weekly Post/"Phủ hàng Core" — số
liệu KHÔNG được tăng gấp đôi so với trước khi deploy (đối chiếu 1 ngày cụ
thể trong 40 ngày gần nhất).

---

## 12.26 — SỬA LỖI THẬT: xuất Excel/PDF báo cáo/Dashboard nhiều dòng báo "Failed to fetch"

**Bối cảnh**: xem VERSION.md mục 12.26 — KHÔNG đổi schema CSDL. Cần đổi
CẢ code (Node) VÀ hạ tầng (Nginx) — thiếu 1 trong 2 bên thì bên còn lại
vẫn cắt kết nối trước, lỗi KHÔNG hết hoàn toàn.

**Các bước**:
1. `git pull origin main`.
2. Áp lại nội dung MỚI của `deploy/nginx.conf` vào file cấu hình Nginx
   thật trên server (thêm 1 `location` riêng cho 5 route export, timeout
   600s) — rồi:
   ```
   nginx -t && systemctl reload nginx
   ```
3. `pm2 restart hcrc-rp-server` (nạp `routes/reports.js`/`routes/dashboards.js`
   mới — middleware `extendExportTimeout`).
4. Không cần build lại `rp-user` (không đổi gì ở frontend), không cần
   restart etl/api-server.

**Kiểm tra**: mở 1 báo cáo nhiều dòng từng báo lỗi (vd Doanh thu ngành
hàng/Mã hàng, chọn khoảng thời gian dài) → bấm "Xuất Excel" → chờ xong
bình thường (có thể vài phút với dữ liệu rất nhiều), KHÔNG còn báo lỗi
mạng giữa chừng. Thử lại với 1 Dashboard có nhiều Ô cùng lúc → "Xuất
Excel" toàn bộ Dashboard cũng phải xong bình thường.

---

## 12.25 — SỬA LỖI THẬT: tài khoản "Siêu Thị" chưa gán "Phạm vi dữ liệu" xem được Toàn bộ + đổi nhãn "giao dịch" → "voucher"

**Bối cảnh**: xem VERSION.md mục 12.25 — ĐỔI SCHEMA (`app.Users` thêm cột
`StoreScopeManuallySet`, migrate idempotent, KHÔNG xoá/đổi dữ liệu đã có).

**Các bước**:
1. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (DBA).
2. `git pull origin main`.
3. `cd rp-user && npm run build`, copy `dist/` mới (cột "Phạm vi dữ liệu"
   + màn sửa ở trang "Người dùng" đổi hiển thị).
4. `pm2 restart hcrc-rp-server` (nạp `lib/permissions.js`/`lib/departmentStoreMapping.js`/
   `routes/users.js`/`lib/voucherThuHoiRunner.js`/`lib/doanhThuTongHopHcrcRunner.js`
   mới).

**Kiểm tra**: mở trang "Người dùng" (Hệ thống → Phân quyền) — tìm 1 tài
khoản `WorkLocation="Siêu Thị"` CHƯA từng được gán "Phạm vi dữ liệu", có
Department khớp đúng tên 1 siêu thị trong "Ánh xạ Điểm - STK_ID" — cột
"Phạm vi dữ liệu" phải hiện "Giới hạn (tự động theo Phòng ban): <tên siêu
thị>" (KHÔNG còn "Toàn bộ"). Đăng nhập bằng tài khoản đó (hoặc đợi > 60
giây nếu vừa đổi), mở "Báo cáo thu hồi Voucher" — chỉ thấy đúng dữ liệu
của siêu thị đó, cột "Số voucher"/"Mã voucher"/"Ngày voucher" đã đổi nhãn
(không còn "giao dịch"). Mở lại "Phạm vi dữ liệu" cho tài khoản đó — phải
thấy siêu thị đã tick SẴN; bấm "Lưu" ngay (không đổi gì) rồi kiểm tra lại
báo cáo — vẫn phải CÒN giới hạn đúng siêu thị đó (không bị xoá về "Toàn
bộ").

**Rà soát sau deploy (khuyến nghị, không bắt buộc dừng deploy)**: các tài
khoản "Siêu Thị" ĐÃ CÓ TRƯỚC bản này mà Admin từng chủ ý chọn "Toàn bộ"
(hiếm) sẽ bị tự suy thu hẹp lại — xem VERSION.md mục 12.25 phần "Lưu ý
khi triển khai".

## 12.24 — Push Sale: cột "Mã ST" tự nội suy mã kho (STK_ID) sang đúng Mã Điểm

**Bối cảnh**: xem VERSION.md mục 12.24 — chỉ sửa code
(`etl/routes/admin/pushSaleCampaigns.js` + text hướng dẫn
`etl/lib/pushSaleImport.js`/etl-admin), không đổi schema CSDL, không cần
chạy lại script gì.

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm run build`, copy `dist/` mới (hiện thêm cảnh báo
   "đã tự nội suy N dòng" sau khi nhập file).
3. `pm2 restart hcrc-etl`.

**Kiểm tra**: etl-admin → "Chiến dịch Push Sale" → nhập 1 file có 1 dòng
gõ MÃ KHO (STK_ID, xem "Ánh xạ Điểm - STK_ID") thay vì Mã Điểm ở cột "Mã
ST" — phải nhập thành công kèm thông báo "đã tự nội suy..." ghi rõ mã kho
nào -> Mã Điểm nào; cột "Siêu thị" ở bảng Mã hàng phải hiện ĐÚNG tên siêu
thị đó (không phải mã kho trần).

## 12.23 — Push Sale: chỉ tiêu theo từng siêu thị + bộ lọc "Siêu thị"

**Bối cảnh**: xem VERSION.md mục 12.23 — ĐỔI SCHEMA (`dwh.PushSaleCampaignSkus`
thêm cột `MaDiem`, `dwh.ReportFacts` thêm cột computed `StkId` + index —
cả 2 migrate idempotent, an toàn chạy lại, KHÔNG xoá/đổi dữ liệu đã có).

**Các bước**:
1. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (DBA).
2. `git pull origin main`.
3. `cd etl-admin && npm run build`, copy `dist/` mới (cột "Siêu thị" mới
   ở bảng Mã hàng, file mẫu/file xuất thêm cột "Mã ST"/"Tên ST áp dụng").
4. `pm2 restart hcrc-etl` (nạp route mới `etl/routes/admin/pushSaleCampaigns.js`
   + frontend etl-admin mới build).
5. `node rp-server/scripts/seedPushSaleReport.js` (thư mục `rp-server/`) —
   cập nhật `DefinitionJson` của báo cáo `bc-push-sale`, thêm bộ lọc
   "Siêu thị".
6. `pm2 restart hcrc-rp-server` (nạp `lib/pushSaleCore.js`/`lib/pushSaleRunner.js`
   mới).

**Kiểm tra**: xem đầy đủ mục "Cách kiểm tra" trong `bc-push-sale.md` —
tối thiểu: nhập 1 mã hàng "All" + 1 mã hàng theo 2 Mã Điểm cụ thể khác
nhau; mở báo cáo không lọc (kết quả như cũ) rồi lọc "Siêu thị" = 1 Mã
Điểm cụ thể (mã hàng "All" hiện Kế hoạch trống nhưng Thực đạt vẫn đúng
số của siêu thị đó; mã hàng khai siêu thị khác biến mất khỏi bảng).

## 12.22 — SỬA LỖI THẬT: "Theo dõi doanh thu MTD theo kế hoạch" — cột "Thực đạt (MTD) — Tổng"/"(M-1)"/"(Y-1)" trống hoàn toàn

**Bối cảnh**: xem VERSION.md mục 12.22 — chỉ sửa code
(`lib/doanhThuMtdKeHoachRunner.js`, đổi đúng tên khoá measure từ
`DoanhThu` sang `doanhThu`), không đổi schema CSDL, không cần resync gì
— domain `doanhthu_chinhanh` vẫn luôn có dữ liệu đúng, lỗi chỉ ở cách
code đọc tên trường.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/doanhThuMtdKeHoachRunner.js` đã sửa).

**Kiểm tra**: mở "Theo dõi doanh thu MTD theo kế hoạch" — cột "Thực đạt
(MTD) — Tổng", "(M-1) Thực hiện", "(Y-1) Thực hiện cùng kỳ" phải ra số
bình thường cho mọi siêu thị đã có dữ liệu (không còn trống trơn như
trước) — đối chiếu vài siêu thị với báo cáo "Doanh thu cuối ngày" (đã
xác nhận đúng) để chắc chắn số khớp.

## 12.21 — Thêm "khoảng thời gian dữ liệu" (periodLabel) cho 9 báo cáo dùng runner riêng

**Bối cảnh**: xem VERSION.md mục 12.21 — chỉ sửa code
(`lib/compositeReportRunner.js`/`lib/customerProfileRunner.js`/
`lib/pushSaleRunner.js`/`lib/voucherThuHoiRunner.js`/
`lib/purchaseOrderRunner.js`/`lib/nganhHangBrgRunner.js`/
`lib/doanhThuTongHopHcrcRunner.js`/`lib/dioNganhHangRunner.js`/
`lib/topSellingZeroStockRunner.js`/`lib/reportTitleDate.js`/
`lib/reportRunner.js`), không đổi schema CSDL. Hoàn tất Phần 3/3 (Phần
1-2 xem bản 12.19).

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp toàn bộ 11 file đã sửa).

**Kiểm tra**: mở lần lượt vài báo cáo đại diện mỗi nhóm — "Chân dung khách
hàng", "Báo cáo Push Sale", "Báo cáo thu hồi Voucher", 1 trong 6 báo cáo
"Mua hàng", "Doanh thu theo ngành hàng", "Doanh thu tổng hợp", "DIO theo
ngành hàng", "Top bán chạy đang tồn kho = 0", và 1 báo cáo bất kỳ
`SourceType='composite'` (vd "Báo cáo nhanh doanh thu chi nhánh") — phải
thấy dòng chữ nhỏ thể hiện khoảng thời gian ngay dưới tiêu đề trên web.
Với báo cáo đã có ngày trong tiêu đề xuất Excel/PDF (vd 2 báo cáo "Doanh
thu theo ngành hàng", 2 báo cáo "Doanh thu tổng hợp", 6 báo cáo "Mua
hàng") — xuất thử, xác nhận tiêu đề tài liệu chỉ hiện ngày ĐÚNG 1 LẦN.

## 12.20 — SỬA LỖI THẬT: file mẫu + file xuất lại "Chỉ tiêu Doanh thu MTD theo kế hoạch" thiếu 7 cột tuỳ chọn

**Bối cảnh**: xem VERSION.md mục 12.20 — chỉ sửa code (`etl/server.js`),
không đổi schema CSDL, không cần resync gì.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (nạp `etl/server.js` đã sửa).

**Kiểm tra**: etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch" → Tải
file mẫu → phải thấy đủ 10 cột (`MaSieuThi`/`Thang`/`ChiTieuDoanhThu`/
`ChiTieuBanLe`/`ChiTieuB2B`/`CTTV`/`Horeca`/`KhachBuon`/
`UocThucHienBanLe`/`UocThucHienBanBuon`). Nếu trước đây đã nhập dữ liệu
có 7 cột này — tải "Xuất" lại, xác nhận các giá trị đã nhập trước đó vẫn
hiện đúng (không bị mất).

## 12.19 — Thêm "khoảng thời gian dữ liệu" (periodLabel) cho báo cáo 'directDb' có bộ lọc ngày

**Bối cảnh**: xem VERSION.md mục 12.19 — chỉ sửa code (`lib/reportRunner.js`,
`lib/reportTitleDate.js`), không đổi schema CSDL. Mới làm Phần 1/2 (nhóm
báo cáo `directDb` dùng chung) — các báo cáo dùng runner riêng (Chân
dung khách hàng, Push Sale...) sẽ bổ sung ở bản sau.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/reportRunner.js`/
   `lib/reportTitleDate.js` đã sửa).

**Kiểm tra**: mở bất kỳ báo cáo `SourceType='directDb'` có bộ lọc
"Khoảng ngày báo cáo" (vd "Bán buôn chi tiết theo khách hàng") trên
web, lọc 1 khoảng ngày bất kỳ — phải thấy dòng chữ nhỏ "Dữ liệu từ
.../... đến .../..." ngay dưới tiêu đề. Với báo cáo đã có sẵn ngày
trong tiêu đề xuất Excel/PDF (vd 4 báo cáo "Doanh thu cuối ngày", "Bán
buôn chi tiết theo khách hàng"...) — xuất thử Excel/PDF, xác nhận tiêu
đề tài liệu CHỈ hiện ngày ĐÚNG 1 LẦN (không lặp lại 2 định dạng khác
nhau).

## 12.18 — Đổi nhãn cột "N-1" → "Y-1" (Month/Year, đúng chuẩn tiếng Anh)

**Bối cảnh**: xem VERSION.md mục 12.18 — chỉ sửa nhãn hiển thị, không
đổi schema/công thức.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp cả 3 file `lib/doanhThuMtdKeHoachRunner.js`/
   `lib/doanhThuNganhHangMtdKeHoachRunner.js`/`lib/pushSaleRunner.js`).

**Kiểm tra**: mở 3 báo cáo "Theo dõi doanh thu MTD theo kế hoạch"/"Doanh
thu ngành hàng theo MTD"/"Báo cáo Push Sale" — mọi cột trước đây ghi
"N-1" nay phải ghi "Y-1".

## 12.17 — SỬA LỖI THẬT: "Báo cáo Push Sale" sheet "Recap" thiếu cột %so Kế hoạch + sai thứ tự cột

**Bối cảnh**: xem VERSION.md mục 12.17 — chỉ sửa code, không đổi schema
CSDL.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/pushSaleRunner.js` đã sửa).

**Kiểm tra**: mở "Báo cáo Push Sale" → sheet "Recap (theo Ngành hàng)" —
phải thấy đủ 2 cột mới "% Doanh số M so Kế hoạch"/"% Lợi nhuận M so Kế
hoạch" nằm ngay trong khối Doanh số/Lợi nhuận (không còn tách riêng 3
cột %Doanh số ra cuối bảng như trước), nhãn cột "Doanh số kế hoạch"/"Lợi
nhuận kế hoạch"/"% Lợi nhuận KH" (không còn "dự kiến").

## 12.16 — SỬA LỖI THẬT: dòng Tổng hiện ở đầu bảng gây hiểu nhầm "không có" + "chọn nhiều rồi xoá không ăn thua" ở 22 trang CRUD

**Bối cảnh**: xem VERSION.md mục 12.16 — 2 lỗi thật người dùng báo cáo,
không đổi schema CSDL.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/doanhThuMtdKeHoachRunner.js`/
   `lib/doanhThuNganhHangMtdKeHoachRunner.js` đã sửa — đổi vị trí dòng
   Tổng).
3. Build lại CẢ 3 frontend rồi deploy lại như thường lệ (22 trang sửa
   trải khắp cả 3 app):
   ```
   cd etl-admin && npm run build
   cd ../rp-user && npm run build
   cd ../api-admin && npm run build
   ```

**Kiểm tra**:
- Mở "Theo dõi doanh thu MTD theo kế hoạch" và "Doanh thu ngành hàng
  theo MTD" — dòng "Tổng toàn chuỗi"/"NSO"/"LFL"/"Tổng toàn ngành hàng"
  phải nằm Ở CUỐI bảng (sau chi tiết từng siêu thị/ngành hàng), không
  còn ở đầu.
- Vào bất kỳ trang có checkbox chọn nhiều + nút "Xoá N mục đã chọn" (vd
  etl-admin → "Chỉ tiêu ..."/"Nguồn dữ liệu"/"Vai trò", rp-user → "Phân
  quyền" → "Vai trò", api-admin → "Đối tác API"...) — chọn vài dòng,
  trong đó CỐ Ý để 1 dòng đã bị xoá sẵn ở tab khác (hoặc bất kỳ dòng nào
  gây lỗi), bấm "Xoá N mục đã chọn" — PHẢI thấy các dòng KHÁC vẫn xoá
  được bình thường, chỉ dòng lỗi được báo riêng tên + lý do (KHÔNG còn
  dừng cả loạt ở dòng lỗi đầu tiên).

## 12.15 — etl-admin: thêm ô tìm kiếm người dùng + "Import gán vai trò hàng loạt" (cả 2 app)

**Bối cảnh**: xem VERSION.md mục 12.15 — tính năng mới, không đổi schema.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (nạp `lib/roleAssignmentImport.js`/route
   `/users/bulk-assign-roles/*` mới + ô tìm kiếm trang "Phân quyền").
3. `pm2 restart hcrc-rp-server` (nạp `lib/roleAssignmentImport.js`/route
   `/system/users/bulk-assign-roles/*` mới).
4. Build lại CẢ 2 frontend rồi deploy lại như thường lệ:
   ```
   cd etl-admin && npm run build
   cd ../rp-user && npm run build
   ```

**Kiểm tra**:
- etl-admin → "Phân quyền" — thấy ô tìm kiếm người dùng + nút "Import gán
  vai trò (Excel)".
- rp-user → "Phân quyền" → "Người dùng" — thấy nút "Import gán vai trò
  (Excel)" cạnh "Kích hoạt hàng loạt (Excel)".
- Bấm "Tải file mẫu" ở 1 trong 2 app — ra đúng file 2 cột
  Username/Vai trò + vài dòng ví dụ.
- Thử import 1 file nhỏ — xem trước đúng trạng thái từng dòng (sẽ gán/đã
  có sẵn/không thấy Username/không thấy Vai trò/trùng trong file), bấm
  "Xác nhận gán" — vào lại "Gán vai trò" của đúng người đó, thấy vai trò
  MỚI đã CỘNG THÊM, các vai trò CŨ vẫn còn nguyên (không bị xoá).

## 12.14 — SỬA LỖI THẬT: "Báo cáo chân dung khách hàng" không ra Tên/SĐT (nguồn tra danh tính sai bảng từ bản 12.8)

**Bối cảnh**: xem VERSION.md mục 12.14 — điều tra xác nhận `dbo.PMCRDCODE`
(nguồn tra danh tính từ bản 12.8) là bảng SAI hoàn toàn (0% join với mã
thẻ thật), đổi sang `dbo.CRD_INFO` (100% join được).

**Các bước**:
1. `git pull origin main`.
2. Chạy LẠI `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql`
   trên `DSMART16` — đổi nguồn VIEW `vw_TheKhachHang` từ `dbo.PMCRDCODE`
   sang `dbo.CRD_INFO` (`CREATE OR ALTER`, an toàn chạy lại). File đã kèm
   sẵn các câu kiểm tra nhanh (join rate với STRANS, kiểm tra trùng
   CARD_ID) — chạy thử trước khi qua bước 3.
3. ⚠️ **BẮT BUỘC, KHÔNG được bỏ qua** — vào etl-admin → "Đồng bộ", tìm job
   **"Thẻ khách hàng - Live (DSMART16)"**, bấm **"Chạy thử"** để đồng bộ
   lại NGAY. Job này chỉ chạy cron 1 lần/tuần (Chủ nhật 4h20 sáng) — nếu
   bỏ qua bước này, `dwh.ReportFacts` vẫn giữ dữ liệu CŨ (sai) tối đa 7
   ngày, báo cáo tiếp tục hiện "(Chưa xác định)" cho gần như toàn bộ
   khách hàng dù VIEW đã sửa đúng từ bước 2. AN TOÀN chạy lại bất kỳ lúc
   nào (job snapshot danh mục, không phải dữ liệu lịch sử nhạy cảm như 4
   báo cáo "Doanh thu cuối ngày").
4. `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/
   `lib/customerProfileRunner.js` đã sửa — gộp
   `resolveCustomerIdentity()` dùng chung 2 sheet).

**Kiểm tra sau triển khai**: mở "Báo cáo chân dung khách hàng" (menu "Báo
cáo MKT") sau khi job ở bước 3 chạy xong — cột "Tên khách hàng"/"Số điện
thoại" phải ra đúng tên thật cho phần lớn khách hàng (không còn trống
trơn/"(Chưa xác định)" tràn lan như trước), đối chiếu vài khách hàng quen
thuộc để xác nhận đúng Tên/SĐT thật.

**KHÔNG cần xoá dữ liệu CŨ trong `dwh.ReportFacts`** trước khi chạy bước
3 — ~320.000 dòng tra theo PMCRDCODE sai nằm KHÁC không gian khoá `CardId`
(format `AA.../C3.../C4...`) với dữ liệu đúng từ CRD_INFO/STRANS (format
`E1...`), không đụng/ghi đè lẫn nhau, vô hại.

---

## 12.13 — etl-admin: đồng bộ tài khoản HCRC Workspace (mirror rp-server) + Ma trận quyền báo cáo Xuất/Nhập Excel + Kích hoạt hàng loạt (cả 2 app)

**Bối cảnh**: xem VERSION.md mục 12.13. 3 phần ĐỘC LẬP, triển khai được
riêng lẻ nhưng khuyến nghị làm cả 3 cùng lượt.

**Các bước**:
1. `git pull origin main`.
2. Chạy `etl-db/schema.sql` trên CSDL ETL (HCRC_ETL) — thêm cột mới vào
   `admin.AdminUsers` (`AuthSource`, `Email`/`Phone`/`Department`/
   `Position`/`WorkLocation`, `LastSyncedAt`, `CachedPasswordHash(At)`,
   `PasswordHash` chuyển NULLable) + bảng mới `admin.HcrcWorkspaceSettings`
   — toàn bộ script đều IDEMPOTENT (chạy lại không lỗi nếu đã có).
3. `pm2 restart hcrc-etl` (nạp `lib/adminAuth.js`/`lib/hcrcWorkspaceClient.js`/
   route `/admin/hcrc-workspace`/`/admin/users` mới).
4. `pm2 restart hcrc-rp-server` (nạp `lib/accessMatrixImport.js`/
   `lib/usernameListImport.js`/route `/system/users/access-matrix/*` và
   `/system/users/bulk-activate/*` mới — KHÔNG đổi schema `rp-db`, bảng
   `app.UserReportAccess` đã có sẵn từ trước).
5. Build lại CẢ 2 frontend rồi deploy lại như thường lệ:
   ```
   cd etl-admin && npm run build
   cd ../rp-user && npm run build
   ```
6. Vào etl-admin → "Vai trò" → gán menu **"Xác thực HCRC Workspace"**
   (`system-hcrc-workspace`) cho đúng nhóm quyền Admin hệ thống (hoặc
   nhóm cần cấu hình) — menu MỚI, chưa vai trò nào có sẵn.
7. Vào etl-admin → "Xác thực HCRC Workspace" — khai Base URL + Khoá API
   (CÙNG thông tin đã khai bên rp-user "Xác thực HCRC Workspace", nhưng
   đây là cấu hình RIÊNG, phải khai lại — 2 CSDL khác nhau), bật "Bật xác
   thực HCRC Workspace cho tài khoản ETL", bấm "Kiểm tra kết nối" trước
   khi "Lưu cấu hình".
8. Kiểm tra:
   - rp-user → "Phân quyền" → "Ma trận" → "Theo Người dùng (quyền riêng)"
     — thấy 2 nút "Xuất Excel"/"Nhập Excel"; "Người dùng" — thấy nút
     "Kích hoạt hàng loạt (Excel)".
   - etl-admin → "Phân quyền" — thấy đủ 3 nút mới "Đồng bộ tài khoản
     (HCRC Workspace)"/"Kích hoạt hàng loạt (Excel)"/"Nguồn xác thực"
     (trên từng dòng).
   - Bấm "Đồng bộ tài khoản" ở etl-admin — đối chiếu số thêm/cập nhật/tự
     khoá với danh bạ HWS thật; tài khoản mới tạo mặc định "Chưa cho phép
     kết nối", dùng ngay "Kích hoạt hàng loạt (Excel)" để mở hàng loạt
     thay vì bấm từng dòng.

**CẢNH BÁO** (đã sửa trong chính bản này, nêu lại để IT biết nếu gặp khi
vận hành): nếu lần "Đồng bộ tài khoản" nào đó báo lỗi 502 "Danh bạ HCRC
Workspace trả về RỖNG" — đây là hành vi ĐÚNG Ý (chặn chủ động, không tự
khoá nhầm hàng loạt tài khoản đang hoạt động) khi API HWS trả lỗi tạm
thời kiểu "200 kèm mảng rỗng" thay vì mã lỗi thật — kiểm tra lại kết
nối/cấu hình HWS rồi thử đồng bộ lại, KHÔNG phải lỗi ở phía hệ thống
HCRC-report.

## 12.12 — "Báo cáo chân dung khách hàng": thêm Lợi nhuận/%Tỷ lệ lợi nhuận/Ngành hàng mua nhiều nhất

**Bối cảnh**: xem VERSION.md mục 12.12 và `bc-chan-dung-khach-hang.md`
mục 3.1/4.1 (hướng dẫn đầy đủ nhất, có kèm bước kiểm tra chi tiết).

**Các bước** (server ĐÃ CÓ "Báo cáo chân dung khách hàng" sống từ bản
12.8 — làm tiếp từ đây; dựng server HOÀN TOÀN MỚI thì làm hết bước 1-13
ở `bc-chan-dung-khach-hang.md` mục 3 trước):
1. `git pull origin main`.
2. Chạy LẠI trên `DSMART16`: `deploy/VIEW DSMART16 (trung tâm)/Thiết lập
   VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` (thêm measure
   `LoiNhuan` vào VIEW đã có — `CREATE OR ALTER`, an toàn).
3. **(Chỉ nếu server đã đồng bộ dữ liệu lịch sử)** Chạy LẠI trên
   `DSMART16_EOM`: `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng
   giao dịch Lịch sử (DSMART16_EOM).sql` (cùng lý do bước 2).
4. `cd etl` rồi chạy LẠI 2 script seed CŨ (BẮT BUỘC, không chạy lại thì
   cột "Lợi nhuận trong kỳ" ra 0 cho dữ liệu đồng bộ SAU thời điểm này):
   - `node scripts/seedKhachHangGiaoDichSync.js`
   - `node scripts/seedKhachHangGiaoDichHistorySync.js` (chỉ nếu đã làm
     bước 3)
5. Chạy MỚI trên `DSMART16`: `deploy/VIEW DSMART16 (trung tâm)/Thiết lập
   VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql` (tạo VIEW
   MỚI `vw_KhachHangNganhHang`).
6. Vẫn ở `etl`, chạy script seed MỚI: `node
   scripts/seedKhachHangNganhHangSync.js` (tạo job đồng bộ Live MỚI,
   domain `khach_hang_nganh_hang`).
7. **(Tuỳ chọn, cho dữ liệu lịch sử)** Chạy trên `DSMART16_EOM`:
   `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng theo ngành hàng
   Lịch sử (DSMART16_EOM).sql`, sau đó `node
   scripts/seedKhachHangNganhHangHistorySync.js` — lượt đầu quét TOÀN BỘ
   ~93 bảng lưu trữ, CHẬM HƠN job `khach_hang_giao_dich` lịch sử cùng
   loại vì có thêm JOIN SKU_DEF/DEPTLIST, theo dõi ở etl-admin → Đồng bộ
   → "Lịch sử".
8. `pm2 restart hcrc-etl` (khuyến nghị, không bắt buộc — scheduler tự
   nạp job mới trong tối đa 60 giây).
9. `pm2 restart hcrc-rp-server` (nạp `lib/customerProfileCore.js`/
   `lib/customerProfileRunner.js` — 3 cột mới). KHÔNG cần chạy lại
   `rp-server/scripts/seedKhachHangChanDungReport.js` (không đổi đăng ký
   báo cáo). KHÔNG cần build lại `rp-user` (frontend không đổi, chỉ thêm
   cột dữ liệu do `DataTable.jsx` tự vẽ theo `columns` trả về từ API).
10. Kiểm tra: mở "Báo cáo chân dung khách hàng" → sheet "Tổng hợp" —
    thấy 3 cột mới "Ngành hàng mua nhiều nhất"/"Lợi nhuận trong kỳ"/
    "%Tỷ lệ lợi nhuận"; đối chiếu số liệu + phân quyền siêu thị theo
    đúng hướng dẫn chi tiết ở `bc-chan-dung-khach-hang.md` mục 4.1.

## 12.11 — Thêm dòng "Tổng cộng" cho các báo cáo có giá trị tiền còn thiếu

**Bối cảnh**: xem VERSION.md mục 12.11.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server` rồi chạy LẠI đúng 4 script seed sau (nạp cờ
   `showGrandTotal` mới vào DefinitionJson — KHÔNG đổi schema/ETL, CHỈ
   update bản ghi `app.ReportCatalog`):
   - `node scripts/seedBanBuonChiTietReport.js`
   - `node scripts/seedCheckLechThueRVOrderReport.js`
   - `node scripts/seedDoanhThuSkuNganhHangReports.js`
   - `node scripts/seedPurchaseOrderReports.js`
3. `pm2 restart hcrc-rp-server` (nạp code runner mới —
   `lib/purchaseOrderRunner.js`, `lib/dioNganhHangRunner.js`,
   `lib/phuHangCoreRunner.js`, `lib/brgPostRecapRunner.js`,
   `lib/brgPostDetailRunner.js` — các báo cáo dùng DefinitionJson
   `showGrandTotal` ở bước 2 CŨNG cần restart này, route `/run` đọc code
   `buildGrandTotalRow()` mới nạp).
4. Không cần build lại `rp-user` (frontend không đổi — `DataTable.jsx`/
   `lib/exportExcel.js`/`lib/exportPdf.js` đã tự nhận cờ
   `__isSubtotal`/`__isGrandTotal` từ trước).
5. Kiểm tra: mở từng báo cáo trong 8 báo cáo đã sửa (xem danh sách ở
   VERSION.md 12.11) — cuối bảng web PHẢI có 1 dòng "Tổng cộng"/"Tổng" in
   đậm, số tổng khớp đúng tổng cộng dồn tay các dòng (đối chiếu vài cột
   bằng Excel/tính tay); xuất Excel/PDF báo cáo đó — dòng tổng cũng phải
   xuất hiện và in đậm trong file xuất. 2 báo cáo `bc-doanhthu-mtd-all`/
   `bc-doanhthu-nganhhang-mtd` KHÔNG đổi gì — không cần kiểm tra lại.

## 12.10 — "Chọn tháng" (Push Sale) + Xuất PDF gộp nhiều sheet

**Bối cảnh**: xem VERSION.md mục 12.10.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPushSaleReport.js` (nạp cờ
   `monthPicker: true` mới vào DefinitionJson — KHÔNG đổi schema/ETL).
3. `pm2 restart hcrc-rp-server` (nạp `routes/reports.js` — field `format`
   mới ở `/export-sheets`).
4. `cd rp-user && npm run build` rồi deploy lại như thường lệ (ô "Chọn
   tháng" + nút "Xuất PDF gộp tất cả sheet" mới).
5. Kiểm tra: mở "Báo cáo Push Sale" — thấy ô "Chọn tháng" cạnh 2 ô ngày;
   mở 1 trong 3 báo cáo nhiều sheet (BRG Weekly Post/Push Sale/Chân dung
   khách hàng) — thấy ĐỦ 2 nút "Xuất Excel gộp tất cả sheet"/"Xuất PDF
   gộp tất cả sheet", cả 2 đều tải file đúng (PDF nhiều trang, mỗi trang
   tương ứng 1 sheet).

## 12.9 — Sửa 2 lỗi thật phát hiện qua phản hồi người dùng (production)

**LƯU Ý**: mục này bổ sung SAU (cùng lúc viết mục 12.10 — 4 commit đã
dùng "bản 12.9" nhưng chưa có mục ở đây, cùng lớp thiếu sót đã gặp ở bản
12.5). KHÔNG có bước triển khai CSDL/ETL nào — chỉ code rp-server/rp-user.

**Các bước**:
1. `git pull origin main` (nếu chưa làm ở bản 12.10).
2. `pm2 restart hcrc-rp-server` (nạp `lib/voucherThuHoiRunner.js` — dòng
   Tổng cộng + tóm tắt theo mệnh giá mới).
3. `cd rp-user && npm run build` rồi deploy lại (nút xuất gộp sheet hiện
   đúng cho Push Sale/Chân dung khách hàng).
4. Kiểm tra: mở "Báo cáo thu hồi Voucher" — thấy các dòng tóm tắt theo
   mệnh giá + dòng "Tổng cộng (N giao dịch)" ở cuối bảng/Excel/PDF; mở
   "Báo cáo Push Sale" — thấy nút "Xuất Excel gộp tất cả sheet".

## 12.8 — Báo cáo chân dung khách hàng (mới, menu "Báo cáo MKT")

**Bối cảnh**: xem VERSION.md mục 12.8 + `bc-chan-dung-khach-hang.md`.

**Các bước**:
1. `git pull origin main`.
2. Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql` trên `DSMART16`.
3. Chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql` trên `DSMART16`.
4. Chạy `dwh/schema.sql` trên `HCRC_DWH` (thêm cột+index `CardId`).
5. `node etl/scripts/seedTheKhachHangSync.js` (thư mục `etl/`) — lượt đầu
   quét ~1 triệu+ dòng, có thể mất vài phút.
6. `node etl/scripts/seedKhachHangGiaoDichSync.js` (thư mục `etl/`).
7. **(Tuỳ chọn, cho dữ liệu lịch sử — CÓ THỂ LÀM SAU)**: chạy
   `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql`
   trên `DSMART16_EOM`, rồi `node etl/scripts/seedKhachHangGiaoDichHistorySync.js`
   — lượt đầu quét TOÀN BỘ ~93 bảng lưu trữ, có thể mất NHIỀU GIỜ.
8. `pm2 restart hcrc-etl`.
9. Chạy `rp-db/schema.sql` trên `HCRC_RP` (thêm `khachHangChanDung` vào
   whitelist `CK_ReportCatalog_SourceType`) — BẮT BUỘC trước bước 10.
10. `cd rp-server && node scripts/seedKhachHangChanDungReport.js` (mặc
    định menu `reports-adhoc`).
11. `pm2 restart hcrc-rp-server`.
12. Vào etl-admin → "Hạng khách hàng", tạo thử ít nhất 1 hạng (nếu chưa
    tạo ở bản 12.6).
13. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem
    `bc-chan-dung-khach-hang`.

## 12.7 — Giới hạn hiển thị web cho sheet "Theo mã hàng" (Push Sale)

**Bối cảnh**: xem VERSION.md mục 12.7.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp lại `lib/pushSaleRunner.js`) — KHÔNG
   cần đổi CSDL/schema, KHÔNG cần chạy script nào.
3. Kiểm tra: mở "Báo cáo Push Sale" → sheet "Theo mã hàng" với chiến dịch
   nhiều mã hàng — web chỉ hiện tối đa ~200 dòng kèm dòng nhắc "Xuất
   Excel để xem đầy đủ"; "Xuất Excel" (cả 1 sheet lẫn xuất gộp nhiều
   sheet) vẫn ra đủ toàn bộ mã hàng.

## 12.6 — "Hạng khách hàng" (mới, quản trị etl-admin)

**Bối cảnh**: xem VERSION.md mục 12.6.

**Các bước**:
1. `git pull origin main`.
2. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (tạo bảng mới
   `dwh.CustomerTiers`) + `dwh/grants.sql` (cấp quyền login
   `dwh_promo_importer` trên bảng mới — login này đã có sẵn, không tạo
   mới).
3. `pm2 restart hcrc-etl` (nạp route mới `/admin/customer-tiers` +
   `MENU_CATALOG` thêm mục "Hạng khách hàng").
4. `cd etl-admin && npm run build` rồi deploy lại như thường lệ (trang
   mới `CustomerTiersPage.jsx`).
5. Vào Hệ thống → Vai trò (etl-admin), gán quyền sửa `customer-tiers`
   cho vai trò cần quản lý trang này — mặc định chỉ tài khoản hệ thống
   (IsSystemRole) dùng được.
6. Vào etl-admin → "Hạng khách hàng", tạo thử ít nhất 1 hạng để kiểm tra
   (báo cáo "Chân dung khách hàng" tiêu thụ danh sách này sẽ hoàn thiện
   ở bản sau).

## 12.5 — Sửa lỗi MERGE 8672 job "Voucher - Thu hồi - Lịch sử"

**Bối cảnh**: xem VERSION.md mục 12.5.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (nạp lại `etl/lib/upsert.js`) — KHÔNG cần đổi
   CSDL/schema, KHÔNG cần resync gì thêm.
3. Theo dõi job "Voucher - Thu hồi - Lịch sử (DSMART16_EOM)" ở etl-admin
   → "Đồng bộ" ở lượt chạy tiếp theo (lịch 3h05 sáng, hoặc bấm "Chạy thử")
   — xác nhận không còn lỗi "MERGE statement attempted to UPDATE or
   DELETE the same row more than once".

## 12.4 — Báo cáo Push Sale (mới, menu "Báo cáo Mua hàng")

**Bối cảnh**: xem VERSION.md mục 12.4 + `bc-push-sale.md`.

**Các bước**:
1. `git pull origin main`.
2. Chạy `dwh/schema.sql` trên CSDL `HCRC_DWH` (tạo bảng mới
   `dwh.PushSaleCampaigns`/`PushSaleCampaignSkus`) + `dwh/grants.sql`
   (cấp quyền login `dwh_promo_importer` trên 2 bảng mới — login này đã
   có sẵn, không tạo mới).
3. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` — BẮT BUỘC trước bước 5
   (thêm `pushSale` vào whitelist `CK_ReportCatalog_SourceType`, thiếu
   bước này sẽ lỗi "CHECK constraint" khi chạy script seed).
4. `pm2 restart hcrc-etl` (nạp route mới `/admin/push-sale-campaigns`).
5. `cd rp-server && node scripts/seedPushSaleReport.js` (mặc định menu
   `reports-mua-hang`).
6. `pm2 restart hcrc-rp-server` (nạp `lib/pushSaleCore.js`/`lib/pushSaleRunner.js`
   + thay đổi tổng quát hoá route `/:reportId/export-sheets`).
7. Vào etl-admin → "Chiến dịch Push Sale", tạo 1 chiến dịch + upload file
   mã hàng/chỉ tiêu.
8. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-push-sale` —
   mặc định KHÔNG ai xem được.

## 12.3 — SỬA LỖI THẬT: bộ lọc "Mã hàng" không dán được danh sách mã (thêm 2 báo cáo PMH)

**Bối cảnh**: xem VERSION.md mục 12.3.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPmhGiaNhapKmReport.js && node scripts/seedPmhGiaNhapThuongReport.js`.
3. `pm2 restart hcrc-rp-server`.

## 12.2 — SỬA LỖI THẬT: bộ lọc "Mã hàng" không dán được danh sách mã

**Bối cảnh**: xem VERSION.md mục 12.2.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js && node scripts/seedDoanhThuSkuNganhHangReports.js`.
3. `pm2 restart hcrc-rp-server`.
4. Không cần đổi VIEW/dữ liệu — chỉ đổi cấu hình bộ lọc (DefinitionJson).

## 12.1 — THÊM `storeName` vào API "Giá Bán Buôn" cho đối tác

**Bối cảnh**: xem VERSION.md mục 12.1.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-api-server`.
3. Không cần chạy script/VIEW nào khác — chỉ đổi code API, không đổi dữ
   liệu/cấu hình. Gửi lại tài liệu `.md` (hoặc regenerate `.docx` nếu
   đối tác cần đúng định dạng) cho đối tác nếu họ cần đọc field mới.

## 12.0 — SỬA LỖI THẬT: "Báo cáo thu hồi Voucher" lẫn giao dịch đã HUỶ/HOÀN LẠI

**Bối cảnh**: xem VERSION.md mục 12.0.

**Các bước**:
1. `git pull origin main`.
2. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher
   thu hồi (DSMART16 trung tâm).sql" trên `DSMART16`.
3. Chạy lại "deploy/VIEW DSMART16_EOM/Thiết lập VIEW Voucher thu hồi
   Lịch sử (DSMART16_EOM).sql" trên `DSMART16_EOM` — **BẮT BUỘC làm
   TRƯỚC khi chạy `seedVoucherThuHoiHistorySync.js` lần đầu** (bản
   11.99) nếu chưa chạy, để không đồng bộ nhầm dữ liệu đã huỷ/hoàn lại.
4. Không cần resync/pm2 restart gì khác — chỉ đổi điều kiện lọc VIEW,
   job "Live" chưa từng đồng bộ dòng `D`/`R`/trống nào (chỉ thấy `1`).

## 11.99 — THÊM job "Lịch sử" cho "Báo cáo thu hồi Voucher"

**Bối cảnh**: bảng `PMCRDRCV` chỉ giữ giao dịch gần đây; dữ liệu cũ nằm
ở `DSMART16_EOM.dbo.PMCRDRCV_ARC`. Xem VERSION.md mục 11.99,
`bc-voucher-thu-hoi.md`.

**Các bước**:
1. `git pull origin main`.
2. Chạy "deploy/VIEW DSMART16_EOM/Thiết lập VIEW Voucher thu hồi Lịch
   sử (DSMART16_EOM).sql" trên `DSMART16_EOM`.
3. `cd etl && node scripts/seedVoucherThuHoiHistorySync.js` — lần chạy
   đầu tiên quét toàn bộ `PMCRDRCV_ARC`, có thể mất khá lâu.
4. Không cần pm2 restart (ETL tự nạp job mới trong tối đa 60 giây).

## 11.98 — SỬA LỖI THẬT: thiếu `voucherThuHoi` trong whitelist CK_ReportCatalog_SourceType

**Bối cảnh**: xem VERSION.md mục 11.98.

**Các bước**:
1. `git pull origin main`.
2. Chạy SQL sau trên CSDL `HCRC_RP` (DBA):
   ```sql
   IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ReportCatalog_SourceType')
   BEGIN
       ALTER TABLE app.ReportCatalog DROP CONSTRAINT CK_ReportCatalog_SourceType;
   END
   ALTER TABLE app.ReportCatalog ADD CONSTRAINT CK_ReportCatalog_SourceType
       CHECK (SourceType IN ('directDb', 'apiReport', 'apiRealtime', 'externalApi', 'composite', 'topZeroStock', 'coreZeroStock', 'stockThreshold', 'stockAlert', 'purchaseOrder', 'nganhHangBrg', 'doanhThuTongHopHcrc', 'kinhDoanhTuan', 'khachHangTuan', 'brgPostByItems', 'brgPostByStore', 'brgPostRankings', 'brgPostRecap', 'brgPostDetail', 'brgWeeklyPost', 'dioNganhHang', 'doanhThuMtdKeHoach', 'phuHangCoreChiTiet', 'phuHangCoreRecap', 'doanhThuMtdNHang', 'voucherThuHoi'));
   ```
3. Chạy lại `node rp-server/scripts/seedVoucherThuHoiReport.js` (nếu bước
   này trước đó bị lỗi do thiếu bước 2).

## 11.97 — THÊM phân quyền theo siêu thị cho "Báo cáo thu hồi Voucher"

**Bối cảnh**: bản 11.96 chưa áp dụng `__storeScope`. Xem VERSION.md mục
11.97.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. Không cần chạy script/VIEW nào khác — chỉ sửa code runner.

## 11.96 — THÊM báo cáo MỚI "Báo cáo thu hồi Voucher"

**Bối cảnh**: báo cáo nhật ký thu hồi voucher (nguồn `PMCRDRCV`, DSMART16).
Xem VERSION.md mục 11.96, `bc-voucher-thu-hoi.md`.

**Các bước**:
1. `git pull origin main`.
2. Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher thu
   hồi (DSMART16 trung tâm).sql" trên `DSMART16`.
3. `cd etl && node scripts/seedVoucherThuHoiSync.js`.
4. `cd rp-server && node scripts/seedVoucherThuHoiReport.js`.
5. `pm2 restart hcrc-rp-server` (nạp runner mới).
6. Vào Hệ thống → Phân quyền, gán quyền xem `bc-voucher-thu-hoi` cho vai
   trò cần dùng.

## 11.95 — SỬA LỖI THẬT: job "Trạng thái mã hàng theo kho" lên rất chậm

**Bối cảnh**: job đọc theo lô bằng OFFSET/FETCH buộc SQL Server sắp lại
TOÀN BỘ ~841.671+ dòng cho MỖI LÔ (khoá sắp xếp phụ là biểu thức tính ra,
watermark luôn = "hôm nay" không lọc bớt được dòng nào). Thêm cờ
`ForceSinglePassExtract` (etl.SyncJobs) đọc nguồn 1 lần, chia lô ở Node
khi ghi. Xem VERSION.md mục 11.95, `bc-pmh-trangthai-makho.md` mục
"Triển khai LẠI bản 11.95".

**Các bước**:
1. `git pull origin main`.
2. Chạy migration cột mới (DBA, trên CSDL `ETL` — xem
   `etl-db/schema.sql`, cột `ForceSinglePassExtract`):
   ```sql
   IF COL_LENGTH('etl.SyncJobs', 'ForceSinglePassExtract') IS NULL
   BEGIN
       ALTER TABLE etl.SyncJobs ADD ForceSinglePassExtract BIT NOT NULL DEFAULT 0;
   END
   ```
3. `node etl/scripts/seedPmhTrangThaiMaHangSync.js` (thư mục `etl/`) —
   idempotent, tự bật cờ mới cho job "PMH - Trạng thái mã hàng theo kho".
4. `pm2 restart hcrc-etl`.
5. Ở etl-admin → Đồng bộ, bấm "Chạy thử" job "PMH - Trạng thái mã hàng
   theo kho - Live (DSMART16)" 1 lần, theo dõi tiến nhanh hơn hẳn (không
   còn dừng ở vài kho đầu).

## 11.94 — SỬA LỖI THẬT: file mẫu/xuất "Nhập chỉ tiêu" sai cột + sai hướng dẫn

**Bối cảnh**: 2 domain Chỉ tiêu MTD (doanhthu-mtd/doanhthu-nganhhang-mtd)
có file mẫu/xuất sai cột + note ngược nhau. Xem VERSION.md mục 11.94.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl`.
3. Không cần chạy script/VIEW nào khác — chỉ đổi code sinh file mẫu/xuất,
   không đổi dữ liệu đã lưu.

## 11.93 — SỬA LỖI THẬT: script resync treo "Failed to cancel request in 5000ms"

**Bối cảnh**: xoá 1 lệnh DUY NHẤT cho bảng dwh.ReportFacts nhiều dòng dễ
treo/timeout — đổi sang xoá theo từng đợt 5000 dòng. Xem VERSION.md mục
11.93.

**Các bước**:
1. `git pull origin main`.
2. Chạy lại (hoặc chạy lần đầu, nếu lần trước bị lỗi) đúng script resync
   cần dùng, ví dụ: `node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm`.
3. KHÔNG cần pm2 restart gì (các script này tự chạy rồi thoát, không phải service).

## 11.92 — REVERT bản 11.91 + THÊM bộ lọc "Khoảng ngày áp dụng" riêng cho GBKM

**Bối cảnh**: hoãn/revert bản 11.91 theo yêu cầu người dùng — EventDate
trở lại = ngày cải giá (MODI_DATE); thêm filter "Khoảng ngày áp dụng"
riêng chỉ cho "BC thay đổi GBKM". Xem VERSION.md mục 11.92 +
"bc-thay-doi-gia.md" mục 5. **THAY THẾ HẲN bước triển khai bản 11.91** —
nếu CHƯA làm bước đó thì bỏ qua, chỉ cần làm đúng các bước dưới đây 1 lần.

**Các bước**:
1. `git pull origin main`.
2. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thay đổi
   giá từ thời điểm (DSMART16 trung tâm).sql" trên `DSMART16`.
3. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay đổi
   GBKM (DSMART16 trung tâm).sql" trên `DSMART16`.
4. `cd rp-server && node scripts/seedThayDoiGiaReports.js && node scripts/seedThayDoiGiaBanKmReport.js`.
5. `pm2 restart hcrc-rp-server`.
6. ⚠️ **Resync bắt buộc** (kể cả nếu đã lỡ resync ở bản 11.91, vẫn cần
   chạy LẠI LẦN NỮA) — `node etl/scripts/resyncThayDoiGiaWatermark.js --confirm`.

## 11.91 — SỬA LỖI THẬT: "Khoảng ngày báo cáo" lọc sai theo ngày nhập/sửa (REVERT ở bản 11.92)

**Bối cảnh**: EventDate đổi từ MODI_DATE sang Ngày áp dụng (A_DATE) cho
"Thay đổi giá từ thời điểm"/"BC thay đổi GBKM". Xem VERSION.md mục 11.91
+ "bc-thay-doi-gia.md" mục 5.

**Các bước**:
1. `git pull origin main`.
2. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thay đổi
   giá từ thời điểm (DSMART16 trung tâm).sql" trên `DSMART16`.
3. Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay đổi
   GBKM (DSMART16 trung tâm).sql" trên `DSMART16`.
4. `cd rp-server && node scripts/seedThayDoiGiaReports.js && node scripts/seedThayDoiGiaBanKmReport.js`.
5. `pm2 restart hcrc-rp-server`.
6. ⚠️ **Resync bắt buộc** — `node etl/scripts/resyncThayDoiGiaWatermark.js --confirm`
   (đã có sẵn từ bản 11.21, chỉ thêm domain mới vào danh sách).

## 11.90 — THÊM dòng "Tổng cộng" cho "Đơn đặt hàng"/"Đơn nhập hàng"

**Bối cảnh**: thêm dòng Tổng cộng (loại riêng cột Đơn giá khỏi phép
cộng). Xem VERSION.md mục 11.90 + "bc-don-dat-hang.md" mục 6.8.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js`.
3. `pm2 restart hcrc-rp-server`.

## 11.89 — THÊM cột "Trạng thái giao dịch" cho báo cáo "...theo mã hàng"

**Bối cảnh**: thêm cột hiện rõ "Nhập hàng"/"Trả lại" ở
`bc-nhap-hang-sku-nganhhang`. Xem VERSION.md mục 11.89.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js`.

## 11.88 — SỬA: 2 báo cáo "Nhập hàng theo ngành hàng" trừ đúng hàng trả lại

**Bối cảnh**: thêm bộ lọc/trừ 4 mã trả lại (114/115/314/315) khỏi tổng
nhập hàng (133+333). Xem VERSION.md mục 11.88 +
"bc-nhap-hang-sku-nganhhang.md" + "báo cáo doanh thu-nhập hàng theo
ngành hàng.md".

**Các bước**:
1. `git pull origin main`.
2. Chạy lại file `.sql` "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql" trên
   `DSMART16`.
3. Chạy lại file `.sql` "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   Doanh thu-Nhập hàng theo Ngành hàng (DSMART16 trung tâm).sql" trên
   `DSMART16`.
4. NẾU đã có job "Lịch sử (DSMART16_EOM)" — chạy lại file `.sql` "deploy/
   VIEW DSMART16_EOM/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng
   Lịch sử (DSMART16_EOM).sql" trên `DSMART16_EOM`.
5. `cd etl && node scripts/seedNhapHangSkuNganhHangSync.js && node scripts/seedNganhHangSync.js`
   (thêm `--with-history` ở lệnh sau NẾU đã có job Lịch sử).
6. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js && node scripts/seedNganhHangReports.js`.
7. `pm2 restart hcrc-etl hcrc-rp-server`.
8. ⚠️ **Resync bắt buộc** (ĐÃ CÓ sẵn script từ bản 11.74, hỏi người dùng
   xác nhận thời điểm chạy trước — xoá dữ liệu đã đồng bộ, dù phạm vi
   hẹp):
   ```
   node etl/scripts/resyncNhapHangSkuNganhHangLive.js --confirm
   node etl/scripts/resyncNhapHangNganhHangLive.js --confirm
   ```

## 11.87 — THÊM 2 báo cáo PMH: "BC thay đổi GN KM" / "BC thay đổi GN thường"

**Bối cảnh**: 2 sheet cuối còn thiếu của "Mẫu Báo Cáo PMH.xlsx", làm
được nhờ phát hiện `STRANS.MDISC_CODE`/`MDISC_AMT` — không cần
`HISIMPPR`. Xem VERSION.md mục 11.87 + "bc-pmh-gianhap.md".

**Các bước**:
1. `git pull origin main`.
2. Chạy file `.sql` "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH
   Giá nhập khuyến mãi (DSMART16 trung tâm).sql" trên `DSMART16`.
3. Chạy file `.sql` "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH
   Giá nhập thường (DSMART16 trung tâm).sql" trên `DSMART16`.
4. `cd etl && node scripts/seedPmhGiaNhapKmSync.js && node scripts/seedPmhGiaNhapThuongSync.js`.
5. Chờ 2 job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ).
6. `cd rp-server && node scripts/seedPmhGiaNhapKmReport.js && node scripts/seedPmhGiaNhapThuongReport.js`.
7. Vào Hệ thống → Phân quyền, gán quyền xem 2 báo cáo mới.

## 11.86 — SỬA LỖI THẬT: "Bỏ chọn tất cả" bộ lọc nhiều lựa chọn ra "Không có dữ liệu"

**Bối cảnh**: mảng rỗng từ nút "Bỏ chọn tất cả" sinh điều kiện SQL sai,
ảnh hưởng MỌI báo cáo directDb có multiSelect. Xem VERSION.md mục
11.86.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server hcrc-api-server`.
3. `cd rp-server && node scripts/seedPmhTrangThaiMaHangReport.js`.

## 11.85 — SỬA THÊM: 4 cột "Mã" (Vai trò/Danh mục) bị lỗi font tiếng Việt, rà soát toàn diện

**Bối cảnh**: rà soát toàn bộ 3 service sau khi phát hiện vai trò "Cấu
hình báo cáo" hiện Mã thành "C?u hình cao cáo" — cùng lớp lỗi bản
11.84. Xem VERSION.md mục 11.85 (có cả lệnh SQL sửa tay dòng đã hỏng).

**Các bước**:
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` trên `HCRC_ETL`.
3. Chạy lại `api-db/schema.sql` trên `HCRC_API`.
4. Chạy lại `rp-db/schema.sql` trên `HCRC_RP`.
5. `pm2 restart hcrc-etl hcrc-rp-server hcrc-api-server`.
6. Sửa tay dòng vai trò "Cấu hình báo cáo" theo lệnh SQL ở VERSION.md.

## 11.84 — SỬA LỖI THẬT: cột "Module" trang Nhật ký thao tác hiện "??ng nh?p"

**Bối cảnh**: cột Module VARCHAR(50) cắt mất chữ có dấu tiếng Việt
("Đăng nhập" → "??ng nh?p"). Xem VERSION.md mục 11.84. Dữ liệu lịch sử
đã ghi "?" không phục hồi được.

**Các bước**:
1. `git pull origin main`.
2. Chạy `etl-db/schema.sql` trên `HCRC_ETL`.
3. Chạy `api-db/schema.sql` trên `HCRC_API`.
4. Chạy `rp-db/schema.sql` trên `HCRC_RP`.
5. `pm2 restart hcrc-etl hcrc-rp-server hcrc-api-server`.

## 11.83 — Thêm ô tìm kiếm tự do cho toàn bộ trang Log/Nhật ký thao tác/Lịch sử còn lại

**Bối cảnh**: mở rộng ô tìm kiếm (bản 11.80) ra hết các trang Log/Nhật
ký thao tác/Lịch sử còn lại cả 3 service. Xem VERSION.md mục 11.83.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl hcrc-rp-server hcrc-api-server`.
3. `cd etl-admin && npm run build`.
4. `cd ../api-admin && npm run build`.
5. `cd ../rp-user && npm run build`.

## 11.82 — SỬA LỖI THẬT: bộ lọc khoảng ngày trang Log/Nhật ký thao tác/Lịch sử sai múi giờ (7 trang)

**Bối cảnh**: lọc "hôm nay" ra "Không có dữ liệu" do `to`/`from` tính
theo UTC thay vì giờ Việt Nam, lặp lại ở 7 trang cả 3 service. Xem
VERSION.md mục 11.82.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl hcrc-rp-server hcrc-api-server`.
3. `cd etl-admin && npm run build`.
4. `cd ../api-admin && npm run build`.
5. `cd ../rp-user && npm run build`.

## 11.81 — SỬA LỖI THẬT: job "PMH Trạng thái mã hàng theo kho" chỉ ra 2/97 kho

**Bối cảnh**: job timeout âm thầm (90 giây/lượt, không đủ quét 841.671
dòng VIEW nặng) mỗi lượt chạy sau lượt đầu, không bao giờ ghi đủ dữ
liệu, không báo lỗi rõ ràng. Xem VERSION.md mục 11.81.

**Các bước**:
1. `git pull origin main`.
2. Chạy `etl-db/schema.sql` trên CSDL `HCRC_ETL` (an toàn chạy lại
   nhiều lần — thêm cột `ForceLongTimeout`).
3. `cd etl && pm2 restart hcrc-etl`.
4. `node scripts/seedPmhTrangThaiMaHangSync.js` (bật cờ cho job).
5. etl-admin → Đồng bộ → job "PMH - Trạng thái mã hàng theo kho - Live"
   → "Chạy thử" (có thể mất vài phút, VIEW nặng — theo dõi Log).
6. Mở lại báo cáo "Trạng thái mã hàng theo kho", kiểm tra "Kho" có đủ
   nhiều kho.

## 11.80 — Thêm ô tìm kiếm tự do cho trang Log (etl-admin)

**Bối cảnh**: cần tra log job "PMH - Trạng thái mã hàng theo kho" (đang
điều tra lỗi thật "chỉ 2/97 kho có dữ liệu") nhưng trang Log chỉ lọc
được mức độ + khoảng ngày, không tìm theo từ khoá được. Xem VERSION.md
mục 11.80.

**Các bước**: 1. `git pull origin main`. 2. `cd etl && pm2 restart
hcrc-etl`. 3. `cd ../etl-admin && npm run build`.

## 11.79 — Nâng tiếp giới hạn custIds/skuIds: 2000 → 10000 + sửa giới hạn body JSON

**Bối cảnh**: file thật ~2000 dòng sát ngay giới hạn bản 11.78; review
độc lập phát hiện thêm giới hạn body JSON Express chưa đủ. Xem
VERSION.md mục 11.79.

**Các bước**: 1. `git pull origin main`. 2. `pm2 restart hcrc-api-server`.
Không cần sửa CSDL.

## 11.78 — Nâng giới hạn custIds/skuIds API "Giá Bán Buôn" /validate: 500 → 2000

**Bối cảnh**: `hws.hcrc.vn` báo lỗi "skuIds vượt quá 500 mã mỗi lượt
gọi" khi validate file Excel Giá Bán Buôn tải lên. Xem VERSION.md mục
11.78.

**Các bước**: 1. `git pull origin main`. 2. `pm2 restart hcrc-api-server`.
Không cần sửa CSDL. Không cần báo đối tác đổi gì (giới hạn MỚI cao hơn
giới hạn CŨ, tương thích ngược — lượt gọi trước đây ≤500 vẫn hoạt động
bình thường).

## 11.77 — Script resync phạm vi hẹp cho dữ liệu nhập hàng thiếu cột 133/333

**Bối cảnh**: người dùng báo cột "Mua riêng (133)"/"Mua chung (333)"
trống trên production dù "Tổng" đúng — job Live quét watermark theo
`WORK_DATE` (quét tiến), dữ liệu đồng bộ TRƯỚC bản 11.74 không tự có 2
cột mới. Xem VERSION.md mục 11.77.

**⚠️ CẢNH BÁO — xoá + đồng bộ lại dữ liệu đã có** (phạm vi hẹp, chỉ 2
domain nhập hàng, chỉ job Live, vài phút) — nên làm ngoài giờ cao điểm,
báo trước người xem 2 báo cáo "Nhập hàng theo ngành hàng"/"...theo mã
hàng".

**Các bước**:
1. `git pull origin main`.
2. Xem trước (an toàn, KHÔNG đổi gì):
   `cd etl && node scripts/resyncNhapHangNganhHangLive.js` và
   `node scripts/resyncNhapHangSkuNganhHangLive.js`.
3. Nếu số dòng hợp lý, chạy thật: thêm `--confirm` vào cả 2 lệnh trên.
4. Đợi job Live tự chạy lại (tối đa 15 phút, etl-admin → Đồng bộ → Log).
5. Mở lại 2 báo cáo, kiểm tra cột 133/333 có số cho mọi ngày.

## 11.76 — SỬA LỖI THẬT: "RowCount" là từ khoá dành riêng SQL Server

**Bối cảnh**: báo cáo "Nhập hàng theo ngành hàng - theo mã hàng" lỗi 500
trên production ngay sau triển khai bản 11.73 (dòng "Tổng") — SQL Server
error 156 "Incorrect syntax near the keyword 'RowCount'.". Xem VERSION.md
mục 11.76.

**Các bước**: 1. `git pull origin main`. 2. `pm2 restart hcrc-rp-server`.
Không cần sửa CSDL.

## 11.75 — SỬA LỖI THẬT: SourceType vượt VARCHAR(20) + thiếu VIEW tổng hợp trong deploy/

**Bối cảnh**: 2 lỗi thật khi người dùng triển khai bản 11.72/11.74 trên
production — "String or binary data would be truncated" (SourceType dài
27 ký tự vượt `VARCHAR(20)`) và VIEW "V_HCRC_NHAPHANG_NGANHHANG" báo
thiếu cột (file `.sql` của VIEW này trước đó chỉ nằm trong markdown,
checklist bỏ sót). Xem VERSION.md mục 11.75.

**Các bước**:
1. `git pull origin main`.
2. Chạy `rp-db/schema.sql` trên CSDL `HCRC_RP` (an toàn chạy lại nhiều lần).
3. `cd rp-server && node scripts/seedDoanhThuNganhHangMtdKeHoachReport.js`.
4. Chạy file
   `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng (DSMART16 trung tâm).sql`
   trên CSDL `DSMART16` (server Live, xác nhận IP 172.16.70.20).
5. `cd ../etl && node scripts/seedNganhHangSync.js --with-history`.

## 11.74 — SỬA LỖI THẬT: "Nhập hàng theo ngành hàng"/"...theo mã hàng" thiếu mã giao dịch 133

**Bối cảnh**: theo báo cáo người dùng — "nghiệp vụ báo bị lệch số" —
VIEW nguồn chỉ tính `TRANS_CODE='333'`, thiếu `133` (~12% giá trị/tháng,
xác nhận bằng dữ liệu thật) — xem VERSION.md mục 11.74 cho đầy đủ.

**⚠️ CẢNH BÁO — TRIỂN KHAI NẶNG, ẢNH HƯỞNG DỮ LIỆU LỊCH SỬ**: domain
`nhaphang_sku_nganhhang` đổi công thức khoá chính (`MaThucThe`) — dữ liệu
CŨ KHÔNG tự cập nhật, PHẢI resync lại TOÀN BỘ lịch sử cả 2 domain
(`nhaphang_nganhhang`/`nhaphang_sku_nganhhang`, Live lẫn Lịch sử
DSMART16_EOM) sau khi triển khai VIEW/job mới — **CHƯA có script
resync sẵn cho 2 domain này** (khác 4 báo cáo "Doanh thu cuối ngày" đã có
quy trình riêng) — hỏi lại trước khi tự ý xoá/reset watermark domain lớn,
nên làm ngoài giờ cao điểm.

**Các bước**:
1. DBA chạy lại 2 file VIEW trên ĐÚNG server đã xác nhận (`SELECT
   @@SERVERNAME, DB_NAME();` trước — nhắc lại do đã có tiền lệ nhầm
   server trong đợt triển khai trước):
   - `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng theo Mã
     hàng-Ngành hàng (DSMART16 trung tâm).sql` (CSDL `DSMART16`).
   - `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Doanh thu-Nhập hàng theo
     Ngành hàng Lịch sử (DSMART16_EOM).sql` (CSDL `DSMART16_EOM`).
2. `git pull origin main`.
3. `pm2 restart hcrc-rp-server`.
4. `cd etl && node scripts/seedNganhHangSync.js --with-history && node scripts/seedNhapHangSkuNganhHangSync.js`.
5. `cd rp-server && node scripts/seedNganhHangReports.js && node scripts/seedNhapHangSkuNganhHangReport.js`.
6. **DỪNG LẠI, hỏi người dùng trước khi resync lịch sử** (xem cảnh báo
   trên) — CHƯA tự chạy bước này.

**Kiểm tra**: mở 2 báo cáo "Nhập hàng theo ngành hàng"/"...theo mã hàng"
— thấy cột/bộ lọc "Kênh mua" (báo cáo theo mã hàng) hoặc 2 cột Thực nhập
133/333 (báo cáo tổng hợp) + dòng ghi chú trên đầu — đối chiếu tổng tháng
11 khớp đúng 133=7.847.580.545đ/333=58.129.495.550đ đã xác nhận thật.

---

## 11.73 — Dòng "Tổng" cuối bảng cho báo cáo "Nhập hàng theo ngành hàng"/"...theo mã hàng"

**Bối cảnh**: theo yêu cầu người dùng — xem VERSION.md mục 11.73 cho đầy
đủ. Cơ chế `showGrandTotal` (báo cáo `directDb` phẳng) DÙNG CHUNG được
cho báo cáo khác sau này, chỉ cần khai trong `DefinitionJson`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (nạp `lib/reportEngine.js`/`lib/reportRunner.js` mới).
3. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js`.
4. `cd rp-server && node scripts/seedNganhHangReports.js`.

**Kiểm tra**: mở "Báo cáo nhập hàng theo ngành hàng - theo mã hàng" +
"Báo cáo nhập hàng theo ngành hàng" — mỗi báo cáo phải có 1 dòng "Tổng"
cuối bảng (web, Xuất Excel, Xuất PDF).

---

## 11.72 — Báo cáo MỚI "Doanh thu ngành hàng theo MTD" (Báo cáo vận hành)

**Bối cảnh**: báo cáo mới theo yêu cầu người dùng — mirror "Theo dõi
doanh thu MTD theo kế hoạch" nhưng đổi trục sang ngành hàng, Chỉ tiêu
nhập theo siêu thị+ngành hàng rồi cộng dồn — xem VERSION.md mục 11.72 +
`bc-doanhthu-nganhhang-mtd.md`.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (mount route `/admin/sales-targets-doanhthu-nganhhang-mtd` mới).
3. `pm2 restart hcrc-rp-server` (nạp `lib/doanhThuNganhHangMtdKeHoachRunner.js`).
4. `cd rp-server && node scripts/seedDoanhThuNganhHangMtdKeHoachReport.js`.
5. Hệ thống → Phân quyền (rp-user): gán quyền xem `bc-doanhthu-nganhhang-mtd`.
6. etl-admin → Vai trò: gán quyền SỬA menu `sales-targets-doanhthu-nganhhang-mtd`.
7. etl-admin → "Chỉ tiêu Doanh thu ngành hàng theo MTD" → tải file mẫu MỚI
   (KHÔNG dùng `mau-sales-targets-doanhthu-mtd.xlsx` cũ) → điền Chỉ tiêu.

**Kiểm tra**: mở "Doanh thu ngành hàng theo MTD" — thấy dòng "Tổng toàn
ngành hàng" ở đầu bảng + chi tiết từng ngành hàng, cột "Thực đạt" tự có
số ngay (không cần nhập Chỉ tiêu).

---

## 11.71 — SỬA LỖI THẬT: "Ngày nhập cuối"/"Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)" LUÔN trống — khoá tra sai SKU_ID thay vì SKU_CODE

**Bối cảnh**: 4 lần sửa trước (11.61/11.64/11.69/11.70) đều sửa ĐÚNG 1
lỗi thật khác, nhưng "Ngày nhập cuối" (Core stock = 0) vẫn trống 100% số
dòng — nguyên nhân THẬT: `lib/coreZeroStockRunner.js`/
`lib/topSellingZeroStockRunner.js` tra Map của
`lib/donDatHangTonKhoHelper.js` bằng `entityCode` kiểu
`"<STK_ID>_<SKU_ID>"` (domain tonkho_sku/banhang_sku), trong khi Map đó
chỉ dựng được khoá `"<STK_ID>_<SKU_CODE>"` (domain don_dat_hang không có
SKU_ID thô) — xem VERSION.md mục 11.71.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

Hết — KHÔNG cần resync/VIEW/schema gì (chỉ sửa code JS tra khoá, dữ liệu
nguồn đã có sẵn từ trước).

**Kiểm tra**: mở "Core stock = 0 (Mart)"/"(Minimart)" — "Ngày nhập cuối"
phải có số với mã hàng đã từng nhập qua NCC; mở "Top bán chạy đang tồn
kho = 0" — "Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)" tương tự.

---

## 11.70 — SỬA LỖI THẬT: domain `don_dat_hang` đổi khoá chính BU_ID → STK_ID (mã kho)

**Bối cảnh**: "Ngày nhập cuối"/"Đơn đặt hàng"/"Đơn nhập hàng" LOẠI HẲN
dòng nào mã kho chưa khai `BuId` tường minh trong "Ánh xạ Điểm - STK_ID"
— sai quy tắc "nhập hàng tính theo mã kho" (xem VERSION.md mục 11.70).

**Các bước**:
1. `git pull origin main`.
2. DBA chạy lại file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung tâm).sql` trên CSDL
   `DSMART16` (an toàn, `CREATE OR ALTER`, chỉ thêm cột `MaKho`).
3. DBA chạy lại file `deploy/VIEW DSMART16_EOM/Thiết lập VIEW Đơn đặt
   hàng Lịch sử (DSMART16_EOM).sql` trên CSDL `DSMART16_EOM` (CHÚ Ý —
   đúng server production, dùng `SELECT @@SERVERNAME, DB_NAME();` xác
   nhận trước khi chạy nếu có nhiều kết nối SSMS).
4. Chạy lại `dwh/schema.sql` trên CSDL DWH (thêm cột `MaKho` + 2 index —
   an toàn, idempotent).
5. `cd etl && node scripts/seedDonDatHangSync.js && node scripts/seedDonDatHangHistorySync.js`.
6. `pm2 restart hcrc-rp-server`.

**Resync**: KHÔNG bắt buộc (code có dự phòng qua BU_ID cho dòng cũ) —
nếu muốn đúng NGAY cho mọi mã kho, chạy
`node etl/scripts/resyncDonDatHangWatermark.js --confirm` (NẶNG, xem
cảnh báo trong script).

**Kiểm tra**: "Core stock = 0 (Mart)"/"(Minimart)" — "Ngày nhập cuối" có
số liệu cho mã hàng ở kho CHƯA khai `BuId`; "Đơn đặt hàng"/"Đơn nhập
hàng" — không còn mất dòng, cột "Siêu thị/Cửa hàng" hiện
`"<mã> (chưa khai tên)"` thay vì biến mất.

Xem "VERSION.md" mục bản 11.70.

---

## 11.69 — SỬA LỖI THẬT: "Ngày nhập cuối" (Core stock = 0) bỏ sót mã giao dịch 133

**Bối cảnh**: cột "Ngày nhập cuối" chỉ lọc mã `333`, bỏ sót `133` (nhập
hàng mua riêng) — mã hàng chỉ từng nhập qua kênh này luôn hiện trống.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` — CHỈ VẬY, không cần chạy script/VIEW/
   resync nào (sửa code JS thuần, domain đã có sẵn dữ liệu `133`).

**Kiểm tra**: mở "Core stock = 0 (Mart)"/"(Minimart)" — cột "Ngày nhập
cuối" phải có số liệu.

Xem "VERSION.md" mục bản 11.69.

---

## 11.68 — SỬA LỖI THẬT: "Tổng doanh thu bán lẻ thực tế"/"Số lượng Bill bán lẻ" ở BRG Weekly Post vẫn gộp bán buôn

**Bối cảnh**: rà soát theo yêu cầu người dùng, phát hiện 3 cột "Theo siêu
thị" của BRG Weekly Post đọc nhầm measure gộp chung bán lẻ+bán buôn dù
nhãn ghi "bán lẻ". Đã thêm 2 measure mới riêng, KHÔNG đổi measure cũ
(nhiều báo cáo khác dùng đúng số gộp chung cho mục đích khác).

**Các bước (ĐÚNG THỨ TỰ — bước 2 BẮT BUỘC, KHÔNG phải tuỳ chọn)**:
1. `git pull origin main`.
2. DBA chạy lại **Script A** (phần đầu file, `USE DSMART16`) trong
   "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Giao dịch
   chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql" trên CSDL
   `DSMART16` (an toàn, `CREATE OR ALTER`, chỉ thêm cột mới).
3. DBA chạy tiếp **Script B + khối "BẢO TRÌ LÂU DÀI"** (cập nhật lại
   CODE lưu trong `sp_HCRC_RebuildDoanhThuView`) rồi
   `EXEC dbo.sp_HCRC_RebuildDoanhThuView;` trên CSDL `DSMART16_EOM` —
   **BẮT BUỘC làm NGAY ở bước này, không để "sau"/"đợi lịch tự chạy"**:
   bước 4 (`seedLdtdHcrcSync.js`) gọi `assertViewReady()` kiểm tra schema
   LIVE của CẢ 4 job TRƯỚC KHI ghi job nào — nếu `DSMART16_EOM` chưa có
   2 cột mới, script sẽ lỗi ngay ở job "Lịch sử" và DỪNG LẠI, khiến CẢ 2
   job "Live" (dù VIEW trên `DSMART16` ở bước 2 đã đúng) cũng KHÔNG được
   cập nhật — bỏ qua bước này làm bước 4 không áp dụng được gì hết, không
   chỉ riêng phần EOM.
4. `cd etl && node scripts/seedLdtdHcrcSync.js` (cập nhật 4 job đồng bộ
   domain `doanhthu_chinhanh`/`giaodich_chinhanh`, thêm measure mới).
5. `pm2 restart hcrc-rp-server`.

**Resync thủ công**: CHỈ 3/4 job có `RescanLookbackDays` > 0 ("Doanh thu
chi nhánh - Live": 7 ngày; cả 2 job "Lịch sử (DSMART16_EOM)": 40 ngày) —
3 job này tự quét lại trong vài ngày tới, không cần làm gì thêm. RIÊNG
job **"Giao dịch chi nhánh - Live (DSMART16)"** KHÔNG có
`RescanLookbackDays` (mặc định 0) — measure mới `SoGiaoDichBanLe` sẽ
KHÔNG tự backfill cho dữ liệu gần đây đã đồng bộ trước đó; nếu cần số
liệu "Số lượng Bill bán lẻ" đúng NGAY, chạy thêm riêng job này:
```
node etl/scripts/resyncGiaodichChinhanhLive.js --confirm
```
Nếu cần số liệu chiến dịch CŨ hơn 40 ngày ngay lập tức (NẶNG, có thể mất
vài giờ, tạm trống số liệu nhiều báo cáo khác trong lúc chạy):
```
node etl/scripts/resyncDoanhThuChinhanh.js --confirm
node etl/scripts/resyncGiaodichChinhanh.js --confirm
```

**Kiểm tra**: mở "BRG Weekly Post" → sheet "Theo siêu thị" — cột "Tổng
doanh thu bán lẻ thực tế"/"Số lượng Bill bán lẻ" phải NHỎ HƠN (không
bằng) số liệu gộp chung ở "Báo cáo tổng hợp doanh thu HCRC" cùng siêu
thị/khoảng ngày, nếu siêu thị đó có giao dịch bán buôn thật.

Xem "VERSION.md" mục bản 11.68.

---

## 11.67 — Báo cáo mới "BC thay đổi GBKM"

**KHÔNG đụng báo cáo "Thay đổi giá từ thời điểm" hiện có** — báo cáo
HOÀN TOÀN MỚI, chỉ lọc thêm "KM" từ CÙNG nguồn `RTPRPRG`.

**Các bước**:
1. `git pull origin main`.
2. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay đổi
   GBKM (DSMART16 trung tâm).sql" trên CSDL `DSMART16` — kiểm tra ngay
   bằng 3 câu `SELECT` cuối file.
3. `cd etl && node scripts/seedThayDoiGiaBanKmSync.js` (tạo job đồng bộ
   domain `thaydoigia_bankhuyenmai`).
4. Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ).
5. `cd rp-server && node scripts/seedThayDoiGiaBanKmReport.js` (tạo báo
   cáo `bc-thay-doi-gia-ban-km`, mặc định menu "Báo cáo Mua hàng").
6. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem
   `bc-thay-doi-gia-ban-km`.

**Kiểm tra**: mở báo cáo mới — cột "Mô tả đợt" phải chứa "KM" ở mọi
dòng; đối chiếu 1 Mã đợt với "Thay đổi giá từ thời điểm" phải khớp tuyệt
đối Giá cũ/Giá mới/Ngày áp dụng.

Xem "VERSION.md" mục bản 11.67.

---

## 11.66 — Báo cáo mới "Nhập hàng theo ngành hàng - theo mã hàng"

**KHÔNG đụng báo cáo "Nhập hàng theo ngành hàng" hiện có** — báo cáo
HOÀN TOÀN MỚI, domain/VIEW riêng.

**Các bước**:
1. `git pull origin main`.
2. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng
   theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql" trên CSDL `DSMART16`
   — kiểm tra ngay bằng 3 câu `SELECT` cuối file.
3. `cd etl && node scripts/seedNhapHangSkuNganhHangSync.js` (tạo job
   đồng bộ domain `nhaphang_sku_nganhhang`).
4. Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ).
5. `cd rp-server && node scripts/seedNhapHangSkuNganhHangReport.js`
   (tạo báo cáo `bc-nhap-hang-sku-nganhhang`, mặc định menu "Báo cáo Mua
   hàng").
6. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem
   `bc-nhap-hang-sku-nganhhang` cho đúng vai trò cần dùng.

**Kiểm tra**: mở báo cáo mới — đối chiếu TỔNG "Giá trị nhập" (1 ngày) với
báo cáo gốc "Báo cáo nhập hàng theo ngành hàng" (`bc-nhap-hang-nganhhang`)
cho CÙNG ngày đó, phải khớp TUYỆT ĐỐI. Thử dán nhiều mã vào ô "Mã hàng"/
"Mã NCC" — phải lọc đúng.

Xem "VERSION.md" mục bản 11.66.

---

## 11.65 — "BRG Weekly Post": loại trừ bán buôn khỏi Số lượng/Doanh thu thực tế

**Bối cảnh**: theo yêu cầu người dùng, 3 báo cáo MKT phải CÙNG quy ước
"chỉ bán lẻ" — 2 báo cáo "theo tuần" đã đúng từ trước, riêng "BRG Weekly
Post" còn dùng số gộp chung bán lẻ+bán buôn (giới hạn kỹ thuật tạm thời
đã ghi chú từ đầu). Đã thêm cột `SoLuongBanLe` vào VIEW nguồn để sửa dứt
điểm.

**Các bước**:
1. `git pull origin main`.
2. DBA chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh
   thu theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql" trên CSDL
   `DSMART16` (an toàn, `CREATE OR ALTER`).
3. `cd etl && node scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm`
   (backfill cột `SoLuongBanLe` cho dữ liệu lịch sử đã đồng bộ trước đó —
   domain lớn, có thể mất vài chục phút, theo dõi qua etl-admin → Log).
4. `pm2 restart hcrc-rp-server` (nạp lại `lib/brgWeeklyPostCore.js`).

KHÔNG cần chạy lại script seed báo cáo/schema nào khác.

**Kiểm tra**: mở "BRG Weekly Post" (menu "Báo cáo MKT"), sheet "Theo mã
hàng" — đối chiếu 1 SKU có cả bán buôn với `bc-doanh-thu-sku-nganhhang`:
Số lượng/Doanh thu thực tế PHẢI khớp đúng cột "bán lẻ" (nhỏ hơn tổng gộp
chung, nếu SKU đó có giao dịch bán buôn).

Xem "VERSION.md" mục bản 11.65.

---

## 11.64 — SỬA LỖI HIỆU NĂNG THẬT production: "Core stock = 0"/"Top bán chạy đang tồn kho = 0" chậm/timeout

**Bối cảnh**: người dùng báo trên production "Core stock = 0
(Mart/Minimart)" và "Top bán chạy đang tồn kho = 0" chậm/lọc bị timeout.
Nguyên nhân: hàm mới ở bản 11.61 (cột "Ngày nhập cuối") quét domain
`don_dat_hang` không giới hạn ngày nhưng thiếu index phù hợp — ĐÚNG lớp
lỗi đã sửa ở bản 9.87, lần này do hàm MỚI chưa được xét lúc đó.

**Các bước**:
1. `git pull origin main`.
2. Chạy lại `dwh/schema.sql` trên CSDL `HCRC_DWH` (an toàn, `IF NOT
   EXISTS`, chỉ TẠO THÊM 1 index mới `IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi`,
   không đụng dữ liệu/index cũ — bảng lớn nên TẠO INDEX có thể mất vài
   phút, ưu tiên chạy lúc ít người dùng báo cáo nếu được).
3. KHÔNG cần restart `rp-server`/`pm2` (không đổi code, chỉ đổi CSDL).

**Kiểm tra**: mở lại "Core stock = 0 (Mart)"/"(Minimart)" và "Top bán
chạy đang tồn kho = 0" (menu "Báo cáo vận hành") — bấm "Lọc" phải ra kết
quả nhanh, không còn timeout/"Failed to fetch".

Xem "VERSION.md" mục bản 11.64.

---

## 11.63 — SỬA LỖI THẬT production: cột "Tên nhóm" hiện sai font ở 2 báo cáo PMH

**Bối cảnh**: người dùng báo trên production cột "Tên nhóm" hiện sai font
(vd "B¸nh biscuit, cracker" thay vì "Bánh biscuit, cracker") ở 2 báo cáo
"Full Barcode"/"Báo cáo trạng thái mã hàng theo kho" vừa triển khai bản
11.59/11.60. Nguyên nhân: VIEW lấy `SKU_DEF.GRP_NAME` — cột KHÔNG
Unicode, không có `GRP_NAME_U` thay thế (DBA xác nhận bằng lỗi SQL thật).
Đã BỎ HẲN cột "Tên nhóm" ở cả 2 báo cáo, giữ "Mã nhóm".

**Các bước (chạy LẠI đúng thứ tự, server đã chạy bản 11.59/11.60 rồi)**:
1. `git pull origin main`.
2. DBA chạy lại 2 file `.sql` VIEW trên CSDL `DSMART16` (an toàn, `CREATE
   OR ALTER`):
   - `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql`
   - `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Trạng thái mã hàng theo kho (DSMART16 trung tâm).sql`
3. `cd etl && node scripts/seedPmhFullBarcodeSync.js && node scripts/seedPmhTrangThaiMaHangSync.js`
   (cập nhật lại `DimensionColumnsJson` của 2 job, bỏ `TenNhom`).
4. Vào etl-admin → Đồng bộ, bấm "Chạy thử" cho cả 2 job "PMH - Full
   Barcode..."/"PMH - Trạng thái mã hàng theo kho..." — domain
   `KeepHistory=0` nên lượt chạy này tự xoá sạch dữ liệu cũ (có
   "Tên nhóm" lỗi font) và ghi lại đúng, KHÔNG cần resync/đổi watermark gì
   thêm.
5. `cd rp-server && node scripts/seedPmhFullBarcodeReport.js && node scripts/seedPmhTrangThaiMaHangReport.js`
   (cập nhật `DefinitionJson`, bỏ cột "Tên nhóm").
6. `pm2 restart hcrc-rp-server`.

**Kiểm tra**: mở lại 2 báo cáo trên — KHÔNG còn cột "Tên nhóm" nào (chỉ
còn "Mã nhóm"), các cột còn lại (Tên hàng, Tên NCC, Tên kho hàng...) vẫn
hiện đúng tiếng Việt có dấu như trước (không bị ảnh hưởng).

Xem "VERSION.md" mục bản 11.63.

---

## 11.62 — Báo cáo mới "Giá mua theo NCC" (sheet PMH còn thiếu cuối cùng dùng được ngay)

**KHÔNG có bước DBA** — tái dùng nguyên domain `don_dat_hang` đã đồng bộ
sẵn, thuần sửa code `rp-server` + tạo thêm 1 báo cáo.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` (cập nhật
   lại 6 báo cáo cũ — không đổi gì — + tạo MỚI `bc-gia-mua-theo-ncc`).
3. `pm2 restart hcrc-rp-server` (nạp lại `lib/purchaseOrderRunner.js`).
4. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem `bc-gia-mua-theo-ncc`
   cho đúng vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin.

**Kiểm tra**: mở báo cáo "Giá mua theo NCC" (menu "Báo cáo Mua hàng") —
nếu 1 mã hàng từng mua từ nhiều NCC, phải thấy NHIỀU dòng (1 dòng/NCC),
cột "Giá mua"/"Ngày thay đổi gần nhất" khớp đúng lần NHẬP (không phải
lần ĐẶT) gần nhất của đúng cặp (mã hàng, NCC) đó.

Xem "VERSION.md" mục bản 11.62.

---

## 11.61 — "Core stock = 0": sửa "Ngày nhập cuối" (luôn rỗng), bỏ 3 cột Mã NCC/Nhà cung cấp/Luồng giao hàng

**KHÔNG có bước DBA** — thuần sửa code `rp-server` + cấu hình lại báo cáo
đã có (không VIEW/job mới).

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedCoreZeroStockReports.js` (cập nhật
   `DefinitionJson` của 2 báo cáo `bc-core-ton-kho-0-mart`/`-minimart` đã
   có — bỏ `lastReceivedDomain`, thêm `useDonDatHangForNgayNhapCuoi: true`,
   không cần đổi menu).
3. `pm2 restart hcrc-rp-server` (nạp lại `lib/coreZeroStockRunner.js`/
   `lib/donDatHangTonKhoHelper.js`).

**Kiểm tra**:
1. Mở "Core stock = 0 (Mart)" / "(Minimart)" — KHÔNG còn 3 cột "Mã NCC"/
   "Nhà cung cấp"/"Luồng giao hàng".
2. Cột "Ngày nhập cuối" phải có dữ liệu thật ở các mã hàng đã TỪNG nhập
   qua NCC (dòng `333` trong domain `don_dat_hang`) — trống ở mã hàng
   chưa từng nhập qua NCC (chỉ điều chuyển nội bộ) là bình thường, không
   phải lỗi.

Xem "VERSION.md" mục bản 11.61.

---

## 11.60 — Thêm cột Thuế Nhập (SPPRICE.TAX_CODE) — đủ toàn bộ cột file mẫu PMH

**Có bước DBA** — sửa LẠI 2 VIEW đã có (không tạo VIEW mới).

**Các bước** (theo đúng thứ tự):
1. `git pull origin main`.
2. DBA chạy LẠI CẢ 2 file sau trên CSDL `DSMART16` (an toàn `CREATE OR
   ALTER VIEW` — thêm cột `ThueNhap`):
   - "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode
     (DSMART16 trung tâm).sql"
   - "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Trạng thái mã
     hàng theo kho (DSMART16 trung tâm).sql"
3. `cd etl && node scripts/seedPmhFullBarcodeSync.js` (cập nhật job đã
   có, thêm `ThueNhap` vào dimensionColumns).
4. `cd etl && node scripts/seedPmhTrangThaiMaHangSync.js` (cập nhật job
   đã có, cùng lý do).
5. Chờ cả 2 job đồng bộ chạy xong ít nhất 1 lượt.
6. `cd rp-server && node scripts/seedPmhFullBarcodeReport.js` (cập nhật
   báo cáo đã có, thêm cột "Thuế Nhập").
7. `cd rp-server && node scripts/seedPmhTrangThaiMaHangReport.js` (cập
   nhật báo cáo đã có, cùng lý do).
8. `pm2 restart hcrc-rp-server` (không bắt buộc, phòng khi cache định
   nghĩa báo cáo).

**Kiểm tra**: xem "bc-pmh-full-barcode.md"/"bc-pmh-trangthai-makho.md"
mục 4 (đã cập nhật, kiểm tra thêm cột Thuế Nhập).

Xem "VERSION.md" mục bản 11.60.

---

## 11.59 — Xác nhận "Trạng thái mã hàng" + báo cáo MỚI "Trạng thái mã hàng theo kho"

**Có bước DBA mới** — 1 VIEW mới + sửa 1 VIEW đã có + 2 script seed mới.
Xem "bc-pmh-trangthai-makho.md"/"bc-pmh-full-barcode.md" cho tài liệu
đầy đủ.

**Các bước** (theo đúng thứ tự):
1. `git pull origin main`.
2. DBA chạy LẠI file "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   PMH Full Barcode (DSMART16 trung tâm).sql" trên CSDL `DSMART16` (an
   toàn `CREATE OR ALTER VIEW` — thêm 2 cột Trạng thái/Ngày mở mã).
3. DBA chạy file MỚI "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
   PMH Trạng thái mã hàng theo kho (DSMART16 trung tâm).sql" trên CSDL
   `DSMART16` — kiểm tra ngay bằng 3 câu `SELECT` cuối file.
4. `cd etl && node scripts/seedPmhFullBarcodeSync.js` (cập nhật job đã
   có, thêm 3 dimensionColumns mới).
5. `cd etl && node scripts/seedPmhTrangThaiMaHangSync.js` (tạo job MỚI,
   domain `pmh_trangthai_makho`).
6. Chờ cả 2 job đồng bộ chạy xong ít nhất 1 lượt.
7. `cd rp-server && node scripts/seedPmhFullBarcodeReport.js` (cập nhật
   báo cáo đã có, thêm 3 cột + 1 bộ lọc).
8. `cd rp-server && node scripts/seedPmhTrangThaiMaHangReport.js` (tạo
   báo cáo MỚI `bc-pmh-trangthai-makho`, menu `reports-mua-hang`).
9. `pm2 restart hcrc-rp-server` (không đổi code server, bước này phòng
   khi cache định nghĩa báo cáo — có thể bỏ qua nếu server tự nạp lại).
10. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem
    `bc-pmh-trangthai-makho` cho đúng vai trò cần dùng (mặc định KHÔNG ai
    xem được, kể cả admin) — báo cáo `bc-pmh-full-barcode` ĐÃ có quyền từ
    trước, không cần gán lại.

**Kiểm tra**: xem "bc-pmh-trangthai-makho.md" mục 4 + "bc-pmh-full-barcode.md"
mục 4 (đã cập nhật, kiểm tra thêm cột Trạng thái/Ngày mở mã).

Xem "VERSION.md" mục bản 11.59.

---

## 11.58 — "PMH": ĐỔI LẠI từ 1 báo cáo nhiều sheet thành 3 báo cáo riêng

**Có bước DBA** CHỈ nếu server CHƯA triển khai bản 11.57 (VIEW/job đồng
bộ GIỮ NGUYÊN, không đổi) — nếu ĐÃ triển khai bản 11.57 rồi, BỎ QUA bước
1-3 dưới đây (đã làm), chỉ cần làm lại bước 4 trở đi.

**Các bước** (theo đúng thứ tự):
1. `git pull origin main`.
2. (CHỈ nếu chưa làm ở bản 11.57) DBA chạy file `deploy/VIEW DSMART16
   (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql`
   trên CSDL `DSMART16`.
3. (CHỈ nếu chưa làm) `cd etl && node scripts/seedPmhFullBarcodeSync.js`.
4. Nếu server ĐÃ chạy `node rp-server/scripts/seedPmhReport.js` ở bản
   11.57 (tạo báo cáo gộp `bc-pmh`) — XOÁ dòng đó khỏi `app.ReportCatalog`:
   ```sql
   DELETE FROM app.ReportCatalog WHERE ReportId = 'bc-pmh';
   ```
   (cascade tự xoá quyền xem đã gán cho `bc-pmh` — gán lại quyền mới ở
   bước 6 cho báo cáo thay thế).
5. `cd rp-server && node scripts/seedPmhFullBarcodeReport.js` — tạo báo
   cáo RIÊNG `bc-pmh-full-barcode` ("Full Barcode"), đặt ở menu `reports-mua-hang`
   ("Báo cáo Mua hàng").
6. `pm2 restart hcrc-rp-server` (bỏ `lib/pmhRunner.js`, sửa
   `lib/reportRunner.js`/`routes/reports.js`).
7. `cd rp-user && npm run build` rồi deploy lại (sửa
   `src/modules/reports/ReportsPage.jsx` — bỏ nút "Xuất Excel đủ N sheet"
   cho PMH, báo cáo "PMH" không còn tồn tại).
8. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-pmh-full-barcode`
   cho đúng vai trò cần dùng (quyền cũ gán cho `bc-pmh` đã MẤT theo cascade
   xoá ở bước 4, nếu có).
9. 2 báo cáo `bc-thay-doi-gia-tuc-thoi`/`bc-thay-doi-gia-tu-thoi-diem`
   KHÔNG cần làm gì — không bị ảnh hưởng bởi thay đổi này.

**Kiểm tra**: xem "bc-pmh-full-barcode.md" mục 4.

Xem "VERSION.md" mục bản 11.58.

---

## 11.57 — Báo cáo mới "PMH" (Phòng Mua Hàng) — 1 báo cáo nhiều sheet, v1 3/7 sheet

**Có bước DBA mới** — 1 VIEW mới trên `DSMART16` + 2 script seed mới.
Xem "bc-pmh.md" cho tài liệu đầy đủ (nghiệp vụ/nguồn/kiểm tra).

**Các bước** (theo đúng thứ tự):
1. `git pull origin main`.
2. DBA chạy file `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH
   Full Barcode (DSMART16 trung tâm).sql` trên CSDL `DSMART16` — kiểm tra
   ngay bằng 2 câu `SELECT` cuối file (tốc độ truy vấn + đối chiếu 1 mã
   hàng nhiều barcode — file có ghi chú "LƯU Ý HIỆU NĂNG", báo lại ngay
   nếu quá chậm).
3. `cd etl && node scripts/seedPmhFullBarcodeSync.js` — tạo job đồng bộ
   domain `pmh_full_barcode`.
4. Chờ job đồng bộ chạy xong ít nhất 1 lượt (etl-admin → Đồng bộ → "Lần
   chạy gần nhất").
5. Xác nhận 2 báo cáo `bc-thay-doi-gia-tuc-thoi`/`bc-thay-doi-gia-tu-thoi-diem`
   đang hoạt động (đã triển khai từ bản 10.79-10.84 — nếu server này
   chưa có, làm theo "bc-thay-doi-gia.md" trước bước 6).
6. `cd rp-server && node scripts/seedPmhReport.js` — tạo báo cáo `bc-pmh`
   (mặc định menu `reports-adhoc`, truyền tham số khác nếu cần).
7. `pm2 restart hcrc-rp-server` (nạp `lib/pmhRunner.js`/sửa
   `lib/reportRunner.js`/`routes/reports.js`).
8. `cd rp-user && npm run build` rồi deploy lại (sửa
   `src/modules/reports/ReportsPage.jsx` — thêm nút "Xuất Excel đủ 3
   sheet" cho báo cáo PMH).
9. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem `bc-pmh` cho đúng
   vai trò cần dùng — mặc định KHÔNG ai xem được, kể cả admin.

**Kiểm tra**: xem "bc-pmh.md" mục 4.

Xem "VERSION.md" mục bản 11.57.

---

## 11.55 — Sửa khẩn: "MTD" lỗi máy chủ, "DIO" rỗng, "Phủ hàng Core" sai số + chậm

**Không có bước DBA/CSDL mới** — thuần sửa code `rp-server`.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/doanhThuMtdKeHoachRunner.js`/`lib/dioNganhHangRunner.js`/
   `lib/phuHangCoreRunner.js`/`lib/reportFactsHelpers.js`).

**Kiểm tra**:
1. "Theo dõi doanh thu MTD theo kế hoạch" — mở lại, KHÔNG còn "Lỗi máy
   chủ", ra đủ 3 dòng tổng hợp + chi tiết từng siêu thị.
2. "DIO theo ngành hàng" — mở lại, PHẢI ra số liệu (không còn "Không có
   dữ liệu").
3. "Phủ hàng Core - Chi tiết"/"Recap ST" — tải nhanh hơn RÕ RỆT; ở sheet
   "Recap ST", cột "Doanh số toàn ST (W-1)"/"Tỷ trọng Core/toàn ST" PHẢI
   ra số liệu thật (không còn 0%/trống ở mọi dòng).
4. "Top bán chạy đang tồn kho = 0" — CHƯA sửa thêm được (lý do kiến
   trúc, xem VERSION.md bản 11.55) — nếu vẫn chậm tới mức timeout, báo
   lại riêng.

Xem "VERSION.md" mục bản 11.55.

## 11.54 — Cho phép cấu hình theo tài khoản được đăng nhập nhiều thiết bị cùng lúc

**⚠️ CÓ 1 VIỆC DBA CẦN LÀM — THỨ TỰ QUAN TRỌNG** (chạy DBA TRƯỚC khi
restart `rp-server`, không thì báo lỗi ngay "Invalid column name
'AllowMultipleSessions'" thay vì chạy bình thường như cũ):

1. `git pull origin main`.
2. **DBA** chạy lại `rp-db/schema.sql` trên CSDL Report Server (`HCRC_RP`)
   — thêm cột `app.Users.AllowMultipleSessions` (mặc định 0, an toàn chạy
   lại nhiều lần, không đụng dữ liệu hiện có).
3. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/sessionRevocation.js`/`routes/users.js` — CHỈ restart SAU KHI
   bước 2 đã xong).
4. `cd rp-user && npm run build` rồi deploy lại theo đúng quy trình đang
   dùng (sửa `UsersPage.jsx`).

**Kiểm tra**: Hệ thống → Người dùng → "Sửa" 1 tài khoản test → tick "Cho
phép đăng nhập nhiều thiết bị cùng lúc" → Lưu. Đăng nhập tài khoản đó ở 2
trình duyệt khác nhau (hoặc 1 trình duyệt + 1 ẩn danh) — CẢ 2 phải dùng
được cùng lúc, không bị văng/không hiện hỏi xác nhận "đăng nhập nơi
khác". Bỏ tick lại — đăng nhập ở 1 nơi mới phải khiến phiên kia bị văng ở
lượt gọi API kế tiếp (đúng hành vi mặc định cũ). Xem "VERSION.md" mục bản
11.54.

## 11.53 — "Gán quyền" chia nhóm "Báo cáo được chạy" theo đúng mục báo cáo thật

**Không có bước DBA/CSDL mới** — thuần sửa code `rp-server`/`rp-user`.

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa `routes/roles.js`).
3. `cd rp-user && npm run build` (sửa `RolesPage.jsx`/`UsersPage.jsx`/
   `styles.css`) rồi deploy lại theo đúng quy trình đang dùng.

**Kiểm tra**: Hệ thống → Phân quyền → tab Vai trò → "Gán quyền" (hoặc tab
Người dùng → "Gán quyền") — mục "Báo cáo được chạy" phải hiện tách theo
từng mục ("Báo cáo kinh doanh"/"Báo cáo vận hành"/"Báo cáo Mua hàng"/
"Báo cáo MKT"...), có dòng kẻ phân cách rõ giữa các mục, KHÔNG còn 1 danh
sách phẳng như trước. Xem "VERSION.md" mục bản 11.53.

## 11.52 — Gộp 3 báo cáo "Theo dõi doanh thu MTD theo kế hoạch" thành 1

**Không có bước DBA/CSDL mới** — thuần sửa code `rp-server` + chạy lại 1
script seed (đổi ReportCatalog, không đổi domain/VIEW nào).

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/doanhThuMtdKeHoachRunner.js`).
3. `cd rp-server && node scripts/seedDoanhThuMtdKeHoachReports.js` — gộp
   về 1 ReportId `bc-doanhthu-mtd-all`, ẩn (`IsActive=0`) 2 ReportId cũ
   `bc-doanhthu-mtd-lfl`/`bc-doanhthu-mtd-nso`.
4. (TUỲ CHỌN) Vào etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch", tải
   lại file Excel THÊM các cột mới (xem `bc-doanhthu-mtd-ke-hoach.md` mục
   2d: `ChiTieuBanLe`/`ChiTieuB2B`/`CTTV`/`Horeca`/`KhachBuon`/
   `UocThucHienBanLe`/`UocThucHienBanBuon`) nếu muốn có đủ các cột này —
   bỏ qua bước này vẫn chạy được, các cột đó hiện "—".

**Kiểm tra**: mở lại menu "Báo cáo vận hành" — chỉ còn 1 báo cáo "Theo dõi
doanh thu MTD theo kế hoạch" (2 báo cáo LFL/NSO cũ đã ẩn) — mở ra phải
thấy 3 dòng tổng hợp "Tổng toàn chuỗi"/"NSO"/"LFL" ở đầu bảng, cột Bán
lẻ/B2B (Thực đạt)/Bill tự có số ngay. Xem "VERSION.md" mục bản 11.52.

## 11.51 — Sửa lỗi HIỆU NĂNG THẬT ở "Core stock = 0"/"Top bán chạy đang tồn kho = 0" (Báo cáo vận hành)

**⚠️ CÓ 1 VIỆC DBA CẦN LÀM — THỨ TỰ QUAN TRỌNG** (chạy DBA TRƯỚC khi
restart `rp-server`, không thì báo cáo lỗi ngay "Invalid column name
'MaChiNhanh'"/"'LoaiGiaoDich'"/... thay vì chỉ chậm như cũ):

1. `git pull origin main`.
2. **DBA** chạy lại `dwh/schema.sql` trên CSDL Data Warehouse (`HCRC_DWH`)
   — thêm 4 cột `MaChiNhanh`/`LoaiGiaoDich`/`SoDon`/`MaDiem` + 4 index mới
   (an toàn chạy lại nhiều lần, không đụng dữ liệu hiện có). Bảng
   `dwh.ReportFacts` có thể lớn (đặc biệt domain `don_dat_hang` giữ lịch
   sử nhiều năm) — CREATE INDEX có thể mất vài phút tuỳ quy mô dữ liệu
   thật, chạy ngoài giờ cao điểm nếu lo ảnh hưởng tải CSDL.
3. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/topSellingZeroStockRunner.js`/`lib/donDatHangTonKhoHelper.js` —
   CHỈ restart SAU KHI bước 2 đã xong).

**Kiểm tra**: mở lại "Core stock = 0 (Mart)"/"(Minimart)" và "Top bán
chạy đang tồn kho = 0" (lọc thử theo 1 chi nhánh cụ thể) — tải nhanh lại,
số liệu "Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)"/Mã NCC/Số lượng bán giữ
NGUYÊN đúng như trước (không đổi kết quả, chỉ nhanh hơn). Xem "VERSION.md"
mục bản 11.51.

## 11.50 — Sửa lỗi HIỆU NĂNG do bản 11.49 gây ra — "BRG Weekly Post" tải lại rất lâu/timeout (SỬA LẠI 100% ở code, không đổi VIEW/domain)

**Không có bước DBA/CSDL mới — thuần sửa code `rp-server`, không đổi
VIEW/domain/job đồng bộ nào.**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js`).

**Kiểm tra**: mở lại báo cáo "BRG Weekly Post" (sheet Tổng hợp/Recap)
cho chiến dịch Black Friday — tải nhanh lại như trước (không còn
"Đang lọc..." kéo dài/lỗi "Phản hồi không phải JSON... kiểm tra cấu
hình proxy /api"), SỐ LIỆU giữ nguyên đúng như bản 11.49 (SL/DS thực
đạt vẫn khác 0, không bị đổi lại số).

## 11.49 — Sửa lỗi GỐC RỄ "SL/DS thực đạt luôn 0" — "Mã 10 số" thực ra là SKU_CODE (BRG Weekly Post)

**Không có bước DBA/CSDL mới (chỉ sửa code rp-server — domain/VIEW nguồn
giữ nguyên, chỉ sửa CÁCH đối chiếu).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js`).

**Kiểm tra**: mở lại báo cáo "BRG Weekly Post" cho chiến dịch Black
Friday (campaign đã điều tra nhiều lượt trước đó) — cột "SL/DS thực
đạt" (sheet "Theo mã hàng"/"Chi tiết"/"Theo siêu thị") phải ra số liệu
THẬT khác 0 (đối chiếu lại đúng số doanh thu đã xem qua SQL trực tiếp
khi điều tra, domain `doanhthu_sku_nganhhang`). Nếu vẫn ra 0 cho TOÀN
BỘ SKU, kiểm tra lại đúng "Mã 10 số"/"Mã sản phẩm" trong file chiến
dịch có đúng là SKU_CODE lấy từ `dbo.SKU_DEF` không (không phải mã tự
đặt/gõ nhầm).

## 11.48 — Sửa lỗi khớp mã Tồn kho khi MaHangHienThi lưu nguyên 10 số (BRG Weekly Post)

**Không có bước DBA/CSDL mới (chỉ sửa code rp-server).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js`).

**Kiểm tra**: mở báo cáo "BRG Weekly Post" cho chiến dịch đang có SKU bị
lỗi này (vd mã `1001254472`) — cột "Tồn kho"/"Giá trị tồn" (sheet "Theo
mã hàng"/"Chi tiết") phải ra số liệu thật khác 0 nếu SKU đó thật sự còn
tồn kho (đối chiếu lại đúng số `SoLuongTon` đã xem qua SQL trực tiếp).
Lưu ý: đây CHỈ sửa cột TỒN KHO — cột "SL/DS thực đạt" (doanh thu) vẫn
đang điều tra riêng, CHƯA sửa ở bản này (xem VERSION.md mục 11.48).

## 11.47 — BRG Weekly Post hiện thêm "Thời gian cập nhật số liệu"/"Tồn kho" trên tiêu đề

**Không có bước DBA/CSDL mới (chỉ sửa code rp-server, không đổi
domain/VIEW).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js` + 5 file `lib/brgPost*Runner.js`).

**Kiểm tra**: mở bất kỳ báo cáo "BRG Weekly Post" nào (Recap/Theo mã
hàng/Theo siêu thị/Chi tiết/Xếp hạng) — dòng khoảng ngày ngay dưới tiêu
đề phải hiện ĐỦ 3 mốc "Thời gian CTKM: ... · Thời gian cập nhật số
liệu: ... · Tồn kho: cập nhật tới ..." (trước đây CHỈ có "Thời gian
CTKM").

## 11.46 — Sửa lỗi "doanhThu"/"DoanhThu" khiến Trọng số siêu thị + 1 cột BRG Weekly Post ra 0

**Không có bước DBA/CSDL mới (chỉ sửa code — đọc sai tên khoá JSON đã
có sẵn trong dữ liệu, không đổi cấu trúc dữ liệu).**

**Các bước**:
1. `git pull origin main`.
2. `cd etl && pm2 restart hcrc-etl` (sửa `lib/promoCampaignImport.js`).
3. `cd rp-server && pm2 restart hcrc-rp-server` (sửa `lib/brgWeeklyPostCore.js`).

**Kiểm tra**:
- etl-admin → 1 chiến dịch → "Trọng số siêu thị" → bấm "Tính lại trọng
  số" → Trọng số phải ra số liệu thật khác 0 cho từng siêu thị (không
  còn đồng loạt bằng 0).
- Báo cáo "BRG Weekly Post" → sheet "Theo siêu thị" → cột "Tổng doanh
  thu bán lẻ thực tế"/"Tỷ trọng DS KM/Tổng DS bán lẻ" phải ra số liệu
  thật (khác 0, trừ siêu thị thật sự không có giao dịch bán lẻ nào
  trong kỳ) — lỗi này đã có từ bản 11.42, lần đầu kiểm tra đúng sau khi
  deploy bản này.

## 11.45 — "Tính tự động" trọng số siêu thị chạy ngay khi nhập file

**Không có bước DBA/CSDL mới (chỉ đổi frontend etl-admin — thứ tự/nơi
gọi API đã có từ bản 11.44, không đổi route backend).**

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm run build`.

**Kiểm tra**: mở 1 chiến dịch → "Trọng số siêu thị" → nhập file "Mã
điểm" (cột "Trọng số" điền tạm số nào cũng được) → bấm "Nhập file trọng
số" — KHÔNG bấm thêm nút nào khác — phải thấy NGAY cả 2 thông báo
"✅ Đã thêm mới..." VÀ "✅ Đã tính lại trọng số cho N siêu thị theo
doanh thu từ...đến..." hiện liên tiếp, cột "Trọng số" đổi sang số liệu
khác nhau giữa các siêu thị (không còn đồng loạt bằng số tạm vừa nhập).

## 11.44 — "Trọng số siêu thị" (BRG Weekly Post) tự tính theo doanh thu thật

**Có 1 bước DBA/CSDL mới (cấp quyền, KHÔNG đổi bảng/dữ liệu) — PHẢI làm
TRƯỚC khi dùng nút "Tính tự động", nếu không sẽ lỗi quyền.**

**Các bước**:
1. DBA chạy lại NGUYÊN VĂN `dwh/grants.sql` trên `HCRC_DWH` (AN TOÀN
   chạy lại nhiều lần — chỉ THÊM đúng 1 dòng
   `GRANT SELECT ON dwh.ReportFacts TO dwh_promo_importer;`, không đụng
   quyền/dữ liệu khác).
2. `git pull origin main`.
3. `cd etl && pm2 restart hcrc-etl` (sửa `lib/promoCampaignImport.js`,
   `routes/admin/promoCampaigns.js`).
4. `cd etl-admin && npm run build` (thêm UI nút "Tính tự động" ở panel
   "Trọng số siêu thị").

**Kiểm tra**: etl-admin → "Chiến dịch khuyến mãi" → mở 1 chiến dịch →
"Trọng số siêu thị" → nhập file "Mã điểm" (nếu chưa có) → nhập số ngày
(vd 90) → bấm "Tính tự động" → phải thấy thông báo "Đã tính lại trọng
số cho N siêu thị..." VÀ cột "Trọng số" đổi thành số liệu khác nhau
giữa các siêu thị (không còn đồng loạt 1 giá trị như trước) — nếu báo
lỗi quyền (`permission denied`/`SELECT permission was denied`), xác
nhận lại bước 1 đã chạy đúng trên CSDL `HCRC_DWH` (không phải `DSMART16`).

## 11.43 — Ghi nhận: cách cấp quyền "Giám sát Log CSDL" cho server chi nhánh DSMART16

**Không có bước DBA/CSDL mới trên CSDL LÕI (DWH/ETL/RP/API), KHÔNG cần
pull/restart/build gì — chỉ bổ sung tài liệu. Việc CẦN LÀM là thao tác
tay của DBA trên TỪNG server chi nhánh DSMART16 còn báo lỗi ở trang
"Giám sát Log CSDL" (etl-admin), không phải bước deploy code.**

**Các bước (DBA làm trên TỪNG server chi nhánh còn báo "🔴 Lỗi kiểm
tra" — xem cột "Lỗi" của đúng dòng đó, cuộn bảng sang phải trên điện
thoại nếu cần)**:
1. Mở etl-admin → "Nguồn dữ liệu" → đúng dòng chi nhánh đang lỗi, ghi
   lại field "Tên CSDL" + "Username".
2. Kết nối SSMS vào ĐÚNG server chi nhánh đó (so khớp IP/tên server với
   field "Server" trong etl-admin — nhiều chi nhánh có IP gần giống
   nhau, dễ nhầm server), chạy:
   ```sql
   USE <Tên CSDL>;
   GRANT VIEW DATABASE STATE TO <Username>;
   GO
   USE master;
   GRANT VIEW SERVER STATE TO <Username>;
   GO
   ```
   (xem `VERSION.md` mục 11.43 — lý do cần CẢ 2 quyền, không chỉ
   `VIEW DATABASE STATE` như hướng dẫn gốc bản 10.5).
3. Lặp lại bước 2 cho từng chi nhánh còn báo lỗi (không có cách cấp 1
   lần cho tất cả — mỗi chi nhánh là 1 SQL Server vật lý riêng).

**Kiểm tra**: etl-admin → "Giám sát Log CSDL" → bấm "Kiểm tra lại ngay"
→ đúng dòng chi nhánh vừa cấp quyền phải chuyển "🟢 Bình thường" (hoặc
"⚠️ Vượt ngưỡng" nếu log thật sự đang lớn — không còn "🔴 Lỗi kiểm
tra").

## 11.42 — Bổ sung 3 cột doanh thu/giao dịch cả siêu thị + cột "Tình trạng tồn kho" cho "BRG Weekly Post"

**Không có bước DBA/CSDL mới (2 domain dùng thêm đã có sẵn, chỉ sửa code rp-server).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart hcrc-rp-server` (sửa `lib/brgWeeklyPostCore.js`,
   `lib/brgPostByStoreRunner.js`, `lib/brgPostDetailRunner.js`).

**Kiểm tra**: mở báo cáo "BRG Weekly Post" → sheet "Theo siêu thị" → phải
thấy thêm 3 cột "Số lượng Bill bán lẻ"/"Tổng doanh thu bán lẻ thực tế"/
"Tỷ trọng DS KM/Tổng DS bán lẻ" có số liệu thật (không phải 0 hết, trừ
khi đúng siêu thị đó thật sự chưa có giao dịch bán lẻ nào trong kỳ) —
dòng "Tổng Mart"/"Tổng Mini Mart"/"Tổng cộng" cột "% Thực hiện doanh số"
phải hiện ĐÚNG tỷ lệ (vd "15%", không còn "0.15%" như trước). Sheet "Chi
tiết" → phải thấy thêm cột "Tình trạng tồn kho" (chỉ có giá trị
"Chưa đảm bảo" ở SKU ngành hàng Ultra Fresh/Fresh khi tồn thấp, các
ngành hàng khác để trống).

## 11.41 — Sửa xoá hàng loạt SKU/trọng số siêu thị dừng hẳn giữa chừng nếu 1 dòng lỗi

**Không có bước DBA/CSDL mới (chỉ sửa code etl-admin).**

**Các bước**:
1. `git pull origin main`.
2. `cd etl-admin && npm run build` (deploy `dist/` mới).

**Kiểm tra**: ở trang "Chiến dịch khuyến mãi", chọn nhiều dòng SKU/trọng
số rồi bấm "Xoá N mục đã chọn" — nếu CSDL đang chậm/có vài dòng lỗi,
phải thấy thông báo rõ "Đã xoá X/Y dòng — còn Z dòng lỗi" (không còn im
lặng/dừng hẳn không rõ lý do), và bảng vẫn được làm mới đúng những dòng
đã xoá thành công.

## 11.40 — Thêm nút "Đóng"/"Mở lại" chiến dịch — đóng vẫn xem/xuất báo cáo được

**Không có bước DBA/CSDL mới (chỉ sửa code etl/etl-admin/rp-server).**

**Các bước**:
1. `git pull origin main`.
2. `cd etl && pm2 restart hcrc-etl` (route mới `PUT /:id/status`, chặn
   sửa/nhập khi đã đóng).
3. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js`/`routes/reports.js` — chiến dịch đóng vẫn
   hiện trong bộ lọc báo cáo, thêm nhãn "— Đã đóng").
4. `cd etl-admin && npm run build` (deploy `dist/` mới — nút "Đóng"/"Mở
   lại" + ẩn nút nhập/xoá khi chiến dịch đã đóng).

**Kiểm tra**: vào "Chiến dịch khuyến mãi" → bấm "Đóng" 1 chiến dịch →
cột "Trạng thái" đổi "Đã khoá", các nút nhập/xoá SKU/trọng số của chiến
dịch đó biến mất (chỉ còn "Tải file mẫu"/"Xuất file"). Mở báo cáo "BRG
Weekly Post" → dropdown "Chiến dịch khuyến mãi" vẫn phải thấy chiến dịch
vừa đóng (có thêm "— Đã đóng" trong tên) → chọn được, xem/xuất báo cáo
bình thường. Bấm "Mở lại" → nút nhập/xoá/sửa hiện lại như cũ.

## 11.39 — Thêm nút "Xuất file" ở trang "Chiến dịch khuyến mãi"

**Không có bước DBA/CSDL mới (chỉ sửa code etl/etl-admin).**

**Các bước**:
1. `git pull origin main`.
2. `cd etl && pm2 restart hcrc-etl` (2 route mới `GET
   /:id/skus/export`/`/:id/store-weights/export`).
3. `cd etl-admin && npm run build` (deploy `dist/` mới — nút "Xuất file"
   ở cả 2 khối SKU/Trọng số siêu thị).

**Kiểm tra**: vào "Chiến dịch khuyến mãi" → chọn 1 chiến dịch đã có SKU/
trọng số → bấm "Xuất file" ở từng khối → phải tải về đúng file `.xlsx`
khớp số liệu đang hiện trên bảng.

## 11.38 — Sửa lỗi "Mã hiển thị" ra "[object Object]" + sửa hiệu năng Tồn kho KM "BRG Weekly Post" bị treo lúc xuất file

**⚠️ CÓ 1 VIỆC DBA CẦN LÀM — THỨ TỰ QUAN TRỌNG** (chạy DBA TRƯỚC khi
restart `rp-server`, không thì báo cáo lỗi ngay "Invalid column name
'MaHangHienThi'" thay vì chỉ chậm như cũ):

1. `git pull origin main`.
2. **DBA** chạy lại `dwh/schema.sql` trên CSDL Data Warehouse (`HCRC_DWH`)
   — thêm cột `MaHangHienThi` + index `IX_ReportFacts_MaHangHienThi` mới
   (an toàn chạy lại nhiều lần, không đụng dữ liệu hiện có). Bảng
   `dwh.ReportFacts` có thể lớn — CREATE INDEX có thể mất vài phút tuỳ
   quy mô dữ liệu thật, chạy ngoài giờ cao điểm nếu lo ảnh hưởng tải CSDL.
3. `cd etl && pm2 restart hcrc-etl` (sửa `lib/promoCampaignImport.js`).
4. `cd rp-server && pm2 restart hcrc-rp-server` (sửa
   `lib/brgWeeklyPostCore.js` — CHỈ restart SAU KHI bước 2 đã xong).
5. **BẮT BUỘC** — vào etl-admin → "Chiến dịch khuyến mãi (BRG Weekly
   Post)" → chọn lại chiến dịch "Black Friday" (hoặc bất kỳ chiến dịch
   nào đã thấy cột "Mã hiển thị" ra "[object Object]") → "SKU (chỉ tiêu
   cả chuỗi)" → upload lại ĐÚNG file Excel SKU đã dùng trước đó (không
   cần sửa gì trong file, import tự ghi đè đúng giá trị theo mã hàng).
6. Kiểm tra lại cột "Mã hiển thị" trên bảng SKU — phải ra đúng mã 6 số
   (vd "327683"), không còn "[object Object]".
7. Chạy lại báo cáo "BRG Weekly Post" (sheet Recap) cho đúng chiến dịch
   vừa nhập lại — cột "SL/Giá trị sản phẩm KM còn tồn" phải ra số thật.
8. Thử lại "Xuất Excel"/"Xuất Excel đủ 5 sheet" cho báo cáo này — phải
   KHÔNG còn treo. Báo lại NGAY nếu vẫn treo (xem mục "⚠️ Vẫn CẦN THỬ
   LẠI" ở VERSION.md 11.38).

**Kiểm tra**: xem "VERSION.md" mục bản 11.38.

## 11.37 — Ghi nhận: đã bật RCSI trên CSDL Data Warehouse

**KHÔNG có bước deploy code** — đây là thao tác CSDL DBA đã làm TRỰC TIẾP
trên server thật, không qua git/script nào. Mục này chỉ để GHI LẠI đã
làm, không có gì cần chạy thêm.

**Đã làm (DBA, trên server `BRSERVERDTT`, 26/11/2026)**:
```sql
ALTER DATABASE HCRC_DWH SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
```
(chạy khi không có kết nối nào khác đang mở tới `HCRC_DWH`).

**Đã xác nhận bằng**:
```sql
SELECT name, is_read_committed_snapshot_on FROM sys.databases WHERE name = 'HCRC_DWH';
-- kết quả: HCRC_DWH | 1
```

**Nếu dựng server DWH MỚI/KHÁC sau này** — PHẢI tự làm lại đúng 2 bước
trên (không có trong `dwh/schema.sql` tự động, xem chú thích đầu file đó
mục "KHUYẾN NGHỊ VẬN HÀNH: bật READ_COMMITTED_SNAPSHOT (RCSI)").

**Theo dõi tiếp**: vài ngày tới nếu còn gặp "Failed to fetch"/"Lỗi 504" ở
báo cáo bất kỳ, báo lại kèm giờ xảy ra + đối chiếu "Lịch sử đồng bộ"
(etl-admin) xem có job nào đang chạy đúng lúc đó không.

## 11.36 — Sửa lỗi "Failed to fetch" dính màn hình trang Báo cáo

**Không có bước DBA/CSDL mới (chỉ sửa code frontend).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-user && npm run build` (deploy `dist/` mới — xem
   `ReportsPage.jsx`).

**Kiểm tra**: mở trang Báo cáo, đổi qua lại vài tab/báo cáo khác nhau —
banner lỗi đỏ (nếu có từ 1 lượt lỗi trước đó) PHẢI biến mất ngay khi đổi
tab/chọn báo cáo mới, KHÔNG còn dính lại trên màn hình dù thao tác sau
đó đã thành công.

## 11.35 — Sửa logic 3 báo cáo MKT + hiện khoảng ngày/tiêu đề chiến dịch toàn hệ thống

**Không có bước DBA/CSDL mới (chỉ sửa code).**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && pm2 restart rp-server` (sửa `brgPostRecapRunner.js`,
   `chartImage.js`, `khachHangTuanRunner.js`, `kinhDoanhTuanRunner.js`,
   `phuHangCoreRunner.js`, `doanhThuMtdKeHoachRunner.js`,
   `brgWeeklyPostCore.js` + 4 runner `brgPost*Runner.js`,
   `exportExcel.js`, `exportPdf.js`, `routes/reports.js`, 7 script seed —
   KHÔNG cần CHẠY LẠI script seed, chỉ sửa chuỗi `exportTitle` tĩnh trong
   `DefinitionJson`; restart đọc lại code mới là đủ, không cần chạy
   `node scripts/seed*.js` lại — **TRỪ KHI muốn `DefinitionJson` trong
   CSDL cũng cập nhật ngay** (không bắt buộc, cơ chế đọc `exportTitle` từ
   code hiện tại qua `definition.exportTitle || definition.title` nên dù
   CSDL chưa chạy lại script vẫn không lỗi, chỉ là CHƯA có title mới cho
   tới khi chạy — khuyến nghị chạy lại cho khớp ngay: `node
   scripts/seedDoanhThuSkuNganhHangReports.js`, `seedBanBuonChiTietReport.js`,
   `seedCheckLechThueRVOrderReport.js`, `seedDoanhThuTongHopHcrcReport.js`,
   `seedPurchaseOrderReports.js`, `seedThayDoiGiaReports.js`,
   `seedTop5ChiNhanhReports.js`).
3. `cd rp-user && npm run build` (deploy `dist/` mới — hiện
   `periodLabel`/`displayTitle` trên web, xem `ReportsPage.jsx`).
4. Thử lại xuất Excel "BRG Weekly Post" (bug người dùng báo "không xuất
   đủ 5 sheet, lỗi đỏ") — nếu VẪN lỗi, chụp lại log MỚI (không dùng log
   cũ) gửi lại để tiếp tục xử lý (xem mục "CHƯA LÀM" ở VERSION.md 11.35).

**Kiểm tra**: xem "VERSION.md" mục bản 11.35. Mở bất kỳ báo cáo "Báo cáo
MKT" (Khách hàng/Kinh doanh theo tuần) hoặc "Phủ hàng Core"/"Doanh thu
MTD theo kế hoạch" trên web, chạy báo cáo → phải thấy 1 dòng khoảng ngày
(vd "Tuần này (W): ... · Tuần trước (W-1): ...") ngay dưới tiêu đề; xuất
Excel/PDF báo cáo đó → dòng tiêu đề trong file PHẢI có đúng khoảng ngày
này. BRG Weekly Post: xuất "Xuất Excel đủ 5 sheet" → tiêu đề mỗi sheet
phải có tên chiến dịch + khoảng ngày chiến dịch (không còn chỉ ghi tên
sheet trần). Sheet Recap, dòng "Toàn chuỗi": số liệu phải = Mart + Mini
Mart cộng lại (trước đây lệch do gồm cả nhóm "Kho").

## 11.34 — Báo cáo mới "Phủ hàng Core" (4/4 báo cáo Vận hành mới — xong cả 4) + 2 việc DBA khẩn

**⚠️ 2 VIỆC DBA CẦN LÀM NGAY (không liên quan code mới, phát hiện qua log
lỗi người dùng gửi)**:
1. Lỗi "SELECT permission was denied on the object 'CoreItemList'" —
   chạy trên CSDL `HCRC_ETL`:
   ```sql
   GRANT SELECT ON etl.CoreItemList TO etl_diem_stk_reader;
   ```
   (hoặc chạy lại toàn bộ `etl-db/grants.sql`, an toàn chạy lại nhiều lần).
2. Lỗi "Invalid column name 'MaNganhHang'" (4 báo cáo lọc theo ngành
   hàng) — chạy lại `dwh/schema.sql` trên CSDL DWH (bổ sung cột
   persisted `MaNganhHang` + index còn thiếu từ bản 11.19).

**Không có bước DBA cho báo cáo mới (không VIEW mới).**

**Các bước (báo cáo "Phủ hàng Core")**:
1. `git pull origin main`.
2. Xác nhận đã upload "Danh sách hàng Core" (etl-admin) cho LoaiDiem=MART.
3. `cd rp-server && node scripts/seedPhuHangCoreReports.js`.
4. `pm2 restart rp-server` (2 SourceType mới `phuHangCoreChiTiet`/
   `phuHangCoreRecap`).
5. Vào Hệ thống → Phân quyền, gán quyền xem 2 ReportId
   `bc-phu-hang-core-chi-tiet`/`bc-phu-hang-core-recap`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.34 + mục 4 ở
`bc-phu-hang-core.md`.

## 11.33 — Báo cáo mới "Theo dõi doanh thu MTD theo kế hoạch" (2/4 báo cáo Vận hành mới)

**Không có bước DBA — CÓ bước nhập Chỉ tiêu qua etl-admin trước khi có đủ
số liệu.**

**Các bước**:
1. `git pull origin main`.
2. `cd etl && pm2 restart hcrc-etl` (hoặc tên process thật trên server —
   nạp route `/admin/sales-targets-doanhthu-mtd` mới).
3. `cd rp-server && node scripts/seedDoanhThuMtdKeHoachReports.js`.
4. `pm2 restart rp-server` (SourceType mới `doanhThuMtdKeHoach`).
5. `cd etl-admin && npm run build` (deploy `dist/` mới — route/menu mới).
6. Vào Hệ thống → Phân quyền (rp-user), gán quyền xem 3 ReportId
   `bc-doanhthu-mtd-all`/`-lfl`/`-nso`.
7. Vào Vai trò (etl-admin), gán quyền trang "Chỉ tiêu Doanh thu MTD theo
   kế hoạch" cho người nhập chỉ tiêu.
8. Người lập kế hoạch vào etl-admin → "Chỉ tiêu Doanh thu MTD theo kế
   hoạch", tải file mẫu, nhập Chỉ tiêu tháng cho từng siêu thị.

**Kiểm tra**: xem "VERSION.md" mục bản 11.33 + mục 4 ở
`bc-doanhthu-mtd-ke-hoach.md`.

## 11.32 — Báo cáo mới "DIO theo ngành hàng" (1/4 báo cáo Vận hành mới)

**CÓ bước DBA (VIEW mới).**

**Các bước**:
1. `git pull origin main`.
2. DBA chạy `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Tồn kho Giá
   trị theo Ngành hàng (DSMART16).sql` trên CSDL `DSMART16` trung tâm.
3. `cd etl && node scripts/seedTonKhoGtriNganhHangSync.js` (tạo job đồng
   bộ mới — cần đã có Nguồn dữ liệu "DSMART16 - Live", chạy
   `seedLdtdHcrcSync.js` trước nếu server này chưa từng chạy).
4. `cd rp-server && node scripts/seedDioNganhHangReport.js`.
5. `pm2 restart rp-server` (SourceType mới `dioNganhHang`).
6. Vào Hệ thống → Phân quyền, gán quyền xem "DIO theo ngành hàng" cho
   đúng vai trò.
7. Vào etl-admin → Đồng bộ → "Chạy thử" job "Tồn kho Giá trị theo Ngành
   hàng - Live (DSMART16)" — xác nhận không lỗi.

**Kiểm tra**: xem "VERSION.md" mục bản 11.32 + mục 4 ở `bc-dio-nganhhang.md`
— mở báo cáo "DIO theo ngành hàng", đối chiếu vài dòng với file Excel mẫu
người dùng gửi, báo lại nếu DIO lệch nhiều (công thức hiện tại là GIẢ
ĐỊNH, chưa chốt).

## 11.31 — Thêm nút "Xoá" cho mọi bộ lọc "khoảng ngày" (dateRange)

**Không có bước DBA, không cần chạy lại seed script.**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-user && npm run build` (deploy `dist/` mới).

**Kiểm tra**: xem "VERSION.md" mục bản 11.31 — mở báo cáo bất kỳ có bộ
lọc "khoảng ngày", điền ngày, xác nhận nút "✕" hiện ra và xoá được.

## 11.30 — Xử lý đợt 1 audit hiệu năng báo cáo

**Không có bước DBA.**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-user && npm run build` (deploy `dist/` — có thay đổi frontend).
3. `cd rp-server && node scripts/seedDoanhThuSkuNganhHangReports.js && node scripts/seedBanBuonChiTietReport.js` (cập nhật `DefinitionJson` — thêm `resultCacheTtlMs`, không đổi VIEW/job đồng bộ/phân quyền đã có).
4. `pm2 restart rp-server`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.30 — thử "Tồn kho theo
ngưỡng"/"Top bán chạy đang tồn kho = 0" (chọn "Tất cả") ra nhiều dòng,
web chỉ hiện tối đa 200 dòng kèm cảnh báo, "Xuất Excel" vẫn đủ.

## 11.29 — SỬA LỖI THẬT: "Kế hoạch" 4 báo cáo Doanh thu cuối ngày quay về ĐÚNG khoảng ngày đang xem

**Không có bước DBA, không cần chạy lại seed script.**

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart rp-server`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.29 — mở 1 trong 4 báo cáo
"Doanh thu cuối ngày" (HCRC/HCRC Thành viên/LĐTĐ/LĐTĐ Thành viên), lọc
"Trong ngày" (1 ngày) và lọc 1 dải nhiều ngày, xác nhận "Chỉ tiêu"
Doanh thu/Giao dịch ra đúng số của đúng khoảng ngày đang xem (không
phải cả tháng), "% hoàn thành" hợp lý.

## 11.28 — File mẫu SKU/Trọng số siêu thị (BRG Weekly Post) đổi tên cột tiếng Việt, thêm sheet Hướng dẫn

**Không có bước DBA, không cần chạy lại seed script.**

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart etl`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.28 — tải lại 2 file mẫu, xác
nhận tên cột tiếng Việt + sheet "Hướng dẫn", upload thử lại chính file
mẫu (xoá dòng ví dụ) không bị lỗi.

## 11.27 — Báo cáo 1+2 (MKT) bỏ hẳn nhóm "Kho" khỏi danh sách

**Không có bước DBA, không cần chạy lại seed script.**

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart rp-server`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.27 — mở lại "Báo cáo kinh
doanh theo tuần"/"Báo cáo khách hàng theo tuần", xác nhận không còn
dòng/nhóm "Kho" nào.

## 11.26 — BRG Weekly Post gộp còn 1 báo cáo + xuất Excel nhiều sheet + Báo cáo 2 thêm sheet "Biểu đồ"

**Không có bước DBA.**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-db && sqlcmd -S <server> -d HCRC_RP -i schema.sql` (cập nhật
   `CK_ReportCatalog_SourceType` — thêm `brgWeeklyPost`, GIỮ NGUYÊN các
   giá trị `brgPost*` cũ).
3. `cd rp-server && npm install` (gói MỚI `@napi-rs/canvas`, dùng cho
   sheet "Biểu đồ" của "Báo cáo khách hàng theo tuần" — BẮT BUỘC, thiếu
   bước này "Xuất Excel" của báo cáo đó sẽ lỗi).
4. `node scripts/seedBrgWeeklyPostReport.js` (tạo báo cáo gộp
   `bc-brg-weekly-post` + TỰ ĐỘNG xoá 5 báo cáo cũ `bc-brg-post-by-items`/
   `-by-store`/`-rankings`/`-recap`/`-detail` nếu còn — cascade xoá luôn
   quyền đã gán cho chúng).
5. `pm2 restart rp-server`.
6. Gán lại quyền xem cho `bc-brg-weekly-post` (Hệ thống → Phân quyền) —
   quyền của 5 báo cáo cũ đã mất ở bước 4.

**Kiểm tra**: xem "VERSION.md" mục bản 11.26 — menu "Báo cáo MKT" chỉ
còn đúng 1 dòng "BRG Weekly Post", thử "Xuất Excel đủ 5 sheet" ra đủ 5
tab; "Báo cáo khách hàng theo tuần" bấm "Xuất Excel" có thêm sheet
"Biểu đồ" với 3 ảnh đúng số liệu, chữ tiếng Việt hiển thị đúng.

## 11.25 — Báo cáo 1+2 (MKT) thêm bộ lọc "Từ ngày - Đến ngày" cộng dồn + bổ sung mẫu .env thiếu

**Không có bước DBA.**

**Các bước**:
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedKinhDoanhTuanReport.js && node scripts/seedKhachHangTuanReport.js`
   (cập nhật lại `DefinitionJson` — thêm bộ lọc `customRange`, không đổi
   VIEW/job đồng bộ/phân quyền đã có).
3. `pm2 restart rp-server`.
4. (Nếu CHƯA làm ở bản 11.24 — lỗi thật gặp trên server: "Lỗi kết nối
   [DWH_PROMO_IMPORTER]: ... self-signed certificate") thêm vào
   `etl/.env`: `DWH_PROMO_IMPORTER_TRUST_CERT=true` (CSDL nguồn dùng
   chứng chỉ tự ký, 5 dòng `DWH_PROMO_IMPORTER_SERVER/_DATABASE/_USER/
   _PASSWORD` phải đã thêm từ bản 11.24) rồi `pm2 restart etl` — xem mẫu
   đầy đủ mới bổ sung trong `etl/.env.example`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.25 — mở lại 2 báo cáo, thấy
thêm ô lọc "Hoặc chọn khoảng ngày cộng dồn", điền thử 1 khoảng 7 ngày để
đối chiếu ra đúng số giống "Ngày trong tuần muốn xem" tương ứng.

## 11.24 — 3 báo cáo MKT mới: Kinh doanh theo tuần, Khách hàng theo tuần, BRG Weekly Post

**⚠️ CÓ BƯỚC DBA**:
```sql
-- 1. Script A trong "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
--    Doanh thu theo Thẻ chi nhánh (Script A+B, DSMART16 + DSMART16_EOM).sql"
--    chạy trên CSDL DSMART16 (Live).
-- 2. (tuỳ chọn, cho MTD-1/LFL) Script B cùng file, chạy trên DSMART16_EOM.

-- 3. dwh/grants.sql trên CSDL HCRC_DWH — tạo tài khoản dwh_promo_importer,
--    ĐỔI mật khẩu thật trong câu CREATE LOGIN trước khi chạy.
```

**Các bước (sau khi DBA xong phần trên)**:
1. `git pull origin main`.
2. `cd rp-db && sqlcmd -S <server> -d HCRC_RP -i schema.sql` (tạo 3 bảng
   `dwh.PromoCampaigns*` + cập nhật `CK_ReportCatalog_SourceType`).
3. `cd etl-db && sqlcmd -S <server> -d HCRC_ETL -i schema.sql` (thêm cột
   `Mien`/`VungQL` vào `etl.DiemStkMapping`).
4. Thêm vào `etl/.env`: `DWH_PROMO_IMPORTER_SERVER`, `DWH_PROMO_IMPORTER_DATABASE`
   (=HCRC_DWH), `DWH_PROMO_IMPORTER_USER`, `DWH_PROMO_IMPORTER_PASSWORD`
   (khớp tài khoản DBA vừa tạo ở bước DBA #3).
5. `cd etl && node scripts/seedDoanhThuTheSync.js` (thêm `--with-history`
   nếu đã chạy Script B).
6. `cd rp-server && node scripts/seedKinhDoanhTuanReport.js && node scripts/seedKhachHangTuanReport.js`
7. `cd rp-server && node scripts/seedBrgPostByItemsReport.js && node scripts/seedBrgPostByStoreReport.js && node scripts/seedBrgPostRankingsReport.js && node scripts/seedBrgPostRecapReport.js && node scripts/seedBrgPostDetailReport.js`
8. `pm2 restart etl api-server rp-server` (hoặc tên process thật đang
   dùng) + `cd etl-admin && npm run build` (deploy `dist/`).
9. Gán quyền xem 7 báo cáo mới (Hệ thống → Phân quyền) + quyền trang
   "Chiến dịch khuyến mãi (BRG Weekly Post)" cho admin phụ trách (Vai
   trò → `promo-campaigns`).
10. Vào etl-admin → "Chiến dịch khuyến mãi (BRG Weekly Post)" → tạo 1
    chiến dịch + upload file SKU + file trọng số siêu thị (dùng "Tải
    file mẫu" ở mỗi phần).

**Kiểm tra**: xem "VERSION.md" mục bản 11.24 — mở 7 báo cáo mới (menu
"Báo cáo MKT"), đối chiếu số theo mục 4 ở `bc-kinh-doanh-theo-tuan.md`/
`bc-khach-hang-theo-tuan.md`/`bc-brg-weekly-post.md`.

## 11.23 — SỬA LỖI: endpoint kiểm tra hợp lệ API Giá bán buôn sai khuôn đối tác yêu cầu

**⚠️ CÓ BƯỚC DBA** — cấp thêm quyền `GRANT SELECT ON dbo.DEALER` cho tài
khoản SQL dùng cho kết nối HO (đổi đúng tên tài khoản thật đang dùng):
```sql
USE DSMART16;
GRANT SELECT ON dbo.DEALER TO <tên_tài_khoản_HO>;
```

**Thay đổi**: `api-server/lib/wholesalePriceEngine.js` (thay `lookupDealer()`
bằng `validateCustIds()`/`validateSkuIds()`), `routes/v1/wholesalePrice.js`
(thay `GET /dealer/:custId` bằng `POST /validate`), tài liệu API đối tác
HCC (.md + .docx).

**Các bước**:
1. DBA chạy câu `GRANT` ở trên.
2. `git pull origin main`.
3. `pm2 restart api-server`.

**Kiểm tra**: xem "VERSION.md" mục bản 11.23 — gọi thử
`POST /api/v1/wholesale-price/validate` với `{"custIds":["<1 mã thật>"],
"skuIds":["<1 mã hàng thật>"]}` (kèm header `X-API-Key`), phải ra đúng
`custResults`/`skuResults`.

## 11.22 — Đổi tên "Báo cáo tự do" → "Báo cáo MKT" + API Giá bán buôn thêm endpoint kiểm tra khách hàng

**Thay đổi**: `rp-db/schema.sql` (đổi Label menu), `rp-user` (đồng bộ tiêu
đề/nhãn), `api-server/lib/wholesalePriceEngine.js` + `routes/v1/wholesalePrice.js`
(endpoint mới `GET /dealer/:custId`), tài liệu API đối tác HCC (.md + .docx).

**Triển khai**:
```bash
git pull origin main
cd rp-db && sqlcmd -S <server> -d HCRC_RP -i schema.sql   # đổi Label menu cho bản cài đã có
pm2 restart api-server
cd rp-user && npm run build   # rồi deploy dist/
```
Không cần đổi gì ở `api-db`/CSDL API (endpoint mới chỉ đọc DSMART16 qua
kết nối HO đã có sẵn).

**Kiểm tra**: xem "VERSION.md" mục bản 11.22 — tab "Báo cáo MKT" hiện
đúng tên; gọi thử `GET /api/v1/wholesale-price/dealer/<1 custId thật>`
(kèm header `X-API-Key`) phải ra đúng thông tin khách hàng.

## 11.21 — SỬA LỖI THẬT: cột "Thời điểm thay đổi"/"Lên lịch lúc" luôn trống

**Thay đổi**: `etl/scripts/seedThayDoiGiaSync.js` (thêm
`ThoiDiemThayDoi`/`CapNhatLuc` vào `dimensionColumns`),
`etl/scripts/resyncThayDoiGiaWatermark.js` (mới — backfill dữ liệu cũ).

**Các bước (ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (hoặc đúng tên tiến trình PM2 của service ETL).
3. `node scripts/seedThayDoiGiaSync.js` (thư mục `etl/`) — cập nhật lại
   cấu hình 2 job đồng bộ.
4. `node scripts/resyncThayDoiGiaWatermark.js` (thư mục `etl/`, xem
   trước) rồi `node scripts/resyncThayDoiGiaWatermark.js --confirm` (thư
   mục `etl/`) — quét lại để backfill cột còn thiếu cho dữ liệu CŨ đã
   đồng bộ trước bản này. 2 domain chỉ có job "Live", quét lại thường
   NHANH (không phải chờ hàng giờ như domain có job "Lịch sử" riêng).

**Kiểm tra**: xem "VERSION.md" mục bản 11.21 — mở báo cáo "Thay đổi giá
bán tức thời"/"Thay đổi giá từ thời điểm", cột "Thời điểm thay đổi"/"Lên
lịch lúc" PHẢI có giá trị (không còn trống), kể cả dòng dữ liệu CŨ.

## 11.20 — "Kế hoạch tháng" luôn lấy đủ cả tháng (báo cáo tổng hợp HCRC/LĐTĐ + 4 báo cáo Doanh thu cuối ngày)

**Thay đổi**: `rp-server/lib/doanhThuTongHopHcrcRunner.js`,
`doanhThuTongHopHcrcMonthlyExport.js`, `compositeReportRunner.js` (xem
VERSION.md bản 11.20) — CHỈ sửa code, không đổi CSDL.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.20 — mở báo cáo tổng hợp
HCRC/LĐTĐ hoặc 1 trong 4 báo cáo Doanh thu cuối ngày, lọc 1 ngày bất kỳ
giữa tháng → "Kế hoạch (tháng)" phải ra đúng SỐ CẢ THÁNG (không đổi theo
ngày lọc), "Thực hiện" vẫn đúng tới ngày lọc.

## 11.19 — SỬA LỖI THẬT: filter "Ngành hàng" sai tên cột (timeout 90s) ở 6 báo cáo Đơn đặt/nhập hàng

**⚠️ CÓ BƯỚC DBA (ALTER TABLE trên `dwh.ReportFacts` dùng chung) — xem
đúng mẫu/lưu ý khung giờ thấp điểm ở bản 11.15/11.16.**

**Thay đổi**: `seedPurchaseOrderReports.js` (NGANH_HANG_FILTER thêm
`column`), `reportEngine.js` (2 bản — thêm `MaNganhHang` vào
`PERSISTED_DIMENSION_COLUMNS`), `dwh/schema.sql` (cột + index
`MaNganhHang`).

**Các bước (ĐÚNG THỨ TỰ)**:
1. DBA chạy lại NGUYÊN VĂN `dwh/schema.sql` trên CSDL DWH (an toàn chạy
   lại nhiều lần, chỉ thêm MỚI đúng cột/index `MaNganhHang` — phần
   `MaNCC`/`MaHang` đã tạo từ bản 11.15/11.16 sẽ tự bỏ qua). Khung giờ
   thấp điểm (xem lưu ý bản 11.16).
2. `git pull origin main`.
3. `pm2 restart rp-server`.
4. `node scripts/seedPurchaseOrderReports.js` (thư mục `rp-server/`) —
   đẩy lại định nghĩa filter mới (`column: 'MaNganhHang'`).

**Kiểm tra**: xem "VERSION.md" mục bản 11.19 — mở 1 trong 6 báo cáo đơn
đặt/nhập hàng, lọc theo "Ngành hàng" → PHẢI ra đúng kết quả (trước đây
luôn trả rỗng dù chọn ngành hàng nào), và không còn timeout.

## 11.18 — Sửa tiếp lọc chậm + hiện tên dài ở "Doanh thu SKU theo ngành hàng"/"Tồn kho"

**Thay đổi**: `rp-server/lib/reportEngine.js` + `api-server/lib/reportEngine.js`
(alias PascalCase trong `PERSISTED_DIMENSION_COLUMNS`),
`seedDoanhThuSkuNganhHangReports.js`/`seedTonKhoChiTietReport.js` (bỏ
`labelField` ở filter Mã hàng/Nhà cung cấp).

**Triển khai (theo đúng thứ tự)**:
```bash
git pull origin main
pm2 restart rp-server
node scripts/seedDoanhThuSkuNganhHangReports.js   # thư mục rp-server/
node scripts/seedTonKhoChiTietReport.js           # thư mục rp-server/
```
Không cần đổi CSDL — dùng lại nguyên cột/index đã tạo ở bản 11.15/11.16.

**Kiểm tra**: xem "VERSION.md" mục bản 11.18.

## 11.17 — Trang "Biểu mẫu": thêm bộ lọc "Lọc theo loại báo cáo"

**Thay đổi**: `rp-user/src/modules/system/report-catalog/ReportCatalogPanel.jsx`
(dropdown lọc client-side, không đổi API/CSDL).

**Triển khai**:
```bash
git pull origin main
cd rp-user && npm run build   # rồi deploy dist/
```
Không cần đổi CSDL/khởi động lại service nào khác.

**Kiểm tra**: xem "VERSION.md" mục bản 11.17.

## 11.16 — API Giá bán buôn: trả thêm chi tiết từng siêu thị; sửa migration MaNCC/MaHang tràn log production

**Thay đổi**: `api-server/routes/v1/wholesalePrice.js` (field `results`
mới trong mọi response apply/delete), tài liệu API đối tác HCC (.md +
.docx), `dwh/schema.sql` (bỏ `PERSISTED` + `SORT_IN_TEMPDB` cho
`MaNCC`/`MaHang` — xem bản 11.15).

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart api-server` (field `results` mới trong response API).
3. Nếu CHƯA chạy thành công đoạn `dwh/schema.sql` phần `MaNCC`/`MaHang`
   (bản 11.15) — chạy lại NGUYÊN VĂN `dwh/schema.sql` trên CSDL DWH (bản
   này đã bỏ `PERSISTED`, không còn tràn log như lần thử bản 11.15). Nếu
   ĐÃ chạy thành công rồi (tự kiểm tra qua `COL_LENGTH`/`sys.indexes`) thì
   bỏ qua, không cần chạy lại.
4. Báo đối tác HCC (team vận hành hws.hcrc.vn) về tài liệu API cập nhật —
   field `results` mới giúp biết chính xác siêu thị nào đã áp giá thành
   công dù response tổng báo lỗi.

**Kiểm tra**:
- Gọi thử `/wholesale-price/apply` với 1 storeCode cố tình lỗi (vd chưa
  cấu hình Nguồn dữ liệu) + 1 storeCode hợp lệ → response `ok:false` vẫn
  phải có field `results` liệt kê đủ cả 2 storeCode, đúng trạng thái từng
  nơi.
- Chạy `dwh/schema.sql` trên CSDL DWH thật → không còn lỗi "transaction
  log ... is full", `COL_LENGTH('dwh.ReportFacts','MaNCC')`/`'MaHang'`
  khác NULL.

## 11.15 — Báo cáo Mua hàng: fix lọc NCC/Mã hàng chậm + chỉ hiện mã; "Thay đổi giá từ thời điểm": sửa mốc "tương lai"

**Thay đổi**: `dwh/schema.sql` (2 cột PERSISTED + index `MaNCC`/`MaHang`
trên `dwh.ReportFacts`), `reportEngine.js` (rp-server + api-server — khai
`PERSISTED_DIMENSION_COLUMNS`), `rp-server/routes/reports.js` (dropdown
dùng cột persisted khi có), `seedPurchaseOrderReports.js` (dropdown
NCC/Mã hàng chỉ hiện mã), `seedThayDoiGiaReports.js` (filter
`onlyFutureDate` đổi `>` → `>=`).

**⚠️ CÓ BƯỚC DBA — `ALTER TABLE` trên bảng dùng CHUNG `dwh.ReportFacts`,
chạy vào khung giờ ít người dùng:**

**Các bước (ĐÚNG THỨ TỰ)**:
1. DBA chạy lại NGUYÊN VĂN `dwh/schema.sql` trên CSDL DWH (an toàn chạy
   lại nhiều lần — tự kiểm tra `COL_LENGTH`/`sys.indexes` trước khi tạo).
   Đây là bước NẶNG NHẤT — tính lại 2 cột mới cho TOÀN BỘ dòng hiện có
   trong `dwh.ReportFacts` (không chỉ domain `don_dat_hang`), nên làm lúc
   ít người dùng báo cáo nhất, tốt nhất DBA theo dõi trực tiếp.
2. `git pull origin main`.
3. `pm2 restart rp-server` (và `api-server` nếu có chạy — chỉ đổi khai
   báo map, không bắt buộc nhưng nên restart cho đồng bộ).
4. `node scripts/seedPurchaseOrderReports.js` (thư mục `rp-server/`) —
   đẩy lại định nghĩa filter mới (dropdown NCC/Mã hàng chỉ hiện mã).
5. `node scripts/seedThayDoiGiaReports.js` (thư mục `rp-server/`) — đẩy
   lại hint mới của checkbox "Chỉ hiện giá áp dụng trong tương lai".
   **Thiếu bước 4/5 thì các thay đổi hiển thị sẽ KHÔNG hiện trên báo cáo
   đã deploy** (giống đúng sự cố đã gặp ở bản 11.11).

**Kiểm tra**:
- Mở báo cáo "Đơn đặt hàng"/"Đơn nhập hàng" → dropdown "Nhà cung cấp"/
  "Mã hàng" tải nhanh hơn rõ rệt, chỉ hiện mã (không còn tên).
- Mở báo cáo "Thay đổi giá từ thời điểm" → tick "Chỉ hiện giá áp dụng
  trong tương lai" → các đợt có Ngày áp dụng = hôm nay PHẢI còn hiện (bản
  11.11 cũ sẽ ẩn mất các đợt này).

## 11.14 — Gom tài liệu API vào `deploy/api/` + mục lục ghi rõ dùng cho phần nào

**Thay đổi**: dời 6 tài liệu API cũ ở gốc repo + tài liệu "API Giá Bán
Buôn" vào `deploy/api/`, thêm `deploy/api/Mục lục tài liệu API.md`, sửa
lại tham chiếu ở code/tài liệu đang sống, thêm quy ước mới vào
`CLAUDE.md`.

**Triển khai**:
```bash
git pull origin main
cd api-admin && npm run build   # rồi deploy dist/ (chỉ đổi comment, không đổi hành vi)
```
Không cần đổi CSDL/khởi động lại service nào khác.

**Kiểm tra**: xem "VERSION.md" mục bản 11.14.

## 11.13 — SỬA LỖI: hiện "Base URL" thay vì 3 link đầy đủ ở "Giá bán buôn"

**Thay đổi**: `api-admin/src/pages/ConsumersPage.jsx` —
`WholesalePriceLinks()` hiện "Base URL" (`PUBLIC_API_BASE_URL` +
`/api/v1`) làm giá trị chính, 3 link đầy đủ thu gọn vào `<details>`.

**Triển khai**:
```bash
git pull origin main
cd api-admin && npm run build   # rồi deploy dist/
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.13.

## 11.12 — Hiện link API "Giá bán buôn" ngay ở trang "Đối tác API"

**Thay đổi**: `api-admin/src/pages/ConsumersPage.jsx` — tick scope
`wholesalePrice` tự hiện 3 link API đầy đủ (ghép `PUBLIC_API_BASE_URL`
đã có sẵn trong .env) + nút "Sao chép".

**Triển khai**:
```bash
git pull origin main
cd api-admin && npm run build   # rồi deploy dist/
```
Nếu `.env` `api-server` chưa có `PUBLIC_API_BASE_URL`, thêm rồi
`pm2 restart api-server` để link hiện đủ domain.

**Kiểm tra**: xem "VERSION.md" mục bản 11.12.

## 11.11 — Báo cáo "Thay đổi giá từ thời điểm": thêm bộ lọc "Chỉ hiện giá áp dụng trong tương lai"

**Thay đổi**: `reportEngine.js` (filter type `onlyFutureDate`),
`seedThayDoiGiaReports.js` (filter mới cho domain `thaydoigia_tuthoidiem`),
`FilterForm.jsx` + `EmailSchedulesPage.jsx` (checkbox tương ứng ở web và
cấu hình lịch gửi email).

**Triển khai (theo đúng thứ tự)**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-user && npm run build   # rồi deploy dist/
node scripts/seedThayDoiGiaReports.js   # thư mục rp-server/
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.11.

## 11.10 — SỬA LỖI: "Nguồn dữ liệu" hiện trống nếu CSDL chưa chạy kịp schema.sql bản 11.9

**Thay đổi**: `api-server/routes/admin/dataSources.js` — `GET /` tự lùi
về SELECT không có `StoreCode` khi gặp lỗi SQL 207 (cột chưa tồn tại),
để danh sách cũ vẫn hiện trong lúc chờ chạy `schema.sql`.

**Triển khai**:
```bash
git pull origin main
pm2 restart api-server
cd api-db && sqlcmd -S <server> -d HCRC_API -i schema.sql   # nếu CHƯA chạy ở bản 11.9
pm2 restart api-server
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.10.

## 11.9 — Thêm Mã Siêu Thị cho "Nguồn dữ liệu" + API "Giá Bán Buôn" cho đối tác HCC

**Thay đổi**:
1. `api-db/schema.sql` — cột mới `api.DataSources.StoreCode` (NVARCHAR(50) NULL).
2. `api-server/routes/admin/dataSources.js`, `lib/dataSourcesImport.js` —
   đọc/ghi StoreCode (CRUD, nhân bản, nhập/xuất hàng loạt) + 2 route mới
   `POST /data-sources/template`, `POST /data-sources/export`.
3. `api-admin/src/pages/DataSourcesPage.jsx` — trường "Mã Siêu Thị" + 2
   nút "Tải file mẫu"/"Xuất danh sách hiện tại"; `api-admin/src/lib/api.js`
   thêm `downloadFile()`.
4. `api-admin/src/pages/ConsumersPage.jsx` — scope mới `wholesalePrice` +
   ghi chú AuthMethod "API key tĩnh" chỉ nhận `X-API-Key`, không nhận
   `Authorization: Bearer`.
5. API mới: `api-server/lib/wholesalePriceEngine.js` +
   `routes/v1/wholesalePrice.js` — `POST /api/v1/wholesale-price/apply`,
   `POST /api/v1/wholesale-price/delete`, `POST /api/v1/ping` (mount
   trong `server.js`). Ghi/xoá CSPRICE theo SQL đối tác cung cấp, LUÔN
   ghi/xoá cả HO + fan-out theo `storeScope.storeCodes`.

**Triển khai (theo đúng thứ tự)**:
```bash
cd api-db && sqlcmd -S <server> -d HCRC_API -i schema.sql
pm2 restart api-server
cd api-admin && npm run build   # rồi deploy dist/
```

**Cấu hình cần làm thêm trước khi dùng thật (không phải code)**:
1. Vào api-admin → "Nguồn dữ liệu" → tạo 1 dòng cho DSmart16 Trung Tâm
   với Mã Siêu Thị = `HO` (bắt buộc — API báo lỗi rõ nếu thiếu khi gọi
   `/wholesale-price/apply` hoặc `/delete`).
2. Tạo đủ dòng Nguồn dữ liệu cho từng siêu thị (dùng "Nhập hàng loạt" +
   "Tải file mẫu", điền đúng cột StoreCode).
3. Khi đối tác HCC sẵn sàng: vào "Đối tác API" → tạo/sửa đối tác, chọn
   AuthMethod "API key tĩnh", tick scope `wholesalePrice` → gửi API Key
   (hiện 1 lần) cho đối tác qua kênh an toàn.

**Kiểm tra**: xem "VERSION.md" mục bản 11.9.

## 11.8 — SỬA 2 LỖI SỐ LIỆU: Kế hoạch DT (tháng)/KH doanh thu sai granularity Chỉ tiêu + Lãi gộp lệch domain

**Thay đổi**: `lib/doanhThuTongHopHcrcRunner.js`/`lib/doanhThuTongHopHcrcMonthlyExport.js`:
1. `fetchTargetsByMaDiem()` đổi khoảng `[đầu kỳ, đầu kỳ]` → `[đầu kỳ,
   hôm nay/ngày neo]` (domain Chỉ tiêu lưu THEO NGÀY, không phải theo
   tháng — trước đây chỉ khớp đúng 1 ngày).
2. Lãi gộp (Ngày/Tháng) đổi từ domain `doanhthu_nganhhang` sang
   `doanhthu_chinhanh` (đúng domain "Doanh thu cuối ngày" dùng — 2
   domain đồng bộ lệch thời điểm nên ra số khác nhau).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.8.

## 11.7 — SỬA LỖI HIỆU NĂNG (lần 2): bỏ phân trang OFFSET/FETCH khi đọc domain Doanh thu ngành hàng/Giao dịch

**Thay đổi**: `lib/doanhThuTongHopHcrcRunner.js` — `fetchRawRows()` đọc 1
truy vấn SQL duy nhất (không OFFSET/FETCH) thay vì gọi
`fetchAllReportRows()` (phân trang 5000 dòng/lượt, mỗi lượt quét lại từ
đầu) — nguyên nhân chính khiến báo cáo vẫn chậm sau bản 11.4.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.7.

## 11.6 — SỬA LỖI: "Báo cáo tổng hợp doanh thu siêu thị" cộng gấp đôi Số Bill/Số giao dịch ở ngày Live+Lịch sử trùng nhau

**Thay đổi**: `lib/doanhThuTongHopHcrcRunner.js` — `bucketByDay()` thêm
bước dedupe theo (entityCode, ngày), giữ dòng `syncedAt` mới nhất (mirror
`compositeReportRunner.js:aggregateDailyRowsByEntity()`) — trước đây cộng
thẳng mọi dòng thô, bị cộng gấp đôi ở ngày job Live và Lịch sử cùng ghi
dữ liệu. Sửa 1 nơi, áp dụng chung cho cả báo cáo chính (web/Excel/PDF)
lẫn "Xuất Excel theo tháng" (import lại hàm này).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.6.

## 11.5 — SỬA LỖI: không thể khai LoaiChuoi='KHO' ở etl-admin

**Thay đổi**: `etl/lib/diemStkMappingImport.js` — `LOAI_CHUOI_HOP_LE` thêm
`'KHO'` (trước chỉ `['MART', 'MINIMART']`, chặn cứng cả form sửa 1 dòng
lẫn nhập Excel hàng loạt). `etl-admin/src/pages/DiemStkMappingPage.jsx` —
dropdown "Loại chuỗi" thêm lựa chọn `KHO`.

**Triển khai**:
```bash
git pull origin main
pm2 restart etl
cd etl-admin && npm run build
```

**Kiểm tra**: xem "VERSION.md" mục bản 11.5.

## 11.4 — "Báo cáo tổng hợp doanh thu siêu thị": sửa chậm + thêm nhóm Mart/Mini Mart/Kho (web, Excel, PDF)

**Thay đổi**: `lib/doanhThuTongHopHcrcRunner.js` — bỏ fetch DWH riêng 3
lần (Ngày/Tháng/Năm) cho domain `doanhthu_nganhhang`/`giaodich_chinhanh`,
đổi sang fetch 1 lần (đầu năm → hôm nay) + gom theo ngày trong bộ nhớ
(giống mẫu đã chạy ổn ở "Xuất Excel theo tháng"). Thêm nhóm "I. CHUỖI
MART"/"II. CHUỖI MINIMART"/"III. CHUỖI KHO" + dòng "TỔNG <nhóm>"/"Tổng
cộng" — áp dụng CHUNG cho web (`/run`) VÀ Xuất Excel/PDF (`/export`),
không chỉ "Xuất Excel theo tháng" như trước.
`lib/doanhThuTongHopHcrcMonthlyExport.js` sửa lại để IMPORT các hàm dùng
chung từ `doanhThuTongHopHcrcRunner.js` thay vì tự định nghĩa riêng.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```
(KHÔNG cần chạy script seed nào — không đổi DefinitionJson lưu CSDL, chỉ
đổi code runner.)

**Kiểm tra**: xem "VERSION.md" mục bản 11.4.

## 11.3 — "Báo cáo doanh thu cuối ngày" loại hẳn mã Điểm LoaiChuoi='KHO'

**Thay đổi**: `lib/compositeReportRunner.js` — `groupBy` thêm
`excludeValues` (mảng giá trị loại hẳn khỏi báo cáo).
`scripts/seedLdtdHcrcReports.js` khai `excludeValues: ['KHO']` cho 4 báo
cáo "Doanh thu cuối ngày".

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-server && node scripts/seedLdtdHcrcReports.js
```
(BẮT BUỘC chạy lại script — cập nhật DefinitionJson đã lưu trong CSDL.)

**Kiểm tra**: xem "VERSION.md" mục bản 11.3.

## 11.2 — Gom VIEW+script đồng bộ "HCRC trung tâm"/"Thành viên" vào đúng thư mục deploy

**Thay đổi**: chỉ thêm tài liệu (2 runbook .md + 1 file .sql gom VIEW
Script A/B), KHÔNG sửa code/CSDL nào. Xem "VERSION.md" mục bản 11.2 để
biết chính xác 3 file mới và dùng khi nào.

**Triển khai**: `git pull origin main` là đủ, không cần restart/chạy gì.

## 11.1 — "Lịch gửi email báo cáo": chọn NHIỀU báo cáo, gộp chung 1 email

**Thay đổi**: Bảng mới `app.ReportEmailScheduleReports` (1 báo cáo/dòng,
giữ riêng bộ lọc/cột hiển thị/ngưỡng tô màu); `routes/reportEmailSchedules.js`
+ `jobs/reportEmailScheduler.js` đổi sang chạy nhiều báo cáo, gộp 1 email;
`EmailSchedulesPage.jsx` — ô "Báo cáo" đổi sang chọn nhiều (SearchableSelect).

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại rp-db/schema.sql
cd rp-user && npm run build
pm2 restart rp-server
```

**Kiểm tra**: tạo 1 lịch chọn nhiều báo cáo, bấm "Gửi ngay" — nhận đúng 1
email có đủ file/bảng của các báo cáo đã chọn.

## 11.0 — Thêm khối "TỔNG HỢP THEO LOẠI HÌNH" (Mart/Mini Mart/Kho/Tổng) cuối mỗi sheet "Xuất Excel theo tháng"

**Thay đổi**: `lib/doanhThuTongHopHcrcMonthlyExport.js` — cuối mỗi sheet
(sau "TỔNG HCRC") thêm khối tóm tắt "TỔNG HỢP THEO LOẠI HÌNH", 4 dòng
Mart/Mini Mart/Kho/Tổng cộng — nhắc lại số liệu đã tính, không tính lại.

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`.

**Kiểm tra**: xem "bc-doanh-thu-tong-hop-hcrc.md" mục bản 11.0.

## 10.99 — SỬA bản 10.98: thêm nhóm "CHUỖI KHO" vào "Xuất Excel theo tháng" thay vì báo cáo riêng

**Thay đổi**: Bỏ hẳn báo cáo riêng của bản 10.98 (hiểu sai yêu cầu).
`lib/doanhThuTongHopHcrcMonthlyExport.js` — `GROUP_ORDER` thêm `'KHO'` —
"Xuất Excel theo tháng" của "Báo cáo tổng hợp doanh thu siêu thị (HCRC)"
giờ có đủ 3 nhóm MART/MINIMART/KHO + dòng Tổng từng nhóm + TỔNG HCRC.

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`
(KHÔNG cần script/VIEW mới). Admin khai `LoaiChuoi='KHO'` cho đúng mã
Điểm ở etl-admin → "Ánh xạ Điểm - STK_ID".

**Kiểm tra**: xem "bc-doanh-thu-tong-hop-hcrc.md" mục bản 10.99.

## 10.98 — Báo cáo MỚI "Doanh thu Bán buôn theo loại hình (Mart/Mini Mart/Kho)" — ĐÃ BỊ BỎ, xem bản 10.99

**Thay đổi**: `lib/banBuonTheoLoaiHinhRunner.js` mới — SourceType
`banBuonTheoLoaiHinh`, tái dùng domain `doanhthu_nganhhang` đã có, xếp
theo `LoaiChuoi` (MART/MINIMART/KHO — KHO là giá trị mới).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-server && node scripts/seedBanBuonTheoLoaiHinhReport.js
```
Sau đó: Hệ thống → Phân quyền (gán quyền xem `bc-ban-buon-theo-loai-hinh`);
etl-admin → "Ánh xạ Điểm - STK_ID" (khai đủ `LoaiChuoi` cho mọi mã Điểm có
doanh thu bán buôn — thiếu khai thì mã đó bị loại khỏi báo cáo).

**Kiểm tra**: xem "bc-ban-buon-theo-loai-hinh.md" mục 4.

## 10.97 — "Ánh xạ Phòng ban → Siêu thị": cho phép gộp NHIỀU Mã Điểm (cách nhau bởi dấu phẩy)

**Thay đổi**: `normalizeMaDiem()` tách Mã Điểm theo dấu phẩy, đệm 0 +
kiểm tra tồn tại TỪNG mã; `fetchStaffCountByMaDiem()` cộng đủ số người
vào MỖI mã khi 1 Department gộp nhiều Mã Điểm (vd "305,306").

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`.

**Kiểm tra**: nhập Mã Điểm dạng "305,306" cho 1 dòng ánh xạ → lưu được,
"Số lượng nhân sự" cộng đủ vào cả 2 mã.

## 10.96 — "Ánh xạ Phòng ban → Siêu thị": kiểm tra Mã Điểm tồn tại thật + tự đệm số 0 đầu

**Thay đổi**: `routes/departmentStoreMapping.js` — `PUT /one` và
`POST /import` giờ chuẩn hoá Mã Điểm gõ vào (tự đệm "6" → "006" nếu chỉ
gồm 1-2 chữ số) rồi kiểm tra tồn tại thật trong `etl.DiemStkMapping`
trước khi lưu — trước đây lưu được bất kỳ chuỗi nào, dẫn tới dòng ánh xạ
sai âm thầm vô tác dụng (phát hiện qua file admin tự xuất ra có nhiều mã
thiếu đệm 0: "6"/"4"/"10" thay vì "006"/"004"/"010").

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`.

**Sau khi deploy, admin CẦN**: vào lại "Ánh xạ Phòng ban → Siêu thị",
kiểm tra/sửa lại các dòng Mã Điểm từng lưu sai trước đây (không tự sửa
được — dữ liệu cũ đã lưu rồi) — trang sẽ báo lỗi ngay nếu còn gõ mã
không tồn tại.

**Kiểm tra**: thử sửa 1 dòng với Mã Điểm sai → báo lỗi, không lưu được;
nhập lại Excel với Mã Điểm đúng (đã đệm đủ 0) → nhập thành công, "Số
lượng nhân sự" ở báo cáo tổng hợp doanh thu ra số thật.

## 10.95 — SỬA LẦN 2 lỗi "Số lượng nhân sự" = 0 — bỏ phụ thuộc `IsActive`

**Thay đổi**: `fetchStaffCountByMaDiem()` bỏ điều kiện `WHERE IsActive = 1`
(sai ý nghĩa — cờ đó chỉ là "được cấp quyền đăng nhập", không phải "đang
làm việc", theo xác nhận người dùng tài khoản nhân viên siêu thị mặc
định không active) — đổi sang so `LastSyncedAt` với `MAX(LastSyncedAt)`
(còn trong danh bạ HWS ở lần đồng bộ gần nhất).

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`.

**Kiểm tra**: "Số lượng nhân sự" ra số thật.

## 10.94 — SỬA bản 10.92: "KH doanh thu" khối năm = cộng dồn Chỉ tiêu tháng, bỏ chỗ nhập Chỉ tiêu cả năm riêng

**Thay đổi**: Bỏ hẳn 2 trang/2 domain Chỉ tiêu CẢ NĂM của bản 10.92
(`sales-targets-hcrc-year`/`-ldtd-year`). "KH doanh thu" (khối năm) giờ
cộng dồn Chỉ tiêu THÁNG đã có (`sales-targets-hcrc`/`-ldtd`) từ đầu năm
tới đúng tháng hiện tại.

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại etl-db/schema.sql
cd etl && pm2 restart etl
cd ../etl-admin && npm run build
cd ../rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
pm2 restart rp-server
```

**Kiểm tra**: "KH doanh thu" = tổng Chỉ tiêu THÁNG từ tháng 1 tới tháng
hiện tại.

## 10.93 — SỬA LỖI: "Số lượng nhân sự" luôn = 0 ở báo cáo "Doanh thu tổng hợp siêu thị"

**Thay đổi**: `fetchStaffCountByMaDiem()` đổi từ đếm `app.UserStoreAccess`
(gần như luôn rỗng — chỉ có dòng khi Admin chủ động giới hạn quyền) sang
đếm `app.Users.Department` (đồng bộ tự động) + `resolveMaDiemForDepartment()`.

**Triển khai**: `git pull origin main` rồi khởi động lại `rp-server`.

**Kiểm tra**: "Số lượng nhân sự" ra số thật.

## 10.92 — SỬA LỖI "KH luỹ kế năm" sai + thêm nhập Chỉ tiêu CẢ NĂM (HCRC/LĐTĐ)

**Thay đổi**: "KH luỹ kế năm" trước đây tra nhầm domain Chỉ tiêu THÁNG
(không có khái niệm năm) cho kỳ "cả năm". Thêm 2 domain/2 trang etl-admin
MỚI để nhập Chỉ tiêu CẢ NĂM riêng (`sales-targets-hcrc-year`/
`sales-targets-ldtd-year`, dùng lại hạ tầng nhập chỉ tiêu tháng có sẵn).
Runner đổi sang tra đúng domain năm qua `definition.yearTargetDomain`.

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại etl-db/schema.sql
cd etl && pm2 restart etl
cd ../etl-admin && npm run build
cd ../rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
pm2 restart rp-server
```
Nhập Chỉ tiêu cả năm ở etl-admin → "Chỉ tiêu cả năm HCRC"/"...LĐTĐ".

**Kiểm tra**: "KH doanh thu"/"% hoàn thành" (khối năm) ra số hợp lý.

## 10.91 — SỬA LỖI: "Mã NCC"/"Nhà cung cấp" luôn rỗng ở báo cáo "Bán buôn chi tiết theo khách hàng"

**Thay đổi**: VIEW `vw_BanBuonChiTiet` — SUPP_ID lấy từ dòng giao dịch
BÁN (211/212) luôn rỗng (DSMART16 không ghi nhận NCC trên giao dịch bán);
sửa dùng `OUTER APPLY` tìm NCC của đơn nhập hàng gần nhất cùng (STK_ID,
SKU_ID), đúng mẫu VIEW "Tồn kho Chi tiết theo SKU".

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại file VIEW (an toàn CREATE OR ALTER)
```

**Kiểm tra**: mở báo cáo, cột "Mã NCC"/"Nhà cung cấp" phải ra tên thật.

## 10.90 — Tách 2 báo cáo "Doanh thu tổng hợp siêu thị (HCRC)"/"(LĐTĐ)" + sửa công thức "Tổng cộng"

**Thay đổi**: Tách báo cáo "Doanh thu tổng hợp siêu thị" thành 2
(`bc-doanh-thu-tong-hop-hcrc`/`-ldtd`), chỉ khác `definition.targetDomain`
(`sales-targets-hcrc`/`sales-targets-ldtd`). Sửa công thức "Tổng cộng" =
DT bán buôn + DT bán lẻ (trước lấy thẳng measures.DoanhThu).

**Triển khai**:
```bash
git pull origin main
cd rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
cd ../rp-user && npm run build
pm2 restart rp-server
```
Gán quyền xem cho `bc-doanh-thu-tong-hop-ldtd` ở Hệ thống → Phân quyền.

**Kiểm tra**: 2 báo cáo ra số doanh thu giống hệt nhau, chỉ khác Kế hoạch.

## 10.89 — SỬA LỖI: DT bán buôn/bán lẻ luôn ra 0 ở "Báo cáo tổng hợp doanh thu siêu thị hàng ngày"

**Thay đổi**: `STK_ID` trong `Dimensions` của VIEW nguồn
`V_HCRC_DOANHTHU_NGANHHANG` không `RTRIM` (đệm khoảng trắng) — khớp mã
kho với "Ánh xạ Điểm - STK_ID" luôn thất bại, DT bán buôn/bán lẻ/Lãi gộp
ra 0. Thêm `.trim()` ở `doanhThuTongHopHcrcRunner.js` và
`doanhThuTongHopHcrcMonthlyExport.js` (cùng lỗi đã gặp/sửa trước đó ở
`nganhHangBrgRunner.js`).

**Triển khai**:
```bash
git pull origin main
cd rp-server && pm2 restart rp-server   # hoặc lệnh khởi động lại thật đang dùng
```

**Kiểm tra**: mở báo cáo, DT bán buôn/bán lẻ/Tổng cộng/Lãi gộp phải ra
số thật.

## 10.88 — Thêm cột "Mã ngành hàng"/"Mã nhóm hàng"/"Mã NCC" cho báo cáo "Bán buôn chi tiết theo khách hàng"

**Thay đổi**: VIEW `vw_BanBuonChiTiet` bổ sung `MaNhomHang`
(`SKU_DEF.GRP_ID`); báo cáo hiện thêm 3 cột "Mã ngành hàng"/"Mã nhóm
hàng"/"Mã NCC" (2 cột đầu đã có sẵn dữ liệu từ bản 10.81, chỉ nay mới
hiện cột).

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại file VIEW (an toàn CREATE OR ALTER)
cd etl && node scripts/seedBanBuonChiTietSync.js
cd ../rp-server && node scripts/seedBanBuonChiTietReport.js
cd ../rp-user && npm run build
```

**Kiểm tra**: mở báo cáo, phải thấy đủ 3 cột mới có số liệu.

## 10.87 — Thêm "Xuất Excel theo tháng (1 sheet/ngày)" cho "Báo cáo tổng hợp doanh thu siêu thị hàng ngày" (Phase 2)

**Thay đổi**: `rp-server/lib/doanhThuTongHopHcrcMonthlyExport.js` (mới) +
route `POST /api/reports/bc-doanh-thu-tong-hop-hcrc/export-month` + nút
"Xuất Excel theo tháng (1 sheet/ngày)" ở `ReportsPage.jsx` — xuất 1 file
.xlsx, số sheet = số ngày từ đầu tháng tới "ngày neo" đang chọn, mỗi sheet
`DD.MM`, nhóm MART/MINIMART + dòng Tổng, tái dùng nguồn dữ liệu bản 10.86.

**Triển khai**:
```bash
git pull origin main
cd rp-user && npm run build
```

**Kiểm tra**: bấm nút xuất ở ngày neo 17/11 — file phải có đúng 17 sheet.

## 10.86 — Đổi nguồn doanh thu báo cáo "Doanh thu tổng hợp HCRC": tái dùng domain `doanhthu_nganhhang`/`doanhthu_chinhanh` đã có, bỏ VIEW mới

**Thay đổi**: `doanhThuTongHopHcrcRunner.js` bỏ domain
`doanhthu_tonghop_hcrc` (VIEW `vw_DoanhThuTongHopHCRC`, bản 10.82, chưa
triển khai xong trên server), đổi sang tái dùng domain `doanhthu_nganhhang`
(Bán buôn/Bán lẻ/Lãi gộp, cộng dồn bỏ chiều ngành hàng) + `doanhthu_chinhanh`
(Diện tích/Nhóm chuỗi) — cả 2 ĐÃ CÓ SẴN, đang chạy thật. Theo đề xuất
người dùng khi thấy báo cáo vẫn trống số liệu Doanh thu sau khi sửa lỗi
10.85. Cột "Địa điểm" chưa có domain nào cung cấp, tạm để trống.

**Triển khai**:
```bash
git pull origin main
cd rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
```

**Kiểm tra**: mở báo cáo, cột DT bán buôn/bán lẻ/Tổng cộng/Lãi gộp phải
ra số thật.

## 10.85 — SỬA LỖI: thiếu `doanhThuTongHopHcrc` trong CHECK constraint `CK_ReportCatalog_SourceType`

**Thay đổi**: `rp-db/schema.sql` — bổ sung `'doanhThuTongHopHcrc'` vào
constraint `CK_ReportCatalog_SourceType` (bị bỏ sót ở bản 10.82, lỗi thật
người dùng gặp khi chạy `seedDoanhThuTongHopHcrcReport.js` trên server —
"INSERT statement conflicted with the CHECK constraint"). Lặp lại y hệt
lỗi đã gặp ở bản 8.75/9.71.

**Triển khai**:
```bash
git pull origin main
cd rp-db && sqlcmd -S <server> -d HCRC_RP -i schema.sql
cd ../rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
```

**Kiểm tra**: chạy lại `seedDoanhThuTongHopHcrcReport.js` không còn báo
lỗi CHECK constraint.

## 10.84 — Thêm cột "Mã nhóm hàng"/"Mã ngành hàng"/"Đơn vị" cho báo cáo "Thay đổi giá bán tức thời"

**Thay đổi**: VIEW `vw_ThayDoiGiaTucThoi` bổ sung `MaNhomHang`
(`dbo.SKU_DEF.GRP_ID`) và `DonVi` (`dbo.HISRTPR.UNIT_SYMB`); báo cáo hiện
thêm 3 cột "Mã nhóm hàng"/"Mã ngành hàng"/"Đơn vị" (Mã ngành hàng đã có
sẵn dữ liệu từ bản 10.79, chỉ nay mới hiện cột). Chỉ áp dụng báo cáo
"Thay đổi giá bán tức thời", không đổi "Thay đổi giá từ thời điểm".

**Triển khai**:
```bash
git pull origin main
# DBA chạy lại file VIEW (an toàn CREATE OR ALTER):
#   "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thay đổi giá bán
#   tức thời (DSMART16 trung tâm).sql"
cd etl && node scripts/seedThayDoiGiaSync.js
cd ../rp-server && node scripts/seedThayDoiGiaReports.js
cd ../rp-user && npm run build
```

**Kiểm tra**: mở báo cáo "Thay đổi giá bán tức thời", phải thấy đủ 3 cột
mới có số liệu (không rỗng).

## 10.83 — Thêm nút lọc nhanh "Ngày hôm trước/Trong ngày/Trong tháng" cho 3 báo cáo

**Thay đổi**: `quickPresets: true` trên filter `eventDate` của 3 báo cáo
"Thay đổi giá bán tức thời"/"Thay đổi giá từ thời điểm"/"Check lệch thuế
RV_ORDER" — `FilterForm.jsx` hiện thêm 3 nút lọc nhanh. Lịch gửi email
không cần sửa (cơ chế đã có sẵn cho mọi filter `dateRange`).

**Triển khai**:
```bash
git pull origin main
cd rp-server && node scripts/seedThayDoiGiaReports.js
node scripts/seedCheckLechThueRVOrderReport.js
cd ../rp-user && npm run build
```

**Kiểm tra**: mở 1 trong 3 báo cáo, bấm nút "Trong tháng" — 2 ô ngày tự
điền đúng.

## 10.82 — Thêm báo cáo MỚI "Báo cáo tổng hợp doanh thu siêu thị hàng ngày" (Phase 1 — xem web)

**Thay đổi**: thêm cột `MaQLKV` vào `etl.DiemStkMapping`, VIEW mới
`vw_DoanhThuTongHopHCRC` (domain `doanhthu_tonghop_hcrc`), job đồng bộ,
SourceType mới `doanhThuTongHopHcrc` (3 khối Ngày/Tháng/Năm + Chỉ tiêu +
số nhân sự), báo cáo mới `bc-doanh-thu-tong-hop-hcrc`. CHƯA làm phần xuất
Excel nhiều sheet/tháng. Xem `bc-doanh-thu-tong-hop-hcrc.md`.

**Triển khai**:
```bash
git pull origin main
# Chạy etl-db/schema.sql trên CSDL ETL (thêm cột MaQLKV)
# Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu tổng
# hợp theo siêu thị HCRC (DSMART16 trung tâm).sql" trên DSMART16
cd etl && node scripts/seedDoanhThuTongHopHcrcSync.js
cd ../rp-server && node scripts/seedDoanhThuTongHopHcrcReport.js
```

**Kiểm tra**: xem `bc-doanh-thu-tong-hop-hcrc.md` mục 4.

## 10.81 — Thêm báo cáo MỚI "Bán buôn chi tiết theo khách hàng"

**Thay đổi**: VIEW mới `vw_BanBuonChiTiet` (STRANS TRANS_CODE 211/212,
nối khách buôn qua OSTK_ID/OSTK_TYPE='04' sang bảng DEALER) + job đồng bộ
+ báo cáo mới. Xem `bc-ban-buon-chi-tiet.md`.

**Triển khai**:
```bash
git pull origin main
cd etl && node scripts/seedBanBuonChiTietSync.js
cd ../rp-server && node scripts/seedBanBuonChiTietReport.js
```

**Kiểm tra**: xem `bc-ban-buon-chi-tiet.md` mục 4.

## 10.80 — Thêm báo cáo MỚI "Check lệch thuế RV_ORDER"

**Thay đổi**: VIEW mới `vw_CheckLechThueRVOrder` (lọc sẵn chứng từ
`RV_ORDER` TRANS_CODE=315 có TAX_CODE khác miễn thuế nhưng TAX_AMT=0) +
job đồng bộ + báo cáo mới. Xem `bc-check-lech-thue-rvorder.md`.

**Triển khai**:
```bash
git pull origin main
cd etl && node scripts/seedCheckLechThueRVOrderSync.js
cd ../rp-server && node scripts/seedCheckLechThueRVOrderReport.js
```

**Kiểm tra**: xem `bc-check-lech-thue-rvorder.md` mục 4.

## 10.79 — Thêm 2 báo cáo MỚI "Thay đổi giá bán tức thời"/"Thay đổi giá từ thời điểm"

**Thay đổi**: 2 VIEW mới (`vw_ThayDoiGiaTucThoi` từ `HISRTPR`,
`vw_ThayDoiGiaTuThoiDiem` từ `RTPRPRG`) + 2 job đồng bộ + 2 báo cáo mới.
Xem `bc-thay-doi-gia.md`.

**Triển khai**:
```bash
git pull origin main
# Chạy CẢ 2 file VIEW "Thay đổi giá bán tức thời"/"... từ thời điểm" trên DSMART16
cd etl && node scripts/seedThayDoiGiaSync.js
cd ../rp-server && node scripts/seedThayDoiGiaReports.js
```

**Kiểm tra**: xem `bc-thay-doi-gia.md` mục 4.

## 10.78 — API "Giá bán" trả thêm `dsMaVach` (đủ mọi mã vạch), giống "Tồn kho"

**Thay đổi**: thêm cột `dsMaVach` (mảng, toàn bộ mã vạch) vào API "Giá
bán" — tái dùng domain `mavach_mahang` đã có, áp dụng cho nhánh
`handleSingleLookup()`. `maVach` giữ nguyên.

**Triển khai**:
```bash
git pull origin main
cd api-server && node scripts/seedGiaBanReport.js
pm2 restart api-server
```

**Kiểm tra**: gọi API Giá bán cho mã hàng có nhiều mã vạch — `dsMaVach`
phải ra đủ mọi mã vạch.

## 10.77 — API "Giá bán" tự nhận diện mã hàng/mã vạch dù app gửi nhầm tham số

**Thay đổi**: app "Giỏ hàng" gửi mã hàng thật qua tham số `maVach` (nhầm
loại) khiến API báo sai "chưa có giá" dù mã hàng có giá đầy đủ. Sửa
`handleSingleLookup()`: khi `maVach` không khớp mã vạch, thử lại coi giá
trị đó như `maHang`. Chỉ sửa code, không có VIEW/job đồng bộ mới.

**Triển khai**:
```bash
git pull origin main
pm2 restart api-server
```

**Kiểm tra**: gọi API Giá bán, gửi 1 mã hàng thật qua tham số `maVach` —
phải ra đúng giá.

## 10.76 — Sửa lỗi thật: API "Tồn kho" cũng bỏ sót mọi mã vạch PHỤ (như bản 10.75)

**Thay đổi**: thêm cột `dsMaVach` (mảng, TOÀN BỘ mã vạch của 1 mã hàng)
vào API "Tồn kho" — tái dùng domain `mavach_mahang` đã có từ bản 10.75,
KHÔNG tạo VIEW/job đồng bộ mới. `maVach` (mã mặc định) giữ nguyên.

**Triển khai**:
```bash
git pull origin main
# KHÔNG cần VIEW/job đồng bộ mới nếu server đã làm bản 10.75 (domain
# mavach_mahang đã có sẵn) — nếu CHƯA, làm theo bước ETL ở mục 10.75 dưới
# đây TRƯỚC.
cd api-server && node scripts/seedTonKhoReport.js
pm2 restart api-server
```

**Kiểm tra**: gọi API Tồn kho với `fields=maHang,maVach,dsMaVach` cho 1
mã hàng có nhiều mã vạch — `dsMaVach` phải ra đủ mọi mã vạch, không chỉ 1
mã mặc định ở `maVach`.

## 10.75 — Sửa lỗi thật: API "Giá bán" tra `maVach` bỏ sót mọi mã vạch PHỤ

**Thay đổi**: 1 mã hàng CÓ THỂ có nhiều mã vạch (`dbo.BARCODE`), API
trước đây chỉ khớp đúng mã vạch mặc định. Thêm domain `mavach_mahang`
(VIEW `vw_MaVachTheoSKU`) dịch MỌI mã vạch -> mã hàng TRƯỚC khi tra giá.

**Triển khai**:
```bash
git pull origin main
# Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Mã vạch theo SKU
# (DSMART16).sql" trên CSDL DSMART16
cd etl && node scripts/seedMaVachSync.js
pm2 restart etl api-server
```

**Kiểm tra**: gọi API Giá bán bằng 1 mã vạch PHỤ (không mặc định) của 1
mã hàng có nhiều mã vạch — phải ra giá đúng.

## 10.74 — Sửa lỗi thật: job "Giá bán theo SKU" bỏ sót mã hàng có `RTPRICE.MODI_DATE` NULL

**Thay đổi**: VIEW `vw_GiaBanTheoSKU` bọc `COALESCE(MODI_DATE, OPEN_DATE,
'1900-01-01')` cho cột watermark — `etl/scripts/seedGiaBanSync.js` tự
reset watermark khi chạy lại.

**Triển khai**:
```bash
git pull origin main
# Chạy lại "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Giá bán theo
# SKU (DSMART16).sql" trên CSDL DSMART16
cd etl && node scripts/seedGiaBanSync.js
pm2 restart etl
```

**Kiểm tra**: gọi lại API Giá bán cho mã vạch từng báo "Không tìm thấy
giá" dù siêu thị đã có vùng giá đúng — phải hết lỗi.

## 10.73 — Sửa lỗi thật: job "Vùng giá theo siêu thị" bỏ sót siêu thị có `MODI_DATE` NULL

**Thay đổi**: VIEW mới `dbo.vw_VungGiaTheoSieuThi` (COALESCE MODI_DATE/
OPEN_DATE, không bao giờ NULL) thay cho đọc trực tiếp `dbo.STOCK` —
`etl/scripts/seedVungGiaSync.js` tự reset watermark khi chạy lại.

**Triển khai**:
```bash
git pull origin main
# Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Vùng giá theo
# siêu thị (DSMART16).sql" trên CSDL DSMART16
cd etl && node scripts/seedVungGiaSync.js
pm2 restart etl
```

**Kiểm tra**: gọi lại API Giá bán cho mã Điểm từng bị lỗi "Chưa xác định
được vùng giá" — hết lỗi nếu DSMART16 đã có `ZONE_CODE` cho siêu thị đó
(nếu `ZONE_CODE` vẫn rỗng trên nguồn thì vẫn lỗi 404, nhưng đúng nguyên
nhân thiếu dữ liệu nghiệp vụ, không phải lỗi đồng bộ).

## 10.72 — Sửa API "Giá bán": cho phép tra bằng mã vạch

**Thay đổi**: `GET /api/v1/reports/gia-ban/run` nay nhận `maHang` HOẶC
`maVach` (mã vạch thật in trên sản phẩm), không chỉ mã nội bộ.

**Triển khai**:
```bash
git pull origin main
cd api-server && node scripts/seedGiaBanReport.js
pm2 restart api-server
```
(KHÔNG cần sửa VIEW/resync ETL — chỉ đổi cách tra, dữ liệu đã có sẵn.)

**Kiểm tra**: gọi lại bằng `maVach` (lấy từ kết quả `maHang` đã tra trước
đó) → phải ra đúng kết quả giống hệt.

## 10.71 — Thêm API "Giá bán theo mã hàng" cho đối tác ngoài

**Thay đổi**: API mới `GET /api/v1/reports/gia-ban/run?maHang=...&maDiem=...`
(tra giá thường + giá khuyến mại 1 mã hàng tại 1 siêu thị, không phân
trang) — nguồn `dbo.RTPRICE`/`dbo.SKU_DEF`/`dbo.STOCK.ZONE_CODE` trên
DSMART16, xem chi tiết `api-gia-ban-cho-doi-tac.md`.

**Triển khai**:
```bash
git pull origin main
# Chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Giá bán theo SKU (DSMART16).sql" trên CSDL DSMART16
cd etl && node scripts/seedVungGiaSync.js && node scripts/seedGiaBanSync.js
cd ../api-server && node scripts/seedGiaBanReport.js
pm2 restart etl api-server
```
Rồi vào api-admin → "Đối tác" → đúng đối tác → "Báo cáo được gọi" → tick
"Giá bán theo mã hàng".

**Kiểm tra**: gọi thử API với 1 mã hàng đang có khuyến mại (tra qua
`SELECT TOP 5 * FROM dbo.RTPRICE WHERE DISC_CODE <> ''`) — `coKhuyenMai`
phải là `true`; với mã không có khuyến mại — `false`.

## 10.70 — Sửa lỗi thật: job đồng bộ "Tồn kho" lỗi `#Staging` mọi lượt chạy

**Thay đổi**: `etl/lib/upsert.js` — nhánh KeepHistory=0 (job "Tồn kho Chi
tiết theo SKU - Live (DSMART16)", nuôi API `ton-kho` cho đối tác) tách 2
`Request` riêng trên cùng 1 Transaction, Request thứ 2 không thấy `#Staging`
do Request thứ 1 tạo (xác nhận trực tiếp trên server thật) — gộp lại còn
đúng 1 round-trip `.query()` duy nhất, chuyển bước "chặn xoá lịch sử trải
dài bất thường" vào thẳng T-SQL (`IF...RAISERROR...RETURN`).

**Triển khai**:
```bash
git pull origin main
pm2 restart etl
```
Không đổi schema CSDL, không cần resync lại dữ liệu cũ.

**Kiểm tra**: etl-admin → Job đồng bộ → "Tồn kho Chi tiết theo SKU - Live
(DSMART16)" → "Chạy thử" → hết lỗi đỏ; "Hệ thống → Log" hết lặp lại lỗi
`#Staging`. Sau vài lượt chạy (mỗi 15 phút), gọi lại API `ton-kho` cho
đối tác, kiểm tra vài mã hàng đối tác từng báo sai — phải thấy số tồn
đúng, không còn thiếu hẳn mã hàng nào đã có trên kệ.

## 10.69 — Sửa lỗi thật: PDF báo cáo doanh thu "mất chữ" ở khối 3 thẻ tổng

**Thay đổi**: `rp-server/lib/exportPdf.js` — đổi ký tự `▲`/`▼` (không có
trong font PDF, vẽ ra ô gạch sọc) sang chữ "Tăng"/"Giảm"; tách dòng
"cùng kỳ" ra riêng (trước gộp chung dòng "Chi tiêu" nên quá dài, bị cắt
chữ giữa chừng ở thẻ MART/MINIMART).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
```
Không build lại frontend, không resync ETL.

**Kiểm tra**: xuất PDF 1 trong 4 báo cáo "Báo cáo nhanh doanh thu" →
khối 3 thẻ đầu trang hiện đủ chữ, không còn ký tự vỡ/chữ bị cắt.

## 10.68 — Hỏi xác nhận trước khi ghi đè phiên đăng nhập (cả 3 app)

**Thay đổi**: đăng nhập tài khoản đang có phiên trong 8h gần đây (ở nơi
khác) → hiện hộp thoại "có thể đang đăng nhập ở nơi khác" (Huỷ/OK) thay
vì ghi đè âm thầm như bản 10.6. Bấm OK mới cấp phiên thật (không cần
nhập lại mật khẩu/2FA/vân tay), phiên cũ bị từ chối ngay ở lượt gọi API
kế tiếp. Áp dụng cả 3 app (rp-user/etl-admin/api-admin).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server etl api-server
cd rp-user && npm run build
cd ../etl-admin && npm run build
cd ../api-admin && npm run build
```
Deploy lại `dist/` cả 3 app. Cột `LastLoginAt` tự thêm qua schema.sql khi
server khởi động, không cần script riêng.

**Kiểm tra**: đăng nhập cùng 1 tài khoản ở 2 trình duyệt (trong vòng 8h)
→ trình duyệt thứ 2 hiện hộp thoại xác nhận; Huỷ → không đổi gì; OK →
đăng nhập được, trình duyệt thứ 1 bị văng (401) ở lượt gọi API kế tiếp.

## 10.67 — Sửa lỗi thật: API "Tồn kho" luôn trả `maDiem: null` cho đối tác

**Thay đổi**: `api-server/lib/reportEngine.js` + `routes/v1/reports.js` —
`RTRIM`/`.trim()` giá trị `maKho` (STK_ID, mang dấu cách thừa từ nguồn
DSMART16) TRƯỚC khi so khớp với "Ánh xạ Điểm - STK_ID" — trước đây so
khớp luôn trượt do lệch khoảng trắng, khiến `maDiem`/`tenSieuThi` luôn
null/"(chưa khai tên)" dù ánh xạ đã khai đúng.

**Triển khai**:
```bash
git pull origin main
pm2 restart api-server
```
Không cần sửa VIEW/resync ETL — chỉ sửa tầng đọc (API), dữ liệu
`dwh.ReportFacts` đã đồng bộ trước đó giữ nguyên, không cần đụng tới.

**Kiểm tra**: `GET /api/v1/reports/ton-kho/run?pageSize=20` (API Key đối
tác thật) → mọi dòng của kho đã khai trong "Ánh xạ Điểm - STK_ID" phải có
`maDiem` khác null. Đối tác chạy lại script quét toàn bộ để xác nhận.

## 10.66 — Thêm "Theo năm" cho "So sánh" (cả siêu thị lẫn theo nhóm)

**Thay đổi**: tab "🔀 So sánh" thêm nút "Theo năm" (bên cạnh Theo ngày/
Theo tháng) ở "Đơn vị thời gian" — áp dụng CẢ 2 phạm vi (siêu thị/theo
nhóm). Mỗi mốc = tổng cộng cả 1 năm dương lịch, năm hiện tại cắt tới
hôm nay. Tối đa 5 năm/lần. Ở phạm vi "So sánh theo nhóm", chọn "Theo
năm" tự ẩn checkbox "So với năm cùng kỳ" (không còn ý nghĩa khi mốc đã
là 1 năm).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-user && npm run build
```
Deploy lại `dist/`. Không có thay đổi CSDL.

**Kiểm tra**: tab "🔀 So sánh" → "Theo năm" → thử cả 2 phạm vi → biểu đồ/
bảng hiện đúng theo từng năm; phạm vi nhóm + "Theo năm" → checkbox "So
với năm cùng kỳ" biến mất; chọn khoảng > 5 năm → báo lỗi rõ ràng; Xuất
Excel/PDF → cột đầu ghi "Năm".

## 10.65 — So sánh theo MART/MINIMART/Toàn hệ thống + so với năm cùng kỳ

**Thay đổi**: tab "🔀 So sánh" (đổi nhãn từ "🔀 So sánh siêu thị") thêm
công tắc "Phạm vi so sánh": So sánh siêu thị (như cũ) / So sánh theo
nhóm (MART/MINIMART/Toàn hệ thống — chọn riêng lẻ 1/2/3 nhóm tuỳ ý).
Thêm "So với năm cùng kỳ" (chỉ ở phạm vi nhóm, dùng chung được với cả
Theo ngày/Theo tháng). Xuất Excel/PDF + hiện số liệu trên biểu đồ áp
dụng cho cả 2 phạm vi.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-user && npm run build
```
Deploy lại `dist/`. Không có thay đổi CSDL.

**Kiểm tra**: tab "🔀 So sánh" → "So sánh theo nhóm" → tick 1/2/3 nhóm
bất kỳ → đúng số lượng đã chọn; tick "So với năm cùng kỳ" → mỗi nhóm
hiện cặp Năm nay/Cùng kỳ; Xuất Excel/PDF đúng bảng đang xem.

## 10.64 — Xuất Excel/PDF + chọn kiểu biểu đồ cho "So sánh siêu thị"

**Thay đổi**: tab "🔀 So sánh siêu thị" thêm nút "Xuất Excel"/"Xuất PDF"
(xuất đúng bảng pivot đang xem) + bộ chọn kiểu biểu đồ Đường/Cột/Tròn
(Tròn hiện tỷ trọng % tổng cộng dồn cả khoảng đã chọn, khác Đường/Cột
theo từng mốc). API mới `POST /dashboards/:dashboardId/realtime-compare/export`.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-user && npm run build
```
Deploy lại `dist/`. Không có thay đổi CSDL.

**Kiểm tra**: tab "🔀 So sánh siêu thị" → chọn vài siêu thị → đổi
Đường/Cột/Tròn → màu mỗi siêu thị giữ nguyên qua 3 kiểu; bấm "Xuất Excel"/
"Xuất PDF" → file đúng bảng số liệu đang xem.

## 10.63 — Tuỳ chọn hiện số liệu trên biểu đồ "So sánh siêu thị theo thời gian"

**Thay đổi**: checkbox "Hiện số liệu trên từng điểm biểu đồ" ở tab
"🔀 So sánh siêu thị" — mặc định TẮT, tự bật khi cần xem số cụ thể trên
từng điểm.

**Triển khai**:
```bash
git pull origin main
cd rp-user && npm run build
```
Deploy lại `dist/`. Không cần restart `rp-server`, không có thay đổi CSDL.

**Kiểm tra**: tab "🔀 So sánh siêu thị" → tick checkbox → số doanh thu
hiện ngay trên từng điểm biểu đồ; bỏ tick → ẩn đi.

## 10.62 — Dashboard "Doanh thu Realtime": nhãn siêu thị xoay dọc + "So sánh siêu thị theo thời gian"

**Thay đổi**: biểu đồ Realtime (Theo ngày/Theo tháng) nhãn siêu thị xoay
dọc, chữ nhỏ (đọc đủ tên, không bị Recharts tự bỏ bớt). Thêm tab mới
"🔀 So sánh siêu thị" — chọn nhiều siêu thị + khoảng ngày/tháng tự do →
biểu đồ đường so sánh xu hướng + bảng pivot. API mới
`POST /dashboards/:dashboardId/realtime-compare`.

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server
cd rp-user && npm run build
```
Deploy lại `dist/` như thường lệ. Không có thay đổi CSDL.

**Kiểm tra**: Dashboard → Ô "Doanh thu Realtime HCRC (Thành viên)" → 2 tab
biểu đồ phải hiện tên siêu thị xoay dọc. Tab "🔀 So sánh siêu thị" → tích
vài siêu thị → biểu đồ đường + bảng đúng số liệu, đổi đơn vị thời gian/
khoảng ngày cập nhật đúng.

## 10.61 — Sửa job đồng bộ Tồn kho Chi tiết sai KeepHistory (giữ lịch sử thay vì ghi đè)

**Thay đổi**: job "Tồn kho Chi tiết theo SKU - Live (DSMART16)" bị khai sai
`KeepHistory = 1` từ lúc tạo — đổi về `0` (ghi đè, đúng mặc định hệ
thống) + script mới `cleanupTonKhoChiTietHistory.js` dọn 1 lần phần lịch
sử cũ đã tích luỹ (5-11 triệu dòng).

**Triển khai (theo đúng thứ tự)**:
```bash
cd etl
node scripts/seedTonKhoChiTietSync.js              # đổi KeepHistory 1 -> 0
node scripts/cleanupTonKhoChiTietHistory.js         # xem trước (dry-run) — đọc kỹ số dòng sẽ xoá
node scripts/cleanupTonKhoChiTietHistory.js --confirm   # thực sự xoá lịch sử thừa
```
Không cần restart tiến trình nào, không đụng watermark/đồng bộ gia tăng.

**Kiểm tra**: báo cáo "Tồn kho" (rp-server) + API "Tồn kho toàn hệ thống"
(api-server) vẫn ra đúng số liệu hiện tại như trước khi dọn. Đếm lại số
dòng domain `tonkho_chitiet_sku` trong `dwh.ReportFacts` — phải giảm mạnh.

## 10.60 — Sửa API "Tồn kho toàn hệ thống" chậm 7-16 giây/lần, có lần timeout -> 500

**Sự cố thật**: đối tác (HCRC Workspace) gọi API tồn kho báo "Failed to
fetch" rồi HTTP 500. Soi "Lịch sử" (api-admin) xác nhận mỗi lần gọi mất
7.5-9.6 giây (vẫn 200), có lần 15.875 giây và lỗi 500 (vượt
`REQUEST_TIMEOUT_MS` 15s của `api-server/db.js`).

**Nguyên nhân**: domain `tonkho_chitiet_sku` giữ lịch sử MỖI NGÀY (5-11
triệu dòng) nhưng định nghĩa báo cáo không giới hạn `EventDate` — mỗi lần
gọi phải phân trang xuyên suốt toàn bộ lịch sử domain thay vì đúng 1
ngày gần nhất.

**Thay đổi**: `api-server/lib/reportEngine.js` (mirror
`rp-server/lib/reportEngine.js`) thêm cờ `definition.latestEventDateOnly`
— bật cho báo cáo `ton-kho`
(`api-server/scripts/seedTonKhoReport.js`). KHÔNG đổi schema CSDL, KHÔNG
ảnh hưởng báo cáo khác (mặc định tắt).

**Triển khai (theo đúng thứ tự)**:
```bash
git pull origin main
pm2 restart api-server        # đổi logic lib/reportEngine.js
cd api-server && node scripts/seedTonKhoReport.js   # đẩy cờ mới vào DefinitionJson đã lưu trong CSDL
```

**Kiểm tra**: gọi lại `GET /api/v1/reports/ton-kho/run` (hoặc "Đồng Bộ
Ngay" bên HCRC Workspace) → xem lại "Lịch sử" (api-admin) → thời gian xử
lý phải giảm mạnh (dưới 1-2 giây), không còn mã 500.

## 10.59 — Hiện sẵn URL ngay tại trang "Đối tác" (lúc gán báo cáo)

**Thay đổi**: `ConsumersPage.jsx` — modal "Báo cáo được gọi" hiện URL +
nút "Sao chép" ngay dưới mỗi báo cáo đã tick. Dùng chung
`PUBLIC_API_BASE_URL` đã khai ở bản 10.58 — không cần cấu hình thêm gì
mới nếu đã làm bản 10.58.

**Triển khai**:
```bash
git pull origin main
cd api-admin && npm run build
```
Deploy lại `dist/`. Không cần đổi gì ở `api-server`/CSDL.

**Kiểm tra**: api-admin → "Đối tác" → đúng đối tác → "Báo cáo được gọi"
→ tick 1 báo cáo bất kỳ → phải thấy URL hiện ngay bên dưới kèm nút "Sao
chép".

## 10.58 — Hiện sẵn link URL đầy đủ gửi đối tác (trang "Báo cáo"/"Cấu hình Voucher")

**Thay đổi**: `api-server` thêm biến `.env` MỚI `PUBLIC_API_BASE_URL` +
`GET /admin/me` trả thêm `publicApiBaseUrl`. `api-admin` thêm component
`CopyableText.jsx` + cột "Endpoint gọi API" (trang "Báo cáo") + nâng cấp
cột "Đường dẫn API" (trang "Cấu hình Voucher") hiện ĐẦY ĐỦ domain, có nút
"Sao chép".

**Triển khai (theo đúng thứ tự)**:
1. Thêm vào `.env` của `api-server`:
   ```
   PUBLIC_API_BASE_URL=https://<domain-thật-đối-tác-gọi-vào>
   ```
   (ĐÚNG domain đối tác đang dùng để gọi `/api/v1/*` — xem lại tài liệu
   `api-ton-kho-cho-doi-tac.md` đã gửi đối tác trước đây để lấy đúng
   domain, hoặc hỏi IT đang quản lý Nginx).
2. `pm2 restart api-server`.
3. `cd api-admin && npm run build`, deploy lại `dist/`.

**Kiểm tra**: vào api-admin → "Báo cáo" → phải thấy cột "Endpoint gọi
API" hiện link ĐẦY ĐỦ (có domain) + nút "Sao chép" cho từng báo cáo (kể
cả "Tồn kho toàn hệ thống"). Vào "Cấu hình Voucher" → cột "Đường dẫn
API" cũng phải hiện đủ domain. Nếu chưa thấy domain (chỉ thấy đường dẫn
`/api/v1/...`), kiểm tra lại bước 1 + đã restart `api-server` chưa.

## 10.57 — Giả soát responsive mobile/tablet/desktop toàn hệ thống

**Thay đổi**: `rp-user`/`etl-admin`/`api-admin` — sửa CSS `.searchable-select-panel`
(giới hạn `max-width` theo viewport, tránh tràn mép trên điện thoại hẹp)
+ bọc 4 bảng `<table>` thô còn thiếu (`table-scroll`): "CA tin cậy"
(rp-user), "Cấu hình Voucher" (api-admin), "Gán quyền" (etl-admin VÀ
api-admin). KHÔNG đổi backend.

**Triển khai**:
```bash
git pull origin main
cd rp-user && npm run build && cd ..
cd etl-admin && npm run build && cd ..
cd api-admin && npm run build
```
Deploy lại `dist/` của CẢ 3 app. Không cần đổi gì ở `rp-server`/`etl`/
`api-server`/CSDL.

**Kiểm tra**: thử mở bất kỳ bộ lọc "Siêu thị"/"Mã hàng" nào trên điện
thoại thật (hoặc DevTools responsive, bề rộng ~360-375px) → dropdown
phải nằm GỌN trong màn hình, không bị cắt mép phải. Mở "Chứng chỉ TLS"
(rp-user)/"Cấu hình Voucher" (api-admin)/"Vai trò → Gán quyền" (cả 2
app) trên mobile → bảng phải cuộn ngang được (vuốt trái/phải trong
bảng), KHÔNG kéo tràn cả trang.

## 10.56 — Đổi NỐT 2 ô chọn siêu thị còn lại sang dropdown tìm kiếm

**Thay đổi**: `rp-user` → modal "Phạm vi dữ liệu" (trang Người dùng) và
`etl-admin` → modal "Gán siêu thị" (trang Người dùng) — đổi list
checkbox phẳng sang `SearchableSelect`. `etl-admin` có thêm file MỚI
`src/components/SearchableSelect.jsx` + CSS. KHÔNG đổi backend.

**Triển khai**:
```bash
git pull origin main
cd rp-user && npm run build && cd ..
cd etl-admin && npm run build
```
Deploy lại `dist/` của CẢ 2 app. Không cần đổi gì ở `rp-server`/
`etl`/CSDL/`api-server`/`api-admin` (api-admin đã làm xong ở bản 10.55).

**Kiểm tra**:
- `rp-user` → "Phân quyền" → "Người dùng" → 1 user bất kỳ → "Phạm vi dữ
  liệu" → phải thấy dropdown gõ tìm kiếm (không còn checkbox phẳng).
- `etl-admin` → "Phân quyền" → "Người dùng" → 1 user bất kỳ → "Gán siêu
  thị" → tương tự.
- Lưu thử 1-2 lượt ở cả 2 trang, tải lại trang, mở modal lại → phải thấy
  ĐÚNG các siêu thị đã lưu lần trước (xác nhận format dữ liệu gửi/nhận
  không đổi).

## 10.55 — Đổi "Siêu thị được lấy" sang dropdown tìm kiếm + chọn nhiều

**Thay đổi**: `api-admin` — file mới `SearchableSelect.jsx` (port từ
rp-user) + CSS tương ứng, dùng cho ô chọn siêu thị ở trang "Đối tác".
KHÔNG đổi backend.

**Triển khai**:
```bash
git pull origin main
cd api-admin && npm run build
```
Deploy lại `dist/`. Không cần đổi gì ở `api-server`/CSDL/ETL.

**Kiểm tra**: api-admin → "Đối tác" → đúng đối tác → "Siêu thị được lấy"
→ phải thấy ô dropdown (không còn list checkbox phẳng), gõ lọc được,
tick nhiều được, có "Chọn tất cả"/"Bỏ chọn tất cả".

## 10.54 — Admin tự giới hạn đối tác CHỈ lấy tồn kho của 1 vài siêu thị

**Thay đổi**: bảng mới `api.ConsumerStoreAccess` + route admin
`GET/PUT /consumers/:id/store-access`, `GET /consumers/store-options`
(`api-server`) + nút "Siêu thị được lấy" (`api-admin` → "Đối tác"). Áp
dụng cho báo cáo `ton-kho` qua lọc SQL bắt buộc trước phân trang
(`lib/reportEngine.js:forcedConditions`).

**Triển khai (theo đúng thứ tự)**:
1. Chạy lại `api-db/schema.sql` trên CSDL `HCRC_API` — tạo bảng
   `api.ConsumerStoreAccess` (an toàn chạy lại nhiều lần).
2. `node scripts/seedTonKhoReport.js` (thư mục `api-server/`) — cập nhật
   định nghĩa báo cáo `ton-kho` (thêm `rawStkField`).
3. `pm2 restart api-server` — nạp route admin mới.
4. `cd api-admin && npm run build` rồi deploy `dist/` — nạp nút "Siêu thị
   được lấy".

**KHÔNG cần làm gì thêm cho đối tác hiện tại** — mặc định KHÔNG giới hạn
(rỗng = thấy toàn bộ siêu thị như trước), chỉ áp dụng khi admin chủ động
tick siêu thị cho 1 đối tác cụ thể.

**Kiểm tra**: vào api-admin → "Đối tác" → đúng đối tác → "Siêu thị được
lấy" → tick 1-2 siêu thị → Lưu → gọi `GET /api/v1/reports/ton-kho/run`
bằng key đối tác đó → `rows` CHỈ còn đúng các siêu thị đã tick (kể cả khi
tăng `page`, không sót dòng nào ngoài phạm vi ở trang sau).

## 10.53 — Mở rộng hướng dẫn triển khai gộp sang bản 10.52

**Thay đổi**: đổi tên + cập nhật nội dung file `deploy/Hướng dẫn triển
khai gộp — bản 10.46 đến 10.52.md` (trước là "... đến 10.50.md") — thêm
mục B2 RIÊNG cho bước triển khai bản 10.52 (chỉ `pm2 restart rp-server`,
không liên quan mục B1 — API Tồn kho). KHÔNG đổi code/API.

**Triển khai**: KHÔNG cần làm gì thêm trên server — `git pull` để lấy
tài liệu mới.

## 10.52 — Sửa dropdown "Siêu thị" (báo cáo doanh thu theo mã hàng) hiện "(chưa khai tên)"

**Thay đổi**: `rp-server/routes/reports.js` — thêm `.trim()` giá trị
STK_ID trước khi tra "Ánh xạ Điểm - STK_ID" ở nhánh
`translateStkViaDiemStkMapping` (chỉ 1 chỗ, không đổi gì khác).

**Triển khai**:
```bash
git pull origin main
pm2 restart rp-server   # đúng tên tiến trình thật trên server
```
Không cần đổi gì ở CSDL/ETL.

**Kiểm tra**: mở "Báo cáo doanh thu theo ngành hàng (LDTD) - theo mã
hàng" (hoặc bản HCRC) → bộ lọc "Siêu thị" → PHẢI hiện tên thật (không
còn `"(chưa khai tên)"` cho các mã đã khai tên trong "Ánh xạ Điểm -
STK_ID"). Đợi tối đa 2 giờ nếu kết quả cũ đang cache (hoặc restart
`rp-server` để xoá cache trong bộ nhớ ngay).

**CHƯA xử lý ở bản này**: báo cáo "- theo mã hàng" hiện "Không có dữ
liệu" dù chọn khoảng ngày rộng — xem VERSION.md bản 10.52, cần kiểm tra
thêm job đồng bộ `doanhthu_sku_nganhhang` trên server thật trước khi sửa
tiếp.

## 10.51 — Mở rộng hướng dẫn triển khai gộp sang bản 10.50

**Thay đổi**: đổi tên + cập nhật nội dung file `deploy/Hướng dẫn triển
khai gộp — bản 10.46 đến 10.50.md` (trước là "... đến 10.48.md") — gộp
bước triển khai `MaVach` (bản 10.50) vào đúng B1/B2/B6 đã có, không thêm
bước riêng. KHÔNG đổi code/API.

**Triển khai**: KHÔNG cần làm gì thêm trên server — `git pull` để lấy
tài liệu mới.

## 10.50 — Thêm mã vạch (maVach) vào API Tồn kho toàn hệ thống

**Thay đổi**: VIEW `vw_TonKhoChiTietTheoSKU` thêm cột `MaVach`
(`SKU_DEF.BARCODE`, đã JOIN sẵn) — ETL job + báo cáo `ton-kho` cập nhật
theo. API `GET /api/v1/reports/ton-kho/run` trả thêm trường `maVach`.

**Triển khai (theo đúng thứ tự)**:
1. Chạy lại `deploy/Thiết lập VIEW Tồn kho Chi tiết theo SKU
   (DSMART16).sql` trên `DSMART16` (AN TOÀN chạy lại nhiều lần).
2. `node etl/scripts/seedTonKhoChiTietSync.js` (thư mục `etl/`).
3. `node scripts/seedTonKhoReport.js` (thư mục `api-server/`) — BẮT BUỘC,
   nếu không `maVach` luôn trả về `null` dù VIEW đã có dữ liệu.
4. Không cần restart `api-server`/`rp-server` (không đổi code đọc dữ
   liệu, chỉ đổi định nghĩa cột đọc qua `DimensionColumnsJson`/
   `DefinitionJson`, 2 job/báo cáo tự đọc lại ở lượt chạy/gọi API kế
   tiếp).

**Kiểm tra**:
```bash
curl "http://localhost:<port>/api/v1/reports/ton-kho/run?pageSize=5" \
  -H "X-API-Key: <api key thật>"
```
Phải thấy trường `maVach` — có giá trị (mã 13 số) ở mặt hàng đã khai mã
vạch, `null` ở mặt hàng chưa khai (bình thường).

## 10.49 — Hướng dẫn triển khai gộp bản 10.46-10.48

**Thay đổi**: thêm file mới `deploy/Hướng dẫn triển khai gộp — bản 10.46
đến 10.48.md`, gộp các bước triển khai thật của 3 bản trên thành 1 lượt
làm duy nhất — KHÔNG đổi code/API.

**Triển khai**: KHÔNG cần làm gì thêm trên server ngoài những gì file
hướng dẫn gộp đó đã nêu (chính là các bước của bản 10.46).

## 10.48 — Bổ sung báo cáo "ton-kho" vào Danh mục báo cáo (thiếu sót bản 10.46)

**Thay đổi**: chỉ thêm 1 dòng vào bảng "Danh mục báo cáo" trong
`hướng_dẫn_báo_cáo.md` — KHÔNG đổi code/API.

**Triển khai**: KHÔNG cần làm gì thêm trên server — `git pull` để lấy tài
liệu mới.

## 10.47 — Chốt dùng tạm mã 10 số thay mã vạch (API Tồn kho)

**Thay đổi**: CHỈ cập nhật tài liệu `api-ton-kho-cho-doi-tac.md` (mục 4 +
mục nội bộ 9), KHÔNG đổi code/API — xác nhận dùng `maHang` (mã 10 số)
tạm thay mã vạch, không chặn triển khai chờ DBA.

**Triển khai**: KHÔNG cần làm gì thêm trên server (không có thay đổi
code/DB/cấu hình) — chỉ cần `git pull` để lấy tài liệu mới nếu muốn gửi
lại bản cập nhật cho đối tác.

## 10.46 — API "Tồn kho toàn hệ thống" cho đối tác ngoài (api-server)

**Thay đổi**: `deploy/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql`
(thêm cột), `etl/scripts/seedTonKhoChiTietSync.js`,
`api-server/lib/diemStkMapping.js` (MỚI), `api-server/.env.example`,
`api-server/routes/v1/reports.js`, `api-server/lib/reportEngine.js`,
`rp-server/lib/reportEngine.js` (mirror), `api-server/scripts/seedTonKhoReport.js`
(MỚI), `etl-db/grants.sql`. KHÔNG đổi schema CSDL nào.

**Các bước (theo đúng thứ tự)**:
1. `git pull origin main`.
2. Chạy lại VIEW "deploy/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql"
   trên `DSMART16`.
3. `node etl/scripts/seedTonKhoChiTietSync.js` (thư mục `etl/`).
4. Điền `ETL_DIEM_STK_*` trong `.env` của `api-server` (xem
   `api-server/.env.example`) — dùng CHUNG được login `etl_diem_stk_reader`
   đã tạo cho rp-server nếu cùng SQL Server instance (xem `etl-db/grants.sql`).
5. `pm2 restart` tiến trình `api-server` (BẮT BUỘC — route/reportEngine
   đổi logic).
6. `node scripts/seedTonKhoReport.js` (thư mục `api-server/`).
7. `api-admin` → "Đối tác" → gán "Báo cáo được gọi" cho đúng đối tác cần
   dùng — tick "Tồn kho toàn hệ thống".

**Kiểm tra**: `GET /api/v1/reports/ton-kho/run?pageSize=5` (kèm
`X-API-Key` đúng của đối tác) → đủ 11 cột, `tenSieuThi` hiện tên thật.

Chi tiết đầy đủ (tài liệu API gửi được cho đối tác): `api-ton-kho-cho-doi-tac.md`.

## 10.45 — Khối "thẻ tổng" (4 báo cáo Doanh thu cuối ngày) thêm Lãi gộp + tỷ lệ Lãi gộp

**Thay đổi**: `rp-server/lib/reportCellFormat.js`, `rp-server/lib/exportExcel.js`,
`rp-server/lib/exportPdf.js`, `rp-server/lib/emailBodyRenderer.js`,
`rp-server/scripts/seedLdtdHcrcReports.js`, `rp-user/src/components/ReportSummaryCards.jsx`.
KHÔNG đổi CSDL/schema.

**Các bước**:
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (bắt buộc — đổi logic tính/vẽ khối thẻ).
3. Chạy lại (thư mục `rp-server/`): `node scripts/seedLdtdHcrcReports.js`
   (cập nhật `summaryCards.keys` cho 4 báo cáo — idempotent, an toàn chạy
   lại).
4. Build lại `rp-user` (đổi file React) theo quy trình deploy frontend
   thường dùng.

**Kiểm tra**: mở 1 trong 4 báo cáo "Doanh thu cuối ngày" (web) → khối 3
thẻ phải thêm dòng "Lãi gộp: ... đ (x%)" dưới dòng "Chỉ tiêu"; xuất thử
Excel/PDF → cùng thông tin xuất hiện trong khối thẻ.

## 10.44 — PDF "Doanh thu cuối ngày" (2 báo cáo gốc) chữ nét hơn

**Thay đổi**: CHỈ `rp-server/lib/exportPdf.js` (1 điều kiện boolean). KHÔNG
đổi CSDL/schema.

**Các bước**: `git pull origin main` → `pm2 restart hcrc-rp-server`.

**Kiểm tra**: xuất PDF 2 báo cáo "Doanh thu cuối ngày" LDTD/HCRC (bản gốc,
không phải "(Thành viên)") → chữ dòng dữ liệu phải đậm/nét hơn trước (dòng
"Tổng cộng" vẫn in đậm nhất như cũ, không đổi).

## 10.43 — Chuyển 2 báo cáo "Doanh thu theo ngành hàng - theo mã hàng" sang "Báo cáo Mua hàng"

**Thay đổi**: CHỈ đổi mặc định `menuCode` trong
`rp-server/scripts/seedDoanhThuSkuNganhHangReports.js`. KHÔNG đổi CSDL/
schema/dữ liệu/VIEW/job đồng bộ.

**Các bước**: `git pull origin main` → chạy lại (thư mục `rp-server/`):
`node scripts/seedDoanhThuSkuNganhHangReports.js` (không cần tham số).

**Kiểm tra**: 2 báo cáo chuyển từ "Báo cáo kinh doanh" sang "Báo cáo Mua
hàng".

## 10.42 — Hiện rõ lỗi timeout/mất kết nối đọc Ánh xạ Điểm - STK_ID lên trang Log

**Thay đổi**: CHỈ `rp-server/lib/diemStkMapping.js` (thêm `logWarn()` ghi
vào `app.SystemLog`). KHÔNG đổi CSDL/schema, KHÔNG sửa được nguyên nhân
gốc (CSDL nguồn chậm gây timeout) — chỉ làm lỗi HIỆN RA trên trang Log.

**Các bước**: `git pull origin main` → `pm2 restart hcrc-rp-server`.

**Nên làm thêm NGAY (không cần code, sửa `.env` + restart)**: nếu "Hệ
thống → Log" đang có nhiều dòng `Timeout: ... 30000ms`, tăng
`DWH_REQUEST_TIMEOUT_MS=90000` và `ETL_DIEM_STK_REQUEST_TIMEOUT_MS=90000`
trong `.env` của `rp-server` → `pm2 restart hcrc-rp-server` — giảm khả
năng truy vấn chậm bị huỷ giữa chừng, dù KHÔNG tự làm truy vấn nhanh hơn.

**Kiểm tra**: vào lại "Hệ thống → Log" → lọc "Lỗi"/"Cảnh báo" → nếu dropdown
Siêu thị/Chi nhánh vẫn hiện "(chưa khai tên)" hàng loạt, giờ PHẢI thấy
dòng mới nhắc `[diemStkMapping]` ghi rõ lỗi SQL thật — gửi đúng dòng đó
để chẩn đoán bước tiếp theo.

## 10.41 — 2 báo cáo MỚI "Doanh thu theo ngành hàng - theo mã hàng" (HCRC/LDTD)

**Thay đổi**: domain MỚI `doanhthu_sku_nganhhang` (job đồng bộ
`etl/scripts/seedDoanhThuSkuNganhHangSync.js`, VIEW nguồn
`V_HCRC_DOANHTHU_SKU_NGANHHANG` đã tạo sẵn ở bản 10.40) + 2 báo cáo mới
(`rp-server/scripts/seedDoanhThuSkuNganhHangReports.js`) — KHÔNG đụng
VIEW/domain/báo cáo "Doanh thu theo ngành hàng" hiện có.

**Các bước**:
1. `git pull origin main`.
2. Nếu CHƯA chạy SQL "Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng
   (DSMART16 trung tâm).sql" (bản 10.40) — DBA chạy trước trên `DSMART16`.
3. `node etl/scripts/seedDoanhThuSkuNganhHangSync.js` (thư mục `etl/`) —
   tạo job đồng bộ (scheduler tự nạp trong ≤60 giây, không cần restart).
4. Chờ job chạy ít nhất 1 lượt (etl-admin → Đồng bộ).
5. `node rp-server/scripts/seedDoanhThuSkuNganhHangReports.js` (thư mục
   `rp-server/`, mặc định tạo ở menu "Báo cáo kinh doanh") — tạo 2 báo
   cáo.
6. Gán quyền xem 2 báo cáo mới (Hệ thống → Phân quyền).

**Kiểm tra**: "Báo cáo kinh doanh" → 2 báo cáo mới xuất hiện → bộ lọc "Mã
hàng" dán được danh sách nhiều mã → số liệu Doanh thu/Lãi gộp khớp báo
cáo gốc khi cộng lại đúng ngành hàng/siêu thị/ngày. Chi tiết:
`bc-doanh-thu-sku-nganhhang.md`.

## 10.40 — Chống cache "đóng băng" nhầm kết quả rỗng (dropdown Siêu thị/Chi nhánh) tới 2 giờ

**Thay đổi**: CHỈ `rp-server/routes/reports.js` (hàm
`cacheFilterOptionsUnlessSuspicious()` mới). KHÔNG đổi CSDL/schema.

**Các bước**: `git pull origin main` → khởi động lại `rp-server` (BẮT
BUỘC — vừa xoá cache sai đang "đóng băng" hiện có, vừa áp dụng code mới).

**Kiểm tra**: mở lại dropdown "Chi nhánh"/"Siêu thị" ở báo cáo vừa gặp
lỗi (vd "Báo cáo nhập hàng theo ngành hàng") → PHẢI hiện tên thật, không
còn `"(chưa khai tên)"` cho toàn bộ danh sách.

## 10.39 — Bộ lọc "Chi nhánh" ở "Báo cáo nhập hàng theo ngành hàng" hiện tên thật

**Thay đổi**: `rp-server/routes/reports.js` (nhánh mới
`translateStkViaDiemStkMapping`), `rp-server/scripts/seedNganhHangReports.js`
(bật cờ cho filter "Chi nhánh"). KHÔNG đổi CSDL/schema.

**Các bước**: `git pull origin main` → khởi động lại `rp-server` → chạy
lại `node scripts/seedNganhHangReports.js` (thư mục `rp-server/`).

**Kiểm tra**: mở "Báo cáo nhập hàng theo ngành hàng" → bộ lọc "Chi nhánh"
→ hiện tên siêu thị thật thay vì số trần.

## 10.38 — Tự động quét lại ~40 ngày cho mọi job "Lịch sử (DSMART16_EOM)"

**Thay đổi**: `etl/scripts/seedLdtdHcrcSync.js`, `etl/scripts/seedNganhHangSync.js`,
`etl/scripts/seedDonDatHangHistorySync.js`, `etl/scripts/seedThanhVienHistorySync.js`
— đặt `RescanLookbackDays=40` cho 6 job "... - Lịch sử (DSMART16_EOM)".
KHÔNG đổi CSDL/schema (cột `RescanLookbackDays` đã có từ bản 10.33).

**Các bước**: `git pull origin main` → chạy 4 script trên (thư mục `etl/`,
idempotent, an toàn chạy lại nhiều lần) → KHÔNG cần restart `etl`/`rp-server`
riêng cho bản này (scheduler tự nạp lại cấu hình job trong tối đa 60 giây
sau khi script chạy xong).

**Kiểm tra**: "Đồng bộ" (etl-admin) → 6 job "... - Lịch sử (DSMART16_EOM)"
→ cột "Quét lại (ngày)" hiện `40`.

## 10.37 — "Tên hàng"/bộ lọc "Mã hàng" hiện tên thật thay vì mã trần

**Thay đổi**: CHỈ 2 file VIEW SQL (chạy tay trên DSMART16, KHÔNG phải
code deploy) — `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh
(DSMART16 trung tâm).sql` và `deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử
(DSMART16_EOM).sql`. KHÔNG đổi code `rp-server`/`rp-user`.

**Các bước**:
1. Chạy lại `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh
   (DSMART16 trung tâm).sql` trên DSMART16.
2. Chạy lại `deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql`
   trên DSMART16_EOM.
3. Chạy `node scripts/resyncDonDatHangWatermark.js --confirm` (thư mục
   `etl/`) để backfill "Tên hàng" cho dữ liệu LỊCH SỬ đã đồng bộ trước đó
   (sửa VIEW không tự cập nhật dữ liệu cũ đã nằm trong `dwh.ReportFacts`).

Không cần restart `rp-server`/build lại frontend nào.

**Kiểm tra**: mở 1 trong 6 báo cáo Mua hàng có cột "Tên hàng" → cột này
PHẢI hiện tên thật; bộ lọc "Mã hàng" PHẢI hiện tên kèm mã trong dropdown.

## 10.36 — Dropdown "Siêu thị" hiện rõ "(chưa khai tên)" thay vì mã trần

**Thay đổi**: `rp-server/routes/reports.js`, `rp-server/lib/purchaseOrderRunner.js`,
`rp-server/routes/stockAlertThresholdsUpload.js`, `rp-server/routes/users.js`
— đổi fallback tên siêu thị thiếu. KHÔNG đổi CSDL/schema.

**Các bước**: `git pull origin main` → khởi động lại `rp-server` (pm2
restart). KHÔNG cần build lại frontend nào, KHÔNG cần động tới `etl`/`api-server`.

**Việc làm thêm (không phải bước deploy, là việc admin)**: mở "Ánh xạ
Điểm - STK_ID" (etl-admin), bổ sung cột "Tên siêu thị" cho các dòng đang
hiện `"<mã> (chưa khai tên)"` ở báo cáo.

**Kiểm tra**: mở bộ lọc "Siêu thị" ở báo cáo nhóm Mua hàng — dòng thiếu
tên PHẢI hiện `"<mã> (chưa khai tên)"`, không còn mã trần.

## 10.35 — Dán danh sách để tự chọn + sửa bộ lọc tải chậm

**Thay đổi**: `rp-user/src/components/SearchableSelect.jsx` (dùng CHUNG
cho MỌI bộ lọc nhiều lựa chọn toàn hệ thống), `rp-user/src/styles.css`,
`rp-server/routes/reports.js` (TTL cache bộ lọc động 10 phút → 2 giờ).
KHÔNG đổi CSDL/schema.

**Các bước**: `git pull origin main` → khởi động lại `rp-server` (áp dụng
TTL mới) → build lại `rp-user` (hoặc build chung cả 3 app, tính năng dán
danh sách dùng được ở cả `etl-admin`/`api-admin` vì cùng component dùng
chung), deploy.

Xem file hướng dẫn gộp đầy đủ (gộp cả 10.33/10.34/10.35 theo yêu cầu
người dùng): `deploy/Hướng dẫn triển khai gộp — bản 10.33 đến 10.35.md`.

**Kiểm tra**: mở 1 bộ lọc nhiều lựa chọn bất kỳ (vd "Mã hàng") → dán 1
danh sách mã (nhiều dòng/phẩy) vào ô tìm kiếm → tự động tick đúng mã khớp
+ hiện dòng thông báo số mã khớp/không khớp. Mở lại bộ lọc đã tải 1 lần
trong vòng 2 giờ → ra ngay, không phải đợi.

## 10.34 — Rút chu kỳ đồng bộ gốc xuống 2 phút — lệch Lãi gộp NGAY TRONG NGÀY

**Thay đổi**: CHỈ `etl/scripts/seedLdtdHcrcSync.js` (cronExpression của
job "Doanh thu chi nhánh - Live" đổi từ 15 phút xuống 2 phút). KHÔNG đổi
CSDL/schema, KHÔNG đổi `etl-admin`/code chạy job.

**Các bước**: `git pull origin main` → khởi động lại `etl` (pm2 restart)
→ chạy lại `node scripts/seedLdtdHcrcSync.js` (thư mục `etl/`, idempotent)
để áp dụng lịch chạy mới cho job này.

**⚠️ Theo dõi sau deploy**: job này đọc CSDL TRUNG TÂM (phục vụ tất cả
siêu thị) — tần suất tăng gấp 7.5 lần, CHƯA đo tải thật. Theo dõi log
lỗi/hiệu năng vài ngày đầu; nếu CSDL trung tâm bị chậm/nghẽn, hạ lại lịch
chạy qua giao diện "Đồng bộ" (etl-admin) ngay, không cần sửa code.

**Kiểm tra**: "Đồng bộ" → job "Doanh thu chi nhánh - Live (DSMART16)" cột
"Lịch chạy" hiện `*/2 * * * *`. Theo dõi báo cáo cuối ngày vài hôm tới —
Lãi gộp gốc/Thành viên lúc xuất báo cáo (không chỉ hôm sau) phải khớp
nhau sát hơn hẳn so với trước.

## 10.33 — SURPLUS/Lãi gộp vẫn đổi sau khi ngày đóng — job quét lại thêm 7 ngày

**Thay đổi**: `etl-db/schema.sql` (cột mới `etl.SyncJobs.RescanLookbackDays`),
`etl/lib/tableSyncEngine.js` (dùng cột mới khi dựng câu quét),
`etl/routes/admin/syncJobs.js` + `etl-admin/src/pages/SyncJobsPage.jsx`
(form Tạo/Sửa job có thêm field), `etl/scripts/seedLdtdHcrcSync.js` +
`etl/scripts/seedThanhVienLiveSync.js` (đặt `RescanLookbackDays=7` cho
job "Doanh thu" Live/Thành viên).

**Các bước (THEO ĐÚNG THỨ TỰ)**:
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` trên CSDL ETL admin (thêm cột mới, an
   toàn chạy lại nhiều lần — script có `IF COL_LENGTH(...) IS NULL`).
3. Khởi động lại `etl` (pm2 restart) — áp dụng logic quét lại N ngày mới
   (mặc định N=0 cho MỌI job hiện có — KHÔNG đổi hành vi cho tới bước 5).
4. Build lại `etl-admin`, deploy — hiện field "Quét lại thêm (số ngày gần
   nhất)" ở form Tạo job VÀ modal Sửa job.
5. Chạy `node scripts/seedLdtdHcrcSync.js` (đặt N=7 cho job "Doanh thu
   chi nhánh - Live") VÀ `node scripts/seedThanhVienLiveSync.js` (đặt N=7
   cho cả 35 job "Doanh thu (TV) - <siêu thị>") trong thư mục `etl/` —
   CẢ 2 SCRIPT ĐỀU IDEMPOTENT, an toàn chạy lại.

**⚠️ Khuyến nghị triển khai THÍ ĐIỂM trước bước 5 cho Thành viên**: job
Thành viên chạy mỗi 1-2 phút — quét thêm 7 ngày/lượt có thể tăng tải CSDL
local từng siêu thị. Có thể sửa tay `seedThanhVienLiveSync.js` để test
trên 1-2 siêu thị trước (hoặc chạy xong rồi hạ `RescanLookbackDays` qua
giao diện "Đồng bộ" cho các siêu thị còn lại nếu thấy tải nặng, không cần
sửa code/deploy lại — field này điều chỉnh được trực tiếp trên UI).

**Kiểm tra**: "Đồng bộ" (etl-admin) → cột "Quét lại (ngày)" của job "Doanh
thu chi nhánh - Live" và các job "Doanh thu (TV) - ..." hiện đúng `7`.
Theo dõi vài ngày, so lại Lãi gộp 2 báo cáo LDTD gốc/Thành viên cùng 1
ngày — mức lệch phải giảm dần qua các lần quét lại.

## 10.32 — Đồng bộ thêm Email từ HCRC Workspace

**Thay đổi**: CHỈ `rp-server/lib/hcrcWorkspaceClient.js` +
`rp-server/routes/users.js` (route `POST /sync`). KHÔNG đổi CSDL/schema
(cột `app.Users.Email` đã có sẵn từ trước).

**Các bước**: `git pull origin main` → khởi động lại `rp-server` (pm2
restart) → KHÔNG cần build lại `rp-user`/chạy lại script seed.

**Kiểm tra**: Hệ thống → Phân quyền → bấm "Đồng bộ tài khoản" — tài khoản
nào HCRC Workspace có khai email phải tự điền đúng vào cột Email (không
cần admin sửa tay); tài khoản admin đã tự nhập Email tay từ trước, nếu
API không trả về email cho đúng người đó ở lần đồng bộ này thì Email vẫn
GIỮ NGUYÊN, không bị xoá về rỗng.

## 10.31 — Chọn "Người nhận" email qua dropdown; thêm bộ lọc "Mã hàng" cho 6 báo cáo mua hàng

**Thay đổi**: `rp-server/routes/reportEmailSchedules.js` (route mới
`GET /recipients-catalog`), `rp-user/src/modules/system/email-schedules/
EmailSchedulesPage.jsx` (UI ô "Người nhận"), `rp-server/scripts/
seedPurchaseOrderReports.js` (thêm `MA_HANG_FILTER` vào 6 báo cáo). KHÔNG
đổi CSDL/schema, KHÔNG đổi ETL.

**Các bước**:
1. `git pull origin main`.
2. Khởi động lại `rp-server` (pm2 restart) — áp dụng route
   `recipients-catalog` mới.
3. Build lại `rp-user` (`npm run build`), deploy như thường — áp dụng UI
   "Người nhận" mới.
4. Chạy `node scripts/seedPurchaseOrderReports.js` (thư mục `rp-server/`)
   trên server — đẩy bộ lọc "Mã hàng" mới vào `DefinitionJson` của 6 báo
   cáo mua hàng ĐÃ CÓ SẴN trong `app.ReportCatalog` (script idempotent,
   an toàn chạy lại nhiều lần, khớp theo `ReportId` để UPDATE).

**Kiểm tra**:
- Trang "Lịch gửi email báo cáo" > "Tạo lịch" — ô "Người nhận" hiện dropdown
  tìm kiếm + chọn nhiều (danh sách lấy từ Người dùng hệ thống có khai
  Email), cộng 1 ô "Email khác" riêng cho địa chỉ ngoài hệ thống. Mở 1
  lịch ĐÃ TẠO TỪ TRƯỚC (bản cũ) để Sửa — người nhận cũ phải tự hiện đúng
  lại vào 2 ô (ai khớp tài khoản hệ thống vào ô chọn, còn lại vào ô "Email
  khác"), không mất dữ liệu.
- Vào 1 trong 6 báo cáo "Mua hàng" (Đơn đặt hàng/Đơn nhập hàng/Giá trị đặt
  hàng theo đơn/Giá trị nhập hàng theo đơn/So sánh đặt-nhận/So sánh giá
  trị đặt-nhập theo NCC) — thấy thêm bộ lọc "Mã hàng" (cạnh "Ngành hàng"),
  chọn 1 mã hàng ra đúng số liệu chỉ của mã đó.

## 10.30 — Khối 3 thẻ tổng doanh thu trong email khớp độ rộng bảng chi tiết

**Thay đổi**: CHỈ `rp-server/lib/emailBodyRenderer.js` — KHÔNG đổi PDF/
Excel (đã đúng từ trước, đã kiểm tra lại).

**Các bước**: `git pull origin main` → khởi động lại `rp-server` (pm2
restart) → KHÔNG cần build lại `rp-user`/chạy lại script seed.

**Kiểm tra**: mở báo cáo "Doanh thu cuối ngày" (bất kỳ 1 trong 4 báo cáo
LDTD/HCRC) gửi qua email (hoặc bấm "Gửi thử" nếu có) — khối 3 thẻ tổng
doanh thu ở đầu email PHẢI có độ rộng khớp sát với bảng chi tiết bên
dưới (2 đầu trái/phải thẳng hàng), không còn nhìn hẹp/lệch hẳn như trước.

## 10.29 — Bảng "Top 5 chi nhánh" ở Dashboard khít màn hình điện thoại

**Thay đổi**: CHỈ `rp-user/src/styles.css` (CSS thuần).

**Các bước**: `git pull origin main` → build lại `rp-user` → deploy như
thường. KHÔNG cần đổi backend/CSDL, KHÔNG cần build lại `etl-admin`/
`api-admin`.

**Kiểm tra** (điện thoại thật hoặc DevTools ≤460px): mở Dashboard, xem
tile "Top 5 chi nhánh" (hoặc tile dạng bảng khác) — bảng PHẢI hiện đủ
tất cả cột ngay trong 1 màn hình, không cần cuộn ngang, chữ nhỏ hơn
trước nhưng vẫn đọc được rõ, không còn chữ/số nào bị cắt mất 1 phần.

## 10.28 — Rà soát toàn diện mobile — sửa thêm 2 lỗi tràn ngang thật (rp-user)

**Thay đổi**: CHỈ `rp-user/src/styles.css` (CSS thuần — 2 class
`.export-actions`/`.dashboard-metric-tabs`).

**Các bước**: `git pull origin main` → build lại `rp-user` → deploy như
thường. KHÔNG cần đổi backend/CSDL, KHÔNG cần build lại `etl-admin`/
`api-admin` (2 class này chỉ có ở `rp-user`).

**Kiểm tra** (trên điện thoại thật hoặc DevTools ≤390px):
- Trang "Báo cáo" → tab "Báo cáo tự do" → nút "Chạy"/"Lưu báo cáo của
  tôi"/"📋 Xem bảng chi tiết" PHẢI thấy đủ cả 3 nút (xuống hàng nếu
  không đủ chỗ 1 hàng), không còn nút nào bị cắt mất.
- Trang "Dashboard" → 4 nút chuyển chế độ xem ("Xếp theo Doanh thu"/
  "Xếp theo Giao dịch"/"Biểu đồ doanh thu"/"Biểu đồ giao dịch") PHẢI
  thấy đủ cả 4 nút.
- Trang đăng nhập (captcha) — ĐÃ KIỂM TRA, không cần sửa, không bị ảnh
  hưởng gì (xác nhận không phải lỗi thật).

## 10.27 — Dòng tab trên điện thoại xếp lưới 2 cột gọn 1 màn hình (theo yêu cầu người dùng, sửa tiếp bản 10.26)

**Thay đổi**: `rp-user/src/styles.css`, `etl-admin/src/styles.css`,
`api-admin/src/styles.css` (CSS thuần).

**Các bước**: `git pull origin main` → build lại CẢ 3 giao diện → deploy
như thường. KHÔNG cần đổi backend/CSDL.

**Kiểm tra**: mở trang có nhiều tab (vd "Báo cáo" ở rp-user) trên điện
thoại thật (hoặc DevTools → chế độ mobile, bề ngang ≤ 460px) — các tab
PHẢI xếp gọn thành lưới 2 cột (vd 4 tab = 2 hàng × 2 cột) vừa đúng 1 màn
hình, không cần kéo/cuộn ngang, tab đang chọn có nền tô đậm dễ nhận biết.
Màn hình rộng hơn (máy tính bảng/desktop) vẫn giữ dạng 1 hàng ngang như
cũ.

## 10.26 — SỬA LỖI THẬT: dòng tab tràn rộng hơn màn hình điện thoại, không trượt ngang được

**Thay đổi**: `rp-user/src/styles.css`, `etl-admin/src/styles.css`,
`api-admin/src/styles.css` (CSS thuần — thêm cuộn ngang cho `.tabs`).

**Các bước**:

1. `git pull origin main`.
2. Build lại CẢ 3 giao diện (`npm run build` ở `rp-user`/`etl-admin`/
   `api-admin`) rồi deploy như thường.
3. KHÔNG cần đổi gì ở backend/CSDL.

**Kiểm tra**: mở bất kỳ trang có nhiều tab (vd "Báo cáo" ở rp-user) trên
điện thoại (hoặc DevTools → chế độ mobile, thu nhỏ bề ngang trình duyệt)
— nếu dòng tab rộng hơn màn hình, PHẢI vuốt/cuộn ngang được để xem hết
các tab, không còn bị cắt mất tab nào.

## 10.25 — SỬA NGAY bản 10.24: cột "SL đặt"/"Đơn giá" ra 0 (ORD_QTY/PRICE không dùng được)

**Thay đổi**: CHỈ 2 file VIEW SQL (giống bản 10.24) — KHÔNG đổi code JS.

**Các bước (ĐÚNG THỨ TỰ)**:

1. DBA chạy lại NGUYÊN VĂN file `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập
   hàng-So sánh (DSMART16 trung tâm).sql` trên CSDL `DSMART16`.
2. DBA chạy lại NGUYÊN VĂN file `deploy/Thiết lập VIEW Đơn đặt hàng Lịch
   sử (DSMART16_EOM).sql` trên CSDL `DSMART16_EOM`.
3. `git pull origin main`.
4. **BẮT BUỘC** — dữ liệu 130/330 đã đồng bộ ở bản 10.24 có SL đặt/đơn giá
   SAI (toàn 0), cần quét lại để SỬA ĐÈ (không phải thêm mới — idempotent,
   an toàn chạy lại):
   ```bash
   cd etl
   node scripts/resyncDonDatHangWatermark.js --confirm
   ```
5. Vào etl-admin → "Đồng bộ" → "Chạy thử" lại 2 job domain `don_dat_hang`.
   Job "Lịch sử" có thể mất vài giờ — theo dõi qua etl-admin → Log.
6. KHÔNG cần restart `rp-server`/build lại `rp-user`.

**Kiểm tra**:
- Mở báo cáo "Đơn đặt hàng" — cột "SL đặt" và "Đơn giá" PHẢI có số > 0
  (khớp với "Thành tiền" đã có từ trước, SL × Đơn giá ≈ Thành tiền).
- Báo cáo "Đơn nhập hàng" (133/333) — không bị ảnh hưởng, giữ nguyên.

## 10.24 — SỬA LỖI THẬT: báo cáo "Đơn đặt hàng" luôn trống (nguồn STRANS không có 130/330)

**Thay đổi**: CHỈ 2 file VIEW SQL — KHÔNG đổi code JS, KHÔNG đổi
`app.ReportCatalog`/`DefinitionJson` của 6 báo cáo mua hàng.

**Các bước (ĐÚNG THỨ TỰ — bản này THAY ĐỔI NGUỒN DỮ LIỆU CSDL, cần DBA)**:

1. DBA chạy lại NGUYÊN VĂN file `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập
   hàng-So sánh (DSMART16 trung tâm).sql` trên CSDL `DSMART16` (an toàn,
   `CREATE OR ALTER VIEW`).
2. DBA chạy lại NGUYÊN VĂN file `deploy/Thiết lập VIEW Đơn đặt hàng Lịch
   sử (DSMART16_EOM).sql` trên CSDL `DSMART16_EOM` (an toàn, tạo lại VIEW
   + stored procedure).
3. `git pull origin main` (cập nhật repo — chủ yếu để có sẵn script
   `resyncDonDatHangWatermark.js` nếu chưa có, KHÔNG có code backend nào
   đổi).
4. **BẮT BUỘC** — reset watermark để job quét lại TOÀN BỘ nguồn (dữ liệu
   130/330 hoàn toàn MỚI, job chạy watermark bình thường sẽ KHÔNG tự bù
   lại quá khứ):
   ```bash
   cd etl
   node scripts/resyncDonDatHangWatermark.js            # xem trước, CHƯA đổi gì
   node scripts/resyncDonDatHangWatermark.js --confirm   # thực sự reset
   ```
5. Vào etl-admin → "Đồng bộ" → tìm 2 job domain `don_dat_hang` ("Đơn đặt
   hàng - nhập hàng (DSMART16)" và "...Lịch sử (DSMART16_EOM)") → bấm
   "Chạy thử" từng job. Job "Lịch sử" quét lại TOÀN BỘ `FN_ORDER_ARC` +
   ~93 bảng `STRANS_YYYYMM` có thể mất VÀI GIỜ tuỳ khối lượng dữ liệu —
   theo dõi tiến độ qua etl-admin → Log, không cần ngồi chờ.
6. KHÔNG cần restart `rp-server`/build lại `rp-user` (không đổi code,
   chỉ đổi VIEW CSDL + dữ liệu đã đồng bộ).

**Kiểm tra**:
- Mở báo cáo "Đơn đặt hàng" (rp-user) — chọn khoảng ngày tháng 10/2026 —
  PHẢI có số liệu ở CẢ 2 kênh "Mua riêng" và "Mua chung" (trước đây trống
  hoàn toàn).
- Mở báo cáo "So sánh đặt–nhận" — các đơn có đủ cặp đặt/nhận PHẢI hiện
  đúng "Tỷ lệ hoàn thành (%)" thay vì 0%/trống như trước.
- Báo cáo "Đơn nhập hàng" (133/333, nguồn STRANS không đổi) — số liệu
  PHẢI giữ NGUYÊN như trước, không bị ảnh hưởng.
- Nếu vẫn thấy thiếu dữ liệu 1 khoảng ngày cụ thể, kiểm tra etl-admin →
  Log xem job "Lịch sử" đã quét xong tới tháng đó chưa (job chạy 1
  lần/ngày, có thể cần vài lượt chạy mới quét hết toàn bộ lịch sử).

## 10.23 — PDF 2 báo cáo "(Thành viên)" (HCRC/LDTD) chuyển hẳn sang mẫu mới

**Thay đổi**: CHỈ `rp-server/scripts/seedLdtdHcrcReports.js` (đổi
`pdfSummaryCards` từ `false` sang `true` cho `bc-doanh-thu-hcrc-thanh-vien`
và `bc-doanh-thu-ldtd-thanh-vien`) — KHÔNG đổi `lib/exportPdf.js`/
`lib/reportCellFormat.js` (code dùng chung đã đúng từ bản 10.22).

**Các bước (ĐÚNG THỨ TỰ)**:

1. `git pull origin main`.
2. **BẮT BUỘC** chạy lại `node rp-server/scripts/seedLdtdHcrcReports.js`
   — chỉ sửa tham số trong script, KHÔNG tự áp dụng nếu không seed lại.
3. KHÔNG cần khởi động lại `rp-server`/build lại `rp-user` (bản này chỉ
   đổi dữ liệu `DefinitionJson` lưu trong CSDL, không đổi code chạy).

**Kiểm tra**:
- Xuất PDF báo cáo "Doanh thu cuối ngày HCRC (Thành viên)" và "LDTD
  (Thành viên)" → cả 2 PHẢI đổi sang bảng màu navy/vàng đồng (giống hệt
  2 báo cáo gốc/web/Excel), có thêm khối 3 thẻ tổng doanh thu phía trên
  bảng, vẫn đúng 1 trang A4.
- Xuất PDF 2 báo cáo "Doanh thu cuối ngày HCRC"/"LDTD" (bản GỐC) và
  Excel/web/email cả 4 báo cáo → KHÔNG đổi gì (đã đúng từ các bản trước).

## 10.22 — SỬA bản 10.21: PDF 2 báo cáo gốc đổi hẳn màu CORPORATE + chữ nét hơn cho 2 báo cáo Thành viên

**Thay đổi**: `rp-server/lib/exportPdf.js` (nhúng thêm font Inter 500),
`rp-server/scripts/seedLdtdHcrcReports.js` (sửa logic `legacyPdfColors`)
— KHÔNG đổi CSDL/ETL/Excel/web/email (đã đúng từ bản 10.21).

**Các bước (ĐÚNG THỨ TỰ)**:

1. `git pull origin main`.
2. Khởi động lại `rp-server` (pm2 restart).
3. **BẮT BUỘC** chạy lại `node rp-server/scripts/seedLdtdHcrcReports.js`
   — như bản 10.21, code mới không tự áp dụng nếu không seed lại.
4. KHÔNG cần build lại `rp-user` (bản này chỉ đổi PDF, không đổi web).

**Kiểm tra**:
- Xuất PDF báo cáo "Doanh thu cuối ngày HCRC" hoặc "LDTD" (2 báo cáo GỐC)
  → bảng chi tiết PHẢI đổi sang màu navy/vàng đồng (giống hệt web/Excel),
  khối thẻ tổng doanh thu vẫn còn, vẫn đúng 1 trang A4.
- Xuất PDF báo cáo "HCRC (Thành viên)"/"LDTD (Thành viên)" → PHẢI giữ
  NGUYÊN bảng màu cũ (xanh lá/cam/vàng/tím), KHÔNG có khối thẻ — chỉ chữ
  dữ liệu rõ/đậm nhẹ hơn trước một chút.

## 10.21 — Thêm khối "thẻ tổng doanh thu" cho 4 báo cáo Doanh thu cuối ngày

**Thay đổi**: `rp-server/lib/reportCellFormat.js` (hàm dùng chung
`computeSummaryCards`), `rp-server/lib/exportExcel.js`/`exportPdf.js`/
`emailBodyRenderer.js` (vẽ khối thẻ), `rp-server/routes/reports.js` (trả
`summaryCards` qua API), `rp-server/scripts/seedLdtdHcrcReports.js` (khai
cấu hình `summaryCards` trong `DefinitionJson` 4 báo cáo), `rp-user`
(component mới `ReportSummaryCards.jsx` + CSS) — KHÔNG đổi CSDL/ETL.

**Các bước (ĐÚNG THỨ TỰ)**:

1. `git pull origin main`.
2. Khởi động lại `rp-server` (pm2 restart đúng tiến trình) — áp dụng code
   mới cho web/Excel/PDF/email.
3. **BẮT BUỘC** chạy lại `node rp-server/scripts/seedLdtdHcrcReports.js`
   — code mới KHÔNG tự áp dụng vào 4 báo cáo đang chạy nếu không seed lại
   (`DefinitionJson` lưu sẵn trong CSDL chưa có khối `summaryCards`).
4. Build lại và deploy `rp-user` (`npm run build` rồi copy `dist/` lên
   đúng nơi phục vụ tĩnh, hoặc đúng quy trình CI/CD hiện có).

**Kiểm tra**:
- Mở rp-user, chạy báo cáo "Doanh thu cuối ngày HCRC" (hoặc LDTD/2 bản
  "(Thành viên)") → PHẢI thấy 3 thẻ "Tổng doanh thu toàn hệ thống"/"Doanh
  thu khối MART"/"Doanh thu khối MINIMART" (nền navy/vàng đồng) ngay phía
  trên bảng chi tiết, số liệu khớp đúng dòng "Tổng cộng"/"Tổng cộng MART"/
  "Tổng cộng MINIMART" trong bảng bên dưới.
- Xuất Excel/PDF/gửi thử email báo cáo đó — CẢ 3 đều PHẢI có khối thẻ
  tương tự (Excel: ô merge đầu sheet; PDF: 3 khối màu đầu trang; email:
  bảng HTML đầu nội dung).
- Xuất PDF báo cáo "Doanh thu cuối ngày HCRC (Thành viên)" hoặc "LDTD
  (Thành viên)" → PHẢI **KHÔNG** có khối thẻ (giữ nguyên PDF như trước
  bản này) — chỉ 2 báo cáo GỐC (HCRC/LDTD, không "(Thành viên)") có khối
  thẻ trên PDF.
- PDF 2 báo cáo gốc vẫn PHẢI đúng 1 trang A4 như trước (không tràn sang
  trang 2) dù đã thêm khối thẻ.

---

## 10.20 — Nâng cấp UI/UX chuyên nghiệp hơn + rà soát responsive mobile 5.0"-6.8"

**Thay đổi**: CSS 3 file (`etl-admin/src/styles.css`,
`api-admin/src/styles.css`, `rp-user/src/styles.css`) — thuần CSS, KHÔNG
đổi CSDL/ETL/backend nào.

**Các bước**:

1. `git pull origin main`.
2. Build lại và deploy 3 frontend như bình thường (`npm run build` ở từng
   app rồi copy `dist/` lên đúng nơi phục vụ tĩnh, hoặc đúng quy trình
   CI/CD hiện có) — không cần restart backend.

**Kiểm tra**: mở lại 1 trang quen thuộc mỗi app (vd "Nguồn dữ liệu" ở
etl-admin/api-admin, "Hướng dẫn" ở rp-user) trên điện thoại hoặc trình
duyệt thu hẹp bề rộng ~360-430px — form/bảng PHẢI hiện trong khung thẻ bo
tròn rõ ràng (không còn nổi trần trên nền xám), nút bấm không còn bị ngắt
chữ giữa dòng hay tràn ra mép màn hình.

---

## 10.19 — SỬA LỖI THẬT: modal (vd "Gán quyền") bị bảng dữ liệu phía sau xuyên thủng lên trên, trên mobile

**Thay đổi**: CSS 3 file (`etl-admin/src/styles.css`,
`api-admin/src/styles.css`, `rp-user/src/styles.css`) — thuần CSS,
KHÔNG đổi CSDL/ETL/backend nào.

**Các bước**:

1. `git pull origin main`.
2. Build lại và deploy 3 frontend như bình thường (vd `npm run build` ở
   từng app rồi copy `dist/` lên đúng nơi phục vụ tĩnh, hoặc đúng quy
   trình CI/CD hiện có của server).

**Kiểm tra**: mở etl-admin trên ĐIỆN THOẠI (hoặc trình duyệt thu nhỏ bề
rộng ~390px) → trang "Vai trò" → bấm "Gán quyền" ở 1 vai trò bất kỳ (ưu
tiên vai trò có TÊN DÀI, nằm GẦN CUỐI danh sách — dễ tái hiện lỗi nhất) →
PHẢI thấy bảng "Trang/Xem/Sửa-Xoá" hiện SẠCH, không còn chữ/nút của bảng
"Vai trò" phía sau xuyên qua. Kiểm tra tương tự ở BẤT KỲ modal nào khác
mở trên trang có bảng dữ liệu cuộn ngang phía sau (api-admin/rp-user
cũng có cùng quy ước CSS, nên cũng cần kiểm tra nhanh 1-2 modal mỗi app).

---

## 10.18 — SỬA bản 10.17: báo cáo HCRC/LDTD phải lấy đúng Chỉ tiêu hàng ngày theo TỪNG nguồn riêng

**Thay đổi**: 1 file rp-server (`lib/nganhHangBrgRunner.js`) — thuần code
ứng dụng, KHÔNG cần đổi gì ở CSDL/ETL (dùng lại dữ liệu Chỉ tiêu HCRC VÀ
Chỉ tiêu Lãnh đạo Tập đoàn đã đồng bộ sẵn từ trước).

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart` đúng tiến trình `rp-server`.

**Kiểm tra**: mở báo cáo "Doanh thu theo ngành hàng (LDTD)" → chọn ĐÚNG 1
siêu thị ở bộ lọc "Siêu thị" của 1 khối → dòng "Tổng cộng" cột "Chỉ tiêu"
PHẢI ra đúng số Chỉ tiêu Lãnh đạo Tập đoàn đã nhập cho siêu thị đó (trang
etl-admin tương ứng), KHÔNG được trùng với số ở trang "Chỉ tiêu HCRC".
Mở lại báo cáo "Doanh thu theo ngành hàng (HCRC)" gốc, chọn ĐÚNG siêu thị
đó → PHẢI ra đúng số Chỉ tiêu HCRC (khác số LDTD vừa kiểm tra).

---

## 10.17 — Doanh thu theo ngành hàng: dòng "Tổng cộng" lấy Chỉ tiêu theo "Chỉ tiêu HCRC" khi chọn siêu thị

**Thay đổi**: 1 file rp-server (`lib/nganhHangBrgRunner.js`) — thuần code
ứng dụng, tái dùng dữ liệu Chỉ tiêu HCRC đã đồng bộ sẵn từ trước, KHÔNG
cần đổi gì ở CSDL/ETL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart` đúng tiến trình `rp-server`.

**Kiểm tra**: mở báo cáo "Doanh thu theo ngành hàng (HCRC)" hoặc "(LDTD)"
→ chọn ĐÚNG 1 siêu thị ở bộ lọc "Siêu thị" của 1 khối (BRG/LFL/NSO) → ở
khối đó, dòng "Tổng cộng" cột "Chỉ tiêu" PHẢI đổi sang đúng số Chỉ tiêu
HCRC đã nhập cho siêu thị đó (so với trang etl-admin "Chỉ tiêu HCRC"),
cột "Chỉ tiêu — Bán lẻ"/"Bán buôn" về "—". Bỏ chọn siêu thị (để trống bộ
lọc, về trạng thái mặc định) → Chỉ tiêu Tổng cộng PHẢI trở lại như TRƯỚC
bản này (không đổi số liệu màn hình mặc định).

---

## 10.16 — SỬA LỖI THẬT: "Trạng thái kết nối"/"Giám sát Log CSDL" đồng loạt báo lỗi "not a function"

**Thay đổi**: 1 file etl (`lib/logSpaceMonitor.js`) — thuần code ứng dụng,
KHÔNG cần đổi gì ở CSDL/máy chủ.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (hoặc đúng tên process pm2 đang dùng cho backend
   etl).

**Kiểm tra**: mở etl-admin → "Trạng thái kết nối" (hoặc "Giám sát Log
CSDL") — các dòng trước đây báo "Lỗi kiểm tra" với nội dung "Parameters
supplied for object 'sys.dm_db_log_space_usage'..." PHẢI chuyển sang ra
số dung lượng log bình thường sau lần kiểm tra định kỳ kế tiếp (chu kỳ 15
phút, hoặc đợi tới lượt chạy tự động).

**Nếu vẫn còn dòng lỗi sau khi deploy**: lỗi lúc đó sẽ là câu RÕ RÀNG hơn
(vd liên quan quyền `VIEW SERVER STATE`) — báo lại đúng CSDL/máy chủ nào
còn lỗi kèm nội dung lỗi mới để xử lý tiếp (có thể cần DBA cấp thêm quyền
cho tài khoản kết nối của đúng CSDL đó).

---

## 10.15 — SỬA LỖI THẬT: thu hồi voucher Fuji luôn báo lỗi 500 ("OUTPUT clause without INTO clause")

**Thay đổi**: 2 file api-server (`lib/voucherRedeemService.js`,
`lib/realtimeWriteEngine.js`) — thuần SQL trong code, KHÔNG đổi CSDL/bảng
đối tác, KHÔNG cần DBA Fuji làm gì.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-api-server`.

**Kiểm tra**: dùng app voucher quét 1 mã voucher Fuji CÒN HẠN và bấm thu
hồi — PHẢI thành công (trước bản này luôn báo lỗi 500 "String or binary
data..."/lỗi SQL trigger, xem log "Giám sát Log CSDL"/trang "Log" ở
api-admin không còn thấy lỗi "cannot have any enabled triggers" lặp lại
nữa sau thời điểm deploy).

---

## 10.14 — ETL: 5 mục "Chỉ tiêu" bắt buộc quyền SỬA mới thấy (giống 4 mục "Cấu hình khác")

**Thay đổi**: 1 file frontend etl-admin (`src/components/Layout.jsx`) —
thuần hiển thị sidebar theo quyền, KHÔNG đổi route/API/CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build` — deploy lại `dist/`.
   KHÔNG cần restart backend `etl`.

**Kiểm tra**: với 1 tài khoản CHỈ được tick "Xem" (không "Sửa") cho 1 mục
chỉ tiêu bất kỳ ở trang "Vai trò" — đăng nhập tài khoản đó, mục chỉ tiêu
đó KHÔNG còn hiện trên sidebar (trước bản này vẫn hiện, chỉ ẩn form nhập).
Tick thêm "Sửa" cho mục đó rồi tải lại — mục hiện ra đúng, vào được và
thấy form "Nhập chỉ tiêu".

---

## 10.13 — Bỏ cột "Mã siêu thị" thừa ở trang "Chỉ tiêu Nhập hàng theo ngành hàng"

**Thay đổi**: 1 file etl-admin (`src/pages/SalesTargetsPage.jsx`) + 1 file
etl backend (`server.js`) — thuần UI/cấu hình route, KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd etl && npm install && pm2 restart hcrc-etl` (hoặc tên process pm2
   thật đang dùng cho backend etl).
3. `cd etl-admin && npm install && npm run build` — deploy lại `dist/`.

**Kiểm tra**: mở etl-admin → "Chỉ tiêu Nhập hàng theo ngành hàng" → bấm
"Tải file mẫu" — file .xlsx tải về CHỈ còn 3 cột `Thang`/`MaNganhHang`/
`ChiTieuGiaTriNhap`, KHÔNG còn cột `MaSieuThi`. Bảng "Chỉ tiêu đã nhập"
hiện cột "Mã ngành hàng" thay vì "Mã siêu thị".

**Lưu ý**: nếu đã có dữ liệu "nh" nhập nhầm từ trước (xem VERSION.md bản
10.13), người dùng tự xoá (chọn nhiều + "Xoá N mục đã chọn") rồi nhập lại
bằng file mẫu mới.

---

## 10.12 — Sửa lại SAI ý nghĩa mã giao dịch 130/133/330/333 (6 báo cáo Mua hàng)

**Thay đổi**: 2 file rp-server (`lib/purchaseOrderRunner.js`,
`scripts/seedPurchaseOrderReports.js`) — thuần logic ứng dụng, KHÔNG đổi
VIEW/CSDL nguồn.

**Các bước** (THEO ĐÚNG THỨ TỰ — bước 3 BẮT BUỘC, thiếu bước này báo cáo
vẫn chạy nhưng dùng `transCode` CŨ đã lưu sẵn trong CSDL):

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC,
   script này ghi lại `transCode` ĐÚNG vào `app.ReportCatalog.DefinitionJson`
   cho 4 báo cáo ("Đơn đặt hàng"/"Đơn nhập hàng"/"Giá trị đặt hàng theo
   đơn"/"Giá trị nhập hàng theo đơn") — KHÔNG chạy lại bước này thì sửa code
   không có tác dụng gì (báo cáo vẫn dùng định nghĩa cũ đã lưu). An toàn
   chạy lại (idempotent, UPDATE theo ReportId, không tạo trùng).

**Kiểm tra**: mở báo cáo "Đơn nhập hàng", lọc bộ lọc "Kênh mua" = "Mua
riêng" cho 1 khoảng ngày CÓ dữ liệu — PHẢI ra kết quả (trước bản này sẽ
RỖNG, vì mã `133` từng bị coi là mã đặt). Mở "Đơn đặt hàng", lọc "Kênh
mua" = "Mua chung (qua Fuji)" — vẫn ra kết quả như trước (hành vi này
không đổi).

---

## 10.11 — ETL: gộp menu "Chỉ tiêu" + "Cấu hình khác" đóng/mở, đổi tên ngành hàng (HCRC)

**Thay đổi**: 2 file frontend etl-admin (`src/components/Layout.jsx`,
`src/styles.css`) — thuần UI sidebar, KHÔNG đổi route/quyền/CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd etl-admin && npm install && npm run build` (bỏ qua nếu không có
   gói mới — chỉ cần build lại để nhúng code mới).
3. Deploy `etl-admin/dist/` như bình thường (copy lên server / restart
   static server tùy cấu hình hiện có) — KHÔNG cần restart backend `etl`
   (API không đổi).

**Kiểm tra**: mở etl-admin, sidebar bên trái thấy 2 mục "CHỈ TIÊU" và
"CẤU HÌNH KHÁC" ở dạng tiêu đề đóng (mũi tên ▶); bấm vào mỗi tiêu đề thấy
danh sách con xổ ra đúng (▼), bấm lại thu gọn. Mục "Chỉ tiêu Doanh thu theo
ngành hàng" trong nhóm "CHỈ TIÊU" đã đổi tên hiển thị thành "...(HCRC)".
Bấm vào từng mục con vẫn vào đúng trang như trước (route không đổi).

---

## 10.10 — "Doanh thu theo ngành hàng"/"(LDTD)" hiện doanh thu dù chưa có Chỉ tiêu

**Thay đổi**: 1 file (`rp-server/lib/nganhHangBrgRunner.js`, sửa điều kiện
lọc danh sách ngành hàng hiện báo cáo) + cập nhật tài liệu `báo cáo doanh
thu-nhập hàng theo ngành hàng.md`. THUẦN rp-server, KHÔNG đổi CSDL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` — KHÔNG cần build frontend, không cần
   chạy lại `schema.sql`.

**Kiểm tra**: mở "Doanh thu theo ngành hàng" hoặc "(LDTD)" cho 1 kỳ CÓ
doanh thu thật nhưng CHƯA nhập Chỉ tiêu cho 1 ngành hàng nào đó (hoặc
xoá tạm Chỉ tiêu 1 ngành hàng để test) — ngành hàng đó PHẢI hiện dòng
riêng, cột "Thực đạt" (doanh thu) hiện đúng số, cột "Chỉ tiêu"/"% so chỉ
tiêu" hiện "—" (không phải 0/lỗi), và dòng "Tổng cộng toàn hệ thống BRG"
(cùng LFL/NSO tương ứng) phải CỘNG ĐÚNG doanh thu ngành hàng đó vào tổng
hiển thị. Ngành hàng không có cả Chỉ tiêu lẫn doanh thu trong kỳ vẫn
không hiện dòng (đúng hành vi cũ, không đổi).

## 10.9 — Sửa lỗi UI mất thông tin trong modal "Đối tác" (api-admin)

**Thay đổi**: 1 dòng CSS (`api-admin/src/styles.css`, `.scope-picker` thêm
`flex-wrap: wrap`). THUẦN frontend, KHÔNG đổi backend/CSDL.

**Các bước**:

1. `git pull origin main`.
2. Build lại api-admin:
   ```bash
   cd api-admin && npm install && npm run build
   ```
3. KHÔNG cần restart backend nào — chỉ cần Nginx/tiến trình web tĩnh đọc
   lại đúng thư mục `dist/` mới build.

**Kiểm tra**: vào api-admin → "Đối tác" → bấm "Sửa" trên 1 dòng bất kỳ —
toàn bộ 6 checkbox quyền (`reports`/`realtime`/`realtimeWrite`/
`voucherCheck`/`voucherRedeem`/`voucherRedeemedFeed`) phải hiện ĐẦY ĐỦ,
tự xuống dòng gọn gàng, không còn mục nào bị cắt mất ở mép phải modal.
Tương tự kiểm tra modal "Cấu hình Voucher được gọi"/"Realtime được gọi"
(danh sách configKey/endpoint dài cũng phải hiện đủ, không bị cắt).

## 10.8 — Sửa lỗi modal không thao tác được trên mobile (render qua Portal)

**Thay đổi**: 3 file mới `src/components/Modal.jsx` (1 file/app, nội dung
giống hệt nhau), sửa 18 file trang ở cả 3 app (thay `<div
className="modal">` bằng `<Modal>` — 43 chỗ), cập nhật `CLAUDE.md` (quy
ước bắt buộc cho modal mới sau này). THUẦN frontend, KHÔNG đổi backend/CSDL.

**Các bước**:

1. `git pull origin main` trên server chạy cả 3 giao diện tĩnh.
2. Build lại cả 3 ứng dụng:
   ```bash
   cd etl-admin && npm install && npm run build
   cd ../rp-user && npm install && npm run build
   cd ../api-admin && npm install && npm run build
   ```
3. KHÔNG cần restart `pm2` của bất kỳ backend nào (`hcrc-rp-server`/
   `hcrc-etl`/`hcrc-api-server`) — chỉ cần Nginx/tiến trình phục vụ web
   tĩnh đọc lại đúng thư mục `dist/` mới build (thường tự động, không cần
   restart riêng; nếu dùng PM2 phục vụ static thì `pm2 restart` đúng tiến
   trình static tương ứng cho chắc).

**Kiểm tra**: mở etl-admin trên ĐIỆN THOẠI (khuyến khích thử cả trình
duyệt thường VÀ trình duyệt trong app như Zalo nếu trước đây đã gặp lỗi ở
đó) → trang "Phân quyền" → bấm "Gán vai trò" (hoặc bất kỳ nút mở modal
nào) — hộp thoại phải hiện PHỦ KÍN toàn màn hình, nền đổ tối đều, bấm được
mọi nút trong hộp thoại, không còn hiện tượng lệch/kẹt theo từng dòng
bảng. Lặp lại tương tự cho rp-user (vd trang "Vai trò"/"Lịch gửi email")
và api-admin (vd trang "Đối tác").

## 10.7 — "Danh sách voucher đã thu hồi — feed cho đối tác"

**Thay đổi**: 1 cột mới `api.ApiConsumers.VoucherRedeemedFeedFieldsJson`
(`api-db/schema.sql`), 1 file mới `api-server/lib/voucherRedeemedFeedService.js`,
sửa `api-server/routes/v1/vouchers.js` (route mới), `api-server/server.js`
(cron đối soát mồ côi 15 phút), `api-server/routes/admin/consumers.js`
(API cấu hình trường dữ liệu), `api-admin/src/pages/ConsumersPage.jsx`
(giao diện tick trường dữ liệu), cập nhật tài liệu gửi đối tác
`api-voucher-redeemed-gui-doi-tac.md` (mục 3 mới).

**Các bước**:

1. `git pull origin main` trên server chạy `api-server` và `api-admin`.
2. Chạy lại NGUYÊN VĂN `api-db/schema.sql` trên `HCRC_API` (AN TOÀN chạy
   lại — chỉ thêm cột mới, không mất dữ liệu).
3. `cd api-admin && npm install && npm run build` (có sửa UI).
4. `pm2 restart hcrc-api-server` (KHÔNG cần restart `rp-server`/`etl` —
   bản này chỉ sửa `api-server`/`api-admin`).
5. Vào `api-admin` → Đối tác → với từng đối tác cần dùng tính năng này:
   - Mở modal gán quyền (scope) → tick thêm `voucherRedeemedFeed` (quyền
     RIÊNG, KHÔNG tự động có qua `voucherCheck`/`voucherRedeem` cũ).
   - Bấm "Trường dữ liệu voucher đã thu hồi" → tick đúng những trường
     muốn cho đối tác đó thấy (bỏ trống/tick đủ cả 5 = trả về đủ cả 5,
     mặc định không cần cấu hình gì).
6. Gửi file `api-voucher-redeemed-gui-doi-tac.md` (đã cập nhật mục 3) cho
   đối tác — đối tác tự đọc mục 3 để tích hợp job định kỳ.

**Kiểm tra**: gọi `GET /api/v1/vouchers/redeemed/since?sinceId=0` với
đúng `X-API-Key` của 1 đối tác ĐÃ được gán quyền `voucherRedeemedFeed` —
phải trả về `200` kèm `rows` (nếu đã có voucher được thu hồi trước đó) và
`nextSinceId`/`hasMore` hợp lý; gọi lại với `sinceId` vừa nhận — phải
KHÔNG trả lại các dòng đã lấy ở lượt trước (`rows` rút gọn/`hasMore:
false` nếu không có voucher mới); gọi bằng API key CHƯA được gán quyền —
phải trả `403`; thử thu hồi 1 voucher mới qua luồng bình thường rồi gọi
lại endpoint `since` — voucher đó phải xuất hiện ngay (không cần chờ chu
kỳ đối soát 15 phút, vì ghi trực tiếp vào `api.VoucherRedemptions` lúc
thu hồi thành công).

## 10.6 — "Chỉ 1 phiên đăng nhập" — đăng nhập nơi mới tự động vô hiệu phiên cũ

**Thay đổi**: 18 file — 3 `schema.sql` (`rp-db`/`etl-db`/`api-db`, thêm
cột `CurrentSessionId`) + 5 file/app × 3 app (`lib/sessionRevocation.js`,
`lib/auth.js`/`lib/adminAuth.js`, `server.js`/`routes/admin/auth.js`,
`routes/twoFactor.js`/`routes/admin/twoFactor.js`,
`routes/webauthn.js`/`routes/admin/webauthn.js`).

**Các bước** (áp dụng cho CẢ 3 app — `rp-server`, `etl`, `api-server`):

1. `git pull origin main`.
2. Chạy lại NGUYÊN VĂN `rp-db/schema.sql`, `etl-db/schema.sql`,
   `api-db/schema.sql` trên ĐÚNG 3 CSDL tương ứng (AN TOÀN chạy lại —
   `IF COL_LENGTH(...) IS NULL` — chỉ thêm cột mới, không mất dữ liệu,
   không ép đăng xuất ai ngay lúc này).
3. `pm2 restart hcrc-rp-server hcrc-etl hcrc-api-server` (cả 3 — code sửa
   nằm ở cả 3 app, KHÔNG cần build lại frontend nào, thuần backend).
4. Thông báo trước cho người dùng hệ thống (nếu cần) — SAU khi restart,
   lần đăng nhập TIẾP THEO của mỗi tài khoản sẽ bắt đầu được theo dõi
   "1 phiên duy nhất"; đăng nhập thêm ở thiết bị khác SAU ĐÓ sẽ tự động
   đăng xuất phiên trước (không có cảnh báo trước khi bị đăng xuất, chỉ
   có thông báo RÕ LÝ DO khi họ thao tác lại và bị văng ra: "... hoặc đã
   đăng nhập ở nơi khác").

**Kiểm tra**: đăng nhập 1 tài khoản trên trình duyệt A, giữ phiên đó
đang mở; đăng nhập LẠI CHÍNH tài khoản đó trên trình duyệt B (hoặc cửa
sổ ẩn danh) — phải vào được bình thường. Quay lại trình duyệt A, bấm bất
kỳ thao tác nào gọi API (vd chuyển trang) — phải bị đăng xuất với thông
báo "Phiên đăng nhập đã bị thu hồi (...hoặc đã đăng nhập ở nơi khác) —
đăng nhập lại". Tài khoản KHÔNG đăng nhập lại (đang dùng phiên từ TRƯỚC
khi deploy bản này) vẫn tiếp tục hoạt động bình thường cho tới khi tự
đăng nhập lại lần nào đó (không bị ép đăng xuất ngay lúc deploy).

## 10.5 — "Giám sát Log CSDL" + cảnh báo email khi transaction log vượt ngưỡng

**Thay đổi**: 1 bảng mới `etl.LogSpaceStatus` (`etl-db/schema.sql`), 2 file
mới (`etl/lib/logSpaceMonitor.js`, `etl/routes/admin/logSpaceStatus.js`,
`etl-admin/src/pages/LogSpaceStatusPage.jsx`), sửa `etl/lib/mailer.js`
(thêm `alertLogSpaceHigh`), `etl/server.js` (mount route + cron 15 phút),
`etl/routes/admin/roles.js` + `etl-admin/src/{App.jsx,components/Layout.jsx}`
(đăng ký trang mới).

**Các bước**:

1. DBA/IT chạy lại NGUYÊN VĂN `etl-db/schema.sql` trên `HCRC_ETL` (AN TOÀN
   chạy lại nhiều lần — chỉ `CREATE TABLE IF NOT EXISTS`, không mất dữ
   liệu) — tạo bảng `etl.LogSpaceStatus`.
2. `git pull origin main`.
3. (TUỲ CHỌN) Mở `.env` của `etl`, thêm/chỉnh các biến mới nếu muốn đổi
   ngưỡng mặc định (20GB/90%/cooldown 6 tiếng — xem comment đầy đủ trong
   `etl/.env.example`):
   ```
   LOG_SPACE_ALERT_SIZE_MB=20000
   LOG_SPACE_ALERT_PERCENT=90
   LOG_SPACE_ALERT_COOLDOWN_MINUTES=360
   ```
   KHÔNG bắt buộc — để trống dùng mặc định trên. `SMTP_HOST`/
   `ALERT_EMAIL_TO` PHẢI đã cấu hình từ trước (dùng để gửi cảnh báo lỗi
   đồng bộ) thì email cảnh báo log mới gửi được — chưa cấu hình thì chỉ
   log cảnh báo ra console, KHÔNG lỗi.
4. (TUỲ CHỌN — mở rộng giám sát sang HCRC_RP/HCRC_API) Thêm `RP_*`/
   `API_*` vào `.env` của `etl` theo đúng mẫu trong `.env.example` —
   KHUYẾN NGHỊ tạo login SQL Server RIÊNG chỉ cấp `VIEW DATABASE STATE`
   trên đúng CSDL đó:
   ```sql
   -- Chạy trên ĐÚNG CSDL cần giám sát (HCRC_RP hoặc HCRC_API)
   CREATE LOGIN etl_log_monitor WITH PASSWORD = '<đổi mật khẩu thật>';
   CREATE USER etl_log_monitor FOR LOGIN etl_log_monitor;
   GRANT VIEW DATABASE STATE TO etl_log_monitor;
   ```
   Bỏ qua bước này nếu chỉ cần giám sát DWH/ETL (đã LUÔN bật sẵn, không
   cần làm gì thêm).
5. `pm2 restart hcrc-etl` (áp dụng code mới + cron giám sát mới).
6. `cd etl-admin && npm run build`, rồi khởi động lại tiến trình phục vụ
   web tĩnh của etl-admin (pm2/nginx... theo cách đang chạy) — trang mới
   "Giám sát Log CSDL" cần bundle build lại mới hiện.
7. Vào etl-admin → "Vai trò", gán quyền xem MenuCode mới `log-space-status`
   cho đúng vai trò cần xem (mặc định CHƯA vai trò nào có quyền, kể cả
   admin cũ nếu không phải vai trò hệ thống).

**Kiểm tra sau khi triển khai**:
- [ ] Vào etl-admin → "Giám sát Log CSDL" — thấy danh sách CSDL DWH/ETL
  (ít nhất 2 dòng) có số liệu (có thể "Chưa kiểm tra lần nào" nếu vừa
  restart, bấm "Kiểm tra lại ngay" để có ngay).
- [ ] Dung lượng log hiện đúng (so khớp thử với `DBCC SQLPERF(LOGSPACE)`
  chạy tay trên SQL Server cho 1 CSDL bất kỳ).
- [ ] (Nếu muốn test cảnh báo) tạm đổi `LOG_SPACE_ALERT_SIZE_MB` xuống
  thấp hơn dung lượng log thật của 1 CSDL đang có, restart `hcrc-etl`,
  bấm "Kiểm tra lại ngay" — phải nhận được email cảnh báo (nếu đã cấu
  hình SMTP) VÀ dòng đó hiện ⚠️ "Vượt ngưỡng" trên trang. Nhớ ĐỔI LẠI
  ngưỡng thật sau khi test xong.

## 10.4 — Vá lỗ hổng bảo mật CRITICAL `proxy-addr` (giả mạo IP) ở `api-server`

**Thay đổi**: 1 file `api-server/package-lock.json` (nâng `proxy-addr`
1.1.0-2.0.7 → 2.0.8, kèm `express`/`qs`/`compression`/`multer`/
`ip-address`/`brace-expansion` — KHÔNG đổi `package.json`, KHÔNG đổi
code).

**Các bước**:

1. `git pull origin main`.
2. Cài lại dependencies đúng theo lockfile mới:
   ```bash
   cd api-server
   npm ci
   ```
   (`npm ci` — KHÔNG dùng `npm install` — để cài CHÍNH XÁC đúng version
   trong lockfile đã vá, tránh lệch version giữa máy dev và server.)
3. `pm2 restart hcrc-api-server`.
4. Kiểm tra lại: gọi thử 1 API thật (vd endpoint realtime tồn kho) từ
   đối tác đã cấu hình `allowedIps` — vẫn chạy bình thường; đồng thời
   kiểm tra log `pm2 logs hcrc-api-server --lines 50` không có lỗi khởi
   động (module not found/syntax error) — có lỗi này nghĩa là `npm ci`
   chưa cài đúng, chạy lại bước 2.

**CHƯA xử lý trong bản này** (cần breaking change + test riêng, không
vá vội): lỗ hổng `uuid` (qua `exceljs`/`node-cron` ở `api-server`) và
`react-router` (ở `api-admin`) — xem `VERSION.md` mục 10.4 để biết chi
tiết, sẽ làm riêng sau khi đã test kỹ lịch cron/điều hướng trang quản
trị.

## 10.3 — "Core stock = 0" tự động lấy Mã NCC/Tên NCC từ domain `don_dat_hang`

**Thay đổi**: 2 file `rp-server/lib/donDatHangTonKhoHelper.js` (thêm hàm
`loadLatestNccReceivedMapByEntity()`), `rp-server/lib/coreZeroStockRunner.js`
(wire cờ `useDonDatHangForNcc`, CHỈ dùng làm dự phòng khi dòng Core chưa
khai tay Mã NCC/Tên NCC) + `rp-server/scripts/seedCoreZeroStockReports.js`
(bật cờ `true` cho 2 báo cáo Mart/Minimart).

**Các bước**:

1. `git pull origin main` rồi `pm2 restart` đúng tiến trình `rp-server`.
2. Nếu job "Đơn đặt hàng - nhập hàng (DSMART16)" (Live) CHƯA từng chạy
   resync ở bản 9.95/10.2 (kiểm tra: mở báo cáo "So sánh đặt–nhận" xem
   cột "Ngành hàng" đã có dữ liệu hay chưa) — chạy:
   ```bash
   cd etl
   node scripts/resyncDonDatHangLiveForSkuCode.js --confirm
   ```
3. Chạy lại script tạo báo cáo (an toàn, idempotent — chỉ cập nhật
   `DefinitionJson`, không tạo trùng):
   ```bash
   cd rp-server
   node scripts/seedCoreZeroStockReports.js
   ```
4. Mở lại báo cáo "Core stock = 0 (Mart)"/"(Minimart)" — cột "Mã NCC"/
   "Nhà cung cấp" phải có số liệu cho mọi dòng CHƯA khai tay trong "Danh
   sách hàng Core" (miễn mã hàng đó đã TỪNG được nhập qua NCC — xem
   "bc-core-ton-kho-0.md" mục "Bản 10.3" nếu vẫn trống).

## 10.2 — Thêm Ngành hàng vào VIEW `don_dat_hang` + bộ lọc Ngành hàng cho 6 báo cáo mua hàng

**Thay đổi**: 2 file SQL VIEW (`deploy/Thiết lập VIEW Đơn đặt hàng-Nhập
hàng-So sánh (DSMART16 trung tâm).sql`,
`deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql`) + 3 file
code (`etl/scripts/seedDonDatHangSync.js`,
`etl/scripts/seedDonDatHangHistorySync.js`,
`rp-server/scripts/seedPurchaseOrderReports.js`).

**Các bước**:

1. DBA chạy lại 2 file SQL VIEW ở trên trên ĐÚNG server (DSMART16 trung
   tâm + DSMART16_EOM) — AN TOÀN chạy lại (`CREATE OR ALTER VIEW`/thủ tục
   `sp_HCRC_RebuildDonDatHangView`), không mất dữ liệu.
2. `git pull origin main`.
3. Chạy lại 2 script seed job (cập nhật `DimensionColumnsJson`, AN TOÀN
   idempotent):
   ```bash
   cd etl
   node scripts/seedDonDatHangSync.js
   node scripts/seedDonDatHangHistorySync.js
   ```
4. Chạy lại script tạo 6 báo cáo mua hàng (cập nhật bộ lọc "Ngành hàng",
   AN TOÀN idempotent):
   ```bash
   cd ../rp-server
   node scripts/seedPurchaseOrderReports.js
   ```
5. Resync job Live để lấp Ngành hàng cho dữ liệu CŨ (TÁI DÙNG script bản
   9.95, cơ chế domain-agnostic — áp dụng được cho MỌI cột Dimension mới
   thêm vào VIEW này):
   ```bash
   cd ../etl
   node scripts/resyncDonDatHangLiveForSkuCode.js --confirm
   ```
   (Job "Lịch sử" KHÔNG cần resync — để tự kéo dần theo lịch, dữ liệu CŨ
   chỉ thiếu 2 cột mới, resync sẽ mất nhiều thời gian không cần thiết.)
6. `pm2 restart` đúng tiến trình `rp-server` — mở lại 6 báo cáo mua hàng,
   kiểm tra bộ lọc "Ngành hàng" đã xuất hiện và lọc đúng.

## 10.1 — Chia Chỉ tiêu ngành hàng theo tỷ lệ ngày khi chọn khoảng ngày không đúng nguyên 1 tháng

**Thay đổi**: 1 file `rp-server/lib/nganhHangBrgRunner.js` (thay
`runSalesTargetsBlockRange()` bằng hàm mới
`loadNganhHangTargetsProportional()` — CHỈ cho 2 báo cáo ngành hàng,
KHÔNG đổi báo cáo LDTD/HCRC "doanh thu cuối ngày").

**Các bước**: `git pull origin main` rồi `pm2 restart` đúng tiến trình
`rp-server` (KHÔNG cần đổi gì ở CSDL/ETL). Mở lại báo cáo "Doanh thu/Nhập
hàng theo ngành hàng" (HCRC + LDTĐ), chọn 1 ngày hoặc vài ngày KHÔNG phải
nguyên 1 tháng — cột "Chỉ tiêu" (Doanh thu/Lãi gộp, Total/Bán lẻ/Bán
buôn) giờ chỉ lấy ĐÚNG tỷ lệ số ngày đã chọn trong tháng đó, không còn
lấy nguyên cả tháng. Chọn ĐÚNG nguyên 1 tháng vẫn ra số giống như trước
(không đổi hành vi trường hợp này).

## 10.0 — Sửa lỗi thật: `ecosystem.config.js` khởi động sai đường dẫn

**Thay đổi**: 1 file `deploy/ecosystem.config.js` (đường dẫn
`cwd`/`script`/`STATIC_DIST_DIR` đổi sang tuyệt đối qua
`path.join(__dirname, ...)`).

**Các bước (QUAN TRỌNG — nếu đang gặp lỗi "Script not found" khi chạy
PM2 sau khi server reboot, đây CHÍNH LÀ bản sửa cần)**:

1. `git pull origin main`.
2. Xoá sạch các tiến trình PM2 đã cố tạo lỗi trước đó (nếu có, tránh
   trùng tên nhưng sai đường dẫn):
   ```bash
   sudo -u hcrc -H pm2 delete all
   ```
3. Chạy lại ĐÚNG TỪ THƯ MỤC GỐC REPO (dù giờ dùng `path.join(__dirname,
   ...)` nên chạy từ đâu cũng ra đúng đường dẫn, vẫn khuyến nghị đứng ở
   gốc repo cho nhất quán với tài liệu):
   ```bash
   cd /opt/Hcrc-report    # đổi đúng đường dẫn thật trên server
   sudo -u hcrc -H env HCRC_STATIC_VIA_PM2=1 pm2 start deploy/ecosystem.config.js
   sudo -u hcrc -H pm2 status   # phải thấy đủ 6 dòng, tất cả "online"
   sudo -u hcrc -H pm2 save
   sudo -u hcrc -H pm2 startup  # copy dòng lệnh PM2 in ra, chạy tiếp — để tự bật lại khi reboot máy
   ```

## 9.99 — Thêm cột "Lãi gộp — Chỉ tiêu" (số tiền)

**Thay đổi**: 1 file `rp-server/lib/nganhHangBrgRunner.js` (thêm nhóm cột
mới, không đổi field/công thức nào đã có).

**Các bước**: `git pull origin main` rồi `pm2 restart` đúng tiến trình
`rp-server`. Mở lại báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — nhóm
"Lãi gộp" giờ có đủ 5 nhóm con theo đúng thứ tự: **Chỉ tiêu → % so chỉ
tiêu → Tỷ lệ → Giá trị → % so cùng kỳ năm trước**. Nếu "Chỉ tiêu"/"% so
chỉ tiêu" vẫn hiện "—", kiểm tra đã nhập `ChiTieuLaiGopBanLe`/
`ChiTieuLaiGopBanBuon` cho đúng kỳ `Thang` đang xem chưa.

## 9.98 — Đổi vị trí cột "Lãi gộp — % so chỉ tiêu"

**Thay đổi**: 1 file `rp-server/lib/nganhHangBrgRunner.js` (đổi thứ tự
mảng cột, không đổi logic/công thức).

**Các bước**: `git pull origin main` rồi `pm2 restart` đúng tiến trình
`rp-server` (KHÔNG cần build lại `rp-user` — code nằm ở backend). Mở lại
báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — cột "Lãi gộp — % so chỉ
tiêu" phải đứng NGAY SAU "Giá trị hàng hỏng hủy", TRƯỚC "Lãi gộp — Tỷ
lệ". Nếu cột vẫn hiện "—" cho mọi dòng, kiểm tra đã nhập Chỉ tiêu Lãi gộp
(`ChiTieuLaiGopBanLe`/`ChiTieuLaiGopBanBuon`) cho đúng kỳ `Thang` đang
xem chưa (etl-admin → Chỉ tiêu theo ngành hàng).

## 9.97 — Sửa lỗi thật khi chạy resync bản 9.96: DELETE 1 lệnh cho ~1,3 triệu dòng bị timeout

**Thay đổi**: 1 file `etl/scripts/resyncDoanhThuNganhHangLichSu.js` (xoá
theo từng đợt 5.000 dòng thay vì 1 lệnh DUY NHẤT).

**Các bước**:

1. `git pull origin main`.
2. Nếu bạn đang ở giữa chừng bản 9.96 (đã chạy `--confirm` và gặp lỗi
   `Failed to cancel request in 5000ms`) — **kiểm tra trước** không còn
   phiên SQL nào đang DELETE dở (xem SQL ở mục 9.96/hỏi lại nếu cần), rồi
   mới chạy lại:
   ```bash
   cd etl
   node scripts/resyncDoanhThuNganhHangLichSu.js            # xem trước
   node scripts/resyncDoanhThuNganhHangLichSu.js --confirm  # chạy thật, giờ xoá theo đợt, không còn timeout
   ```
3. Theo dõi log — script giờ in tiến độ mỗi 100.000 dòng xoá được, dễ
   theo dõi hơn so với trước (trước đây im lặng tới khi xong hẳn mới báo).

## 9.96 — Sửa cột "% so cùng kỳ năm trước" (Bán lẻ/Bán buôn) trống ở báo cáo Doanh thu/Lãi gộp theo ngành hàng

**Thay đổi**: 1 file mới `etl/scripts/resyncDoanhThuNganhHangLichSu.js`
(script resync, KHÔNG đổi code backend/frontend nào khác — đây là thao
tác dữ liệu/cấu hình, không phải lỗi logic).

**Các bước (ĐÚNG THỨ TỰ — bỏ bước 1 thì bước 2 sẽ tự báo lỗi, không cho
chạy tiếp)**:

1. `git pull origin main`.
2. `cd etl && node scripts/seedNganhHangSync.js --with-history` — cập
   nhật `MeasureColumnsJson` của job "Doanh thu theo ngành hàng - Lịch sử
   (DSMART16_EOM)" lên đủ 8 số đo (an toàn, chạy lại nhiều lần được).
3. `node scripts/resyncDoanhThuNganhHangLichSu.js` (xem trước, không đổi
   gì) rồi `node scripts/resyncDoanhThuNganhHangLichSu.js --confirm`
   (thực sự xoá dữ liệu Lịch sử cũ + reset watermark về đầu).
4. **‼️ CẢNH BÁO đã thống nhất với người dùng**: sau bước 3, job "Lịch
   sử" nạp lại TỪ ĐẦU — có thể mất **NHIỀU TUẦN** (quét ~93 bảng nhiều
   năm). Trong lúc đó, cột "% so cùng kỳ năm trước" sẽ TRỐNG HẲN (kể cả
   Total đang có số cũng tạm mất) — KHÔNG phải lỗi, đã báo trước. Theo
   dõi tiến độ bằng SQL ở "báo cáo doanh thu-nhập hàng theo ngành
   hàng.md" mục 16.
5. Khi watermark tiến đủ xa (tự kiểm tra bằng SQL ở mục 16), mở lại báo
   cáo "Doanh thu theo ngành hàng"/"(LDTD)"/"Lãi gộp..." — cột Bán
   lẻ/Bán buôn của "% so cùng kỳ năm trước" phải có số, không cần deploy
   gì thêm.

## 9.95 — Sửa cột "Chờ nhập/Đã nhập (NCC)" trống ở "Top bán chạy đang tồn kho = 0"

**Thay đổi**: 2 file VIEW SQL deploy (`deploy/Thiết lập VIEW Đơn đặt
hàng-Nhập hàng-So sánh (DSMART16 trung tâm).sql`, `deploy/Thiết lập VIEW
Đơn đặt hàng Lịch sử (DSMART16_EOM).sql`), 2 script seed ETL
(`etl/scripts/seedDonDatHangSync.js`, `seedDonDatHangHistorySync.js`),
1 script resync mới (`etl/scripts/resyncDonDatHangLiveForSkuCode.js`), 1
file lib mới (`rp-server/lib/donDatHangTonKhoHelper.js`),
`rp-server/lib/topSellingZeroStockRunner.js` (cờ TUỲ CHỌN mới, mặc định
tắt — không đổi báo cáo khác), `rp-server/scripts/seedTopZeroStockReport.js`.
KHÔNG đụng `lib/purchaseOrderRunner.js` — 6 báo cáo "Đơn đặt hàng"/... cũ
không ảnh hưởng.

**Các bước (ĐÚNG THỨ TỰ — bỏ bước nào thì 2 cột vẫn trống)**:

1. `git pull origin main`.
2. **DBA** chạy lại NGUYÊN VĂN 2 file SQL (an toàn, `CREATE OR ALTER`,
   thuần thêm cột):
   - `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16
     trung tâm).sql` trên CSDL `DSMART16`.
   - `deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql` trên
     CSDL `DSMART16_EOM` (nếu đã triển khai job "Lịch sử" trước đó — bỏ
     qua nếu chưa dùng job này).
3. **IT/Dev**: `cd rp-server && node scripts/seedTopZeroStockReport.js`
   (DefinitionJson báo cáo `bc-ton-kho-0` cập nhật `useDonDatHangForNcc:
   true`).
4. **IT/Dev**: `cd etl && node scripts/resyncDonDatHangLiveForSkuCode.js`
   (xem trước, KHÔNG đổi gì) rồi `node
   scripts/resyncDonDatHangLiveForSkuCode.js --confirm` (thực sự xoá +
   reset watermark job "Đơn đặt hàng - nhập hàng (DSMART16)" — CHỈ job
   Live, KHÔNG đụng job "Lịch sử").
5. `pm2 restart` 2 tiến trình `etl` và `rp-server` (nạp code mới — scheduler
   etl tự nạp lại job trong ≤60s nhưng code `tableSyncEngine.js`/runner cần
   restart tiến trình).
6. Theo dõi etl-admin → Đồng bộ → Log tới khi job "Đơn đặt hàng - nhập
   hàng (DSMART16)" chạy xong 1 lượt (vài phút — job Live chỉ giữ dữ liệu
   gần đây).
7. Mở lại báo cáo "Top bán chạy đang tồn kho = 0" trên rp-user — 2 cột
   "Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)" phải có số cho SKU có đơn
   hàng trong ~90 ngày gần nhất (2 cột "...(Điều chuyển)" VẪN TRỐNG — chưa
   có nguồn dữ liệu, xem `bc-ton-kho-0.md` Bước 2b).

## 9.94 — Chẩn đoán (tài liệu, không đổi code): cột NCC/Luồng giao hàng/Ngày nhập cuối trống ở "Core stock = 0"

**Thay đổi**: thuần tài liệu (`bc-core-ton-kho-0.md`), KHÔNG đổi code,
KHÔNG cần deploy/restart gì. Xem chi tiết nguyên nhân + việc cần làm (bổ
sung file Core/viết VIEW mới) ở mục "Hỏi & đáp" trong file đó.

## 9.93 — Sửa lỗi chuyển tab "Báo cáo" chậm hiện sai nhóm (race condition)

**Thay đổi**: chỉ 1 file `rp-user/src/modules/reports/ReportsPage.jsx`
(thêm cờ huỷ cho effect gọi API). KHÔNG đổi backend/schema.

**Các bước**:

1. `git pull origin main`.
2. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user` (hoặc
   đúng tên tiến trình phục vụ rp-user/serve-static.js).
3. Kiểm tra: trên mobile (hoặc giả lập mạng chậm — DevTools → Network →
   Slow 3G), bấm chuyển nhanh qua lại các tab "Báo cáo kinh doanh"/"vận
   hành"/"Mua hàng" — danh sách báo cáo hiện ra phải LUÔN đúng tab đang
   bấm, không còn đi sau 1 bước.

## 9.92 — Làm rõ nhãn dropdown "Siêu thị" khi chưa khai "Ánh xạ Điểm - STK_ID"

**Thay đổi**: `rp-server/lib/nganhHangBrgRunner.js`,
`rp-server/lib/coreZeroStockRunner.js` (thuần đổi chữ hiển thị dropdown).
KHÔNG đổi schema CSDL, KHÔNG đổi logic lọc.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. Kiểm tra: mở dropdown "Siêu thị" (báo cáo ngành hàng) hoặc "Chi nhánh"
   (Core stock=0) — mã chưa khai tên hiện dạng `<mã> (chưa khai tên)`.
4. (Tuỳ chọn, để có tên đầy đủ) etl-admin → "Ánh xạ Điểm - STK_ID" — bổ
   sung `TenSieuThi` cho các mã còn thiếu, không cần deploy lại gì.

## 9.91 — Sửa lỗi khối NSO luôn ra 0 dù khai đủ "Siêu thị NSO" + "Ánh xạ Điểm - STK_ID"

**Thay đổi**: chỉ 1 file `rp-server/lib/nganhHangBrgRunner.js` (thêm
`.trim()` khi so khớp STK_ID). KHÔNG đổi schema CSDL, KHÔNG cần sửa lại
dữ liệu đã khai ở "Siêu thị NSO"/"Ánh xạ Điểm - STK_ID".

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. Mở lại báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — xác nhận khối
   NSO đã ra số Thực đạt > 0 cho các siêu thị đã khai đúng ở "Siêu thị
   NSO".

## 9.90 — Bộ lọc "Siêu thị" riêng theo từng khối + "Bỏ hàng hỏng hủy" (2 báo cáo Doanh thu theo ngành hàng)

**Thay đổi**: `rp-server/lib/nganhHangBrgRunner.js`,
`rp-server/routes/reports.js`, `rp-server/scripts/seedNganhHangReports.js`.
KHÔNG đổi schema CSDL. KHÔNG mặc định phá vỡ kết quả cũ (đã verify mock
test).

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. `cd rp-server && node scripts/seedNganhHangReports.js` — **BẮT BUỘC**,
   thiếu bước này giao diện sẽ không hiện 4 ô lọc mới dù code đã deploy
   (definition cũ còn lưu trong CSDL `HCRC_RP`).
4. Kiểm tra: mở báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — thấy đủ 4
   ô lọc mới. Bấm "Lọc" KHÔNG chọn gì — số liệu phải giống hệt trước khi
   deploy. Thử chọn 1-2 siêu thị ở ô "Siêu thị — khối LFL" và thử "Không
   trừ" ở ô hàng hỏng hủy — xem mục 13 ở "báo cáo doanh thu-nhập hàng
   theo ngành hàng.md" để biết kết quả đúng phải ra sao.

## 9.89 — Chỉ tiêu riêng theo từng khối Toàn hệ thống BRG/LFL/NSO (2 báo cáo Doanh thu theo ngành hàng)

**Thay đổi**: `etl/server.js` (12 cột chỉ tiêu thay vì 4),
`rp-server/lib/nganhHangBrgRunner.js` (đọc đúng cột theo từng khối),
`etl-admin/src/pages/SalesTargetsPage.jsx` (cập nhật hướng dẫn trên giao
diện). KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
3. `pm2 restart hcrc-etl` (file mẫu/xuất Excel đọc đúng 12 cột mới).
4. `cd rp-server` (không cần build, Node thuần) rồi
   `pm2 restart hcrc-rp-server` (báo cáo đọc đúng chỉ tiêu theo từng khối
   lúc chạy).
5. Kiểm tra: etl-admin → "Chỉ tiêu Doanh thu theo ngành hàng"/"(LDTD)" →
   "Tải file mẫu" — xác nhận có đủ 12 cột chỉ tiêu (4 không hậu tố + 4
   `_LFL` + 4 `_NSO`). Điền + nhập lại chỉ tiêu `_LFL`/`_NSO` cho các
   ngành hàng đã có (dữ liệu "Total" cũ giữ nguyên, không mất). Mở báo
   cáo, xác nhận "% so chỉ tiêu" của khối LFL/NSO khác số khối "Toàn hệ
   thống BRG" — xem chi tiết ở "báo cáo doanh thu-nhập hàng theo ngành
   hàng.md" mục 12.

## 9.88 — Sửa lỗi engine ETL: job "Lịch sử" timeout liên tục, không bao giờ kéo được dữ liệu quá khứ

**Thay đổi**: chỉ 1 file `etl/jobs/runSync.js` (sửa logic chọn timeout).
KHÔNG đổi schema CSDL, KHÔNG đổi frontend.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-etl`.
3. Vào etl-admin → Đồng bộ → "Chạy thử" job "Doanh thu theo ngành hàng -
   Lịch sử (DSMART16_EOM)" (và job "Nhập hàng theo ngành hàng - Lịch sử"
   nếu có) — theo dõi Log, xác nhận KHÔNG còn lỗi `Timeout...90000ms` lặp
   lại ngay lập tức như trước (job có thể vẫn mất nhiều phút/lô vì VIEW
   lịch sử thật sự nặng — đó là bình thường, khác hẳn "kẹt cứng" trước
   đây).
4. Job sẽ tự tiếp tục kéo dữ liệu qua các đêm sau (cron `0 3 * * *`),
   không cần ngồi canh — kiểm tra lại sau vài ngày bằng cách mở báo cáo
   với khoảng ngày năm trước, xác nhận đã có số liệu.

## 9.87 — Thêm index CSDL sửa dứt điểm Timeout "Core stock=0"/"Top bán chạy tồn kho=0"

**Thay đổi**: chỉ 1 file `dwh/schema.sql` — thêm index mới
`IX_ReportFacts_Domain_Entity_Date`. KHÔNG đổi code backend (bất kỳ app
nào), KHÔNG đổi dữ liệu hiện có. Xem nguyên nhân đầy đủ ở `VERSION.md` và
`bc-core-ton-kho-0.md` mục "Hỏi & đáp".

**Các bước**:

1. `git pull origin main`.
2. Chạy lại `dwh/schema.sql` trên CSDL `HCRC_DWH` (vd
   `sqlcmd -S <server> -d HCRC_DWH -i dwh/schema.sql`, hoặc mở file trong
   SSMS rồi Execute) — script AN TOÀN chạy lại nhiều lần, chỉ tạo thêm 1
   index mới (`IF NOT EXISTS`), không đụng dữ liệu/cấu trúc đã có. Có thể
   mất vài phút tuỳ dung lượng bảng `dwh.ReportFacts` (vài triệu dòng ở
   domain tồn kho) — không cần cửa sổ bảo trì riêng (CREATE INDEX không
   khoá đọc/ghi lâu như ALTER cấu trúc).
3. KHÔNG cần `pm2 restart` gì — chỉ đổi CSDL, không đổi code application.
4. Kiểm tra: chạy lại báo cáo "Core stock = 0" (Mart/Minimart) và "Top bán
   chạy đang tồn kho = 0" — xác nhận không còn lỗi Timeout
   (`tarn/PendingOperation.js`), tải nhanh hơn hẳn so với trước.

## 9.86 — Sửa lỗi watermark job "Doanh thu theo ngành hàng - Live": Bán lẻ/Bán buôn chỉ đúng từ ngày deploy 9.68

**Thay đổi**: thêm 1 script `etl/scripts/resyncDoanhThuNganhHangLive.js`
(mirror `resyncDoanhThuChinhanhLive.js`) — chạy 1 lần để job "Live" quét
lại toàn bộ dữ liệu, lấy đúng Bán lẻ/Bán buôn/Lãi gộp Bán lẻ/Bán buôn/
Giá trị hàng hỏng hủy cho CẢ các ngày trước khi VIEW đổi (bản 9.68). KHÔNG
đổi schema CSDL, KHÔNG đổi code backend đang chạy (chỉ 1 script chạy tay
1 lần). Xem giải thích đầy đủ ở "báo cáo doanh thu-nhập hàng theo ngành
hàng.md" mục 10.

**Các bước**:

1. `git pull origin main`.
2. `cd etl && node scripts/resyncDoanhThuNganhHangLive.js` — xem trước số
   dòng sẽ bị xoá (KHÔNG đổi gì ở bước này).
3. `node scripts/resyncDoanhThuNganhHangLive.js --confirm` — thực sự xoá
   dữ liệu cũ của job "Doanh thu theo ngành hàng - Live (DSMART16)" +
   reset mốc đồng bộ về epoch.
4. Đợi tối đa 15 phút (lịch chạy `*/15 * * * *`) hoặc vào etl-admin →
   Đồng bộ → "Chạy thử" job đó ngay — kiểm tra Log chạy xong không lỗi.
5. Kiểm tra: mở lại báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" với
   khoảng ngày đầu tháng 10 — cột Bán lẻ + Bán buôn phải cộng lại gần
   khớp Total (chỉ lệch nhỏ do mã 232, đã biết từ trước), không còn gần
   như 0 ở các ngày đầu tháng.

## 9.85 — Đổi "Mã siêu thị" thành "Mã ngành hàng" cho 2 trang Chỉ tiêu doanh thu theo ngành hàng

**Thay đổi**: xem chi tiết ở `VERSION.md`. Chỉ 1 file frontend
(`etl-admin/src/pages/SalesTargetsPage.jsx`). KHÔNG đổi schema CSDL,
KHÔNG đổi backend.

**Các bước**:

1. `git pull origin main`.
2. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
3. Kiểm tra: trang "Chỉ tiêu Doanh thu theo ngành hàng"/"(LDTD)" hiện
   "Mã ngành hàng" (không còn "Mã siêu thị"); 3 trang Chỉ tiêu còn lại
   (Lãnh đạo Tập đoàn/HCRC/Nhập hàng theo ngành hàng) giữ nguyên "Mã
   siêu thị" như cũ.

## 9.84 — Thêm xoá 1 dòng + xoá hàng loạt cho bảng "Chỉ tiêu đã nhập"

**Thay đổi**: xem chi tiết ở `VERSION.md`. 1 route backend
(`etl/routes/admin/salesTargets.js`) + 1 trang frontend
(`etl-admin/src/pages/SalesTargetsPage.jsx`, dùng chung cho cả 5 trang
"Chỉ tiêu ..."). KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (route DELETE mới).
3. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
4. Kiểm tra: vào 1 trong 5 trang "Chỉ tiêu ..." — mỗi dòng có thêm nút
   "Xoá" (chỉ hiện cho người có quyền sửa trang đó); tick checkbox vài
   dòng → hiện nút "Xoá N mục đã chọn" ở dưới bảng, xoá đúng các dòng đã
   chọn.

## 9.83 — Giới hạn 35 ngày khi quét domain tồn kho — sửa cạn connection pool

**Thay đổi**: xem chi tiết ở `VERSION.md`. 4 file backend
(`rp-server/lib/reportFactsHelpers.js`/`coreZeroStockRunner.js`/
`stockThresholdRunner.js`/`stockAlertRunner.js`) + tài liệu
`bc-core-ton-kho-0.md`. KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (BẮT BUỘC — 4 file lib đổi, ảnh hưởng 3
   báo cáo: "Core stock = 0" Mart/Minimart, "Tồn kho theo ngưỡng",
   "Cảnh báo tồn kho").
3. Kiểm tra: chạy lại báo cáo "Core stock = 0" (Mart VÀ Minimart) — phải
   trả kết quả nhanh (không còn Timeout/"TimeoutError: operation timed
   out"), đúng số liệu như trước (so sánh với lần chạy thành công gần
   nhất nếu có). Thử thêm "Tồn kho theo ngưỡng"/"Cảnh báo tồn kho" nếu
   đang dùng — cùng cơ chế, cùng cần kiểm tra lại.
4. Nếu vẫn lỗi hết connection pool — cân nhắc tăng thêm `DWH_POOL_MAX`
   trong `.env` (xem bản 9.81) VÀ báo lại để điều tra tiếp (có thể vẫn
   còn nơi khác quét domain lớn chưa phát hiện).

## 9.82 — Sửa 5 trang "Chỉ tiêu ..." không tự tải lại khi chuyển qua lại, phải F5

**Thay đổi**: xem chi tiết ở `VERSION.md`. Chỉ sửa 1 file
(`etl-admin/src/pages/SalesTargetsPage.jsx`), KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
3. Kiểm tra: vào etl-admin → bấm lần lượt qua 5 trang "Chỉ tiêu ..." ở
   sidebar (Lãnh đạo Tập đoàn/HCRC/Doanh thu theo ngành hàng/(LDTD)/Nhập
   hàng theo ngành hàng) — KHÔNG F5 — bảng "Chỉ tiêu đã nhập" phải đổi
   đúng theo từng trang ngay khi bấm, không còn hiện sót dữ liệu trang
   trước.

## 9.81 — Chẩn đoán + tài liệu: báo cáo "Core stock = 0" bị Timeout (RCSI/khoá bảng ETL)

**Thay đổi**: CHỈ sửa tài liệu (`bc-core-ton-kho-0.md`, mục Hỏi & đáp) —
KHÔNG đổi code, KHÔNG cần build/restart gì. Xem chẩn đoán đầy đủ ở
`VERSION.md`.

**Việc cần làm NGAY cho server đang gặp lỗi Timeout này** (không phải
bước triển khai code — bước XỬ LÝ SỰ CỐ):

1. `pm2 restart hcrc-etl` — gỡ job "Tồn kho Chi tiết theo SKU - Live
   (DSMART16)" đang kẹt trạng thái "đang chạy" trong bộ nhớ.
2. Thử chạy lại báo cáo "Core stock = 0" (Mart/Minimart).
3. Nếu vẫn lỗi — kiểm tra mạng/VPN/tường lửa tới 172.16.74.45:1433
   (nguồn "BRG Mart L4 Sài Đồng"/"HaproFood 198 Lò Đúc").
4. Báo DBA kiểm tra/bật RCSI trên CSDL DWH (câu lệnh đầy đủ ở
   `bc-core-ton-kho-0.md`) — xử lý triệt để nguyên nhân gốc (ETL ghi dữ
   liệu khoá bảng, chặn báo cáo đọc).

## 9.80 — .page--wide cho trang bảng nhiều cột — bỏ cuộn ngang thừa trên desktop

**Thay đổi**: xem chi tiết ở `VERSION.md`. Chỉ sửa CSS (2 file
`styles.css`) + gắn thêm class `page--wide` ở 3 trang (3 file `.jsx`),
KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd api-admin && npm run build` rồi `pm2 restart hcrc-api-admin`.
3. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
4. Kiểm tra trên trình duyệt desktop (màn hình rộng, vd 1600px): trang
   "Đối tác API"/"Endpoint realtime" (api-admin), "Đồng bộ" (etl-admin)
   — không còn cần cuộn ngang để thấy hết cột + nút hành động (trước đó
   bị ép hẹp 1040px dù màn hình còn thừa chỗ). Trang khác (form/cài đặt)
   không đổi gì.

## 9.79 — ErrorBoundary cho cả 3 app + sửa "treo" khi Sửa đối tác API

**Thay đổi**: xem chi tiết ở `VERSION.md`. Thêm `ErrorBoundary.jsx` bọc
`<App/>` ở cả 3 app + bọc an toàn `Scopes`/`RateLimitPerMinute` trong
`ConsumersPage.jsx`. KHÔNG đổi schema CSDL, KHÔNG đổi route backend.

**Các bước**:

1. `git pull origin main`.
2. `cd api-admin && npm run build` rồi `pm2 restart hcrc-api-admin`.
3. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
4. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user`.
5. Kiểm tra: trang "Đối tác API" → bấm "Sửa" ở bất kỳ dòng nào → form
   sửa hiện đủ (Tên/Scopes/Rate limit/IP/Hoạt động), nút "Huỷ" đóng lại
   bình thường. Nếu bạn còn gặp lại hiện tượng "treo" ở trang BẤT KỲ sau
   bản này — giờ sẽ hiện màn hình "Đã có lỗi xảy ra" + nút "Tải lại
   trang" thay vì đứng yên không phản hồi; chụp lại đúng màn hình lỗi đó
   (có dòng chữ lỗi màu xám) gửi lại để xác định tiếp nguyên nhân khác.

## 9.78 — Cột "actions" tự xuống dòng khi nhiều nút, không đè lên cột ghim bên trái trên di động

**Thay đổi**: xem chi tiết ở `VERSION.md`. Chỉ sửa CSS (3 file
`styles.css`), KHÔNG đổi file `.jsx` nào, KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `cd api-admin && npm run build` rồi `pm2 restart hcrc-api-admin`.
3. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin`.
4. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user`.
5. Kiểm tra trên điện thoại (hoặc DevTools responsive mode ~390px
   ngang): trang "Đối tác API" (api-admin) — các nút Sửa/Nhân bản/Tắt/...
   tự xuống dòng trong cột cuối, cột "Tên" vẫn thấy được, không bị nút
   đè lên. Bảng khác ít nút (vd "Sửa"/"Xoá") không đổi gì — vẫn 1 dòng.

## 9.77 — Báo cáo doanh thu ngành hàng: chỉ hiện ngành hàng ĐÃ có Chỉ tiêu trong kỳ

**Thay đổi**: xem chi tiết ở `VERSION.md`. Tóm tắt: `rp-server/lib/
nganhHangBrgRunner.js` lọc theo `targetMap` — ngành hàng chưa nhập Chỉ
tiêu kỳ đang xem không còn hiện dòng, Tổng cộng chỉ cộng dòng hiển thị.
KHÔNG đổi schema CSDL, KHÔNG đổi frontend.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (chỉ backend đổi — KHÔNG cần build lại
   `rp-user`).
3. Kiểm tra: mở 2 báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — ngành
   hàng nào CHƯA nhập Chỉ tiêu tháng hiện tại (etl-admin → "Chỉ tiêu
   theo ngành hàng") sẽ KHÔNG còn dòng riêng trong báo cáo, dòng "Tổng
   cộng" mỗi khối (Toàn hệ thống BRG/LFL/NSO) giảm đúng theo số ngành
   hàng còn thiếu Chỉ tiêu. Nếu người dùng muốn Tổng cộng vẫn đủ TOÀN BỘ
   doanh thu bất kể đã nhập Chỉ tiêu hay chưa — báo lại để sửa riêng
   cách tính Tổng cộng, KHÔNG tự ý coi đây là lỗi cần revert.

## 9.76 — Thử rút "Giá trị hàng hỏng hủy" còn 1 cột, HOÀN TÁC ngay trong cùng bản

KHÔNG có bước triển khai — đã revert trong cùng phiên làm việc TRƯỚC khi
merge `main`, kết quả trên `main` giống hệt bản 9.75 (không đổi gì thêm
so với bước triển khai bản 9.75 bên dưới). Ghi lại ở đây chỉ để khớp số
commit thật trong lịch sử git, KHÔNG có hành động nào cần làm trên server.

## 9.75 — Super-group chỉ 1 nhóm con gộp thẳng 2 dòng tiêu đề, bỏ chữ lặp lại

**Thay đổi**: xem chi tiết ở `VERSION.md`. Banner "Giá trị hàng hỏng
hủy" (1 nhóm con duy nhất) gộp thẳng 2 dòng tiêu đề thành 1 ô cao gấp
đôi, bỏ chữ lặp lại — sửa `exportExcel.js`/`exportPdf.js`/`DataTable.jsx`.
KHÔNG đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (export Excel/PDF đổi).
3. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user`
   (DataTable.jsx đổi).
4. Mở báo cáo "Doanh thu theo ngành hàng" (web + xuất Excel/PDF) — kiểm
   tra banner "Giá trị hàng hỏng hủy" hiện 1 ô duy nhất cao gấp đôi
   (không còn 2 dòng chữ trùng lặp), màu trắng/đậm cho ô banner, dòng
   Total/Bán lẻ/Bán buôn bên dưới vẫn màu nhạt như các nhóm khác.

## 9.74 — Giữ nhãn "Giá trị hàng hỏng hủy", gộp banner liền mạch 3 dải màu + URL Voucher đa máy chủ

**Thay đổi**: xem chi tiết ở `VERSION.md`. `columnSuperGroups` thêm
"Giá trị hàng hỏng hủy" làm banner thứ 3 (bản 9.73 để trống chỗ này);
trang "Cấu hình Voucher" (api-admin) thêm cột "Đường dẫn API" + viết lại
hướng dẫn; sticky cột đầu bên trái cho bảng api-admin/etl-admin. KHÔNG
đổi schema CSDL.

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (export đổi tiếp theo bản 9.73).
3. `cd api-admin && npm run build` rồi `pm2 restart hcrc-api-admin` —
   trang "Cấu hình Voucher"/"Hướng dẫn" + sticky cột đổi.
4. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin` —
   sticky cột đổi (DataTable.jsx dùng chung).
5. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user` (banner
   "Giá trị hàng hỏng hủy" đổi theo).
6. Kiểm tra: báo cáo ngành hàng hiện ĐỦ 3 banner liền mạch "Doanh thu"/
   "Giá trị hàng hỏng hủy"/"Lãi gộp" không còn khoảng trắng đứt quãng;
   trang "Cấu hình Voucher" hiện cột "Đường dẫn API" đúng URL từng dòng;
   cuộn ngang bảng "Đối tác API" (api-admin)/"Đồng bộ" (etl-admin) —
   cột đầu (tên) dính lại bên trái, không bị trôi mất khi cuộn.

## 9.73 — Banner "Doanh thu"/"Lãi gộp" 3 cấp cho báo cáo ngành hàng + Chỉ tiêu tách Bán lẻ/Bán buôn

**Thay đổi**: xem chi tiết ở `VERSION.md` + `báo cáo doanh thu-nhập hàng
theo ngành hàng.md`. `columnSuperGroups` — cấp tiêu đề thứ 3 gộp 4 nhóm
"Doanh thu — ..."/4 nhóm "Lãi gộp — ..."; mẫu import Chỉ tiêu ngành hàng
tách Bán lẻ/Bán buôn, bỏ cột Mã siêu thị. KHÔNG đổi schema CSDL (Chỉ
tiêu vẫn lưu dạng JSON trong `dwh.SalesTargets.TargetsJson`, chỉ đổi
field bên trong).

**Các bước**:

1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (runner + export Excel/PDF + gửi email
   báo cáo đổi — `routes/reports.js`/`jobs/reportEmailScheduler.js`).
3. `pm2 restart hcrc-etl` (`etl/server.js`/`salesTargetsImport.js`/
   `routes/admin/salesTargets.js` đổi — mẫu import Chỉ tiêu).
4. `cd etl-admin && npm run build` rồi `pm2 restart hcrc-etl-admin` —
   trang "Chỉ tiêu theo ngành hàng" đổi (tải mẫu mới, không còn cột Mã
   siêu thị).
5. `cd rp-user && npm run build` rồi `pm2 restart hcrc-rp-user` — banner
   3 cấp mới.
6. **QUAN TRỌNG — báo người dùng TRƯỚC khi chạy báo cáo tháng mới**: Chỉ
   tiêu ngành hàng đã nhập theo mẫu CŨ (1 cột Total) KHÔNG tự chuyển
   sang mẫu mới — cần tải lại mẫu Excel mới (etl-admin → Chỉ tiêu theo
   ngành hàng → "Tải mẫu") và NHẬP LẠI đủ 2 cột Bán lẻ/Bán buôn cho từng
   kỳ, nếu không cột "% so chỉ tiêu" ở Bán lẻ/Bán buôn sẽ hiện "—" dù
   Total vẫn có số bình thường (cộng dồn 2 cột cũ không tồn tại = 0 ẩn
   "không có dữ liệu").
7. Kiểm tra: báo cáo ngành hàng hiện 2 banner "Doanh thu"/"Lãi gộp" gộp
   đúng 4 nhóm mỗi bên; tải mẫu Chỉ tiêu mới ở etl-admin — xác nhận
   KHÔNG còn cột "Mã siêu thị", có đủ 4 cột Bán lẻ/Bán buôn.

---

## 9.72 — Sửa thiếu bước "npm run build" cho api-admin ở hướng dẫn 9.59-9.68

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md`. Lỗi THẬT người dùng
gặp: làm theo Phần 1 (`Hướng dẫn triển khai gộp — bản 9.59 đến 9.68.md`)
để thêm máy chủ DSMART "Fuji" cho Voucher redeem — trang "Cấu hình
Voucher" ở api-admin VẪN hiện giao diện CŨ (1 dropdown, không phải danh
sách) và bấm "Lưu" báo lỗi "Phản hồi không phải JSON" — vì hướng dẫn gốc
thiếu bước build frontend `api-admin`.

**Việc cần làm NGAY cho server đang bị chặn bởi lỗi này**:

```bash
cd api-admin
npm run build
```

rồi khởi động lại `api-server` và `api-admin` như bình thường — không
cần làm lại bước nào khác đã làm trước đó (DBA đã chạy `api-db/schema.sql`
rồi thì giữ nguyên, không cần chạy lại).

**Tài liệu đã sửa** (bổ sung bước build còn thiếu): `Hướng dẫn triển
khai gộp — bản 9.59 đến 9.68.md` + `.docx` tương ứng (Phần 1 VÀ Phần 2,
cả 2 đều có đổi file frontend `api-admin`) — ai đang bắt đầu triển khai
từ đầu 2 phần này nên dùng lại đúng 2 file đã sửa, không cần patch tay
như trên nữa.

---

## 9.71 — Sửa CHECK constraint CK_ReportCatalog_SourceType thiếu 'nganhHangBrg'

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md`. Lỗi THẬT người dùng gặp
khi triển khai Phần 3 bản 9.63/9.67/9.68 (2 báo cáo "Doanh thu theo
ngành hàng"/"(LDTD)" định dạng mới): chạy `node
scripts/seedNganhHangReports.js` bị SQL Server từ chối vì constraint
`CK_ReportCatalog_SourceType` ở `rp-db` (CSDL `HCRC_RP`) CHƯA có giá trị
`'nganhHangBrg'` trong danh sách cho phép.

**Các bước (làm NGAY để qua lỗi đang bị chặn)**:

1. DBA chạy trực tiếp trên CSDL `HCRC_RP`:
   ```sql
   ALTER TABLE app.ReportCatalog DROP CONSTRAINT CK_ReportCatalog_SourceType;
   ALTER TABLE app.ReportCatalog ADD CONSTRAINT CK_ReportCatalog_SourceType
       CHECK (SourceType IN ('directDb', 'apiReport', 'apiRealtime', 'externalApi', 'composite', 'topZeroStock', 'coreZeroStock', 'stockThreshold', 'stockAlert', 'purchaseOrder', 'nganhHangBrg'));
   ```
2. `cd rp-server && node scripts/seedNganhHangReports.js` — chạy lại, giờ
   sẽ qua được bước UPDATE `SourceType`.
3. Tiếp tục đúng Phần 3 (mục F, bước 6 trở đi) của `Hướng dẫn triển khai
   gộp — bản 9.59 đến 9.68.md` (`seedNganhHangSync.js`, chạy thử job
   đồng bộ, v.v.).

**Về lâu dài** (đồng bộ CSDL khớp đúng repo, không chỉ patch tay): `git
pull origin main` rồi chạy lại NGUYÊN VĂN `rp-db/schema.sql` (idempotent
— đã sửa đúng constraint này trong file, an toàn chạy lại nhiều lần).

---

## 9.70 — Sửa lỗi "mã Điểm không ra tên" khi siêu thị chưa có doanh thu trong ngày

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md`. Tóm tắt: sửa
`rp-server/lib/diemStkMapping.js` — cột "Siêu thị/Cửa hàng" ở báo cáo
`bc-doanh-thu-ldtd`/`bc-doanh-thu-hcrc`/`bc-top5-chi-nhanh` giờ hiện đúng
TÊN siêu thị dù siêu thị đó CHƯA có dòng doanh thu trong ngày (vd đang
kiểm kê, chưa bắt đầu bán). KHÔNG đổi schema CSDL, KHÔNG đổi file cấu
hình/biến môi trường.

**Các bước**:

1. Chỉ cần build/restart lại `rp-server` (file sửa chỉ ở
   `rp-server/lib/diemStkMapping.js`, không động tới `etl`/`etl-admin`/
   `api-server`/`rp-user`):
   ```
   cd rp-server
   npm run build   # nếu có bước build riêng, theo đúng quy trình hiện tại
   # restart tiến trình rp-server (pm2/systemd/... theo cách đang chạy)
   ```
2. **Không cần** mở internet (không thêm/đổi gói npm nào ở bản này).
3. Kiểm tra: mở lại báo cáo "Doanh thu LĐTĐ"/"Doanh thu HCRC" (rp-user)
   đúng ngày có siêu thị đang kiểm kê/chưa mở bán — cột "Siêu thị/Cửa
   hàng" phải hiện TÊN đúng (không còn hiện mã số thô) cho các mã Điểm
   đó, trong khi các cột doanh thu/tỷ lệ đạt của đúng dòng đó vẫn hiện
   trống (không phải số 0) — đúng hành vi "chưa có dữ liệu" như trước.

---

## 9.69 — Đổi phông chữ báo cáo sang Inter (web + Excel + PDF)

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md`. Tóm tắt: đổi phông chữ
báo cáo từ `system-ui`/Calibri/Noto Sans Vietnamese (không đồng nhất giữa
web/Excel/PDF) sang **Inter** ở CẢ 3 nơi — theo yêu cầu người dùng, đã
demo 4 lựa chọn qua Artifact trước khi chọn.

**Các bước**:

**LƯU Ý server KHÔNG có internet** (theo người dùng xác nhận — cách làm
hiện tại: MỞ internet tạm thời trên máy chủ, cài gói xong rồi ĐÓNG lại)
— bước 2 dưới đây là bước DUY NHẤT ở bản này cần internet (tải gói npm
mới), mọi bước còn lại (build/restart/kiểm tra) không cần mạng ngoài.
Font Inter TỰ ĐÓNG GÓI vào bundle/file xuất (không gọi ra ngoài lúc
chạy) — xem `VERSION.md` — nên sau khi cài xong gói + build/restart,
ĐÓNG internet lại bình thường, không ảnh hưởng gì tới việc hiển thị
font sau đó.

1. `git pull origin main`.
2. **MỞ internet tạm thời trên máy chủ**, rồi `npm install` ở CẢ
   `rp-user` (thêm `@fontsource/inter`) VÀ `rp-server` (đổi
   `@openfonts/noto-sans_vietnamese` sang `@openfonts/inter_vietnamese`
   — `package-lock.json` đã cập nhật, `npm install` tự xử lý đúng). Cài
   xong là **ĐÓNG internet lại** như thường lệ — không bước nào sau đây
   cần mạng ngoài nữa.
3. `cd rp-user && npm run build` (bundle tĩnh phục vụ qua pm2/nginx PHẢI
   build lại — font + `styles.css`/`main.jsx` đổi).
4. `pm2 restart hcrc-rp-server` (export Excel/PDF đổi font nhúng).
5. Mở lại 1 báo cáo bất kỳ (web, qua điện thoại/máy tính trong mạng nội
   bộ, KHÔNG cần mạng ngoài) — chữ đổi sang Inter, dấu tiếng Việt vẫn
   hiển thị đúng (kiểm bằng mắt 1-2 dòng có dấu, vd tên ngành hàng).
6. Xuất thử **Excel** VÀ **PDF** của 1 báo cáo — mở file, kiểm font tên
   ô là "Inter" (Excel: bôi đen 1 ô, xem ô "Font" trên thanh công cụ).
   **LƯU Ý**: Excel chỉ hiện đúng Inter nếu MÁY MỞ FILE có cài font này
   — máy chưa cài vẫn mở được bình thường, chỉ tự thay bằng font mặc
   định của máy đó (không lỗi, không mất dữ liệu).

Không có bước nào ở bản này làm mất dữ liệu — chỉ đổi font hiển thị/xuất,
không đụng CSDL/schema/API nào. KHÔNG có dependency nào gọi ra internet
LÚC CHẠY — chỉ bước 2 (cài gói) cần mạng, 1 LẦN DUY NHẤT lúc deploy.

---

## 9.68 — Bán lẻ/Bán buôn + Giá trị hàng hỏng hủy cho 2 báo cáo doanh thu theo ngành hàng

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md` + `báo cáo doanh thu-nhập
hàng theo ngành hàng.md` (mục 1/2/3/5/8 viết lại). Tóm tắt: VIEW
`V_HCRC_DOANHTHU_NGANHHANG` thêm 5 cột (Bán lẻ/Bán buôn + Giá trị hàng
hỏng hủy); runner viết lại hoàn toàn (30 cột, dòng tiêu đề ngang mỗi
khối thay cho cột "Khối"); XOÁ hẳn job/domain hàng hỏng hủy riêng cũ.

**Các bước** (áp dụng cho CẢ 2 trường hợp — server CHƯA deploy gì từ bản
9.63 trở đi, HOẶC đã deploy tới bản 9.67 — không có bước dọn dẹp đặc biệt,
mọi thay đổi THÊM cột/measure, không xoá/đổi tên cột cũ nào):

1. `git pull origin main`.
2. Chạy LẠI file `deploy/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành
   hàng Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` NẾU server đã có
   job Lịch sử (`--with-history`) — file này tự `CREATE OR ALTER`, an
   toàn chạy lại nhiều lần. Đồng thời chạy lại VIEW Live
   `V_HCRC_DOANHTHU_NGANHHANG` trên `DSMART16` (xem SQL đầy đủ ở mục 2
   `báo cáo doanh thu-nhập hàng theo ngành hàng.md`) — DBA tự chạy trực
   tiếp trên server CSDL, không qua ứng dụng.
3. `node etl/scripts/seedNganhHangSync.js` (thêm `--with-history` nếu
   bước 2 có làm VIEW Lịch sử) — CẬP NHẬT (không tạo mới) 2 job "Doanh
   thu theo ngành hàng" đã có, thêm 5 measureColumns mới vào
   `MeasureColumnsJson`.
4. KHÔNG cần chạy `node etl/scripts/seedHangHongHuySync.js` nữa (file đã
   XOÁ khỏi repo) — nếu server trước đó NGẪU NHIÊN có tạo job/domain
   `hanghonghuy_nganhhang` (thực tế không có, domain này luôn rỗng vì
   chưa từng xác định được nguồn) thì không cần dọn gì, job đó (nếu có)
   chỉ đơn giản không còn script nào cập nhật — có thể xoá tay job đó
   trong etl-admin → Đồng bộ nếu muốn dọn cho sạch (KHÔNG BẮT BUỘC).
5. `node rp-server/scripts/seedNganhHangReports.js` — chạy lại cho chắc
   (idempotent, `DefinitionJson` của 2 báo cáo doanh thu không đổi ở bản
   này, chỉ runner code đổi — bước này không bắt buộc nhưng an toàn).
6. `pm2 restart hcrc-rp-server` (runner/export Excel/PDF đổi) +
   `cd rp-user && npm run build` (DataTable.jsx đổi, cần build lại bundle
   tĩnh phục vụ qua pm2/nginx).
7. Vào etl-admin → Đồng bộ → "Chạy thử" 2 job "Doanh thu theo ngành
   hàng - Live" — xác nhận đồng bộ xong không lỗi (lỗi "thiếu cột" nghĩa
   là bước 2 chưa chạy xong trên đúng CSDL).
8. Mở lại 2 báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" (web + xuất
   Excel/PDF) — kiểm tra: dòng tiêu đề ngang "Toàn hệ thống BRG"/"LFL"/
   "NSO" hiện đúng (merge hết cột), 24 cột Total/Bán lẻ/Bán buôn có số
   hợp lý, nhóm "Giá trị hàng hỏng hủy" (đỏ) có số (có thể = 0 nếu kỳ đó
   không phát sinh mã 318), "Tỷ lệ" lãi gộp mọi khối chia theo Doanh thu
   cuối (không còn chỉ riêng khối BRG).

---

## 9.67 — SỬA LẠI bản 9.63: gộp định dạng ngành hàng mới vào 2 báo cáo đã có

**Thay đổi**: xem chi tiết đầy đủ ở `VERSION.md` + `báo cáo doanh thu-nhập
hàng theo ngành hàng.md` (viết lại toàn bộ). Tóm tắt: KHÔNG còn báo cáo
thứ 3 "(BRGMART)" — định dạng mới (3 khối + Lãi gộp + hàng hỏng hủy) nay
áp dụng TRỰC TIẾP cho `bc-doanh-thu-nganhhang`/`bc-doanh-thu-nganhhang-ldtd`.

**Các bước (THAY THẾ hoàn toàn Phần 3/4 trong `deploy/Hướng dẫn triển khai
gộp — bản 9.59 đến 9.66.md` cũ — dùng file MỚI `...đến 9.67.md`):**

Xem đầy đủ ở Phần 3 (mục F-G) của `deploy/Hướng dẫn triển khai gộp — bản
9.59 đến 9.67.md`. Tóm tắt nhanh nếu server ĐÃ LỠ chạy theo hướng dẫn
"đến 9.66" cũ (tạo báo cáo `bc-doanh-thu-nganhhang-brgmart` + trang Chỉ
tiêu BRGMART riêng):

1. `git pull origin main`.
2. `node rp-server/scripts/seedNganhHangReports.js` — tự động cập nhật
   lại `bc-doanh-thu-nganhhang`/`bc-doanh-thu-nganhhang-ldtd` sang định
   dạng mới (ghi đè `DefinitionJson`, không mất Chỉ tiêu đã nhập).
3. Báo cáo `bc-doanh-thu-nganhhang-brgmart` (nếu đã lỡ tạo) giờ không
   còn script nào cập nhật nữa (đã xoá `seedNganhHangBrgReport.js`) — vào
   Hệ thống → Biểu mẫu → tab "Báo cáo", XOÁ TAY báo cáo này (không có số
   liệu khác biệt với báo cáo gốc nữa, trùng lặp).
4. Trang Chỉ tiêu "sales-targets-nganhhang-dt-brgmart" (nếu đã lỡ nhập
   dữ liệu) — dữ liệu đó GIỮ NGUYÊN trong CSDL (không bị xoá), nhưng
   KHÔNG còn trang nào đọc/ghi domain này nữa (route đã gỡ khỏi
   `etl/server.js`) — nếu có nhập `ChiTieuLaiGop` ở đó, nhập LẠI vào 1
   trong 2 trang Chỉ tiêu ĐÃ CÓ (`sales-targets-nganhhang-dt`/`-ldtd`).
5. `pm2 restart hcrc-rp-server hcrc-etl` + `cd etl-admin && npm run
   build` (route/trang Chỉ tiêu BRGMART đã gỡ khỏi menu).

## 9.66 — Xác nhận: DSMART CHƯA có nguồn dữ liệu hàng hỏng hủy (BRGMART)

**Thay đổi**: CHỈ sửa tài liệu (`báo cáo doanh thu-lãi gộp theo ngành
hàng BRGMART.md`) — KHÔNG đổi code, KHÔNG có migration CSDL.

**Các bước:** `git pull origin main` — không cần restart service nào,
không cần chạy script nào. Báo cáo BRGMART (nếu đã seed ở bản 9.63) tiếp
tục chạy bình thường, chỉ "Giá trị hàng hỏng hủy" ra `0` thay vì số thật
cho tới khi xác định được nguồn dữ liệu — xem file tài liệu mục 2 để biết
bộ SQL dò bảng gốc đã gửi người dùng/DBA.

## 9.65 — Quy ước bắt buộc: mỗi báo cáo 1 file hướng dẫn riêng + danh mục tổng hợp

**Thay đổi**: CHỈ tài liệu (`.md`) — KHÔNG đụng code/schema/migration nào,
KHÔNG cần restart service nào.

**Các bước:**
1. `git pull origin main`.
2. Không có gì khác để làm trên server — đây là tài liệu tham khảo, xem
   mục 17 `hướng_dẫn_báo_cáo.md` ("Danh mục báo cáo") để tra cứu file
   hướng dẫn riêng của từng báo cáo khi cần dựng lại/di chuyển server.

## 9.64 — Sửa lỗi THẬT: "Tỷ lệ" lãi gộp (BRGMART) phải tính trên Doanh thu CUỐI, không phải Thực đạt thô

**Thay đổi**: chỉ sửa công thức trong `rp-server/lib/nganhHangBrgRunner.js`
— KHÔNG có migration CSDL mới, KHÔNG cần chạy lại script seed nào. Báo
cáo `bc-doanh-thu-nganhhang-brgmart` CHƯA từng có số liệu thật (chờ view
`V_HCRC_HANGHONGHUY_NGANHHANG` — xem bản 9.63) nên bản này KHÔNG ảnh
hưởng số liệu đã xem/gửi cho ai.

**Các bước:**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.
3. Nếu đang triển khai GỘP CHUNG với bản 9.63 (xem `deploy/Hướng dẫn
   triển khai gộp — bản 9.59 đến 9.63.md`) — chỉ cần `git pull` 1 lần là
   đã có luôn fix này (commit sau nằm trên CÙNG nhánh `main`), không cần
   làm thêm bước riêng nào khác ngoài Phần 3 của hướng dẫn gộp đó.
4. Kiểm tra: mở báo cáo "Doanh thu, lãi gộp theo ngành hàng (BRGMART)" →
   cột "Tỷ lệ" (cụm Lãi gộp) ở khối "Toàn hệ thống BRG" PHẢI = Giá trị
   lãi gộp ÷ Doanh thu cuối × 100 (cao hơn 1 chút so với chia cho Thực
   đạt) — khối "LFL"/"NSO" vẫn chia cho Thực đạt như cũ (không đổi).

## 9.63 — Báo cáo "Doanh thu, lãi gộp theo ngành hàng" (BRGMART) theo mẫu Excel mới + "Siêu thị NSO"

**Thay đổi**: thêm bảng mới `etl.NsoStores` (an toàn — `IF OBJECT_ID(...) IS NULL`,
không ảnh hưởng bảng cũ), 1 GRANT mới, báo cáo mới RIÊNG (không đụng báo
cáo ngành hàng gốc/LDTD), 1 job đồng bộ mới, 1 trang Chỉ tiêu mới.

**Các bước:**
1. `git pull origin main`.
2. DBA chạy lại `etl-db/schema.sql` (tạo bảng `etl.NsoStores`, an toàn
   chạy lại nhiều lần) và `etl-db/grants.sql` (thêm GRANT SELECT cho
   `etl_diem_stk_reader` trên bảng mới — PHẢI chạy lại, nếu không trang
   "Siêu thị NSO" sẽ không đọc được từ `rp-server`).
3. **CẦN DBA tạo trước** view `V_HCRC_HANGHONGHUY_NGANHHANG` trên
   DSMART16 (cột `GiaTriHongHuy`/`NganhHang`/`NgayGhiNhan`, `NganhHang`
   là TÊN ngành hàng — PHẢI khớp (sau khi bỏ khoảng trắng 2 đầu) đúng 1
   trong 12 tên ngành hàng hardcode trong
   `rp-server/lib/nganhHangBrgRunner.js` — tên không khớp sẽ ra "Giá trị
   hàng hỏng hủy" = 0 cho ngành hàng đó mà không báo lỗi gì).
4. Khởi động lại `etl`, `etl-admin`, `rp-server` (3 service có đổi code).
5. Chạy job đồng bộ "Hàng hỏng hủy":
   ```
   cd etl
   node scripts/seedHangHongHuySync.js
   ```
   (tạo Sync Job mới, cron 15 phút — vào etl-admin → "Đồng bộ" bật/kiểm
   tra chạy thử nếu cần ngay không chờ tới chu kỳ).
6. Tạo báo cáo mới trong danh mục:
   ```
   cd rp-server
   node scripts/seedNganhHangBrgReport.js
   ```
7. Vào etl-admin → "Chỉ tiêu Doanh thu/Lãi gộp theo ngành hàng (BRGMART)"
   nhập `ChiTieuDoanhThu`/`ChiTieuLaiGop` theo từng ngành hàng (để trống
   Mã siêu thị — Chỉ tiêu nhập THEO TOÀN CÔNG TY, không tách chi nhánh).
8. (Nếu có siêu thị mới mở trong kỳ) — vào etl-admin → "Siêu thị NSO" →
   nhập/khai Mã Điểm siêu thị đó (mirror đúng bộ nút "Ánh xạ Điểm - STK_ID"
   — tải file mẫu, nhập Excel, sửa/thêm 1 dòng, khoá/kích hoạt, xuất,
   chọn nhiều + xoá hàng loạt). Mã Điểm KHÔNG khai ở đây MẶC ĐỊNH tính
   là LFL.
9. Vào Hệ thống → Phân quyền, gán quyền XEM báo cáo mới
   (`bc-doanh-thu-nganhhang-brgmart`) cho đúng vai trò, và gán quyền SỬA
   2 trang admin mới ("Siêu thị NSO", "Chỉ tiêu Doanh thu/Lãi gộp theo
   ngành hàng (BRGMART)") cho đúng nhóm quản lý — chưa gán sẵn, mặc định
   không ai thấy ngoài vai trò hệ thống.
10. Mở báo cáo trên rp-user, kiểm tra: đủ 3 khối "Toàn hệ thống BRG"/
    "LFL"/"NSO" × 12 ngành hàng, "Giá trị hàng hỏng hủy"/"Doanh thu cuối"
    CHỈ hiện số ở khối "Toàn hệ thống BRG" (LFL/NSO để trống "—" theo
    thiết kế, KHÔNG phải lỗi).

## 9.62 — API tra cứu voucher ĐÃ DÙNG cho đối tác ngoài (qua Endpoint realtime) + sửa lỗi khoá BARCODE còn sót

**Thay đổi**: `api-db/schema.sql` thêm 4 cột NULLABLE (an toàn chạy lại
nhiều lần, không ảnh hưởng endpoint cũ), `api-server`/`api-admin` (engine +
route + UI), 1 script mới. KHÔNG đụng gì tới 2 route `/vouchers/check`/
`redeem` cố định.

**Các bước:**
1. `git pull origin main`.
2. DBA chạy lại `api-db/schema.sql` (an toàn chạy lại nhiều lần).
3. Khởi động lại `api-server` và `api-admin`.
4. **SỬA LỖI quan trọng** — endpoint nội bộ "voucher-check" (nhân viên tra
   thủ công) đã khoá SAI theo `BARCODE` từ trước tới nay (hầu như luôn
   "không tìm thấy" trên dữ liệu thật) — chạy lại:
   ```
   cd api-server
   npm run seed:voucher-check-endpoint
   ```
5. (Nếu cần cấp cho đối tác NGOÀI tự lấy voucher đã dùng) — tạo endpoint
   mới:
   ```
   cd api-server
   npm run seed:voucher-redeemed-endpoint
   ```
   Sau đó vào api-admin → "Đối tác" → chọn đối tác → "Realtime được gọi"
   → tick `voucher-redeemed` → Lưu. Gửi đối tác file
   `api-voucher-redeemed-gui-doi-tac.md` (tài liệu riêng, đã viết sẵn).
6. (Nếu có báo cáo "Tra cứu voucher" nội bộ trên rp-user đã tạo trước đó
   bằng `rp-server/scripts/seedVoucherCheckReport.js`) — chạy lại script
   đó để cập nhật đúng cột/field mới (`BARCODE`→`CARD_ID`):
   ```
   cd rp-server
   node scripts/seedVoucherCheckReport.js
   ```
7. Gọi thử `GET /api/v1/realtime/voucher-check/<mã-quét>` (nội bộ) và/hoặc
   `GET /api/v1/realtime/voucher-redeemed/<mã-quét>` (đối tác, nếu đã cấp)
   với 1 mã ĐÃ dùng thật để xác nhận ra đúng dữ liệu.

## 9.61 — Bỏ hẳn script seed:voucher-datasource (chỉ dùng giao diện cho "Nguồn dữ liệu")

**Thay đổi**: chỉ sửa code/doc, KHÔNG có migration CSDL mới. Nếu máy chủ
đã từng chạy `npm run seed:voucher-datasource` trước đây (bản 9.59/9.60)
thì dữ liệu đã lưu trong "Nguồn dữ liệu"/"Cấu hình Voucher" GIỮ NGUYÊN,
không mất gì — chỉ bỏ hẳn CÁCH chạy script, không xoá dữ liệu.

**Các bước:**
1. `git pull origin main` → khởi động lại `api-server`.
2. Lệnh `npm run seed:voucher-datasource` KHÔNG còn tồn tại — từ nay
   dùng DUY NHẤT giao diện: "Nguồn dữ liệu" (tạo/sửa dòng DSMART16) →
   "Cấu hình Voucher" (chọn đúng dòng đó cho `default` hoặc máy chủ mới).
3. Có thể xoá các biến `VOUCHER_DSMART16_SERVER/PORT/DATABASE/USER/
   PASSWORD/ENCRYPT/TRUST_CERT` khỏi `.env` nếu đã từng điền (không còn
   gì đọc các biến này) — không bắt buộc, để lại cũng không ảnh hưởng gì.

## 9.60 — Sửa hướng dẫn thêm máy chủ DSMART mới (bản 9.59): BỎ cách qua script, CHỈ dùng giao diện

**Thay đổi**: chỉ sửa code/doc, KHÔNG có migration CSDL mới (schema bản
9.59 giữ nguyên).

**Các bước:**
1. `git pull origin main` → khởi động lại `api-server`.
2. Nếu đã LỠ chạy `seed:voucher-datasource` với
   `VOUCHER_DSMART16_CONFIG_KEY` khác `default` theo hướng dẫn bản 9.59
   (SỬA các biến `VOUCHER_DSMART16_SERVER/USER/PASSWORD` trong `.env`
   thành thông tin máy chủ khác) — kiểm tra lại `.env` đã được trả về
   ĐÚNG thông tin máy chủ `default` chưa, chạy lại
   `npm run seed:voucher-datasource` (không kèm biến CONFIG_KEY) nếu cần.
3. Thêm máy chủ DSMART mới từ nay CHỈ làm qua giao diện (xem
   `api-voucher-check-redeem.md` mục "Bước 4"): "Nguồn dữ liệu" → tạo
   dòng mới cho máy chủ đó → "Cấu hình Voucher" → "+ Tạo cấu hình mới" →
   chọn đúng dòng vừa tạo.

## 9.59 — Voucher redeem nhiều máy chủ DSMART (vd thêm chi nhánh "Fuji")

**Thay đổi**: `api-db/schema.sql` (migration tự chạy, an toàn chạy lại
nhiều lần), `api-server` (route/service/script), `api-admin` (2 trang
UI). KHÔNG ảnh hưởng app voucher/đối tác hiện tại — API `/check`,`/redeem`
cũ giữ nguyên hành vi.

**Các bước:**
1. `git pull origin main`.
2. DBA chạy lại `api-db/schema.sql` (an toàn chạy lại nhiều lần — tự
   chuyển `api.VoucherSettings` từ 1 dòng sang danh sách, giữ nguyên cấu
   hình cũ vào dòng `default`).
3. Khởi động lại `api-server` và `api-admin`.
4. (Chỉ khi cần thêm máy chủ DSMART mới, vd "Fuji") — 2 cách:
   - Script: `cd api-server`, điền `.env` các biến `VOUCHER_DSMART16_*` +
     thêm `VOUCHER_DSMART16_CONFIG_KEY=fuji` (và đổi
     `VOUCHER_DSMART16_NAME`), chạy `npm run seed:voucher-datasource`.
   - Hoặc thủ công: api-admin → "Cấu hình Voucher" → "+ Tạo cấu hình
     mới" → đặt mã (vd `fuji`) + tên (vd "Voucher redeem Fuji") + chọn
     "Nguồn dữ liệu" (đã khai trước ở trang "Nguồn dữ liệu", trỏ đúng
     DSMART16 của Fuji).
5. Vào "Đối tác" → chọn đối tác sẽ gọi server mới → nút "Cấu hình Voucher
   được gọi" → tick đúng mã (vd `fuji`) → Lưu. Thiếu bước này, đối tác
   gọi `/vouchers/fuji/check|redeem` sẽ bị `403`.
6. Báo đội app voucher: khi người dùng chọn "Fuji" trong app, gọi
   `/api/v1/vouchers/fuji/check` và `/api/v1/vouchers/fuji/redeem` (thay
   vì `/check`,`/redeem`) — request/response giữ nguyên như tài liệu cũ.
7. Gọi thử `/vouchers/fuji/check` với 1 mã thật bên server Fuji để xác
   nhận.

## 9.58 — XÁC ĐỊNH NGUYÊN NHÂN THẬT: khoảng trắng thừa trong mã kho (CHAR cố định độ dài từ DSMART)

**Thay đổi**: `rp-server/lib/reportFactsHelpers.js` — chỉ sửa code, KHÔNG
cần chạy SQL/script gì thêm. Đây nhiều khả năng là bản sửa CUỐI CÙNG cho
chuỗi lỗi "Core stock = 0 trống" — áp dụng cho MỌI domain, không riêng
`tonkho_sku`.

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Chạy lại báo cáo "Core stock = 0 (Mart)"/"(Minimart)" cho đúng chi
   nhánh đã test trước đó ("HP Hàm Tử Quan", "HP Lương Đình Của"...) — kỳ
   vọng ra DỮ LIỆU THẬT (nếu tồn kho ước tính hôm nay <= ngưỡng).

## 9.57 — "Core stock = 0": chẩn đoán sâu hơn khi domain tồn kho "trống" dù CSDL xác nhận có dữ liệu

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` — chỉ sửa code, KHÔNG
cần chạy lại script seed.

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Chạy lại báo cáo "Core stock = 0 (Mart)", chọn ĐÚNG 1 kho đã xác nhận
   có dữ liệu thật (vd "HP Hàm Tử Quan") — đọc kỹ nội dung cảnh báo mới,
   gửi lại cho IT/Claude để xác định chính xác bước tiếp theo (server/CSDL
   sai, hay lệch định dạng mã kho).

## 9.56 — "Core stock = 0": dropdown "Chi nhánh" chỉ dùng "Ánh xạ Điểm - STK_ID" cho tên

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` — chỉ sửa code, KHÔNG
cần chạy lại script seed.

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Mở lại dropdown "Chi nhánh" — tên hiện ra giờ CHỈ theo đúng `TenSieuThi`
   đã khai trong "Ánh xạ Điểm - STK_ID". Nếu thấy mã kho thô (chưa ra tên)
   hoặc tên trùng lặp 2 dòng — vào etl-admin → "Ánh xạ Điểm - STK_ID" bổ
   sung/rà soát lại dòng tương ứng (không phải lỗi code).

## 9.55 — "Core stock = 0": sửa lỗi dropdown "Chi nhánh" hiện mã kho thay vì tên

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` — chỉ sửa code, KHÔNG
cần chạy lại script seed (khác bản 9.54).

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Mở lại dropdown "Chi nhánh" ở báo cáo "Core stock = 0 (Mart)"/"(Minimart)"
   — các dòng trước đây hiện mã kho (vd "12511") phải đổi sang tên siêu
   thị thật (nếu kho đó đã có `TenChiNhanh` ở domain `banhang_sku`).

## 9.54 — "Core stock = 0": dropdown "Chi nhánh" tự lọc đúng Mart/Minimart

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js`,
`rp-server/routes/reports.js`, `rp-server/scripts/seedCoreZeroStockReports.js`.

**⚠️ BẮT BUỘC chạy lại script seed sau khi deploy code** (khác các bản vá
code thuần trước đó — lần này DefinitionJson cũ đã lưu trong CSDL cần ghi
đè lại optionsSource mới):

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Chạy LẠI script seed (an toàn chạy lại nhiều lần, khớp theo ReportId để
   UPDATE):
   ```
   cd rp-server && node scripts/seedCoreZeroStockReports.js
   ```
3. Vào báo cáo "Core stock = 0 (Mart)"/"(Minimart)" trên rp-user, mở
   dropdown "Chi nhánh" — kiểm tra chỉ còn hiện đúng chi nhánh thuộc loại
   điểm tương ứng (không còn lẫn Mart/Minimart).

## 9.53 — "Core stock = 0": cột "Tên kho" cũng ưu tiên lấy từ "Ánh xạ Điểm - STK_ID"

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` — chỉ sửa code, KHÔNG
cần chạy SQL/VIEW/job gì mới (dùng lại đúng dữ liệu "Ánh xạ Điểm - STK_ID"
đã khai ở bản 9.52).

**Các bước:**
1. `git pull origin main` → khởi động lại `rp-server`.
2. Không cần làm gì thêm nếu đã khai `TenSieuThi` sẵn trong "Ánh xạ Điểm -
   STK_ID" cho các mã Điểm liên quan — cột "Tên kho" tự động hiện tên đó.

## 9.52 — "Core stock = 0": dùng LẠI "Ánh xạ Điểm - STK_ID" (LoaiChuoi) khi domain chain chưa đồng bộ kho

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` — chỉ sửa code, KHÔNG
cần chạy SQL/VIEW/job gì mới.

**Các bước:**
1. `git pull origin main` (hoặc kéo lại bản deploy mới) → khởi động lại
   `rp-server`.
2. Vào etl-admin → **"Ánh xạ Điểm - STK_ID"** → với mỗi siêu thị đang bị
   báo "KHÔNG có kho nào thuộc loại điểm MART/MINIMART" (vd các "Cửa hàng
   HaproFood..."), tìm đúng dòng mã Điểm của siêu thị đó (tạo mới nếu
   chưa có, điền `MaStkMoi` = đúng mã kho/STK_ID) → khai cột **LoaiChuoi**
   = `MART` hoặc `MINIMART` cho đúng → Lưu.
3. Chạy lại báo cáo "Core stock = 0 (Mart)"/"(Minimart)" cho đúng siêu thị
   vừa khai — cảnh báo "chain" phải hết, báo cáo đi tiếp sang bước kiểm
   tra dữ liệu tồn kho (nếu `tonkho_sku` cũng đã có dữ liệu cho đúng kho
   đó thì ra báo cáo bình thường).

## 9.51 — KHẨN: Cấp quyền CSDL còn thiếu cho "Core stock = 0"/"Cảnh báo hàng tồn"

**Thay đổi**: `etl-db/grants.sql` (thêm dòng GRANT còn thiếu cho
`etl.StockAlertThresholds` — dòng của `etl.CoreItemList` đã có sẵn từ
trước, chỉ chưa được chạy lại trên CSDL thật).

**⚠️ KHÔNG PHẢI deploy code bình thường — đây là việc DBA/người quản trị
SQL Server cần chạy TRỰC TIẾP trên CSDL `HCRC_ETL`:**
```sql
USE HCRC_ETL;
GRANT SELECT ON etl.CoreItemList TO etl_diem_stk_reader;
GRANT SELECT ON etl.StockAlertThresholds TO etl_diem_stk_reader;
```

**Các bước:**
1. Chạy 2 dòng SQL trên trực tiếp trên CSDL `HCRC_ETL` (dùng tài khoản có
   quyền GRANT, vd `sa`/tài khoản quản trị).
2. (Tuỳ chọn, để chắc chắn ngay lập tức) khởi động lại `rp-server`.
3. Chạy lại báo cáo "Core stock = 0" — cảnh báo lỗi kết nối phải biến mất.
4. `git pull origin main` để lấy bản cập nhật `etl-db/grants.sql` (ghi lại
   đúng hiện trạng quyền, không bắt buộc chạy gì thêm vì đã chạy tay ở
   bước 1).

## 9.50 — Danh sách hàng Core: phân trang (sửa treo trình duyệt)

**Thay đổi**: `etl-admin/src/pages/CoreItemListPage.jsx` (phân trang phía
client, 200 dòng/trang — KHÔNG đổi API/backend).

**Các bước triển khai:**
1. `git pull origin main`.
2. Build lại `etl-admin` (`npm run build`).
3. Kiểm tra: trang "Danh sách hàng Core" mở mượt, có nút "Trang trước"/
   "Trang sau" khi danh sách trên 200 dòng.

## 9.49 — Core stock = 0: phát hiện lỗi kết nối riêng cho báo cáo này

**Thay đổi**: `rp-server/lib/coreItemList.js` (ghi lỗi qua `logWarn` +
`getLastLoadError()`), `rp-server/lib/coreZeroStockRunner.js` (tách rõ
cảnh báo "lỗi kết nối" khác "chưa upload").

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server`.
3. Chạy lại báo cáo "Core stock = 0 (Mart)" — đọc dòng ⚠️ mới:
   - Nếu báo **lỗi kết nối** → **KIỂM TRA NGAY** `.env` của `rp-server`:
     `ETL_DIEM_STK_SERVER`/`ETL_DIEM_STK_PORT`/`ETL_DIEM_STK_DATABASE` có
     trỏ ĐÚNG server/database (HCRC_ETL) nơi chạy `etl-db/schema.sql` bản
     9.46 và nơi admin upload file Core không — sửa `.env` cho khớp rồi
     khởi động lại `rp-server`.
   - Nếu vẫn báo "chưa có danh sách Core" (không phải lỗi kết nối) → quay
     lại kiểm tra domain `chainDomain`/mã kho như hướng dẫn bản 9.48.

## 9.48 — Báo cáo "Core stock = 0": giải thích rõ lý do khi trống

**Thay đổi**: `rp-server/lib/coreZeroStockRunner.js` (thêm `warnings` giải
thích đang chặn ở bước nào trong 6 bước lọc — KHÔNG cần sửa frontend, trang
báo cáo đã tự hiện `result.warnings` sẵn có từ trước).

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server`.
3. Chạy lại báo cáo "Core stock = 0 (Minimart)" đang trống — đọc dòng ⚠️
   hiện ra ngay trên trang để biết chính xác nguyên nhân.

## 9.47 — "Top bán chạy đang tồn kho = 0": chọn Top 50/Top 100/Tất cả khi gửi email

**Thay đổi**: `rp-server/scripts/seedTopZeroStockReport.js` (thêm option
"Tất cả"), `rp-server/lib/topSellingZeroStockRunner.js` (xử lý `topLimit
==='all'`), `rp-user/.../EmailSchedulesPage.jsx` (dropdown thật cho filter
`select` có `options`, thay ô nhập chữ tự do).

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server`.
3. Trên server rp-server, chạy:
   ```
   node rp-server/scripts/seedTopZeroStockReport.js
   ```
   (cập nhật `DefinitionJson` — thêm lựa chọn "Tất cả" vào filter "Số lượng
   hiển thị").
4. Build lại `rp-user` (`npm run build`).
5. Kiểm tra: Hệ thống → Lịch gửi email báo cáo → chọn báo cáo "Top bán chạy
   đang tồn kho = 0" → ô "Số lượng hiển thị (mỗi chi nhánh)" hiện dropdown
   thật với 3 lựa chọn Top 50/Top 100/Tất cả.

## 9.46 — Danh sách hàng Core: khai theo từng kho (Mã kho/Mã điểm)

**Thay đổi**: `etl-db/schema.sql` (ĐỔI cấu trúc `etl.CoreItemList`, XOÁ
dữ liệu Core cũ khi migrate), `rp-server/lib/coreItemList.js` +
`lib/coreZeroStockRunner.js` (so khớp theo kho), `etl/lib/coreItemListImport.js`
(nhận cả tên cột/sheet tiếng Anh cũ VÀ tiếng Việt trong file thật người
dùng, nâng giới hạn dòng/sheet), `etl/routes/admin/coreItemList.js` +
`etl-admin/src/pages/CoreItemListPage.jsx` (cột mới).

**⚠️ CẢNH BÁO QUAN TRỌNG** — bước 1 dưới đây XOÁ SẠCH toàn bộ danh sách
Core hiện có (cấu trúc cũ không có Mã kho, không map được sang cấu trúc
mới) — BẮT BUỘC có sẵn file Core mới (có cột Mã kho/Mã hàng, vd file thật
người dùng đang dùng) TRƯỚC khi chạy bước 1, và upload lại NGAY ở bước 4,
nếu không báo cáo "Core stock = 0" sẽ tạm trống cho tới khi upload lại.

**Các bước triển khai:**
1. Trên CSDL HCRC_ETL, chạy lại `etl-db/schema.sql` (hoặc riêng đoạn
   migrate `etl.CoreItemList` — tìm `IF COL_LENGTH('etl.CoreItemList',
   'MaKho') IS NULL`) — XOÁ SẠCH dữ liệu Core cũ, đổi cấu trúc bảng.
2. `git pull origin main`.
3. Khởi động lại `rp-server` + `etl` (áp dụng code mới).
4. Vào etl-admin → "Danh sách hàng Core" → upload LẠI file Core đầy đủ
   (có thể dùng NGUYÊN file thật đang dùng hàng tháng — hệ thống giờ nhận
   cả tên cột tiếng Việt "Mã hàng"/"Mã kho"/... và tên sheet ngắn
   "Mart"/"Mini", không cần đổi tên cột/sheet trước khi upload).
5. Build lại `etl-admin` (`npm run build`) — cột mới (Mã kho/Mã điểm/Mã
   NCC/Nhà cung cấp/Luồng giao hàng) + ô lọc theo Mã kho.
6. Kiểm tra: báo cáo "Core stock = 0" (cả Mart/Minimart) chạy ra đúng số
   liệu theo từng kho (1 mã hàng là Core ở kho A nhưng KHÔNG hiện ở kho B
   cùng loại điểm nếu kho B không khai Core cho mã đó).

## 9.45 — KHẨN: sửa lỗi 500 báo cáo tồn kho khi lọc "Tất cả" chi nhánh

**Thay đổi**: `rp-server/lib/reportFactsHelpers.js` (CHIA NHỎ `entityCodes`
thành nhiều lượt query ≤1900 mã/lượt, gộp kết quả — tránh vượt giới hạn
2100 tham số/câu lệnh của SQL Server). KHÔNG đổi file nào khác — các
runner gọi 4 hàm này (`topSellingZeroStockRunner.js`/
`coreZeroStockRunner.js`/`stockThresholdRunner.js`/`stockAlertRunner.js`)
giữ nguyên, không cần sửa.

**Các bước triển khai (làm NGAY, đang lỗi 500 trên server):**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (áp dụng `reportFactsHelpers.js` mới) —
   KHÔNG cần build lại frontend nào, KHÔNG cần chạy script seed nào (chỉ
   sửa cách query, không đổi DefinitionJson/schema).
3. Kiểm tra lại: báo cáo "Top bán chạy đang tồn kho = 0" lọc "Tất cả" chi
   nhánh + Top 100 chạy được bình thường, không còn lỗi 500.

## 9.44 — Cột STT + căn giữa toàn hệ thống + sắp xếp mã ngành hàng tăng dần

**Thay đổi**: `rp-server/lib/exportExcel.js` (căn giữa cột TT, trước đây
canh phải theo mọi cột số), `rp-user/src/components/DataTable.jsx` (căn
giữa cột TT trên web, trước đây không xử lý gì), `rp-server/lib/reportCellFormat.js`
(hàm `assignSttIfPresent()` MỚI dùng chung, rút từ `compositeReportRunner.js`),
`rp-server/lib/reportRunner.js` + `lib/purchaseOrderRunner.js` (gọi hàm trên
cho nhánh `directDb`/`purchaseOrder`, trước đây 2 nhánh này không đánh số
TT), `rp-server/lib/compositeReportRunner.js` (thêm `definition.sortBy` cho
nhánh phẳng không `groupBy`), `rp-server/lib/coreZeroStockRunner.js` +
`stockThresholdRunner.js` + `stockAlertRunner.js` + `topSellingZeroStockRunner.js`
(thêm cột TT cố định), `rp-server/scripts/seedPurchaseOrderReports.js` +
`seedTonKhoChiTietReport.js` + `seedNganhHangReports.js` (khai cột
`{key:'stt'}` + `sortBy` trong `DefinitionJson`).

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (áp dụng toàn bộ thay đổi lib/ ở trên).
3. Build lại `rp-user` (`npm run build`) — DataTable.jsx căn giữa cột TT.
4. Trên server rp-server, chạy lại 3 script seed (cập nhật `DefinitionJson`
   — thêm cột TT + sắp xếp mã ngành hàng, KHÔNG cần đồng bộ lại dữ liệu):
   ```
   node rp-server/scripts/seedPurchaseOrderReports.js
   node rp-server/scripts/seedTonKhoChiTietReport.js
   node rp-server/scripts/seedNganhHangReports.js
   ```
5. Kiểm tra: mọi báo cáo nhóm "Mua hàng" + 3 báo cáo ngành hàng + 4 báo
   cáo tồn kho (Core tồn=0/Tồn kho theo ngưỡng/Cảnh báo hàng tồn/Top bán
   chạy đang tồn kho=0) đều có cột "TT" căn giữa trên web/Excel/PDF; báo
   cáo "Doanh thu theo ngành hàng"/"Nhập hàng theo ngành hàng"/"(LDTD)"
   sắp xếp đúng mã ngành hàng từ thấp đến cao.

## 9.43 — Chuyển nhóm ngành hàng + báo cáo LDTD + Top 50/100 + Báo cáo Tồn kho mới

**Thay đổi**: `rp-server/scripts/seedNganhHangReports.js` (menuCode mặc
định + báo cáo LDTD mới), `etl/server.js`/`roles.js`/`etl-admin` (trang
Chỉ tiêu LDTD mới), `rp-server/lib/topSellingZeroStockRunner.js` +
`scripts/seedTopZeroStockReport.js` (filter Top 50/100), `rp-server/lib/reportEngine.js`
(2 cơ chế filter mới dùng chung mọi báo cáo `directDb`), 3 file MỚI:
`deploy/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql`,
`etl/scripts/seedTonKhoChiTietSync.js`, `rp-server/scripts/seedTonKhoChiTietReport.js`.

**Các bước triển khai:**
1. Trên DSMART16, DBA chạy `deploy/Thiết lập VIEW Tồn kho Chi tiết theo
   SKU (DSMART16).sql` — kiểm tra 2 câu `SELECT TOP 20` cuối file (đặc
   biệt chú ý thời gian chạy — VIEW dùng `OUTER APPLY`, có thể chậm nếu
   danh mục hàng lớn).
2. `git pull origin main`.
3. Trên server ETL, chạy:
   ```
   node etl/scripts/seedTonKhoChiTietSync.js
   ```
4. Khởi động lại `etl` (2 router Chỉ tiêu LDTD mới) và `rp-server` (áp
   dụng `topSellingZeroStockRunner.js`/`reportEngine.js` mới).
5. Build lại `etl-admin` (`npm run build`) — trang "Chỉ tiêu Doanh thu
   theo ngành hàng (LDTD)" mới.
6. Trên server rp-server, chạy:
   ```
   node rp-server/scripts/seedNganhHangReports.js     (chuyển 2 báo cáo ngành
                                                        hàng cũ sang Mua hàng +
                                                        tạo báo cáo LDTD mới)
   node rp-server/scripts/seedTopZeroStockReport.js    (thêm filter Top 50/100)
   node rp-server/scripts/seedTonKhoChiTietReport.js   (tạo báo cáo Tồn kho mới)
   ```
7. Build lại `rp-user` (`npm run build`) — ô nhập số cho filter "điều kiện
   lớn hơn/nhỏ hơn" mới.
8. Vào etl-admin → "Chỉ tiêu Doanh thu theo ngành hàng (LDTD)" nhập Chỉ
   tiêu (để trống MaSieuThi, điền MaNganhHang).
9. Vào rp-user (Hệ thống → Phân quyền) gán quyền xem báo cáo LDTD mới +
   báo cáo "Tồn kho" mới.
10. Kiểm tra: 2 báo cáo ngành hàng cũ đã chuyển sang menu "Mua hàng"; báo
    cáo LDTD mới hiện đúng Chỉ tiêu riêng; "Top bán chạy đang tồn kho = 0"
    có filter Top 50/100 hoạt động đúng; báo cáo "Tồn kho" mới lọc đúng
    ngành hàng/siêu thị/NCC/kênh mua + điều kiện lớn hơn/nhỏ hơn.

## 9.42 — Màu header bản 9.40 cho mọi báo cáo phẳng

**Thay đổi**: `rp-server/lib/exportExcel.js` + `rp-server/lib/exportPdf.js`
(header fill cho báo cáo không `columnGroups`) + `rp-server/scripts/seedLdtdHcrcReports.js`
(cờ `legacyPdfColors: true` cho 4 báo cáo LDTD/HCRC) +
`rp-user/src/components/DataTable.jsx` + `rp-user/src/components/ReportBody.jsx`
(prop `isReport`).

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (áp dụng Excel/PDF mới + cờ `legacyPdfColors`).
3. Chạy `node rp-server/scripts/seedLdtdHcrcReports.js` — BẮT BUỘC, để ghi
   cờ `legacyPdfColors: true` mới vào `DefinitionJson` đã lưu của 4 báo cáo
   LDTD/HCRC (nếu bỏ qua bước này, PDF 4 báo cáo đó sẽ đổi SANG màu mới
   ngoài ý muốn, vì mặc định `exportPdf.js` đã đảo thành bảng corporate).
4. Build lại `rp-user` (`npm run build`) — áp dụng màu header web mới.
5. Kiểm tra: mở 1 báo cáo phẳng bất kỳ (vd Mua hàng/báo cáo theo ngành
   hàng) trên web → header navy nhạt; xuất Excel/PDF → cùng màu. Mở báo
   cáo "Doanh thu cuối ngày LDTD/HCRC" (gốc + Thành viên) → web/Excel VẪN
   màu corporate bản 9.40 (không đổi); xuất PDF → VẪN màu cũ (xanh
   lá/vàng gold, CHƯA đổi).

## 9.41 — Báo cáo Doanh thu/Nhập hàng theo ngành hàng + Chỉ tiêu toàn công ty

**Thay đổi**: `rp-server/lib/compositeReportRunner.js` (thêm `preFilter`/
`block.remapEntityCode`, opt-in), `rp-server/scripts/seedNganhHangReports.js`
(mới, 2 định nghĩa báo cáo), `etl/lib/salesTargetsImport.js` (shape
"generic" hỗ trợ chỉ tiêu toàn công ty), `etl/routes/admin/salesTargets.js`
+ `etl/server.js` (2 router mới), `etl-admin` (2 trang + nav + quyền),
`etl/scripts/seedNganhHangSync.js` (mới, job đồng bộ — đã có từ trước),
2 VIEW mới trên `DSMART16`/`DSMART16_EOM` (xem file SQL riêng).

**Các bước triển khai:**
1. Đã chạy xong trên server DSMART16 thật (DBA/IT, người dùng xác nhận):
   - VIEW Live: `V_HCRC_DOANHTHU_NGANHHANG`/`V_HCRC_NHAPHANG_NGANHHANG`
     trên `DSMART16` (xem `bc-don-dat-hang.md`/báo cáo ngành hàng.md mục 2).
   - VIEW Lịch sử: `deploy/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành
     hàng Lịch sử (DSMART16_EOM).sql` trên `DSMART16_EOM` — ĐÃ XÁC NHẬN
     chạy đúng (kết quả SELECT TOP 20 hợp lý, tên ngành hàng Unicode đúng).
2. `git pull origin main`.
3. Trên server ETL, chạy:
   ```
   node etl/scripts/seedNganhHangSync.js --with-history
   ```
   (tạo 2 job Live + 2 job Lịch sử — script tự kiểm tra VIEW/cột trước khi
   ghi, dừng báo lỗi rõ nếu thiếu điều kiện).
4. Khởi động lại `etl` (áp dụng 2 router/2 MenuCode mới
   `sales-targets-nganhhang-dt`/`-nh`) và `rp-server` (áp dụng
   `compositeReportRunner.js` mới).
5. Build lại `etl-admin` (`npm run build`) — 2 trang "Chỉ tiêu Doanh
   thu/Nhập hàng theo ngành hàng" mới trong menu.
6. Trên server rp-server, chạy:
   ```
   node rp-server/scripts/seedNganhHangReports.js
   ```
   (tạo 2 báo cáo `bc-doanh-thu-nganhhang`/`bc-nhap-hang-nganhhang` vào
   menu `reports-kinh-doanh`).
7. Vào etl-admin → Đồng bộ → "Chạy thử" 4 job vừa tạo, xác nhận không lỗi.
8. Vào etl-admin → "Chỉ tiêu Doanh thu/Nhập hàng theo ngành hàng" → nhập
   chỉ tiêu (để TRỐNG MaSieuThi, điền MaNganhHang = đúng DEPT_ID).
9. Vào rp-user (Hệ thống → Phân quyền) gán quyền xem 2 báo cáo mới cho
   đúng vai trò.
10. Kiểm tra: mở 2 báo cáo mới trên web — mỗi dòng 1 ngành hàng, bộ lọc
    "Chi nhánh" hoạt động (không chọn = tổng hệ thống), cột Chỉ tiêu
    không đổi khi lọc chi nhánh (đúng ý "toàn công ty"), cột Cùng kỳ năm
    trước có số liệu sau khi đồng bộ job Lịch sử.

## 9.40 — Đổi màu báo cáo (Excel/web/email) sang bảng "kiểu báo cáo tài chính quốc tế"

**Thay đổi**: `rp-server/lib/reportCellFormat.js` (thêm bảng màu mới song
song bảng cũ) + `rp-server/lib/exportExcel.js` + `rp-server/lib/emailBodyRenderer.js`
(dùng bảng mới) + `rp-user/src/lib/reportGroupColors.js` (web). **KHÔNG
đổi** `rp-server/lib/exportPdf.js` — PDF vẫn giữ nguyên màu cũ.

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (áp dụng Excel/email mới).
3. Build lại `rp-user` (`npm run build`) — áp dụng màu mới trên web.
4. Kiểm tra: mở báo cáo "Doanh thu Realtime..."/báo cáo cuối ngày trên
   web → màu navy/vàng đồng/xám mới; xuất Excel → cùng màu mới; xuất PDF
   → VẪN màu cũ (xanh lá/vàng/cam/tím, chưa đổi); gửi thử email báo cáo
   (nếu có lịch gửi) → body email màu mới.

## 9.39 — Sửa cột "TT" trống trên web (báo cáo doanh thu + Dashboard)

**Thay đổi**: chỉ sửa `rp-server/lib/compositeReportRunner.js` (backend),
không đổi CSDL/Excel/PDF.

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (`pm2 restart hcrc-rp-server` hoặc tương
   đương).
3. Kiểm tra: mở báo cáo "Doanh thu Realtime HCRC (Thành viên)" (hoặc bất
   kỳ báo cáo/tile Dashboard nào có cột "TT") trên web — cột "TT" phải
   hiện số 1,2,3... theo từng nhóm, trống đúng ở dòng "Tổng cộng", khớp
   với bản Excel/PDF đã xuất trước đó.

## 9.38 — Nút "Khoá"/"Kích hoạt" cho "Ánh xạ Điểm - STK_ID" (etl-admin)

**Thay đổi**: `etl-db/schema.sql` (thêm cột `IsActive`, tự ALTER an toàn
chạy lại) + `etl/routes/admin/diemStkMapping.js` (route mới) +
`rp-server/lib/diemStkMapping.js` (lọc `WHERE IsActive = 1`) +
`etl-admin/src/pages/DiemStkMappingPage.jsx` (nút + cột trạng thái).

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` trên CSDL `HCRC_ETL` (tự thêm cột
   `IsActive`, an toàn chạy lại nhiều lần — mọi dòng cũ mặc định
   `IsActive=1`, không đổi hành vi báo cáo hiện có).
3. Khởi động lại `etl` VÀ `rp-server` (cả 2 đều đọc/ghi bảng này).
4. Build lại `etl-admin` (`npm run build`).
5. Kiểm tra: trang "Ánh xạ Điểm - STK_ID" → mỗi dòng có thêm nút
   "Khoá"/"Kích hoạt" — bấm "Khoá" 1 dòng rồi kiểm tra báo cáo liên quan
   (vd composite LDTD/HCRC, Core stock=0) không còn lấy dữ liệu của mã
   Điểm đó; bấm "Kích hoạt" lại thì có dữ liệu trở lại ngay, không mất
   cấu hình MaStkCu/MaStkMoi/BuId.

## 9.37 — Thêm ô tìm kiếm người dùng ở trang Phân quyền (rp-user)

**Thay đổi**: chỉ sửa `rp-user/src/modules/system/permissions/UsersPage.jsx`
(giao diện, không đổi API/CSDL).

**Các bước triển khai:**
1. `git pull origin main`.
2. Build lại `rp-user` (`npm run build`).

## 9.36 — Báo cáo bc-ton-kho-0: thêm cột "Tồn kho hôm qua" + "Bán hôm nay"

**Thay đổi**: `rp-server/lib/topSellingZeroStockRunner.js` (backend —
chỉ thêm 2 cột hiển thị, không đổi công thức/CSDL) + tài liệu
`bc-ton-kho-0.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `rp-server` (`pm2 restart hcrc-rp-server` hoặc tương
   đương — route/logic chạy trong tiến trình Node, cần nạp lại code).
3. Kiểm tra: mở lại báo cáo "Top bán chạy đang tồn kho = 0" → phải thấy
   thêm 2 cột "Tồn kho hôm qua" và "Bán hôm nay" trước cột "Tồn kho hiện
   tại", đúng công thức `Tồn kho hiện tại = Tồn kho hôm qua − Bán hôm
   nay`.

## 9.35 — Sửa tài liệu bc-ton-kho-0.md: VIEW tồn kho dùng đúng bảng STK_INFO

**Thay đổi**: chỉ sửa `bc-ton-kho-0.md` — không có bước triển khai server
nào, chỉ `git pull`.

## 9.34 — Sửa tài liệu bc-ton-kho-0.md

**Thay đổi**: chỉ sửa `bc-ton-kho-0.md` (tài liệu), không đổi code —
không cần bước triển khai nào trên server, chỉ `git pull` để có bản tài
liệu mới nhất.

## 9.33 — Sửa lỗi thật: mobile không thấy "Tài khoản của tôi" khi menu dài

**Thay đổi**: `etl-admin/src/styles.css` + `api-admin/src/styles.css` +
`rp-user/src/styles.css` (chỉ CSS, không đổi JS/schema CSDL).

**Các bước triển khai:**
1. `git pull origin main`.
2. Build lại CẢ 3 frontend (`npm run build` ở `etl-admin`, `api-admin`,
   `rp-user`).

## 9.32 — Thêm "Xuất Excel" danh sách job đồng bộ

**Thay đổi**: `etl/lib/syncJobsImport.js` + `etl/routes/admin/syncJobs.js`
(backend) + `etl-admin/src/pages/SyncJobsPage.jsx` (giao diện).

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `etl` (nạp route mới).
3. Build lại `etl-admin` (`npm run build`).

## 9.31 — Sửa cách dùng `addThanhVienStore.js`: gõ thông tin trong file, không qua tham số dòng lệnh

**Thay đổi**: sửa `etl/scripts/addThanhVienStore.js` (KHÔNG đổi file nào
khác, KHÔNG đổi schema CSDL).

**Cách dùng MỚI (thay bản 9.30):**
1. `git pull origin main`.
2. Mở `etl/scripts/addThanhVienStore.js`, sửa object `STORE` ở đầu file
   (name/server — xem mẫu comment sẵn trong file).
3. Chạy: `cd etl && node scripts/addThanhVienStore.js` (không còn tham số
   dòng lệnh).

## 9.30 — Script thêm 1 siêu thị Thành viên mới

**Thay đổi**: thêm mới `etl/scripts/addThanhVienStore.js` (KHÔNG sửa file
nào khác, KHÔNG đổi schema CSDL).

**Các bước triển khai:**
1. `git pull origin main`.
2. KHÔNG cần restart gì (script chạy tay khi cần, không phải code chạy
   nền) — dùng ngay khi có siêu thị mới: `cd etl && node
   scripts/addThanhVienStore.js "Tên siêu thị" "IP server"` (sau khi đã
   chạy VIEW+etl_reader tại máy chủ đó, xem VERSION.md bản 9.30).

## 9.29 — Sửa lỗi thật: job Lịch sử (DSMART16_EOM) kẹt lại do "trùng khoá UNIQUE" lặp lại

**Thay đổi**: `etl/lib/upsert.js` + `etl/lib/tableSyncEngine.js` (sửa lỗi
dữ liệu/logic, KHÔNG đổi schema CSDL, KHÔNG cần DBA chạy lại VIEW).

**Các bước triển khai:**
1. `git pull origin main`.
2. Restart `etl` (data-fix, nạp code mới) — `pm2 restart hcrc-etl`.
3. KHÔNG cần làm gì thêm — job "Đơn đặt hàng - nhập hàng - Lịch sử
   (DSMART16_EOM)" sẽ TỰ chạy tiếp từ watermark hiện tại ở lượt cron kế
   tiếp (hàng ngày 3h sáng), hoặc bấm "Chạy thử" ngay trong etl-admin →
   Đồng bộ nếu muốn thấy tiến độ sớm hơn. Theo dõi qua etl-admin → Log,
   hoặc chạy lại 2 câu SQL so sánh theo năm (đã gửi người dùng trong lúc
   debug) để xem tiến độ.

**Bối cảnh lỗi (để tham khảo nếu gặp lại)**: nguồn `STRANS_YYYYMM` có
dòng trùng `(TRANS_NUM, IDX)` thật (QTY/AMOUNT khác nhau — giao dịch bị
sửa ghi thêm dòng mới) — job lỗi "Violation of UNIQUE KEY constraint
UX_ReportFacts_Source_Domain_Entity_Date" lặp lại vô thời hạn do 2 dòng
trùng khoá rơi vào 2 lô trích xuất khác nhau. Nay MERGE tự phục hồi bằng
cách chia đôi lô + thử lại khi gặp lỗi này, không còn chặn tiến độ job.

## 9.28 — Sửa bước 6 của bản 9.27: "Chạy thử" KHÔNG đủ để bù dữ liệu 130/330 cũ

**Người dùng báo cáo**: sau khi làm đủ 6 bước deploy bản 9.27 (kể cả bấm
"Chạy thử" lại 2 job `don_dat_hang`), báo cáo lọc kênh mua theo mã
`130`/`330` VẪN CHƯA RA DỮ LIỆU CŨ. Nguyên nhân: "Chạy thử" chỉ gọi
`run-now` → chạy ĐÚNG job như cron, vẫn lọc `WHERE UpdatedAt >= watermark`
— watermark (`etl.SyncState.LastSyncedAt`) của 2 job này đã chạy qua các
mốc QUÁ KHỨ từ lâu, bấm "Chạy thử" không tự lùi watermark lại.

**Thay đổi**: thêm `etl/scripts/resyncDonDatHangWatermark.js` — reset
`LastSyncedAt` về EPOCH cho 2 job domain `don_dat_hang`, KHÔNG xoá dữ liệu
cũ (dữ liệu `133`/`333` đã đồng bộ vẫn đúng).

**Các bước làm bù (chỉ cần làm 1 lần, SAU khi đã làm đủ 6 bước bản 9.27 —
không cần làm lại 6 bước đó):**
1. `git pull origin main`.
2. `cd etl && node scripts/resyncDonDatHangWatermark.js` (xem trước, không
   đổi gì) — kiểm tra đúng tên 2 job hiện ra.
3. `node scripts/resyncDonDatHangWatermark.js --confirm` (thực sự reset
   watermark). **LƯU Ý — phải đứng đúng trong thư mục `etl/` khi chạy**
   (script đọc `.env` theo thư mục hiện tại, KHÔNG theo đường dẫn truyền
   vào `node`) — xem thêm bài học dotenv/cwd đã gặp khi chạy
   `seedPurchaseOrderReports.js`.
4. Vào etl-admin → Đồng bộ → bấm "Chạy thử" lại CẢ 2 job domain
   `don_dat_hang` (hoặc chờ job tự chạy theo lịch) — lần này job sẽ quét
   lại TOÀN BỘ nguồn, bù đúng các đơn `130`/`330` còn thiếu. Job "Lịch sử"
   quét lại toàn bộ có thể mất VÀI GIỜ — theo dõi qua etl-admin → Log.

## 9.27 — Thêm mã giao dịch 130/330 + bộ lọc "Kênh mua" cho 6 báo cáo Mua hàng

**Thay đổi**: `rp-server/lib/purchaseOrderRunner.js` +
`rp-server/scripts/seedPurchaseOrderReports.js` +
`rp-user/src/components/FilterForm.jsx` (code) + 2 file VIEW SQL ở
`deploy/` (CẦN DBA CHẠY LẠI — xem bước 2 dưới đây, KHÁC các bản trước chỉ
cần `git pull`).

**Các bước triển khai (làm 1 lần, THEO ĐÚNG THỨ TỰ):**
1. `git pull origin main`.
2. **DBA chạy lại NGUYÊN VĂN** 2 file sau (an toàn chạy lại nhiều lần,
   dùng `CREATE OR ALTER`):
   - `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh (DSMART16 trung
     tâm).sql` trên CSDL `DSMART16`.
   - `deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql` trên
     CSDL `DSMART16_EOM`.
3. Khởi động lại `rp-server` để nạp code mới.
4. Chạy `node rp-server/scripts/seedPurchaseOrderReports.js` (có `.env`
   kết nối đúng CSDL RP) để cập nhật bộ lọc "Kênh mua" + `transCode` mới
   cho 6 báo cáo trong `app.ReportCatalog` (script AN TOÀN chạy lại nhiều
   lần, khớp theo ReportId để UPDATE, không tạo trùng).
5. Build lại `rp-user` (`npm run build`) để nạp giao diện bộ lọc mới +
   ghi chú giải thích.
6. **QUAN TRỌNG — bù dữ liệu cũ bị bỏ sót**: vào etl-admin → Đồng bộ →
   "Chạy thử" lại CẢ 2 job domain `don_dat_hang` ("Đơn đặt hàng - nhập
   hàng (DSMART16)" và "...Lịch sử (DSMART16_EOM)") — dữ liệu mang mã
   `130`/`330` TRƯỚC ĐÂY chưa từng được đồng bộ (VIEW cũ loại bỏ hẳn,
   không phải lỗi job), job cần chạy lại mới quét ra được.

**Lưu ý khi dùng**: không chọn gì ở bộ lọc "Kênh mua" mới = hiện CẢ 2 kênh
gộp chung như hành vi cũ, không ảnh hưởng số liệu đã quen dùng.

## 9.26 — Sửa lỗi job Lịch sử lặp lại vô thời hạn + thu gọn đăng nhập + sửa bấm mở lịch

**Thay đổi**: `etl/lib/upsert.js` + `etl/jobs/runSync.js` (sửa lỗi dữ
liệu, KHÔNG đổi schema CSDL) + 3×`LoginPage.jsx`/`styles.css` (giao diện
đăng nhập) + 3×`DateInput.jsx` (sửa bấm mở lịch). KHÔNG đổi biến môi
trường.

**Các bước triển khai:**
1. `git pull origin main`.
2. Khởi động lại `etl` để nạp code sửa lỗi ghi dữ liệu + watermark tạm
   (QUAN TRỌNG — đây là phần sửa lỗi dữ liệu thật, nên làm SỚM).
3. Build lại 3 frontend: `npm run build` ở `etl-admin`, `api-admin`,
   `rp-user` (cho cả giao diện đăng nhập mới lẫn sửa ô ngày).
4. Sau khi khởi động lại `etl`, vào etl-admin → Sync Jobs → bấm lại
   "Chạy thử" cho job "Đơn đặt hàng - nhập hàng - Lịch sử
   (DSMART16_EOM)" — lần này sẽ KHÔNG còn lỗi trùng khoá nữa, và nếu bị
   ngắt giữa chừng (vd deploy bản sau) thì lần sau tự tiếp tục từ chỗ dở
   dang thay vì quét lại từ đầu.

**Lưu ý khi dùng**:
- Giao diện đăng nhập 3 app đổi sang 1 thẻ bo tròn căn giữa trang (trước
  đây trải hết màn hình) — không ảnh hưởng tài khoản/mật khẩu/2FA, chỉ
  đổi hình thức.
- Ô ngày dd/mm/yyyy (bản 9.25) giờ bấm vào BẤT KỲ đâu trong ô đều mở lịch
  ngay, không cần nhắm đúng icon 📅 nữa.

## 9.25 — Đổi mọi ô nhập ngày sang hiện dd/mm/yyyy (3 app)

**Thay đổi**: thêm `components/DateInput.jsx` + CSS ở cả 3 app, thay 22 ô
`<input type="date">` bằng `<DateInput>` ở 12 file. KHÔNG đổi schema CSDL,
KHÔNG đổi API/giá trị gửi lên server (vẫn chuỗi ISO yyyy-mm-dd y hệt
trước), KHÔNG đổi biến môi trường, KHÔNG thêm thư viện npm mới.

**Các bước triển khai (làm 1 lần cho CẢ 3 app, CHỈ `git pull` + build lại
frontend, KHÔNG cần backend/DBA):**
1. `git pull origin main`.
2. Build lại CẢ 3 frontend: `cd etl-admin && npm run build`,
   `cd api-admin && npm run build`, `cd rp-user && npm run build`.
3. Khuyên người dùng F5 cứng (Ctrl+Shift+R) ở cả 3 app sau khi deploy để
   chắc nạp bundle JS/CSS mới.

**Lưu ý khi dùng**: ô ngày vẫn bấm mở được lịch chọn của trình duyệt/điện
thoại như cũ (click vào bất kỳ đâu trong ô) — chỉ đổi DÒNG CHỮ hiển thị
sang LUÔN LUÔN dd/mm/yyyy, không còn phụ thuộc ngôn ngữ máy người dùng.

## 9.24 — Sửa lỗi dropdown "Nhà cung cấp" chậm ở 6 báo cáo Mua hàng

**Thay đổi**: `rp-server/lib/reportResultCache.js` (thêm tham số TTL tuỳ
chọn, KHÔNG đổi hành vi mặc định) + `rp-server/routes/reports.js` (cache
10 phút cho danh sách lựa chọn động của bộ lọc). KHÔNG đổi schema CSDL,
KHÔNG đổi biến môi trường bắt buộc (có biến môi trường TUỲ CHỌN mới
`REPORT_FILTER_OPTIONS_CACHE_TTL_MS` nếu muốn đổi 10 phút mặc định).

**Các bước triển khai (làm 1 lần, CHỈ `git pull` + khởi động lại
`rp-server`, KHÔNG cần DBA):**
1. `git pull origin main`.
2. Khởi động lại `rp-server` để nạp code mới.

**Lưu ý khi dùng**: lần mở dropdown "Nhà cung cấp" (hoặc bộ lọc động khác
dùng `optionsSource`) ĐẦU TIÊN sau khi cache hết hạn (10 phút) vẫn mất
thời gian như trước — bản này chỉ giúp các lần mở LẠI trong vòng 10 phút
sau đó nhanh ngay. Muốn nhanh ngay cả lần đầu cần bàn thêm với DBA về việc
đánh index/cột tính toán trên `dwh.ReportFacts`, CHƯA làm ở bản này.

## 9.23 — Sửa lỗi treo trình duyệt khi xem báo cáo Mua hàng có nhiều dữ liệu lịch sử

**Thay đổi**: `rp-server/lib/purchaseOrderRunner.js` (6 báo cáo nhóm Mua
hàng) + `rp-server/routes/reports.js` — chỉ sửa cách TRẢ KẾT QUẢ, KHÔNG
đổi schema CSDL, KHÔNG đổi biến môi trường, KHÔNG cần chạy lại ETL.

**Các bước triển khai (làm 1 lần, CHỈ `git pull` + khởi động lại
`rp-server`, KHÔNG cần DBA, KHÔNG cần rebuild frontend):**
1. `git pull origin main`.
2. Khởi động lại `rp-server` để nạp code mới.
3. Không cần đổi gì ở `rp-user` (frontend) — trang "Báo cáo" đã sẵn có cơ
   chế hiện cảnh báo (`result.warnings`), không cần build lại.

**Lưu ý khi dùng**: 6 báo cáo "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh..."
giờ chỉ hiện tối đa 200 dòng đầu trên web (giống mọi báo cáo khác) khi bộ
lọc trả về nhiều dữ liệu — kèm dòng cảnh báo nhắc bấm "Xuất Excel"/"Xuất
PDF" để xem đầy đủ (2 nút đó KHÔNG bị giới hạn, luôn xuất đủ). Dòng "Tổng
cộng" vẫn tính đúng trên toàn bộ dữ liệu đã lọc, không chỉ 200 dòng hiện
ra.

## 9.22 — Nút "Nhân bản" cho Nguồn dữ liệu/Đối tác API/Job đồng bộ

**Thay đổi**: thêm route `POST /:id/duplicate` ở 7 router backend (ETL,
api-server, rp-server) + nút "Nhân bản" + modal ở 7 trang frontend tương
ứng (etl-admin, api-admin, rp-user). KHÔNG đổi schema CSDL, KHÔNG đổi
biến môi trường.

**Các bước triển khai (làm 1 lần, CHỈ `git pull` + rebuild/khởi động lại,
KHÔNG cần DBA):**
1. `git pull origin main`.
2. Build lại 3 frontend (nếu deploy build tĩnh, không qua `npm run dev`):
   `cd etl-admin && npm run build`, `cd api-admin && npm run build`,
   `cd rp-user && npm run build`.
3. Khởi động lại 3 backend để nạp route mới: `etl` (API routes
   `etl/routes/admin/dataSources.js`, `etl/routes/admin/syncJobs.js`),
   `api-server` (`api-server/routes/admin/dataSources.js`,
   `api-server/routes/admin/consumers.js`), `rp-server`
   (`rp-server/routes/apiConnections.js`, `rp-server/routes/dataSources.js`,
   `rp-server/routes/externalConnections.js`).
4. Không cần xoá cache trình duyệt bắt buộc — nhưng khuyên F5 cứng
   (Ctrl+Shift+R) ở etl-admin/api-admin/rp-user để chắc nạp bundle JS mới.

**Lưu ý khi dùng**: nút "Nhân bản" tạo bản ghi giống hệt bản gốc (kể cả
mật khẩu/API key, đã mã hoá, copy nguyên vẹn ở server — không hiện ra
trình duyệt) — CHỈ RIÊNG trang "Đối tác API" (api-admin) sẽ LUÔN cấp bí
mật MỚI khi nhân bản (không copy bí mật cũ), hiện ra đúng 1 lần ngay sau
khi tạo — nhớ sao chép lại trước khi đóng banner. Job đồng bộ nhân bản ra
sẽ ở trạng thái TẮT — vào "Sửa" để chỉnh (vd đổi nguồn dữ liệu) rồi tự bật
lại.

## 9.21 — Thêm nguồn Lịch sử (DSMART16_EOM) cho 6 báo cáo Mua hàng

**Thay đổi**: domain `don_dat_hang` (6 báo cáo mua hàng) trước chỉ đồng bộ
từ `DSMART16` (Live, chỉ giữ dữ liệu gần đây) — thêm nguồn "Lịch sử" THỨ 2
đọc `DSMART16_EOM` (lưu trữ nhiều năm), mirror đúng kiến trúc đã dùng cho
báo cáo doanh thu cuối ngày.

**Các bước triển khai (làm 1 lần, CẦN DBA — có bước chạy SQL trên
`DSMART16_EOM`, khác mọi bản trước chỉ cần `git pull`):**
1. `git pull origin main`.
2. DBA chạy NGUYÊN VĂN file
   `deploy/Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql` trên
   CSDL `DSMART16_EOM` (tạo VIEW `vw_DonDatHangChiNhanh` + stored procedure
   `sp_HCRC_RebuildDonDatHangView` + tuỳ chọn Job SQL Server Agent chạy lại
   hàng tháng). Nếu lỗi "Invalid column name"/"Invalid object name", gửi
   lại nguyên văn lỗi — cần sửa lại câu lệnh theo đúng schema thật.
3. `cd etl && node scripts/seedDonDatHangHistorySync.js` — tạo "Nguồn dữ
   liệu" "DSMART16 - Lịch sử" (dùng lại nếu đã có) + job đồng bộ "Đơn đặt
   hàng - nhập hàng - Lịch sử (DSMART16_EOM)".
4. Theo dõi etl-admin → Sync Jobs → job vừa tạo — lần chạy ĐẦU TIÊN quét
   ~93 tháng dữ liệu, có thể mất VÀI GIỜ, không phải bị treo.

**Kiểm tra:**
- [ ] Job "Lịch sử" chạy xong, không lỗi, số dòng xử lý lớn (nhiều tháng/
  năm dữ liệu).
- [ ] Mở bất kỳ báo cáo nào trong 6 báo cáo Mua hàng, chọn khoảng ngày
  nhiều tháng/năm trước (không chỉ tháng hiện tại) — đã thấy dữ liệu cũ.
- [ ] Cột "Nhà cung cấp" của dữ liệu cũ vẫn hiện tên (không trống) — nếu
  trống, khả năng JOIN chéo sang `DSMART16.dbo.SUPPLIER` không hoạt động
  (2 CSDL khác server) — báo lại để xử lý tiếp.

## 9.20 — Sửa lỗi 500 trang "Cấu hình Voucher" (api-admin) — thiếu requireAdminAuth

**Thay đổi**: `api-server/routes/admin/voucherSettings.js` — thêm
middleware `requireAdminAuth` bị thiếu từ đầu, khiến `GET`/`PUT
/admin/voucher-settings` luôn lỗi 500 (`Cannot read properties of
undefined (reading 'sub')`). Chỉ sửa code, không đổi CSDL.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `pm2 restart hcrc-api-server`.

**Kiểm tra:**
- [ ] Vào api-admin → "Cấu hình Voucher" — KHÔNG còn báo "Lỗi máy chủ",
  dropdown hiện đúng Nguồn dữ liệu đã chọn trước đó.
- [ ] Chọn lại 1 Nguồn dữ liệu, bấm "Lưu" — báo thành công, không lỗi.

## 9.19 — KHẨN: Sửa API check/redeem voucher tra sai cột (BARCODE → CARD_ID)

**Thay đổi**: `api-server/lib/voucherRedeemService.js` — đổi cột khoá tra/
ghi `PMCRDINF` từ `BARCODE` (thường rỗng, khiến mọi voucher hợp lệ báo sai
"không tồn tại") sang `CARD_ID`, LUÔN tự bỏ ký tự `C` đầu mã quét trước khi
tra (app gửi `voucherCode` luôn thừa 1 ký tự `C` so với `CARD_ID` thật).
KHÔNG đổi gì phía đối tác (app quét mã) — chỉ sửa code `api-server`.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `pm2 restart hcrc-api-server` — KHÔNG cần chạy script seed nào, KHÔNG
   đổi schema CSDL (chỉ sửa logic code).

**Kiểm tra:**
- [ ] Quét/nhập 1 mã voucher ĐÃ BIẾT đã dùng trước đó — app phải báo đúng
  "Voucher này đã được sử dụng" (KHÔNG còn báo "không hợp lệ/không tồn
  tại" như trước).
- [ ] Quét/nhập 1 mã voucher còn hạn, chưa dùng — app phải tra ra đúng
  thông tin (giá trị/ngày hết hạn) và cho phép thu hồi bình thường.
- [ ] Thu hồi xong — kiểm tra lại CSDL: `PMCRDINF.STATUS` của đúng
  `CARD_ID` đó đã đổi sang `0`.

## 9.18 — KHẨN: Sửa lỗi 500 toàn bộ báo cáo mua hàng (lỗi tự gây ra ở bản 9.17)

**Thay đổi**: bản 9.17 đổi tên cột tiếng Việt cho 6 báo cáo mua hàng,
nhưng một số cột tham chiếu field thô bị thiếu `formula` khiến
`projectColumns()` lỗi `col.startsWith is not a function` → báo cáo nào
cũng trả về HTTP 500 khi bấm "Lọc"/chạy. Bản này sửa đúng lỗi đó, KHÔNG
đổi logic/giao diện gì khác so với 9.17.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự — GIỐNG bước 1-3 của
bản 9.17, BẮT BUỘC làm lại vì `DefinitionJson` cũ trong DB vẫn đang lỗi):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC
   chạy lại để ghi đè `DefinitionJson` đã sửa vào DB (chỉ sửa file code
   không đủ, báo cáo đọc định nghĩa cột từ DB).
3. `pm2 restart hcrc-rp-server`.

**Kiểm tra:**
- [ ] Mở từng báo cáo trong 6 báo cáo mua hàng (Đơn đặt hàng/Đơn nhập
  hàng/So sánh đặt–nhận/Giá trị đặt theo đơn/Giá trị nhập theo đơn/So
  sánh giá trị theo NCC), bấm "Lọc" — KHÔNG còn báo lỗi "Lỗi máy chủ"/500
  trên console F12.
- [ ] Tên cột vẫn hiện tiếng Việt đúng như bản 9.17 (không bị quay lại
  "eventDate"/"measures...").

## 9.17 — Sửa 3 lỗi + đổi tên cột tiếng Việt cho báo cáo mua hàng

**Thay đổi**: 6 báo cáo domain `don_dat_hang` — sửa lỗi thiếu dữ liệu
khoảng ngày rộng, sửa lỗi lọc Trạng thái làm sai số liệu "So sánh
đặt–nhận", đổi toàn bộ tên cột sang tiếng Việt. Bộ lọc Siêu thị (bản 9.14)
nếu server bạn vẫn chưa thấy thì cần làm bước 2 dưới đây.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC
   chạy lại (ghi đè `DefinitionJson` — cả tên cột tiếng Việt lẫn bộ lọc
   Siêu thị nếu server bạn còn thiếu từ bản 9.14).
3. `pm2 restart hcrc-rp-server` (đổi `lib/purchaseOrderRunner.js`).

**Kiểm tra:**
- [ ] Mở "So sánh đặt–nhận" — có đủ 4 bộ lọc (Ngày đặt/Nhà cung cấp/Siêu
  thị/Trạng thái).
- [ ] Chọn khoảng ngày RỘNG (vd cả năm 2026) — không bị trống/thiếu dữ
  liệu bất thường so với trước (nếu trước đó nghi thiếu).
- [ ] Lọc Trạng thái = "Đã nhập 1 phần" — các đơn hiện ra có SL thực nhận
  > 0 (khác 0 như lỗi cũ) nếu đơn đó thật sự đã nhận hàng.
- [ ] Mọi tiêu đề cột trên cả 6 báo cáo hiện tiếng Việt có nghĩa (không
  còn "eventDate"/"measures.ThanhTien"...).

---

## 9.16 — Tìm kiếm không phân biệt dấu tiếng Việt ở mọi ô lọc multi-select

**Thay đổi**: mọi ô lọc multi-select (Nhà cung cấp, Siêu thị, Trạng
thái...) trên toàn hệ thống giờ tìm được dù gõ có dấu hay không dấu.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `cd rp-user && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục vụ
   tĩnh rp-user.
3. KHÔNG cần restart backend (chỉ đổi frontend thuần tuý).

**Kiểm tra:**
- [ ] Mở 1 báo cáo bất kỳ có bộ lọc "Nhà cung cấp" → bấm vào ô đó → gõ
  KHÔNG dấu (vd "cong ty") vào ô "Tìm kiếm..." → vẫn lọc đúng ra các NCC
  có "Công ty" trong tên.
- [ ] Gõ CÓ dấu (vd "Công ty") → vẫn lọc đúng như trước (không bị hỏng
  hành vi cũ).

---

## 9.15 — Thêm dòng Tổng cộng cho 3 báo cáo giá trị đặt/nhập

**Thay đổi**: 3 báo cáo "Giá trị đặt hàng theo đơn"/"Giá trị nhập hàng
theo đơn"/"So sánh giá trị đặt–nhập theo NCC" có thêm dòng "Tổng cộng" ở
cuối bảng (tô màu xanh đậm), cộng dồn đúng cột giá trị.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC
   chạy lại (ghi đè `DefinitionJson` thêm `showGrandTotal`).
3. `pm2 restart hcrc-rp-server` (đổi `lib/purchaseOrderRunner.js`).

**Kiểm tra:**
- [ ] Mở "Giá trị đặt hàng theo đơn" — cuối bảng có 1 dòng "Tổng cộng" tô
  màu xanh, cộng đúng tổng cột "Tổng giá trị" của mọi dòng phía trên.
- [ ] Mở "So sánh giá trị đặt–nhập theo NCC" — dòng "Tổng cộng" có cả 2
  cột Giá trị đặt/Giá trị nhập cộng đúng, "Tỷ lệ giao hàng (%)" tính lại
  đúng theo tổng (không phải trung bình cộng % từng NCC).
- [ ] Mở "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh đặt–nhận" — xác nhận
  KHÔNG có dòng Tổng cộng (giữ nguyên như cũ, tránh cộng nhầm Đơn giá).
- [ ] Lọc ra kết quả RỖNG (vd chọn NCC không có đơn nào trong khoảng ngày)
  — xác nhận KHÔNG hiện dòng "Tổng cộng" với toàn số 0.

---

## 9.14 — Mở rộng bộ lọc Siêu thị ra cả 6 báo cáo + sửa lỗi chọn nhãn cũ ở dropdown lọc + đồng bộ lại toàn bộ dữ liệu đơn hàng

**Thay đổi**: cả 6 báo cáo domain `don_dat_hang` có bộ lọc "Siêu thị". Sửa
lỗi dropdown "Nhà cung cấp" chọn nhầm nhãn cũ (lỗi font) thay vì nhãn mới.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự, BẮT BUỘC đủ bước 4 —
nếu bỏ qua, dữ liệu lịch sử vẫn còn lỗi font vĩnh viễn):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — ghi đè
   `DefinitionJson` thêm bộ lọc Siêu thị cho đủ 6 báo cáo.
3. `pm2 restart hcrc-rp-server` (đổi `routes/reports.js`).
4. **Đồng bộ lại TOÀN BỘ dữ liệu cũ** (chỉ cần làm 1 LẦN DUY NHẤT, để hết
   hẳn lỗi font tên NCC/chi nhánh ở dữ liệu lịch sử — "Chạy thử" bình
   thường KHÔNG tự làm việc này vì chỉ đồng bộ tăng dần theo watermark).
   Chạy câu lệnh sau trên CSDL ETL (sửa tên CSDL nếu khác `HCRC_ETL`):
   ```sql
   USE HCRC_ETL; -- hoặc đúng tên CSDL ETL thật của bạn
   DELETE FROM etl.SyncState
   WHERE SyncJobId = (SELECT Id FROM etl.SyncJobs WHERE Name = N'Đơn đặt hàng - nhập hàng (DSMART16)');
   ```
   Xong câu lệnh trên, vào etl-admin → Đồng bộ → tìm job
   "Đơn đặt hàng - nhập hàng (DSMART16)" → bấm "Chạy thử" — lần này sẽ
   đồng bộ lại TOÀN BỘ lịch sử (vì watermark đã xoá, hệ thống coi như
   chưa từng đồng bộ), lấy đúng tên NCC/chi nhánh mới (đã qua
   `SUPP_NAME_U`/`STK_NAME_U`). Có thể mất lâu hơn 1 lượt "Chạy thử" bình
   thường tuỳ khối lượng dữ liệu lịch sử.

**Kiểm tra:**
- [ ] Mở báo cáo "Giá trị đặt hàng theo đơn" (hoặc bất kỳ báo cáo nào
  trong 6 báo cáo) — thấy thêm ô lọc "Siêu thị".
- [ ] Mở dropdown "Nhà cung cấp" — tên NCC hiện đúng chữ Việt có dấu, hết
  hẳn ký tự lạ (kể cả đơn hàng CŨ, không chỉ đơn mới).
- [ ] Mở 1 báo cáo bất kỳ, chọn khoảng ngày có cả đơn hàng CŨ (vd đầu
  năm) — cột "NCC" hiện đúng chữ Việt (xác nhận đồng bộ lại toàn bộ đã
  chạy xong, không chỉ đơn mới).

---

## 9.13 — Thêm bộ lọc "Siêu thị" cho báo cáo So sánh giá trị đặt–nhập theo NCC

**Thay đổi**: báo cáo "So sánh giá trị đặt–nhập theo NCC" có thêm bộ lọc
"Siêu thị" — không chọn gì = gộp toàn bộ hệ thống như trước, chọn 1/nhiều
siêu thị = chỉ so sánh đúng (các) siêu thị đó.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC
   chạy lại (ghi đè `DefinitionJson` thêm bộ lọc mới), an toàn chạy lại
   nhiều lần.
3. `pm2 restart hcrc-rp-server` (đổi `routes/reports.js` +
   `lib/purchaseOrderRunner.js`).

**Kiểm tra:**
- [ ] Mở báo cáo "So sánh giá trị đặt–nhập theo NCC" — thấy thêm ô lọc
  "Siêu thị" (dropdown tìm kiếm được, đúng tên siêu thị thật).
- [ ] Không chọn gì → chạy báo cáo → số liệu giống hệt trước khi có bộ lọc
  này (gộp toàn hệ thống).
- [ ] Chọn đúng 1 siêu thị quen thuộc → đối chiếu tổng giá trị đặt/nhập
  của 1 NCC bất kỳ với báo cáo "Đơn đặt hàng"/"Đơn nhập hàng" đã lọc riêng
  đúng siêu thị + NCC đó — phải khớp nhau.

---

## 9.12 — Sửa dứt điểm lỗi font TenNCC/TenChiNhanh (SUPP_NAME_U, STK_NAME_U)

**Thay đổi**: VIEW "Đơn đặt hàng" đổi `SUPP_NAME` → `SUPP_NAME_U`, VIEW tồn
kho đổi `STK_NAME` → `STK_NAME_U` — hết lỗi font tên NCC/tên chi nhánh.

**Các bước triển khai (làm 1 lần, BẮT BUỘC đủ các bước, không chỉ git pull):**
1. `git pull origin main`.
2. Chạy LẠI NGUYÊN VĂN file `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập
   hàng-So sánh (DSMART16 trung tâm).sql` trên CSDL DSMART16 trung tâm (an
   toàn, `CREATE OR ALTER VIEW`).
3. Nếu đã deploy báo cáo tồn kho (bản 8.68) — chạy lại VIEW tồn kho theo
   `bc-ton-kho-0.md`/`deploy/Cập nhật bản 8.68 ...md` (bản mới nhất, đã có
   `STK_NAME_U`).
4. etl-admin → Đồng bộ → tìm job domain `don_dat_hang` (và job tồn kho nếu
   có) → "Chạy thử" lại — BẮT BUỘC, vì job đồng bộ KHÔNG tự sửa dữ liệu CŨ
   đã lưu lỗi font, chỉ đúng dòng đồng bộ MỚI sau khi VIEW đã sửa.
5. KHÔNG cần restart `pm2` (chỉ đổi VIEW phía CSDL nguồn, không đổi code).

**Kiểm tra:**
- [ ] Mở báo cáo "Đơn đặt hàng" — cột "NCC" hiện đúng chữ Việt có dấu
  (không còn ký tự lạ như "s¶n", "n«ng").
- [ ] Nếu có báo cáo tồn kho — cột "Chi nhánh" cũng hiện đúng chữ Việt.

---

## 9.11 — Thêm nút Sửa cho 3 panel rp-user + sửa lỗi validate PUT kết nối đối tác

**Thay đổi**: "Nguồn dữ liệu"/"Kết nối API"/"Kết nối đối tác" (Hệ thống →
Biểu mẫu, rp-user) có nút "Sửa". Sửa luôn 1 lỗi thật: trước đây sửa "Kết
nối đối tác" bắt buộc phải gõ lại API key/mật khẩu dù chỉ muốn đổi tên.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `cd rp-user && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục vụ
   tĩnh rp-user.
3. `pm2 restart hcrc-rp-server` (đổi `routes/externalConnections.js`).

**Kiểm tra:**
- [ ] Hệ thống → Biểu mẫu → "Nguồn dữ liệu"/"Kết nối API" → bấm "Sửa" 1
  dòng → đổi 1 trường không phải mật khẩu → Lưu → không bị mất mật khẩu cũ.
- [ ] "Kết nối đối tác" → Sửa 1 kết nối đã có bí mật (vd Basic Auth) → chỉ
  đổi Tên, để trống Password → Lưu → KHÔNG còn báo lỗi bắt buộc nhập mật
  khẩu (lỗi cũ) — kiểm tra kết nối vẫn chạy được (mật khẩu cũ còn nguyên).

---

## 9.10 — Thêm nút Sửa cho 3 trang api-admin (Endpoint realtime/ghi, Báo cáo)

**Thay đổi**: "Endpoint realtime"/"Endpoint ghi"/"Báo cáo" (api-admin) có
nút "Sửa".

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `cd api-admin && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục
   vụ tĩnh api-admin.
3. KHÔNG cần restart backend (route PUT đã có sẵn từ trước).

**Kiểm tra:**
- [ ] "Endpoint realtime" → Sửa 1 endpoint đã có bảng liên kết (JOIN) →
  xác nhận form tự nạp đúng bảng/cột cũ, lưu lại không mất cấu hình JOIN.
- [ ] "Báo cáo" → Sửa 1 báo cáo → đổi `definitionJson` → Lưu → báo cáo
  chạy lại đúng theo định nghĩa mới.

---

## 9.09 — Sửa lỗi font tài liệu VIEW báo cáo tồn kho (FULL_NAME → FULL_NAME_U)

**Thay đổi**: tài liệu VIEW báo cáo tồn kho (`bc-ton-kho-0.md`,
`deploy/Cập nhật bản 8.68 ...md`) sửa `SKU_DEF.FULL_NAME` →
`FULL_NAME_U` (lỗi font tên hàng, đã xác nhận ở tài liệu "giá vốn
dsmart.md").

**Các bước triển khai**: CHỈ áp dụng nếu đã từng deploy VIEW báo cáo tồn
kho (bản 8.68) dùng bản SQL CŨ (có `FULL_NAME` không `_U`):
1. `git pull origin main`.
2. Chạy lại VIEW tồn kho theo bản SQL MỚI trong `bc-ton-kho-0.md` trên
   DSMART16 (an toàn, `CREATE OR ALTER VIEW`).
3. Đồng bộ lại job tồn kho liên quan.

Nếu CHƯA từng deploy VIEW này, không cần làm gì — tài liệu chỉ sửa để lần
deploy sau (nếu có) không bị dính lỗi font ngay từ đầu.

---

## 9.08 — Thêm 3 báo cáo giá trị đặt/nhập theo đơn + theo NCC

**Thay đổi**: 3 báo cáo mới trong "Báo cáo Mua hàng": "Giá trị đặt hàng
theo đơn", "Giá trị nhập hàng theo đơn" (1 dòng/1 đơn hàng), "So sánh giá
trị đặt–nhập theo NCC" (1 dòng/1 NCC, gộp cả hệ thống).

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — BẮT BUỘC
   chạy lại script này (không chỉ restart) — đây là nơi tạo 3 báo cáo mới
   trong `app.ReportCatalog`. An toàn chạy lại nhiều lần.
3. `pm2 restart hcrc-rp-server`.
4. Vào rp-user → Hệ thống → Phân quyền, gán quyền xem 3 `ReportId` mới
   (`bc-gia-tri-dat-theo-don`/`bc-gia-tri-nhap-theo-don`/
   `bc-so-sanh-gia-tri-ncc`) cho đúng vai trò cần dùng — script KHÔNG tự
   gán quyền.
5. KHÔNG cần tạo VIEW/job đồng bộ mới (dùng chung dữ liệu đã có từ bản
   8.92/8.95) — nếu 3 báo cáo cũ (Đơn đặt hàng/Đơn nhập hàng/So sánh
   đặt–nhận) đang có số liệu bình thường thì 3 báo cáo mới cũng có ngay.

**Kiểm tra:**
- [ ] 3 báo cáo mới xuất hiện trong menu "Báo cáo Mua hàng" sau khi gán
  quyền.
- [ ] Mở "Giá trị đặt hàng theo đơn" — xác nhận mỗi dòng là 1 đơn (không
  lặp lại nhiều dòng cùng Số đơn như báo cáo "Đơn đặt hàng" cũ).
- [ ] Mở "So sánh giá trị đặt–nhập theo NCC" — chọn 1 NCC quen thuộc, đối
  chiếu tổng giá trị đặt/nhập với vài đơn thật (tra trong "Đơn đặt hàng"/
  "Đơn nhập hàng") để xác nhận cộng dồn đúng.

---

## 9.07 — Thêm nút "Sửa" cho trang "Nguồn dữ liệu" (api-admin)

**Thay đổi**: trang "Nguồn dữ liệu" (api-admin) có thêm nút "Sửa" để cập
nhật Server/Database/Username/Password mà không cần xoá tạo lại từ đầu.

**Các bước triển khai (làm 1 lần):**
1. `git pull origin main`.
2. `cd api-admin && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục
   vụ tĩnh api-admin.
3. KHÔNG cần restart backend (route `PUT /:id` đã có sẵn từ trước, chỉ
   thêm frontend gọi tới).

**Kiểm tra:**
- [ ] api-admin → "Nguồn dữ liệu" → bấm "Sửa" 1 dòng bất kỳ → đổi 1 trường
  (vd Server) → Lưu → danh sách cập nhật đúng, không tạo trùng dòng mới.
- [ ] Để trống ô Mật khẩu khi sửa → xác nhận endpoint realtime đang dùng
  nguồn đó vẫn kết nối bình thường (không bị mất mật khẩu cũ).

---

## 9.06 — Tách 2 API độc lập ở trang "Cấu hình Voucher" (api-admin)

**Thay đổi**: trang "Cấu hình Voucher" (api-admin) hết bị trống dropdown
"Nguồn dữ liệu" khi API `/voucher-settings` lỗi — tách riêng 2 lệnh gọi độc
lập thay vì gọi chung `Promise.all`.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. **QUAN TRỌNG — chạy TRƯỚC khi build**: chạy lại `api-db/schema.sql`
   trên đúng CSDL `HCRC_API` (an toàn chạy lại nhiều lần) — khả năng cao
   bảng `api.VoucherSettings` đang CHƯA tồn tại trên CSDL thật (nguyên
   nhân gốc gây "Lỗi máy chủ"), script này tạo bù nếu thiếu, không đổi gì
   nếu đã có.
3. `cd api-admin && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục
   vụ tĩnh api-admin.
4. KHÔNG cần restart `pm2` (route backend không đổi, chỉ sửa frontend).

**Kiểm tra:**
- [ ] Chạy `SELECT * FROM api.VoucherSettings;` trên CSDL `HCRC_API` —
  không còn báo lỗi "Invalid object name".
- [ ] Mở api-admin → "Cấu hình Voucher" — dropdown "Nguồn dữ liệu" liệt kê
  đủ (không còn "Lỗi máy chủ"), chọn được nguồn rồi bấm "Lưu" thành công.

---

## 9.05 — Ghim cố định cột "Sửa/Bật-Tắt/Xoá" bên phải khi cuộn ngang (3 app)

**Thay đổi**: bảng quản trị (Nguồn dữ liệu, Người dùng, Vai trò...) ở cả 3
app — cột nút thao tác (Sửa/Bật-Tắt/Xoá) giờ ghim cố định bên phải khi cuộn
ngang trên màn hình hẹp, không cần cuộn hết cỡ mới thấy nút.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd etl-admin && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục
   vụ tĩnh etl-admin như mọi lần trước.
3. `cd api-admin && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục
   vụ tĩnh api-admin.
4. `cd rp-user && npm run build` — copy TOÀN BỘ `dist/` lên vị trí phục vụ
   tĩnh rp-user.
5. KHÔNG cần restart backend (`pm2 restart ...`), KHÔNG cần đổi gì ở CSDL —
   chỉ đổi 2 file JS/CSS thuần frontend mỗi app.

**Kiểm tra:**
- [ ] Mở trang có bảng nhiều cột (vd etl-admin → "Nguồn dữ liệu") trên
  điện thoại/màn hình hẹp — 3 nút Sửa/Bật/Xoá luôn hiện ở mép phải, không
  cần cuộn ngang mới thấy.
- [ ] Mở 1 báo cáo doanh thu (bảng columnGroups, rp-user) — vẫn hiển thị
  bình thường, không có cột nào bị ghim nhầm.

---

## 9.04 — Script tạo API key cho đối tác App Voucher ngoài

**Thay đổi**: thêm `api-server/scripts/seedVoucherAppConsumer.js` — tạo
API key cho app voucher ngoài bằng script, không cần vào api-admin.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-api-server` (chỉ thêm script mới, không đổi route
   đang chạy — restart để nhận biến `.env` mới nếu có dùng
   `VOUCHER_APP_CONSUMER_NAME`).
3. `cd api-server && npm run seed:voucher-app-consumer` — copy API key in
   ra, gửi cho đội phát triển app voucher qua kênh an toàn.

**Kiểm tra:**
- [ ] Chạy script, API key hiện rõ trong khung kèm ví dụ `curl`.
- [ ] Gọi thử `curl` ví dụ đó với 1 mã voucher thật — ra đúng
  `UNUSED`/`USED`.

---

## 9.03 — Tự động hoá Đối tác nội bộ + Kết nối API Server cho voucher-check

**Thay đổi**: thêm 2 script nối chuỗi tạo "Đối tác" nội bộ (rp-server) +
"Kết nối API Server", không cần dán API key qua web.

**Các bước triển khai (YÊU CẦU đã làm bản 9.02 trước — có endpoint
`voucher-check`):**
1. `git pull origin main` (cả api-server lẫn rp-server).
2. `pm2 restart hcrc-api-server && pm2 restart hcrc-rp-server`.
3. Điền `API_SERVER_BASE_URL` vào `rp-server/.env` (địa chỉ api-server mà
   MÁY CHỦ rp-server gọi tới được).
4. Trên máy chủ api-server:
   ```
   cd api-server
   APIKEY=$(node scripts/seedVoucherCheckConsumer.js) && \
     (cd ../rp-server && node scripts/seedVoucherApiConnection.js "$APIKEY")
   ```

**Kiểm tra:**
- [ ] Lệnh chạy xong không lỗi, in "Đã TẠO MỚI/CẬP NHẬT Kết nối API
  Server".
- [ ] `GET /api/v1/realtime/voucher-check/<barcode>` gọi được với key vừa
  tạo.

---

## 9.02 — Script tự động tạo Endpoint realtime + báo cáo tra cứu voucher

**Thay đổi**: thêm Endpoint realtime `voucher-check` (api-server) + báo
cáo "Tra cứu voucher" (rp-server) bằng script, thay cho thao tác tay qua
UI.

**Các bước triển khai (YÊU CẦU đã làm Bước 4 `api-voucher-check-redeem.md`
— đã có "Nguồn dữ liệu" voucher):**
1. `git pull origin main` (api-server + rp-server).
2. `pm2 restart hcrc-api-server && pm2 restart hcrc-rp-server`.
3. `cd api-server && npm run seed:voucher-check-endpoint`.
4. Vào rp-user → Hệ thống → Kết nối API Server, tạo kết nối tay (dán API
   key của 1 đối tác có scope `realtime` + tick endpoint `voucher-check`
   — xem bản 9.03 nếu muốn bước này cũng bằng script).
5. `cd rp-server && node scripts/seedVoucherCheckReport.js`.
6. Vào Hệ thống → Phân quyền, gán quyền xem báo cáo "Tra cứu voucher" cho
   vai trò cần dùng (bước thủ công cố ý).

**Kiểm tra:**
- [ ] `GET /api/v1/realtime/voucher-check/<barcode>` (kèm `X-API-Key`) ra
  đúng dữ liệu `PMCRDINF`.
- [ ] rp-user → báo cáo "Tra cứu voucher" → gõ thử 1 mã → ra đúng kết
  quả.

---

## 9.01 — Giảm dãn dòng PDF báo cáo doanh thu từ +12 xuống +10

**Thay đổi**: chỉ đổi 1 hằng số `rowH` trong `rp-server/lib/exportPdf.js`
(chế độ `compactSinglePage`) — không đổi schema/dữ liệu.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server`.

**Kiểm tra:**
- [ ] Xuất PDF 1 trong 4 báo cáo doanh thu → dòng dãn vừa phải hơn bản
  trước, cỡ chữ không đổi, vẫn đúng 1 trang A4 dọc.

---

## 9.00 — Tách domain current/currentGD theo ngày cho 2 báo cáo "(Thành viên)"

**Thay đổi**: `rp-server/lib/compositeReportRunner.js` (logic chạy) +
`rp-server/scripts/seedLdtdHcrcReports.js` (đổi `DefinitionJson` của 2
báo cáo "(Thành viên)").

**Các bước triển khai (BẮT BUỘC chạy lại script seed — đổi DefinitionJson
lưu trong CSDL, không chỉ code):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedLdtdHcrcReports.js`.
3. `pm2 restart hcrc-rp-server`.

**Kiểm tra:**
- [ ] Mở 1 trong 2 báo cáo "(Thành viên)", chọn khoảng ngày có cả quá khứ
  xa (vd đầu năm tới hôm nay) → không còn khoảng trống dữ liệu bất
  thường, số khớp hợp lý so với báo cáo gốc cùng khoảng ngày.

---

## 8.99 — Sửa 3 lỗi số liệu + chữ báo cáo doanh thu cuối ngày (4 báo cáo)

**Thay đổi**: `rp-server/scripts/seedLdtdHcrcReports.js` (đổi
`requireTargetMatch` trong `DefinitionJson`), `rp-server/lib/
compositeReportRunner.js` (phân trang lấy đủ dữ liệu), `rp-server/lib/
exportExcel.js` + `rp-server/lib/exportPdf.js` (dãn dòng/căn giữa).

**Các bước triển khai (BẮT BUỘC chạy lại script seed — đổi
`DefinitionJson` lưu trong CSDL):**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedLdtdHcrcReports.js`.
3. `pm2 restart hcrc-rp-server`.

**Kiểm tra:**
- [ ] Mở 1 trong 4 báo cáo, chọn 1 kỳ CHƯA nhập Chỉ tiêu → vẫn hiện danh
  sách siêu thị với Thực đạt đầy đủ, chỉ cột Chỉ tiêu/Tỷ lệ đạt trống
  (không còn trắng toàn bộ bảng).
- [ ] Chọn khoảng ngày rộng (vd cả năm trước) → đối chiếu tổng Thực đạt
  với 1 nguồn khác để xác nhận không còn bị thiếu.
- [ ] Xuất Excel/PDF 1 báo cáo bất kỳ trong 4 báo cáo → dòng dãn rõ ràng
  hơn, cột TT (PDF) căn giữa.

Không có bước nào làm mất dữ liệu đã có — không đổi schema CSDL, chỉ đổi
logic đọc/hiển thị.

---

## 8.98 — Viền đen + màu gốc file mẫu BRGMART + dãn dòng tiêu đề

**Thay đổi**: báo cáo doanh thu (4 báo cáo "Doanh thu cuối ngày") đổi
viền từ xám nhạt sang ĐEN, màu nhóm cột đổi lại đúng màu GỐC file mẫu
BRGMART (đậm/tươi hơn bản trước), tiêu đề 2-3 dòng dãn cách rõ hơn — áp
dụng đồng bộ cả 4 nơi: web, Excel, PDF, email.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd rp-user && npm run build` (đổi `styles.css` + `lib/reportGroupColors.js`).
   Copy TOÀN BỘ `dist/` lên vị trí phục vụ tĩnh như mọi lần trước.
3. `pm2 restart hcrc-rp-server` (đổi `lib/reportCellFormat.js` +
   `lib/exportExcel.js` + `lib/exportPdf.js` + `lib/emailBodyRenderer.js`).
4. KHÔNG cần đổi gì ở CSDL.

**Kiểm tra:**
- [ ] rp-user → "Báo cáo" → mở 1 trong 4 báo cáo "Doanh thu cuối ngày" →
  bảng có viền ĐEN (không còn xám nhạt), màu nhóm cột đậm/tươi hơn trước
  (xanh lá/cam/vàng gold/tím), xen kẽ dòng màu xanh cyan.
- [ ] Xuất Excel/PDF báo cáo đó → viền đen + màu khớp đúng web.
- [ ] Lịch gửi email báo cáo doanh thu (DeliveryMode='body') → bấm "Gửi
  ngay" → kiểm tra hộp thư: viền đen + màu khớp đúng web/Excel/PDF.
- [ ] Mở 1 báo cáo KHÔNG có nhóm cột màu (vd "Đơn đặt hàng") → xuất
  Excel/PDF/gửi email → viền VẪN nhạt như cũ (không bị đổi đen nhầm) —
  xác nhận không ảnh hưởng báo cáo khác.

Không có bước nào làm mất dữ liệu đã có — không đổi schema CSDL, chỉ đổi
màu/viền hiển thị.

---

## 8.97 — Khung kẻ mảnh (web/Excel/PDF/email) + ẩn/chọn cột báo cáo doanh thu

**Thay đổi**: bảng web báo cáo doanh thu có thêm khung kẻ mảnh (đã có sẵn
ở Excel/PDF/email từ trước — nay khớp cả 4 nơi); xác nhận làm tròn số
body email khớp Excel/PDF (không cần sửa gì, đã đúng từ bản 8.96); thêm
ô "Cột hiển thị" MỚI ở trang xem báo cáo — cho chọn/ẩn cột khi xem trên
web VÀ khi xuất Excel/PDF (khác ô "Cột hiển thị trong bảng" ở bản 8.96 —
ô đó chỉ áp dụng cho LỊCH GỬI EMAIL).

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. `cd rp-user && npm run build` (đổi `styles.css` + thêm ô "Cột hiển
   thị" ở `ReportsPage.jsx`). Copy TOÀN BỘ `dist/` lên vị trí phục vụ
   tĩnh như mọi lần trước.
3. `pm2 restart hcrc-rp-server` (đổi `lib/reportCellFormat.js` +
   `lib/emailBodyRenderer.js` + `routes/reports.js`).
4. KHÔNG cần đổi gì ở CSDL (không có bảng/cột mới).

**Kiểm tra:**
- [ ] rp-user → "Báo cáo" → mở 1 trong 4 báo cáo "Doanh thu cuối ngày" →
  bảng có khung kẻ mảnh quanh từng ô (trước đây chỉ có gạch ngang dưới
  mỗi dòng).
- [ ] Cùng báo cáo đó → thấy ô "Cột hiển thị (không chọn = hiện đủ cột)"
  ngay dưới nút "Xuất Excel"/"Xuất PDF" → chọn vài cột → bảng web chỉ còn
  đúng các cột đã chọn, nhóm màu nào hết cột tự ẩn khỏi tiêu đề.
- [ ] Bấm "Xuất Excel"/"Xuất PDF" ngay sau khi chọn cột → file tải về
  CHỈ có đúng các cột đang hiện trên web (không phải luôn đủ cột như
  trước).
- [ ] Đổi sang báo cáo khác (không phải 4 báo cáo doanh thu) → KHÔNG thấy
  ô "Cột hiển thị" (chỉ 4 báo cáo doanh thu có, không ảnh hưởng báo cáo
  khác).
- [ ] Email báo cáo doanh thu gửi theo lịch (DeliveryMode='body') → số
  lẻ vẫn làm tròn ĐÚNG như Excel/PDF (vd 950000.6 → "950,001").

Không có bước nào làm mất dữ liệu đã có — không đổi schema CSDL.

---

## 8.96 — Email báo cáo giống màu PDF/Excel + chọn cột gửi + bảng doanh thu dãn dòng/nét hơn

**Thay đổi**: email gửi báo cáo doanh thu (DeliveryMode='body') nay chọn
được cột đưa vào nội dung, màu sắc giống hệt PDF/Excel; bảng kết quả báo
cáo doanh thu (web) giãn dòng + font nét hơn.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. Chạy lại NGUYÊN VĂN `rp-db/schema.sql` trên CSDL report (an toàn chạy
   lại nhiều lần — chỉ thêm cột `BodyColumnKeysJson` mới vào
   `app.ReportEmailSchedules` nếu CHƯA có, không đụng lịch gửi cũ).
3. `cd rp-user && npm run build` (đổi `styles.css` + thêm ô chọn cột ở
   `EmailSchedulesPage.jsx`). Copy TOÀN BỘ `dist/` lên vị trí phục vụ tĩnh
   như mọi lần trước.
4. `pm2 restart hcrc-rp-server` (đổi `emailBodyRenderer.js` +
   `routes/reportEmailSchedules.js` + `jobs/reportEmailScheduler.js`).

**Kiểm tra:**
- [ ] rp-user → "Báo cáo" → mở báo cáo "Doanh thu cuối ngày HCRC/LĐTĐ"
  (hoặc bản Thành viên) → bảng giãn dòng rõ hơn, chữ nét hơn; cuộn dọc →
  2 dòng tiêu đề nhóm màu vẫn dính đúng, KHÔNG dòng nào đè lên dòng nào.
- [ ] "Lịch gửi email báo cáo" → chọn 1 trong 4 báo cáo doanh thu → "Cách
  gửi" = "Bảng ngay trong nội dung email" → thấy ô "Cột hiển thị trong
  bảng" mới → chọn vài cột → "Tạo lịch"/"Lưu" → bấm "Gửi ngay" → kiểm tra
  hộp thư: chỉ đúng các cột đã chọn, màu nhóm/tổng cộng/xen kẽ GIỐNG HỆT
  file Excel/PDF xuất từ chính báo cáo đó.
- [ ] Lịch gửi email CŨ (tạo trước bản này, chưa từng đụng tới ô chọn
  cột) → vẫn gửi ĐỦ TOÀN BỘ cột như trước (không bị mất cột nào) — tương
  thích ngược.

Không có bước nào làm mất dữ liệu đã có — cột `BodyColumnKeysJson` mới chỉ
THÊM, mặc định NULL cho lịch gửi cũ.

---

## 8.95 — Hiện tên nhà cung cấp thật + bộ lọc NCC cho báo cáo Đơn đặt/Nhập hàng

**Thay đổi**: cột "Nhà cung cấp" (3 báo cáo Đơn đặt/Nhập hàng/So sánh)
trước đây luôn TRỐNG — nay JOIN đúng tên thật từ bảng `SUPPLIER`
(DSMART16), thêm cột mã NCC, thêm bộ lọc "Nhà cung cấp" (dropdown tìm
kiếm được, dữ liệu thật).

**Các bước triển khai (CHỈ áp dụng nếu đã triển khai bản 8.91-8.93 — nếu
chưa, làm theo "Hướng dẫn triển khai gộp" trước, bản này chỉ bổ sung):**
1. `git pull origin main`.
2. Chạy lại NGUYÊN VĂN `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So
   sánh (DSMART16 trung tâm).sql` trên DSMART16 trung tâm (an toàn,
   `CREATE OR ALTER VIEW`) — thêm JOIN bảng `SUPPLIER`.
3. Trên máy chủ report:
   ```bash
   cd rp-server
   node scripts/seedPurchaseOrderReports.js
   ```
   (cập nhật lại định nghĩa 3 báo cáo — thêm cột mã NCC + bộ lọc.)
4. KHÔNG cần chạy lại `seedDonDatHangSync.js` (etl/) — cột `MaNCC` đã
   đồng bộ sẵn từ trước, chỉ thiếu hiển thị ở tầng báo cáo.
5. Không cần restart `hcrc-rp-server` (script seed chỉ ghi catalog).

**Kiểm tra:** rp-user → "Đơn đặt hàng"/"Đơn nhập hàng" → cột "Nhà cung
cấp" hiện tên thật (không còn trống) + có thêm cột mã NCC; bộ lọc "Nhà
cung cấp" mở ra danh sách NCC thật (gõ tìm được), chọn 1 NCC → bảng chỉ
còn đúng đơn hàng của NCC đó.

---

## 8.94 — Vân tay/Face ID cho mọi user + Ma trận phân quyền báo cáo + Nút Sửa người dùng (cả 3 app)

**Thay đổi**: (1) mục "Vân tay/Face ID" ở trang "Tài khoản của tôi" nay
hiện cho MỌI user (trước chỉ Admin hệ thống); (2) thêm tab "Ma trận" ở
trang "Phân quyền" (`rp-user`) — xem/sửa quyền báo cáo dạng bảng lưới;
(3) nút "Sửa" người dùng sửa được Email ở cả 3 app (`rp-user` đã hỗ trợ
sẵn; `etl-admin`/`api-admin` cần thêm cột CSDL).

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` trên CSDL ETL và `api-db/schema.sql` trên
   CSDL API (an toàn chạy lại nhiều lần — script tự kiểm tra `COL_LENGTH`,
   CHỈ thêm cột `Email` mới vào `admin.AdminUsers` nếu CHƯA có, không đụng
   dữ liệu cũ). BỎ QUA bước này nếu không cần sửa Email cho etl-admin/
   api-admin — `rp-user` không cần đổi CSDL gì (cột Email đã có sẵn từ
   trước ở `app.Users`).
3. `cd rp-user && npm run build` (đổi `AccountPage.jsx`, thêm trang Ma
   trận, thêm modal Sửa ở `UsersPage.jsx`).
4. `cd etl-admin && npm run build` / `cd api-admin && npm run build` (đổi
   `AccountPage.jsx` + modal Sửa thêm Email).
5. `pm2 restart hcrc-rp-server` (thêm 3 route đọc ma trận mới + route
   PUT /system/users/:id không đổi logic, đã sẵn từ trước).
6. `pm2 restart hcrc-etl hcrc-api-server` (route GET/PUT users đổi, thêm
   Email) — BỎ QUA nếu bỏ qua bước 2.
7. Copy TOÀN BỘ `dist/` của cả 3 frontend lên đúng vị trí phục vụ tĩnh như
   mọi lần build trước (PM2-only hoặc Nginx tuỳ cách triển khai hiện có).

**Kiểm tra sau khi triển khai:**
- [ ] Đăng nhập bằng 1 tài khoản KHÔNG phải Admin hệ thống → "Tài khoản
  của tôi" → thấy mục "Bảo mật — Vân tay / Face ID", KHÔNG thấy mục "Xác
  thực hai yếu tố" → đăng ký 1 thiết bị → đăng xuất → màn hình đăng nhập
  → nút "Dùng vân tay/Face ID" vào thẳng, không hỏi mật khẩu.
- [ ] `rp-user` → "Phân quyền" → tab "Ma trận" → 3 tab con đều tải được
  dữ liệu, bấm 1 ô đổi đúng trạng thái NGAY (không cần F5), mở lại tab
  "Vai trò"/"Người dùng" cũ → quyền vừa đổi ở ma trận PHẢN ÁNH đúng.
- [ ] `rp-user` → "Phân quyền" → "Người dùng" → nút "Sửa" → đổi Email →
  Lưu → cột Email trong bảng cập nhật đúng.
- [ ] (Nếu đã chạy bước 2) `etl-admin`/`api-admin` → "Phân quyền" → nút
  "Sửa" → modal nay có thêm ô Email → sửa được, lưu đúng.

---

## 8.91-8.93 — Báo cáo Đơn đặt hàng / Đơn nhập hàng / So sánh đặt–nhận (nguồn STRANS, DSMART16)

**Thay đổi**: hoàn thiện thiết kế + sửa 2 lỗi phát hiện khi chạy thật 3
báo cáo "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh đặt–nhận" (bắt đầu từ bản
8.75, qua nhiều vòng xác nhận với DBA) — nguồn dữ liệu chốt là `STRANS`
(TRANS_CODE 133=đặt/333=nhập), mã siêu thị dùng `BU_ID` (không phải
`STK_ID`), `DonGia` tính từ `AMOUNT/QTY` (STRANS không có cột `PRICE`
riêng), watermark đồng bộ dùng `EventDate` (cột `STOPED_DT` dự định ban
đầu luôn NULL). Chi tiết đầy đủ xem `bc-don-dat-hang.md` (tài liệu tham
chiếu chính của 3 báo cáo này) và mục 8.91/8.92/8.93 trong `VERSION.md`.

**Các bước triển khai (làm 1 lần, theo đúng thứ tự):**
1. `git pull origin main`.
2. Chạy NGUYÊN VĂN `deploy/Thiết lập VIEW Đơn đặt hàng-Nhập hàng-So sánh
   (DSMART16 trung tâm).sql` trên CSDL DSMART16 **trung tâm** — CHỈ 1 LẦN
   DUY NHẤT (không phải từng siêu thị) — an toàn chạy lại nhiều lần
   (`CREATE OR ALTER VIEW`).
3. (Tuỳ chọn) Kiểm tra VIEW có dữ liệu thật: `SELECT TOP 20 * FROM
   dbo.vw_DonDatHangChiNhanh ORDER BY EventDate DESC;`.
4. Trên máy chủ ETL — cần sẵn `DSMART16_SERVER`/`DSMART16_USER`/
   `DSMART16_PASSWORD` trong `etl/.env` (dùng lại được nếu đã có cho báo
   cáo doanh thu cuối ngày/tồn kho):
   ```bash
   cd etl
   node scripts/seedDonDatHangSync.js
   ```
   Script tự kiểm tra VIEW đủ cột, dừng lại báo lỗi rõ ràng nếu thiếu —
   không cần khởi động lại ETL, scheduler tự nạp job trong tối đa 60 giây.
5. Trên máy chủ report:
   ```bash
   cd rp-server
   node scripts/seedPurchaseOrderReports.js
   ```
   (menu "reports-mua-hang" đã có sẵn trong `rp-db/schema.sql`, không cần
   tạo thêm.)
6. Vào **Hệ thống → Phân quyền**, gán quyền xem 3 báo cáo
   (`bc-don-dat-hang`/`bc-don-nhap-hang`/`bc-so-sanh-dat-nhan`) cho đúng
   vai trò/người dùng cần xem — 2 script trên KHÔNG tự gán quyền.
7. Kiểm tra: siêu thị nào KHÔNG hiện trong báo cáo dù có đơn hàng thật →
   kiểm tra đã khai đủ cột `BuId` (tường minh) trong bảng "Ánh xạ Điểm -
   STK_ID" cho đúng mã `BU_ID` đó chưa.
8. Chờ job chạy (mỗi 15 phút) rồi mở rp-user → menu "Báo cáo Mua hàng" →
   kiểm tra cả 3 báo cáo có số liệu đúng, đặc biệt báo cáo "So sánh
   đặt–nhận" cộng dồn đúng khi 1 đơn được nhận nhiều lần.

**Chưa xác nhận, không chặn triển khai**: mã trạng thái mới `TrangThai =
'N'` (ngoài C/P/F/M/D/E đã biết) hiện tạm nhãn mã thô; công thức
`DonGia = AMOUNT/QTY` nên đối chiếu thêm với cách người dùng hiểu "đơn
giá" trên 2 loại giao dịch 133/333.

---

## 8.90 — Sửa proxy nội bộ không theo kịp khi backend chuyển sang HTTPS (PM2-only, cả 3 app)

**Thay đổi**: deployment PM2-only (không Nginx, dùng
`deploy/serve-static.js`) — upload "Chứng chỉ TLS" cho backend nào xong,
proxy nội bộ của tiến trình giao diện tương ứng giờ TỰ BIẾT gọi HTTPS
thay vì vẫn gọi HTTP (trước đây gây lỗi "Không kết nối được backend"/mất
captcha ngay cả khi không dùng Nginx).

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-user hcrc-api-admin hcrc-etl-admin hcrc-rp-server hcrc-api-server hcrc-etl`
   (BẮT BUỘC — đổi logic proxy ở `serve-static.js` + cách nối CA/chain ở
   `lib/tlsServer.js` cả 3 backend).
3. **CHỈ áp dụng cho ai ĐÃ upload "Chứng chỉ TLS" cho 1 backend nào đó
   (PM2-only, không Nginx)**: thêm dòng `TLS_CERT_DIR: '../<thư mục
   backend>/certs'` vào mục `env` của tiến trình giao diện TƯƠNG ỨNG
   trong `deploy/ecosystem.config.js` nếu CHƯA có — vd backend ETL thì
   thêm `TLS_CERT_DIR: '../etl/certs'` vào `hcrc-etl-admin` (ánh xạ đủ 3
   cặp: `hcrc-rp-user`↔`../rp-server/certs`,
   `hcrc-api-admin`↔`../api-server/certs`,
   `hcrc-etl-admin`↔`../etl/certs`) — rồi `pm2 restart` đúng tiến trình đó
   lần nữa. Thiếu bước này, proxy vẫn gọi HTTP dù đã deploy code ở bước 2
   (code chỉ TỰ BIẾT đổi sang HTTPS khi biết đúng thư mục chứng chỉ của
   backend qua biến này).
4. Kiểm tra: mở trang đăng nhập (etl-admin/api-admin/rp-user tuỳ đã upload
   chứng chỉ cho backend nào) → mã xác nhận hiện ảnh bình thường, đăng
   nhập được — không còn "Không kết nối được backend".

**Nếu KHÔNG cần backend chạy HTTPS** (đa số trường hợp — Nginx hoặc
reverse proxy khác đã lo TLS từ bên ngoài, hoặc chỉ dùng nội bộ): đơn giản
nhất là XOÁ chứng chỉ đã upload nhầm để quay lại HTTP như cũ:
```bash
rm etl/certs/*.pem       # hoặc rp-server/certs/*.pem, api-server/certs/*.pem
pm2 restart hcrc-etl     # hoặc hcrc-rp-server, hcrc-api-server
```

---

## 8.89 — Đăng nhập bằng vân tay/Face ID THAY THẾ HOÀN TOÀN mật khẩu + nhớ tên đăng nhập (cả 3 app)

**Thay đổi**: ai đã đăng ký vân tay/Face ID ở "Tài khoản của tôi" giờ bấm
nút vân tay NGAY Ở màn hình đăng nhập là vào thẳng, KHÔNG cần gõ mật
khẩu/captcha/mã 2FA nữa (áp dụng cả rp-user, etl-admin, api-admin); người
chưa đăng ký vẫn gõ mật khẩu như cũ. Trang đăng nhập cũng tự nhớ sẵn
username của lần trước (lưu ở máy, không phải phiên đăng nhập).

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server hcrc-etl hcrc-api-server` (BẮT BUỘC — thêm
   route `/webauthn/login-by-username/options|verify` ở cả 3 backend).
3. `cd rp-user && npm run build`, `cd etl-admin && npm run build`,
   `cd api-admin && npm run build` — copy `dist/` mới cho cả 3.
4. Kiểm tra: mở trang đăng nhập (ẩn danh hoặc xoá cookie) → đăng nhập
   bằng mật khẩu 1 lần → đăng xuất → mở lại trang đăng nhập → username
   hiện sẵn (không cần gõ lại) + nút "Đăng nhập bằng vân tay / Face ID"
   xuất hiện (nếu tài khoản đó đã đăng ký thiết bị ở "Tài khoản của tôi")
   → bấm vào, xác thực vân tay/Face ID → vào thẳng hệ thống, không hỏi
   gì thêm.

---

## 8.88 — Sửa gửi email cổng 465 không gửi được khi máy chủ không bật TLS (rp-user/rp-server)

**Thay đổi**: "Thiết lập email" cổng 465 giờ gửi ĐÚNG theo checkbox
"Secure" admin đã tick/bỏ tick — trước đây bị ép cứng `secure=true` mỗi
khi port=465, khiến Postfix nội bộ KHÔNG bật TLS ở cổng đó không cách
nào gửi được (lỗi OpenSSL "wrong version number").

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi logic gửi email
   `rp-server/lib/mailer.js`).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. Kiểm tra: "Thiết lập email" → cổng 465 → BỎ tick "Secure" nếu máy chủ
   thật không bật TLS ở cổng đó → "Gửi thử" → gửi thành công (trước đây
   luôn lỗi "wrong version number" dù đã bỏ tick).

---

## 8.87 — Chặn bớt số job chạy đồng thời + không bỏ sót lỗi xin khoá (ETL)

**Thay đổi**: tối đa 4 job đồng bộ chạy THỰC SỰ cùng lúc (trước đây không
giới hạn — 68 job "(TV)" cùng lịch 2 phút/lần tranh pool 'ADMIN' gây lỗi
hàng loạt "operation timed out"); lỗi xin khoá sp_getapplock giờ ghi
FAILED + gửi cảnh báo như mọi lỗi khác (trước đây chỉ in pm2 log, không
lên trang "Đồng bộ").

**Các bước triển khai:**
1. `git pull origin main`.
2. (Tuỳ chọn) Thêm `ETL_MAX_CONCURRENT_JOBS=4` vào `etl/.env` nếu muốn
   đổi khác mặc định — bỏ qua vẫn dùng được.
3. `pm2 restart hcrc-etl` (BẮT BUỘC — đổi logic chạy job/xin khoá).
4. Kiểm tra: `pm2 logs hcrc-etl` sau vài chu kỳ cron — không còn hàng
   loạt lỗi "operation timed out" đồng thời; nếu còn lỗi xin khoá, giờ
   thấy đúng dòng đó XUẤT HIỆN TRÊN trang etl-admin → "Đồng bộ" → "Job
   lỗi trong 24h qua" (trước đây không hiện).

---

## 8.86 — Thử lại + rút ngắn thời gian chờ khi VPN chi nhánh chập chờn giữa chừng đồng bộ (ETL)

**Thay đổi**: job đồng bộ "(TV)"/định kỳ giờ thất bại NHANH hơn (90 giây
thay vì 10 phút) khi VPN chi nhánh làm treo giữa chừng câu truy vấn, VÀ
được thử lại NGAY (tối đa 3 lần, làm mới kết nối trước mỗi lần) trước khi
báo lỗi hẳn — không đổi gì cho job "Lịch sử"/lần chạy đầu tiên.

**Các bước triển khai:**
1. `git pull origin main`.
2. (Tuỳ chọn) Thêm `DATASOURCE_INCREMENTAL_REQUEST_TIMEOUT_MS=90000` vào
   `etl/.env` nếu muốn đổi khác mặc định 90 giây — KHÔNG bắt buộc, có sẵn
   giá trị mặc định nếu bỏ qua bước này.
3. `pm2 restart hcrc-etl` (BẮT BUỘC — đổi logic lấy kết nối/trích xuất).
4. Kiểm tra: etl-admin → "Đồng bộ" → theo dõi "Job lỗi trong 24h qua" sau
   vài giờ — số lượt lỗi "operation timed out..." giảm rõ rệt so với
   trước; `pm2 logs hcrc-etl` thấy dòng "⏳ [...] Lỗi mạng khi trích xuất
   lô dữ liệu (lần N/2): ... — làm mới kết nối, thử lại sau 5s..." khi có
   VPN chập chờn (bình thường, không phải lỗi cần xử lý tay).

---

## 8.85 — Sửa màn hình trắng khi vào URL không khớp route nào (rp-user)

**Thay đổi**: thêm route "bắt đáy" (`path="*"` → về trang chủ) cho
rp-user — trước đây 1 URL không khớp route nào (vd gõ tay `/system`)
làm mất luôn cả sidebar/topbar, chỉ còn trang trắng.

**Các bước triển khai (chỉ frontend, KHÔNG cần restart backend nào):**
1. `git pull origin main`.
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. Kiểm tra: gõ thẳng URL `.../system` (hoặc URL bất kỳ không có trang) →
   về trang chủ, sidebar/topbar hiện bình thường (không còn trang trắng).

---

## 8.84 — Dropdown "Chọn nhóm" thay thẻ lưới ở trang Dashboard (rp-user)

**Thay đổi**: trang Dashboard (rp-user) chọn nhóm bằng dropdown (cùng
kiểu "Chọn báo cáo" ở trang Báo cáo) thay thẻ lưới cũ — chỉ đổi giao
diện, không đổi dữ liệu/quyền xem.

**Các bước triển khai (chỉ frontend, KHÔNG cần restart backend nào):**
1. `git pull origin main`.
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. Kiểm tra: trang Dashboard (có ≥ 2 nhóm) → thấy dropdown "Chọn nhóm"
   thay thẻ lưới cũ → chọn nhóm khác → danh sách ô đổi đúng theo nhóm.

---

## 8.83 — PWA thật cho etl-admin + api-admin (đồng bộ ngang rp-user)

**Thay đổi**: etl-admin + api-admin giờ là PWA thật (manifest + service
worker qua `vite-plugin-pwa`), cài được "Thêm vào màn hình chính" trên
điện thoại như rp-user đã có từ bản 6.18. Kiểm tra lại responsive cả 3
app ở khung điện thoại — không phát hiện lỗi mới.

**Các bước triển khai (giống bản 6.18 — có gói npm MỚI + sửa Nginx):**
1. `git pull origin main`.
2. `cd etl-admin && npm install && cd ../api-admin && npm install` (gói
   mới `vite-plugin-pwa`).
3. `cd etl-admin && npm run build && cd ../api-admin && npm run build`,
   copy `dist/` mới (giờ có thêm `manifest.webmanifest`, `sw.js`,
   `registerSW.js`, `workbox-*.js` — copy TOÀN BỘ `dist/`, không thiếu
   file nào).
4. **Sửa tay Nginx** (nếu dùng mô hình Nginx đọc thẳng file, không phải
   PM2-only): thêm khối `location = /manifest.webmanifest {
   default_type application/manifest+json; add_header Cache-Control
   "no-cache" always; }` vào server block `api-admin.hcrc.vidu.vn` VÀ
   `etl-admin.hcrc.vidu.vn` — xem `deploy/nginx.conf` mục tương ứng.
   `nginx -t` rồi `systemctl reload nginx`. (Mô hình PM2-only/
   `serve-static.js` KHÔNG cần sửa gì — đã tự nhận `manifest.webmanifest`
   dùng chung cho cả 3 app từ trước.)
5. Kiểm tra: mở etl-admin/api-admin bằng điện thoại thật → Android Chrome
   (menu ⋮ → "Cài đặt ứng dụng") hoặc iOS Safari (Chia sẻ → "Thêm vào màn
   hình chính") → icon riêng từng app hiện trên màn hình chính, mở toàn
   màn hình (không thanh địa chỉ trình duyệt).

---

## 8.81 — Xoá kèm job đồng bộ khi Nguồn dữ liệu còn job tham chiếu (ETL)

**Thay đổi**: xoá 1 Nguồn dữ liệu bị chặn (còn Sync Job tham chiếu) giờ
hỏi thêm "Xoá CẢ N job này CÙNG LÚC với nguồn?" — đồng ý thì xoá job
trước rồi xoá nguồn, trong 1 thao tác, không cần tự qua trang "Đồng bộ"
xoá job trước. `DELETE /data-sources/:id` nhận thêm `cascadeJobs: true`.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (BẮT BUỘC — route DELETE đổi logic).
3. `cd etl-admin && npm run build`, copy `dist/` mới.
4. Kiểm tra: xoá 1 nguồn còn job tham chiếu → thấy hộp thoại hỏi RIÊNG
   "Xoá CẢ N job này..." nêu đúng tên job → đồng ý → nguồn VÀ các job đó
   đều mất; bấm "Huỷ" ở bước 2 → không mất gì cả, giữ nguyên lỗi chặn.

---

## 8.80 — Bật/Tắt hàng loạt + sửa xoá hàng loạt dừng cả loạt (ETL)

**Thay đổi**: thêm nút "Bật N đã chọn"/"Tắt N đã chọn" cho trang "Nguồn
dữ liệu" và "Đồng bộ" (etl-admin). Sửa vòng lặp xoá hàng loạt (2 trang
này) để lỗi 1 mục (vd nguồn còn job tham chiếu) KHÔNG còn chặn các mục
khác — trước đây dừng im lặng ngay mục đầu tiên bị lỗi.

**Các bước triển khai:**
1. `git pull origin main`.
2. `cd etl-admin && npm run build`, copy `dist/` mới (sửa thuần frontend
   — KHÔNG cần `pm2 restart` backend).
3. Kiểm tra: Nguồn dữ liệu/Đồng bộ → tick nhiều dòng → thấy đủ 3 nút
   "Bật N"/"Tắt N"/"Xoá N đã chọn" → bấm "Bật"/"Tắt" đổi đúng trạng thái
   TOÀN BỘ dòng đã chọn; thử xoá hàng loạt khi 1 nguồn còn job tham
   chiếu → các nguồn KHÁC vẫn xoá được, trang báo rõ tên nguồn bị chặn.

---

## 8.79 — KHẨN: Sửa crash rp-server trên Node < 22.4

**Thay đổi**: `rp-server/lib/trustedCa.js` (bản 8.72) gọi API chỉ có từ
Node >= 22.4 ngay lúc nạp module — crash TOÀN BỘ `hcrc-rp-server` trên
server chạy Node cũ hơn (mọi API kể cả captcha/`/api/me` đều 502). Sửa
tự nhận diện Node không hỗ trợ → tắt gọn tính năng "CA tin cậy" thay vì
crash cả tiến trình.

**Các bước triển khai (KHẨN — làm ngay):**
1. `git pull origin main`.
2. `pm2 restart hcrc-rp-server` (BẮT BUỘC — sửa thuần code, không đổi
   CSDL, không cần `npm install`/build frontend).
3. Kiểm tra NGAY: `pm2 status hcrc-rp-server` → cả 2 worker `online`
   (không còn `errored`); `pm2 logs hcrc-rp-server` → không còn dòng
   `TypeError: tls.getCACertificates is not a function`; mở lại trang
   đăng nhập report.hcrc.vn → captcha hiện ảnh bình thường, đăng nhập
   được. Nếu server này có dùng tính năng "CA tin cậy" (trang "Chứng chỉ
   TLS" → mục CA tin cậy) và Node hiện tại < 22.4: mục đó trống, thêm CA
   mới báo lỗi rõ "cần Node.js >= 22.4" — cần nâng cấp Node.js trên server
   rồi `pm2 restart hcrc-rp-server` lại để dùng được tính năng này (không
   ảnh hưởng gì khác nếu chưa nâng cấp).

---

## 8.78 — Đồng bộ 2FA đổi/thêm thiết bị + vân tay/Face ID (WebAuthn) — ETL, API

**Thay đổi**: đồng bộ đầy đủ ngang rp-user (bản 8.40/8.41) cho CẢ
etl-admin lẫn api-admin — "Đặt lại mã 2FA" (đổi thiết bị Authenticator) +
đăng ký vân tay/Face ID (WebAuthn), lúc đăng nhập có thêm nút "Dùng vân
tay/Face ID" thay HẲN bước nhập mã 2FA. Có bảng CSDL mới + gói npm mới +
BẮT BUỘC khai domain thật cho CẢ 2 app.

**Các bước triển khai (giống bản 8.41, nhân đôi cho etl-admin VÀ
api-admin):**
1. `git pull origin main`
2. Chạy lại `etl-db/schema.sql` (thêm bảng `admin.AdminWebAuthnCredentials`,
   an toàn chạy lại nhiều lần) VÀ `api-db/schema.sql` (bảng cùng tên, CSDL
   riêng `HCRC_API`).
3. **Thêm vào `etl/.env`**: `WEBAUTHN_RP_ID=<domain thật etl-admin, không
   có https://>` và `WEBAUTHN_RP_ORIGIN=https://<domain thật etl-admin>`.
4. **Thêm vào `api-server/.env`**: `WEBAUTHN_RP_ID=<domain thật api-admin>`
   và `WEBAUTHN_RP_ORIGIN=https://<domain thật api-admin>`. THIẾU 1 trong 2
   biến ở mỗi app thì tính năng vân tay tự tắt ở ĐÚNG app đó (không crash,
   "Đặt lại mã 2FA" vẫn dùng được bình thường).
5. `cd etl && npm install` VÀ `cd api-server && npm install` (gói mới
   `@simplewebauthn/server`).
6. `cd etl-admin && npm run build`, copy `dist/` mới VÀ `cd api-admin &&
   npm run build`, copy `dist/` mới (gói mới `@simplewebauthn/browser`).
7. `pm2 restart hcrc-etl` VÀ `pm2 restart hcrc-api-server` (BẮT BUỘC —
   route mới `/admin/webauthn/*`).
8. Kiểm tra bằng THIẾT BỊ THẬT (điện thoại/laptop có vân tay/Face ID,
   không mô phỏng được), LÀM Ở CẢ 2 APP: "Tài khoản của tôi" (tài khoản
   Admin hệ thống) có thêm mục "Bảo mật — Xác thực hai yếu tố" (thử "Đặt
   lại mã 2FA" 1 lần, mã cũ ngừng dùng được) và "Bảo mật — Vân tay / Face
   ID" (đăng ký 1 thiết bị, đăng xuất/đăng nhập lại, bấm "Dùng vân tay/Face
   ID" vào thẳng hệ thống không cần gõ mã 6 số).

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.78 — 2FA đổi thiết bị + WebAuthn
cho ETL, API.md`.

---

## 8.77 — Xuất Excel chưa mã hoá cho Nguồn dữ liệu

**Thay đổi**: thêm nút "Xuất Excel (danh sách hiện có, chưa mã hoá)" ở
trang Nguồn dữ liệu — cột Password luôn để trống (an toàn), nộp lại qua
Nhập hàng loạt với Password để trống = giữ nguyên mật khẩu cũ. Sửa kèm
backend để chấp nhận Password trống khi "Name" đã tồn tại. Chi tiết:
`deploy/Cập nhật bản 8.77 — Xuất Excel chưa mã hoá cho Nguồn dữ liệu.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (BẮT BUỘC — route mới + sửa logic nhập hàng
   loạt).
3. `cd etl-admin && npm run build`, copy `dist/` mới (nút mới ở trang
   Nguồn dữ liệu).
4. Kiểm tra: vào Nguồn dữ liệu → "Xuất Excel (danh sách hiện có, chưa mã
   hoá)" → mở file → cột Password trống, các cột khác đúng dữ liệu thật →
   sửa 1 dòng (vd đổi Server) → nộp lại qua "Nhập hàng loạt" (để nguyên
   Password trống) → dòng đó cập nhật đúng Server mới, mật khẩu KHÔNG đổi
   (vẫn kết nối được như trước).

---

## 8.76 — Sửa treo khi xoá hàng loạt Nguồn dữ liệu (ETL)

**Thay đổi**: sửa `etl/lib/dataSourcePool.js` (timeout 5s khi đóng kết nối
cũ, trước đây có thể treo vĩnh viễn nếu nguồn DSmart16 rớt mạng kiểu
"zombie") + `etl/routes/admin/dataSources.js` (báo lỗi rõ ràng khi xoá
nguồn còn Sync Job tham chiếu, thay vì lỗi SQL thô). Sửa thuần backend,
không đổi CSDL.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (BẮT BUỘC — nạp code mới).
3. Kiểm tra: chọn nhiều "Nguồn dữ liệu"/"Đồng bộ" → xoá hàng loạt — không
   còn bị treo (kể cả khi 1 nguồn trong đó đang mất kết nối mạng thật).

---

## 8.75 — Báo cáo Đơn đặt hàng / Đơn nhập hàng / So sánh đặt–nhận

**Thay đổi**: thêm 3 báo cáo mới dựa trên dữ liệu đơn hàng DSmart16
(`ST_ORDER`/`ST_ORDER_ARC`). Chi tiết đầy đủ: `bc-don-dat-hang.md`,
`deploy/Cập nhật bản 8.75 — Báo cáo Đơn đặt hàng-Nhập hàng-So sánh.md`.

**Các bước triển khai (CHƯA xong bước DBA — xem bước 1):**
1. **[DBA]** Đối chiếu VIEW mẫu ở `bc-don-dat-hang.md` mục 2 với tên cột
   THẬT của `ST_ORDER`/`ST_ORDER_ARC` (hiện chỉ là VÍ DỤ, chưa xác nhận) —
   tạo `CREATE VIEW dbo.vw_DonDatHangChiNhanh` trên DSMART16 với tên cột
   ĐÃ SỬA ĐÚNG.
2. `git pull origin main`.
3. Chạy `rp-db/schema.sql` (BẮT BUỘC — sửa `CK_ReportCatalog_SourceType`,
   kèm fix 2 giá trị thiếu từ bản 8.68).
4. `cd etl && node scripts/seedDonDatHangSync.js` (cần
   `DSMART16_SERVER`/`DSMART16_USER`/`DSMART16_PASSWORD` trong `.env`, xem
   đầu file script) — tạo Sync Job domain `don_dat_hang`.
5. `cd rp-server && node scripts/seedPurchaseOrderReports.js` — tạo 3
   `ReportCatalog`.
6. Vào rp-user → Hệ thống → Phân quyền — gán quyền xem 3 `ReportId`
   (`bc-don-dat-hang`/`bc-don-nhap-hang`/`bc-so-sanh-dat-nhan`) cho đúng
   vai trò.
7. `pm2 restart hcrc-etl hcrc-rp-server` (nạp code mới —
   `purchaseOrderRunner.js`/route `SourceType='purchaseOrder'`).
8. Kiểm tra: đợi tối đa 15 phút (chu kỳ đồng bộ) rồi mở 1 trong 3 báo cáo
   — có dữ liệu đúng siêu thị đã khai "Ánh xạ Điểm - STK_ID"; siêu thị
   CHƯA khai ánh xạ sẽ KHÔNG xuất hiện (không phải lỗi — bổ sung ánh xạ để
   hiện ra).

---

## 8.74 — Sửa lỗi captcha đăng nhập hiện rỗng không log (KHẨN)

**Thay đổi**: sửa `src/lib/api.js` (cả 3 app) để KHÔNG còn âm thầm coi
response không phải JSON (dù status 200) là thành công — trước đây khiến
captcha (và bất kỳ API nào khác gặp tình huống tương tự) hiện rỗng mà
không log lỗi ở đâu cả. Chi tiết đầy đủ + cách chẩn đoán nguyên nhân gốc
(có thể là thiếu `PROXY_PREFIX`/`PROXY_TARGET_PORT` ở triển khai PM2-only):
`deploy/Cập nhật bản 8.74 — Sửa lỗi captcha đăng nhập hiện rỗng không
log.md`.

**Các bước triển khai (BẮT BUỘC — ảnh hưởng toàn bộ 3 trang đăng nhập):**
1. `git pull origin main`.
2. `cd rp-user && npm run build`, `cd ../etl-admin && npm run build`,
   `cd ../api-admin && npm run build` — copy `dist/` mới cho cả 3 giao
   diện (sửa thuần frontend, KHÔNG cần restart backend/PM2 nào).
3. **Kiểm tra NGAY xem captcha đã hiện ảnh chưa** ở cả 3 trang đăng nhập
   (report/etl-admin/api-admin). Nếu VẪN trống:
   a. Mở DevTools (F12) → tab Console lúc tải lại trang đăng nhập — giờ
      PHẢI thấy dòng lỗi rõ ràng "Không tải được captcha: ...".
   b. Nếu lỗi là "Phản hồi không phải JSON" → chạy
      `curl -i https://<domain>/api/auth/captcha` (đổi `/api` thành
      `/admin` cho etl-admin/api-admin) — nếu trả về HTML thay vì JSON,
      server đang chạy theo mô hình "PM2-only" (không Nginx) và THIẾU 2
      biến môi trường `PROXY_PREFIX`/`PROXY_TARGET_PORT` ở tiến trình
      giao diện tương ứng trong `deploy/ecosystem.config.js` — thêm đúng
      2 biến này (xem chú thích đầu `deploy/serve-static.js`) rồi
      `pm2 restart hcrc-rp-user`/`hcrc-etl-admin`/`hcrc-api-admin`. Đây là
      SỬA CẤU HÌNH, không phải chạy lại bước nào ở trên.

---

## 8.73 — Thu hẹp "CA tin cậy": chỉ còn report server

**Thay đổi**: gỡ bỏ phần "CA tin cậy" (bản 8.72) khỏi etl và api-server
(backend + UI etl-admin/api-admin) theo yêu cầu người dùng — tính năng
này CHỈ còn ở rp-server/rp-user. Không ảnh hưởng gì nếu chưa từng thêm CA
nào ở etl/api-server (file `.pem` cũ trong `certs/trusted-ca/` của 2 hệ
thống này, nếu có, không còn được đọc nữa — có thể xoá thủ công, không
bắt buộc). Chi tiết đầy đủ: `deploy/Cập nhật bản 8.73 — Thu hẹp CA tin
cậy chỉ còn report server.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl hcrc-api-server` (BẮT BUỘC — bỏ route
   `/admin/trusted-ca`; `hcrc-rp-server` KHÔNG cần restart, không đổi).
3. `cd etl-admin && npm run build`, `cd ../api-admin && npm run build`,
   copy `dist/` mới cho 2 giao diện này (trang "Chứng chỉ TLS" bỏ phần
   "CA tin cậy", trở lại đúng bản 8.71) — rp-user KHÔNG cần build lại.
4. Không có bước kiểm tra riêng — nếu etl-admin/api-admin đã từng thêm CA
   tin cậy, admin sẽ không còn thấy phần đó nữa (bình thường, đúng ý).

---

## 8.72 — "CA tin cậy": nhận diện HTTPS của hệ thống khác khi PM2 tự gọi ra ngoài

**Thay đổi**: thêm phần "CA tin cậy" vào CÙNG trang "Chứng chỉ TLS" (bản
8.71) ở cả 3 giao diện — chiều NGƯỢC LẠI: khi etl/api-server/rp-server tự
GỌI RA sang hệ thống khác dùng HTTPS ký bởi CA nội bộ/tự tạo (vd rp-server
gọi api-server, bản 8.70), admin thêm đúng CA đó để Node tin tưởng, áp
dụng NGAY không cần restart. Tính năng TỰ CHỌN, không ảnh hưởng gì nếu
chưa dùng. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.72 — CA tin cậy cho
cuộc gọi HTTPS ra ngoài.md`.

**Các bước triển khai (CHỈ cần nếu 2 service nội bộ/bên ngoài gọi nhau
qua HTTPS bằng CA không phải CA công khai — bỏ qua nếu không gặp lỗi
"self signed certificate" khi gọi ra):**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server` (BẮT BUỘC — thêm
   route/lib mới, KHÔNG đổi hành vi nếu chưa thêm CA nào).
3. Build + copy `dist/` mới cho cả 3 giao diện (trang "Chứng chỉ TLS" có
   thêm phần "CA tin cậy").
4. Vào trang "Chứng chỉ TLS" của ĐÚNG hệ thống đang GỌI RA bị lỗi (vd
   rp-server gọi api-server lỗi thì vào rp-user) → phần "CA tin cậy" →
   thêm nhãn gợi nhớ + file CA của hệ thống BÊN KIA → áp dụng ngay, không
   cần restart.
5. Kiểm tra lại: cuộc gọi trước đó bị lỗi "self signed certificate" nay
   thành công.

---

## 8.71 — Upload chứng chỉ TLS qua giao diện web cho cả 3 hệ thống (PM2 tự chạy HTTPS)

**Thay đổi**: thêm trang "Chứng chỉ TLS" ở cả 3 giao diện quản trị
(etl-admin/api-admin/rp-user) — admin upload CA/private key/public cert,
tiến trình backend tương ứng (etl/api-server/rp-server) VÀ giao diện tĩnh
song sinh tự chạy HTTPS trực tiếp, không cần Nginx. Tính năng TỰ CHỌN
(opt-in), mặc định tắt — không ảnh hưởng gì hệ thống đang dùng Nginx.
Chi tiết đầy đủ + hướng dẫn CA nội bộ giữa các service: `deploy/Cập nhật
bản 8.71 — Upload chứng chỉ TLS qua giao diện web.md`.

**Các bước triển khai (CHỈ cần nếu muốn dùng tính năng này — bỏ qua hoàn
toàn nếu hệ thống đang dùng Nginx để lo TLS):**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl hcrc-api-server hcrc-rp-server` (BẮT BUỘC — thêm
   route/lib mới, KHÔNG đổi hành vi nếu chưa upload chứng chỉ nào).
3. `cd etl-admin && npm run build`, `cd ../api-admin && npm run build`,
   `cd ../rp-user && npm run build`, copy `dist/` mới cả 3 (trang "Chứng
   chỉ TLS" mới).
4. Vào từng trang (etl-admin/api-admin/rp-user, chỉ tài khoản vai trò hệ
   thống thấy mục "Chứng chỉ TLS") → upload private key + public cert
   (+ CA/chain nếu có) → trang báo "Lần upload ĐẦU TIÊN — cần restart" →
   chạy đúng lệnh `pm2 restart` được hiện ra.
5. (Tuỳ chọn, nếu muốn giao diện tĩnh — rp-user/api-admin/etl-admin — CŨNG
   chạy HTTPS, không chỉ backend) Thêm biến `TLS_CERT_DIR` vào
   `deploy/ecosystem.config.js` của ĐÚNG tiến trình giao diện tĩnh, trỏ
   tới thư mục `certs/` của backend song sinh (vd `TLS_CERT_DIR:
   '../etl/certs'` cho `hcrc-etl-admin`) rồi `pm2 restart` tiến trình đó.
6. (Nếu 2 service NỘI BỘ gọi lẫn nhau qua HTTPS bằng CA tự tạo/nội bộ —
   vd rp-server gọi api-server, bản 8.70) Copy file CA.pem sang máy/máy
   chủ bên GỌI, đặt `NODE_EXTRA_CA_CERTS=/đường-dẫn/ca.pem` trong `.env`
   của service đó rồi restart — xem chi tiết lý do + ví dụ ở file deploy
   riêng.
7. Kiểm tra lại: `curl -k https://<ip-máy-chủ>:<cổng>/` (etl 4003/api-server
   4002/rp-server 4001, và 3 giao diện nếu làm bước 5) trả về đúng dữ liệu;
   lần upload SAU (gia hạn) không cần restart, áp dụng ngay.

---

## 8.70 — Upload cảnh báo hàng tồn NGAY trên rp-user (siêu thị tự upload)

**Thay đổi**: thêm đường upload MỚI cho file ngưỡng cảnh báo hàng tồn —
siêu thị tự upload NGAY trên rp-user (trang mới "Upload cảnh báo hàng
tồn"), rp-server tự chặn đúng theo "Phạm vi dữ liệu" của người đăng nhập
rồi gọi API NỘI BỘ sang api-server để ghi thẳng vào CSDL ETL (api-server
dùng lại tài khoản SQL etl_admin đã có sẵn, KHÔNG đụng gì etl/etl-admin).
Đường upload cũ qua etl-admin (admin HO, bản 8.68/8.69) vẫn giữ nguyên,
chạy song song, cùng ghi 1 bảng. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.70 — Upload cảnh báo hàng tồn từ rp-user.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `rp-db/schema.sql` (BẮT BUỘC — thêm menu mới
   `stock-alert-upload`).
3. Khai biến môi trường MỚI ở **CẢ 2** `.env`:
   - `rp-server/.env`: `INTERNAL_API_SERVER_URL` (URL gốc api-server, vd
     `http://localhost:4002`) và `INTERNAL_API_SECRET` (chuỗi bí mật tự
     chọn).
   - `api-server/.env`: `ETL_DB_SERVER`/`ETL_DB_DATABASE`/`ETL_DB_USER`/
     `ETL_DB_PASSWORD` (**COPY Y NGUYÊN** giá trị `ADMIN_*` đang có trong
     `etl/.env` — dùng lại đúng tài khoản `etl_admin`, KHÔNG tạo tài khoản
     SQL mới) và `INTERNAL_API_SECRET` (**PHẢI khớp y hệt** giá trị vừa
     đặt ở rp-server/.env). Tuỳ chọn: `INTERNAL_ALLOWED_IPS` (IP máy chủ
     rp-server, nếu muốn thêm lớp chặn IP).
4. `pm2 restart hcrc-rp-server` và `pm2 restart hcrc-api-server` (BẮT
   BUỘC — KHÔNG cần restart `hcrc-etl`, bản này không đụng etl).
5. `cd rp-user && npm run build`, copy `dist/` mới (trang "Upload cảnh báo
   hàng tồn" mới).
6. rp-user → "Vai trò" → cấp quyền menu "Upload cảnh báo hàng tồn" cho vai
   trò "Siêu thị"/vai trò cần dùng (mặc định CHƯA ai có quyền này).
7. Kiểm tra lại: đăng nhập 1 tài khoản đã gán "Phạm vi dữ liệu" 1 siêu thị
   (bản 8.50) → vào "Upload cảnh báo hàng tồn" → thấy đúng tên siêu thị
   mình → upload file đúng phạm vi → thành công; thử file có dòng thuộc
   siêu thị khác → bị từ chối rõ ràng (400), không ghi gì. Vào etl-admin →
   "Cảnh báo hàng tồn" → thấy đúng dữ liệu vừa upload từ rp-user.

---

## 8.69 — Sửa THIẾU SÓT bản 8.68: chặn đúng theo siêu thị + sửa lỗi import xoá nhầm dữ liệu siêu thị khác

**Thay đổi**: 2 lỗi của bản 8.68 ở trang etl-admin "Cảnh báo hàng tồn" —
(1) upload file của 1 siêu thị trước đây XOÁ SẠCH ngưỡng của MỌI siêu thị
khác (nay chỉ thay đúng (các) siêu thị có trong file); (2) etl-admin
TRƯỚC GIỜ không có khái niệm "tài khoản chỉ thấy 1 siêu thị" (nay thêm
bảng `admin.AdminUserStoreAccess` + gán qua trang "Phân quyền" → nút "Gán
siêu thị", áp dụng cho GET/DELETE/import của trang "Cảnh báo hàng tồn").
Chi tiết đầy đủ: `deploy/Cập nhật bản 8.69 — Chặn đúng theo siêu thị cho
Cảnh báo hàng tồn.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` (BẮT BUỘC — bảng mới
   `admin.AdminUserStoreAccess`).
3. `pm2 restart hcrc-etl` (BẮT BUỘC — sửa cả `lib/adminPermissions.js` và
   các route `/admin/users`, `/admin/stock-alert-thresholds`).
4. `cd etl-admin && npm run build`, copy `dist/` mới (trang "Phân quyền"
   có cột + nút mới).
5. Vào "Phân quyền" → với mỗi tài khoản chỉ quản lý 1 (vài) siêu thị cụ
   thể, bấm "Gán siêu thị" → chọn đúng (các) siêu thị đó → Lưu. Tài khoản
   KHÔNG gán gì (mặc định) = xem/sửa được TOÀN BỘ (giữ nguyên hành vi cũ
   — an toàn ngược, không tự ý giới hạn tài khoản nào chưa được gán rõ).
6. Kiểm tra lại: đăng nhập thử 1 tài khoản đã gán siêu thị → vào "Cảnh
   báo hàng tồn" → chỉ thấy đúng dòng của siêu thị đó; thử upload file có
   dòng thuộc siêu thị khác → phải bị từ chối rõ ràng (400), không ghi gì.

---

## 8.68 — Báo cáo tồn kho theo ngưỡng + Cảnh báo hàng tồn

**Thay đổi**: 2 báo cáo tồn kho mới — "Tồn kho theo ngưỡng" (tự chọn chiều
trên/dưới + mức lọc ngay trên bộ lọc) và "Cảnh báo hàng tồn" (ngưỡng riêng
từng cặp Mã hàng/Siêu thị, upload qua etl-admin). Dùng lại đúng domain
`banhang_sku`/`tonkho_sku` đã có — KHÔNG CẦN VIEW MỚI nếu báo cáo
"bc-ton-kho-0" đã chạy ổn. Áp "Phạm vi dữ liệu" (bản 8.50/8.51) theo siêu
thị cho cả 2. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.68 — Báo cáo tồn
kho theo ngưỡng + Cảnh báo hàng tồn.md`.

**Các bước triển khai:**
1. `git pull origin main`.
2. (Nếu CHƯA làm báo cáo "bc-ton-kho-0") DBA tạo 2 VIEW + chạy
   `node scripts/seedZeroStockSkuSync.js` — xem file chi tiết ở trên.
3. Chạy lại `etl-db/schema.sql` (BẮT BUỘC — bảng mới
   `etl.StockAlertThresholds`).
4. `pm2 restart hcrc-etl` và `pm2 restart hcrc-rp-server` (BẮT BUỘC).
5. `cd etl-admin && npm run build`, `cd rp-user && npm run build`, copy
   `dist/` mới cả 2.
6. `cd rp-server && node scripts/seedStockThresholdReport.js && node
   scripts/seedStockAlertReport.js`.
7. Gán quyền menu "Cảnh báo hàng tồn" (etl-admin) + quyền xem 2 báo cáo
   mới (rp-user → Phân quyền).
8. etl-admin → "Cảnh báo hàng tồn" → upload danh sách ngưỡng (nếu dùng).

## 8.67 — Sửa THIẾU SÓT: SMTP (Postfix/Exchange/Gmail) chưa hỗ trợ chứng chỉ TLS tự ký

**Thay đổi**: nhánh SMTP (Postfix/Exchange qua SMTP/Gmail) thiếu cờ bỏ
qua kiểm tra chứng chỉ TLS tương đương EWS — chứng chỉ TỰ KÝ (phổ biến ở
Postfix nội bộ) bị từ chối thẳng, gửi thất bại dù host/port/mật khẩu
đúng. `app.EmailSettings` thêm cột `SmtpInsecureTls`; `rp-server/lib/
mailer.js` + `etl/lib/mailer.js` (biến `.env` mới `SMTP_INSECURE_TLS`)
truyền `tls.rejectUnauthorized` theo cờ này. Đã kiểm chứng bằng test thật
(máy chủ SMTPS giả, chứng chỉ tự ký) — lỗi "self-signed certificate"
trước khi sửa, gửi được sau khi sửa.

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `rp-db/schema.sql` (BẮT BUỘC — thêm cột `SmtpInsecureTls` vào
   `app.EmailSettings`, an toàn chạy lại nhiều lần, mặc định `0`, không
   đổi cấu hình đang chạy).
3. `pm2 restart hcrc-rp-server` và `pm2 restart hcrc-etl` (BẮT BUỘC — đổi
   `lib/mailer.js` của cả 2).
4. `cd rp-user && npm run build`, copy `dist/` mới (checkbox mới ở "Thiết
   lập email").
5. Nếu Postfix/SMTP dùng chứng chỉ TỰ KÝ: rp-user → "Thiết lập email" →
   tick "Bỏ qua kiểm tra chứng chỉ TLS" → Lưu → "Gửi thử" xác nhận gửi
   được; ETL (nếu alert email cũng qua Postfix này): thêm
   `SMTP_INSECURE_TLS=true` vào `etl/.env` → `pm2 restart hcrc-etl`.

Không ảnh hưởng gateway dùng chứng chỉ CA công khai hợp lệ (mặc định vẫn
kiểm tra chứng chỉ như trước).

## 8.66 — Thêm preset Gmail, giữ đủ 4 phương thức SMTP/EWS trong "Thiết lập email"

**Thay đổi**: thêm preset "Gmail — đăng nhập qua SMTP (cổng 587)" vào
dropdown "Loại email gateway" (`smtp.gmail.com`, port 587, kèm hướng dẫn
bật "Xác minh 2 bước" + tạo "Mật khẩu ứng dụng"). Thuần frontend, không
đổi backend/CSDL.

**Các bước triển khai:**
1. `git pull origin main`.
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. Không cần restart backend, không cần chạy lại CSDL.
4. Kiểm tra: "Thiết lập email" → dropdown có đủ 5 lựa chọn, chọn "Gmail"
   tự điền `smtp.gmail.com`/587.

## 8.65 — Gửi email qua Exchange bằng EWS (API riêng, không qua SMTP)

**Thay đổi**: thêm `rp-server/lib/ewsMailer.js` — gửi email qua Exchange
Web Services (EWS, HTTPS riêng của Exchange, Basic Auth username/password)
cho Exchange CÀI TẠI CHỖ (KHÔNG dùng được cho Exchange Online/Office 365).
`app.EmailSettings` thêm cột `Protocol`/`EwsUrl`/`EwsInsecureTls`;
`lib/mailer.js` rẽ nhánh theo `Protocol`, mọi nơi gọi `sendMail()` tự hoạt
động với cả 2 giao thức. "Thiết lập email" có thêm lựa chọn "Exchange tại
chỗ — API EWS" trong dropdown gateway.

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `rp-db/schema.sql` (BẮT BUỘC — thêm cột `Protocol`/`EwsUrl`/
   `EwsInsecureTls` vào `app.EmailSettings`, an toàn chạy lại nhiều lần,
   cấu hình SMTP đang có tự chuyển `Protocol='smtp'`, không đổi gì).
3. `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi `lib/mailer.js`, file mới
   `lib/ewsMailer.js`, route `routes/emailSettings.js`).
4. `cd rp-user && npm run build`, copy `dist/` mới (dropdown "Thiết lập
   email" có thêm lựa chọn EWS).
5. Nếu dùng Exchange qua EWS: rp-user → "Thiết lập email" → chọn "Exchange
   tại chỗ — API EWS" → điền EWS URL đầy đủ (hỏi IT quản trị Exchange nếu
   không rõ, thường dạng `https://<máy chủ>/EWS/Exchange.asmx`) + Username/
   Password đăng nhập mailbox + "Địa chỉ gửi (From)" → tick "Bỏ qua kiểm
   tra chứng chỉ TLS" NẾU máy chủ dùng chứng chỉ tự ký → Lưu → "Gửi thử"
   xác nhận gửi được.

Không đổi CSDL/cấu hình khác đang chạy ổn (mặc định vẫn `Protocol='smtp'`
cho tới khi admin tự đổi).

---

## 8.64 — Gợi ý cấu hình theo loại email gateway (Postfix/Exchange) + tương thích Exchange

**Thay đổi**: thêm dropdown "Loại email gateway" ở "Thiết lập email"
(rp-user) — chọn Postfix/Exchange Online/Exchange tại chỗ tự điền sẵn
host/port/Secure, vẫn sửa tay được. `rp-server/lib/mailer.js` và
`etl/lib/mailer.js` thêm `requireTLS` khi dùng cổng không mã hoá ngay từ
đầu (587/25) + có xác thực username/mật khẩu — bắt buộc STARTTLS trước
khi gửi thông tin đăng nhập.

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` và `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi
   `lib/mailer.js` của cả 2).
3. `cd rp-user && npm run build`, copy `dist/` mới (dropdown mới ở "Thiết
   lập email").
4. Kiểm tra: rp-user → "Thiết lập email" → chọn "Exchange Online / Office
   365" → tự điền `smtp.office365.com`/587/bỏ Secure → điền Username =
   email đăng nhập đầy đủ + mật khẩu (mật khẩu ứng dụng nếu tài khoản bật
   MFA) → "Gửi thử" nhận được email.

Không đổi CSDL, không ảnh hưởng cấu hình Postfix/SMTP khác đang chạy ổn.

---

## 8.63 — Sửa gửi email tương thích cổng 465 (Postfix)

**Thay đổi**: cổng 465 (SMTPS, vd Postfix của người dùng) bắt buộc TLS
ngay từ đầu kết nối — thiếu `secure:true` đúng cho cổng này là lý do email
gửi thất bại dù host/port/mật khẩu đúng. `etl/lib/mailer.js` tự nhận
`secure=true` theo cổng 465 khi `.env` chưa khai `SMTP_SECURE` rõ ràng;
`rp-server/lib/mailer.js` ép `secure=true` khi `SmtpPort=465` bất kể
checkbox đã lưu. `api-server` không có tính năng gửi email nên không áp
dụng (theo đúng yêu cầu người dùng).

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` và `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi
   `lib/mailer.js` của cả 2).
3. `cd rp-user && npm run build`, copy `dist/` mới (đổi
   `EmailSettingsPage.jsx` — chỉ thêm gợi ý tick "Secure", không bắt buộc
   phải build ngay để backend hoạt động đúng).
4. Nếu dùng cổng 465: etl → sửa `.env` thành `SMTP_PORT=465` (xoá hoặc để
   nguyên `SMTP_SECURE`, không bắt buộc đổi — hệ thống tự nhận đúng theo
   cổng); rp-user → "Thiết lập email" → đổi "SMTP port" thành `465` → Lưu
   → "Gửi thử" để xác nhận gửi được qua Postfix.
5. Kiểm tra: etl — tạm làm 1 job lỗi kết nối để xem email cảnh báo có tới
   không (hoặc đợi lần lỗi thật); rp-user — "Thiết lập email" → "Gửi thử"
   nhận được email tại hộp thư đã nhập.

Không đổi CSDL, không ảnh hưởng cấu hình SMTP cổng 587/25 đang chạy ổn.

---

## 8.62 — Chọn nhiều dòng + xoá hàng loạt (toàn hệ thống)

**Thay đổi**: thêm checkbox chọn nhiều dòng + nút "Xoá N mục đã chọn" cho
21 trang danh sách dạng bảng ở cả 3 giao diện (etl-admin, api-admin,
rp-user) — chỉ sửa frontend (React), KHÔNG đổi API/CSDL, KHÔNG có migration
hay script cần chạy tay. Quy tắc mới đã ghi vào `CLAUDE.md` cho mọi bảng
làm thêm sau này.

**Các bước triển khai:**
1. `git pull origin main`.
2. Build lại và deploy cả 3 giao diện như quy trình thường dùng (`npm run
   build` ở từng app, copy `dist/` lên server tĩnh) — không có bước gì
   khác ngoài build/deploy thông thường.
3. Kiểm tra nhanh: mở 1 trang bất kỳ trong 21 trang (vd etl-admin → Đồng
   bộ), tick vài checkbox ở cột đầu bảng, thấy nút "Xoá N mục đã chọn"
   hiện ra dưới bảng, bấm thử xoá 1 dòng rác để xác nhận hoạt động đúng.

## 8.61 — Điền đủ 34 siêu thị thật vào script tạo Nguồn dữ liệu + Sync Job (Thành viên)

**Thay đổi**: theo yêu cầu người dùng — điền đủ 34 siêu thị thật (tên +
Server/IP, từ file Excel người dùng gửi) vào `etl/scripts/seedThanhVienLiveSync.js`,
dùng chung 1 port cố định 1433 cho mọi siêu thị (theo yêu cầu riêng, khác
port từng dòng trong file Excel gốc). **File này CHỨA MẬT KHẨU CSDL THẬT
— người dùng đã được cảnh báo và xác nhận rõ ràng muốn commit nguyên văn
vào Git** (khác quy ước thông thường không lưu file có mật khẩu thật).
Khuyến nghị đổi lại mật khẩu thật sau khi triển khai xong.

**Các bước triển khai:**
1. `git pull origin main`.
2. **Bắt buộc làm trước** (nếu chưa làm): chạy file
   `deploy/Thiết lập VIEW + tài khoản etl_reader tại mỗi siêu thị Thành
   viên.sql` tại CẢ 34 máy chủ SQL Server của từng siêu thị.
3. `cd etl && node scripts/seedThanhVienLiveSync.js` — tạo/cập nhật 34
   Nguồn dữ liệu + 68 Sync Job Live (an toàn chạy lại nhiều lần).
4. Nếu chưa chạy lần nào: `cd rp-server && node scripts/seedLdtdHcrcReports.js`
   và `node scripts/seedThanhVienReportPermissions.js`.
5. Kiểm tra: etl-admin → Nguồn dữ liệu (đủ 34 dòng) → Đồng bộ (đủ 68 job
   Live, "Bật") → Log (job đã chạy thành công sau vài phút).
6. **Đổi lại mật khẩu CSDL thật ở cả 34 máy chủ** sau khi hoàn tất (mật
   khẩu hiện đã nằm trong lịch sử Git).

---

## 8.60 — Khoá nút + đổi màu lúc đang gửi dữ liệu lên server (toàn hệ thống)

**Thay đổi**: theo yêu cầu người dùng — mọi nút bấm gửi dữ liệu lên server
ở cả 3 giao diện (rp-user/etl-admin/api-admin) giờ tự khoá + đổi màu xám
rõ rệt trong lúc đang xử lý, tránh bấm lại nhiều lần gây gửi trùng yêu
cầu. Thuần sửa frontend, không đổi backend. Quy tắc này ghi vào
`CLAUDE.md` — bắt buộc áp dụng cho mọi nút làm thêm sau này.

**Các bước triển khai:**
1. `git pull origin main`.
2. `cd etl-admin && npm run build`, copy `dist/` mới.
3. `cd api-admin && npm run build`, copy `dist/` mới.
4. `cd rp-user && npm run build`, copy `dist/` mới.
5. Không cần restart backend nào (`hcrc-etl`/`hcrc-api-server`/`hcrc-rp-server`
   không đổi).
6. Kiểm tra: vào etl-admin → Đồng bộ, bấm "Chạy thử" 1 job → nút chuyển
   xám + hiện "Đang chạy..." ngay, không bấm lại được tới khi xong.

---

## 8.59 — Tự thử lại khi mất kết nối nguồn lúc đồng bộ

**Thay đổi**: theo yêu cầu người dùng sau sự cố thật (vài chi nhánh mất
mạng, job Live báo lỗi liên tục) — job đồng bộ chạy nền giờ tự thử lại
(backoff 15s→30s→60s→120s, tối đa 10 phút) khi lỗi KẾT NỐI tới nguồn,
trước khi thật sự ghi nhận thất bại. Nút "Chạy thử" tương tác không đổi
(vẫn báo lỗi ngay).

**Các bước triển khai:**
1. `git pull origin main`.
2. `pm2 restart hcrc-etl` (BẮT BUỘC — đổi `jobs/runSync.js`, `jobs/scheduler.js`,
   `routes/admin/syncJobs.js`).
3. Không cần build lại giao diện nào (không đổi etl-admin).
4. Kiểm tra: theo dõi etl-admin → Log — khi 1 job đang lỗi kết nối, thấy
   dòng "Lỗi kết nối nguồn (lần N): ... — thử lại sau Xs..." thay vì chỉ 1
   dòng lỗi rồi im lặng tới chu kỳ sau; nếu nguồn phục hồi trong 10 phút sẽ
   thấy job chạy thành công mà không cần đợi hết chu kỳ cron.

Không đổi cấu trúc CSDL, không ảnh hưởng job đang chạy ổn định.

---

## 8.58 — Đổi màu 4 báo cáo doanh thu cuối ngày LDTD/HCRC theo mẫu BRGMART

**Thay đổi**: theo yêu cầu người dùng (demo ảnh đã gửi, đã xác nhận "màu
đẹp rồi") — đổi màu nhóm cột (web+Excel+PDF) của 4 báo cáo "Doanh thu cuối
ngày LDTD/HCRC" (gốc + Thành viên) đúng theo file mẫu BRGMART người dùng
gửi, thêm xen kẽ màu dòng + viền nhạt hơn cho "mỏng, chuyên nghiệp hơn".

**Các bước triển khai:**
1. `git pull origin main`.
2. `cd rp-server && node scripts/seedLdtdHcrcReports.js` (BẮT BUỘC — ghi
   đè `DefinitionJson` đã lưu trong CSDL, code mới không tự áp dụng nếu
   không chạy lại; dùng đúng `menuCode` đã seed lần đầu nếu khác mặc định
   `reports-kinh-doanh`: `node scripts/seedLdtdHcrcReports.js <menuCode>`).
3. `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi `lib/exportExcel.js`/
   `lib/exportPdf.js`/`lib/reportCellFormat.js`/`lib/reportRunner.js`/
   `lib/compositeReportRunner.js`).
4. `cd rp-user && npm run build`, copy `dist/` mới (đổi
   `components/DataTable.jsx`/`lib/reportGroupColors.js`).
5. Kiểm tra: mở 1 trong 4 báo cáo "Doanh thu cuối ngày ..." → màu nhóm cột
   mới (xanh lá/cam/vàng/tím), dòng "Tổng cộng" tô theo từng nhóm, xen kẽ
   màu dòng nhẹ; xuất Excel/PDF cũng đúng màu mới.

Không đổi CSDL, không ảnh hưởng báo cáo khác (chỉ 4 báo cáo khai
`columnGroups` mới bị ảnh hưởng).

---

## 8.57 — Trạng thái kết nối + Giám sát cấu trúc CSDL

**Thay đổi**: theo yêu cầu người dùng (demo đã gửi, đã xác nhận) — thêm
trang "Trạng thái kết nối" (`etl-admin` + `api-admin`, job nền kiểm tra
mỗi 15 phút) và trang "Giám sát cấu trúc CSDL" (chỉ `etl-admin`, job nền
chạy 6h sáng, phát hiện cả đổi kiểu dữ liệu cột, gửi email cảnh báo).

**Các bước triển khai:**
1. `git pull origin main`.
2. Chạy lại `etl-db/schema.sql` (bảng mới `etl.DataSourceConnectionStatus`,
   `etl.SchemaSnapshots`, `etl.SchemaChangeLog`) VÀ `api-db/schema.sql`
   (bảng mới `api.DataSourceConnectionStatus`).
3. `pm2 restart hcrc-etl` và `pm2 restart hcrc-api-server` (BẮT BUỘC —
   route API mới + 2 job `cron.schedule` mới trong `server.js`).
4. Build lại 2 giao diện: `cd etl-admin && npm run build`, copy `dist/`
   mới; `cd api-admin && npm run build`, copy `dist/` mới.
5. Vào trang "Vai trò" (mỗi giao diện) → cấp quyền xem menu mới
   ("Trạng thái kết nối" ở cả 2; "Giám sát cấu trúc CSDL" chỉ ở
   `etl-admin`) cho vai trò cần dùng — **KHÔNG tự động cấp**, phải cấp
   tay sau khi triển khai.
6. Kiểm tra `.env` (etl, api-server) có đủ `SMTP_HOST`/`ALERT_EMAIL_TO`
   (dùng chung cấu hình mailer đã có) để job "Giám sát cấu trúc CSDL" gửi
   được email cảnh báo — nếu chưa cấu hình, job vẫn chạy/ghi lịch sử bình
   thường, chỉ không gửi được email (giống job đồng bộ ETL hiện tại).
7. Kiểm tra: mở trang "Trạng thái kết nối" → thấy danh sách nguồn dữ liệu
   + trạng thái (bấm "Kiểm tra lại ngay" để test ngay không cần đợi job
   nền); mở trang "Giám sát cấu trúc CSDL" (`etl-admin`) → thấy "Chưa
   kiểm tra lần nào" cho tới 6h sáng hôm sau (hoặc đổi tạm
   `SCHEMA_MONITOR_CRON` trong `.env` để test sớm hơn).

Không đổi cấu trúc bảng/CSDL nguồn dữ liệu hiện có, không ảnh hưởng job
đồng bộ đang chạy.

---

## 8.56 — Thêm cột "Trung bình giao dịch" vào 8 báo cáo Top 5 chi nhánh

**Thay đổi**: theo yêu cầu người dùng, thêm cột "Trung bình giao dịch"
(Doanh thu / Số giao dịch) vào cả 8 báo cáo "Top 5 chi nhánh" — cùng
công thức đã dùng ở báo cáo LDTD/HCRC, tự hiện rỗng khi chia cho 0 (đã
test bằng `formulaEngine.js` thật).

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-server && node scripts/seedTop5ChiNhanhReports.js` (BẮT BUỘC —
   ghi đè DefinitionJson trong CSDL).
3. `pm2 restart hcrc-rp-server`.
4. Kiểm tra: báo cáo/Dashboard "Top 5 chi nhánh" hiện thêm cột "Trung
   bình giao dịch".

Không đổi CSDL/biểu đồ.

---

## 8.55 — Script tạo tự động 2 job đồng bộ cho 3 báo cáo "hết hàng"

**Thay đổi**: theo yêu cầu người dùng — DBA đã tạo xong 2 VIEW
`vw_BanHangTheoSKU`/`vw_TonKhoTheoSKU` (đúng `bc-ton-kho-0.md`), nay thêm
`etl/scripts/seedZeroStockSkuSync.js` để tạo 2 job đồng bộ bắt buộc bằng
1 lệnh thay vì bấm tay qua etl-admin — dùng chung cho cả 3 báo cáo "hết
hàng" (Top bán chạy tồn kho=0, Core=0 Mart/Minimart). Phần còn lại (đăng
ký báo cáo, upload danh sách Core, gán quyền) vẫn làm theo đúng 2 file
hướng dẫn đã có từ trước, không đổi.

**Các bước triển khai:**
1. `git pull origin main`
2. Khai `DSMART16_SERVER`/`DSMART16_USER`/`DSMART16_PASSWORD` vào `.env`
   của `etl`.
3. `cd etl && node scripts/seedZeroStockSkuSync.js`.
4. Theo dõi etl-admin → Log tới khi 2 job chạy thành công.
5. `cd rp-server && node scripts/seedTopZeroStockReport.js && node scripts/seedCoreZeroStockReports.js`.
6. Upload danh sách hàng Core, gán quyền xem 3 báo cáo — xem chi tiết ở
   `bc-ton-kho-0.md`/`bc-core-ton-kho-0.md`.

Không đổi CSDL `rp`/`rp-server`/`rp-user`.

---

## 8.54 — Rà soát bản 8.31→8.53 + vá 1 lỗ hổng lý thuyết

**Thay đổi**: theo yêu cầu rà soát lại của người dùng sau bản 8.53 — phát
hiện `entityIsMaDiem` (kiểm tra "báo cáo composite có an toàn để lọc theo
siêu thị không", bản 8.51) dùng `.every()` trên mảng có thể RỖNG (báo cáo
composite không có khối dữ liệu nào, chỉ toàn `isTarget`), vacuous truth
khiến BẬT lọc nhầm. Chưa có báo cáo thật nào rơi vào trường hợp này — vá
phòng ngừa, giữ đúng nguyên tắc "không chắc chắn thì KHÔNG lọc".

**Các bước triển khai:**
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server` (BẮT BUỘC).

Không đổi CSDL/giao diện/hành vi báo cáo đang chạy.

---

## 8.53 — Tiêu đề nhóm cột có màu + tô đậm dòng Tổng cộng trên bảng web báo cáo

**Thay đổi**: bảng báo cáo xem trên web trước đây chỉ vẽ phẳng, không
màu — khác hẳn file Excel/PDF xuất ra (đã có tiêu đề gộp 2 dòng tô màu
theo nhóm cột + tô đậm dòng Tổng cộng từ lâu). Giờ web dùng ĐÚNG dữ liệu
`columnGroups` sẵn có (API `/run` trả thêm, trước đây chưa gửi) để vẽ
khớp hệt Excel/PDF, áp dụng tự động cho mọi báo cáo đã khai nhóm cột, ở
cả trang Báo cáo lẫn Dashboard. Đã demo (mock server + Playwright) trước
khi gộp vào `main`.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. `pm2 restart hcrc-rp-server` (đổi cấu trúc JSON trả về của `/run`).
4. Kiểm tra: báo cáo có `columnGroups` → tiêu đề 2 dòng tô màu, dòng Tổng
   cộng tô tím đậm; trang không liên quan → không đổi gì.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.53 — Tiêu đề nhóm cột có màu trên
bảng web báo cáo.md`.

---

## 8.52 — Rà soát bản 8.31→8.51 + vá 3 lỗi phát hiện được

**Thay đổi**: theo yêu cầu rà soát của người dùng — phát hiện và vá 3 lỗi.
QUAN TRỌNG NHẤT: "Lịch gửi email báo cáo" và "Cảnh báo bất thường" KHÔNG
áp dụng giới hạn "Phạm vi dữ liệu" (bản 8.51) — người bị giới hạn 1 siêu
thị nhưng có menu 2 trang đó vẫn nhận được email ĐỦ mọi siêu thị. Đã vá cả
2 + 1 lỗi "Sửa" tạo dòng rác ở Ánh xạ Phòng ban (bản 8.49) + 1 ghi chú lỗi
thời ở trang Người dùng.

**Các bước triển khai (ƯU TIÊN CAO — vá lỗ rò rỉ dữ liệu):**
1. `git pull origin main`
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. `pm2 restart hcrc-rp-server` (BẮT BUỘC).
4. Kiểm tra: tài khoản bị giới hạn 1 siêu thị + có menu "Lịch gửi email
   báo cáo" → tạo lịch trên báo cáo Top 5/Realtime Thành viên → "Gửi ngay"
   → email CHỈ có đúng siêu thị đã giới hạn.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.52 — Rà soát và vá lỗi
8.31-8.51.md`.

---

## 8.51 — Áp lọc dữ liệu THẬT theo siêu thị (báo cáo composite)

**Thay đổi**: LẦN ĐẦU áp dụng lọc thật — người được gán "Phạm vi dữ liệu"
ở bản 8.50 giờ CHỈ thấy đúng dữ liệu siêu thị đã gán, trong báo cáo Top 5
chi nhánh + Realtime "Thành viên" (báo cáo khác chưa áp dụng được, KHÔNG
phải lỗ hổng — chưa quy entityCode về Mã Điểm chuẩn). Server tự gắn phạm
vi, không tin client. Đã viết test riêng xác nhận đúng trước khi gộp.

**Các bước triển khai (KHÁC các bản trước — chỉ đổi backend, không đổi
CSDL/giao diện):**
1. `git pull origin main`
2. `pm2 restart hcrc-rp-server` (BẮT BUỘC).
3. Kiểm tra: tài khoản đã gán 1 siêu thị (bản 8.50) → Dashboard Top 5/
   Realtime → chỉ thấy đúng siêu thị đó, kể cả lúc xuất Excel/PDF; tài
   khoản "Toàn bộ" không bị ảnh hưởng.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.51 — Áp lọc dữ liệu theo siêu
thị.md`.

---

## 8.50 — Gán phạm vi dữ liệu theo siêu thị cho từng người dùng

**Thay đổi**: trang "Người dùng" có nút "Phạm vi dữ liệu" — gán (các) siêu
thị 1 người CHỈ ĐƯỢC THẤY (trống = "Toàn bộ", mặc định an toàn), có gợi ý
tự động theo Department+WorkLocation. **CHƯA lọc dữ liệu báo cáo thật** —
chỉ lưu lựa chọn, chờ bản sau áp dụng vào tầng chạy báo cáo.

**Các bước triển khai:**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (bảng mới `app.UserStoreAccess`).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server` (BẮT BUỘC — route API mới).
5. Kiểm tra: "Người dùng" → "Phạm vi dữ liệu" → gợi ý/tick chọn → Lưu →
   cột cập nhật đúng; chưa ảnh hưởng gì tới trang Báo cáo/Dashboard.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.50 — Gán phạm vi dữ liệu theo siêu
thị.md`.

---

## 8.49 — Ánh xạ Phòng ban (vpdt) → Siêu thị

**Thay đổi**: trang mới "Ánh xạ Phòng ban → Siêu thị" — ánh xạ Department
(vpdt) sang MaDiem chuẩn (tái dùng khoá của "Ánh xạ Điểm - STK_ID"), CHỈ
cần khai khi tên không khớp thẳng. Bước 1/nhiều bước hướng tới phân quyền
dữ liệu theo đúng siêu thị — CHƯA áp dụng giới hạn xem dữ liệu nào ở bản
này.

**Các bước triển khai:**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (bảng mới `app.DepartmentStoreMapping` +
   menu mới).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server` (BẮT BUỘC — route API mới).
5. Cấp quyền menu "Ánh xạ Phòng ban → Siêu thị" cho vai trò cần dùng.
6. Kiểm tra: tải file mẫu → nhập 1 dòng thật → hiện đúng danh sách.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.49 — Ánh xạ Phòng ban sang Siêu
thị.md`.

---

## 8.48 — Phân quyền báo cáo/Dashboard riêng theo từng người dùng

**Thay đổi**: trang "Người dùng" có thêm nút "Gán quyền riêng" — cấp thêm
báo cáo/nhóm Dashboard cho ĐÚNG 1 người, CỘNG DỒN vào quyền theo vai trò
(không thay thế). Dùng cho trường hợp cấp lẻ, không đáng tạo hẳn 1 vai trò
riêng; cấp cho cả 1 nhóm người vẫn nên tạo Vai trò như trước giờ.

**Các bước triển khai:**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (bảng mới `app.UserReportAccess`/
   `app.UserDashboardGroupAccess`).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server` (BẮT BUỘC — route API mới).
5. Kiểm tra: "Người dùng" → "Gán quyền riêng" → tick thêm 1 báo cáo cho 1
   người không có qua vai trò nào → người đó thấy thêm đúng báo cáo đó.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.48 — Phân quyền theo từng người
dùng.md`.

---

## 8.47 — Mật khẩu dự phòng cục bộ khi HCRC Workspace lỗi

**Thay đổi**: tài khoản xác thực qua HCRC Workspace giờ tự cache mật khẩu
(băm bcrypt) mỗi lần đăng nhập ONLINE thành công — dùng làm dự phòng khi
dịch vụ đó báo lỗi (mạng/timeout/5xx), trong hạn `FallbackMaxAgeDays`
(mặc định 14 ngày). Trang "Người dùng" có cột "Mật khẩu dự phòng" + nút
xoá tay.

**Các bước triển khai (KHÁC các bản trước — đổi logic đăng nhập):**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (cột mới `CachedPasswordHash`/
   `CachedPasswordHashAt` ở `app.Users`, `FallbackMaxAgeDays` ở
   `app.HcrcWorkspaceSettings`).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server` (BẮT BUỘC — đổi `lib/auth.js`).
5. Kiểm tra: đăng nhập 1 tài khoản HCRC Workspace bình thường → tắt thử
   "Bật xác thực HCRC Workspace" → đăng nhập lại ĐÚNG mật khẩu cũ vẫn vào
   được (Audit Log ghi "dùng mật khẩu dự phòng"); bật lại cấu hình sau khi
   kiểm tra.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.47 — Mật khẩu dự phòng HCRC
Workspace.md`.

---

## 8.46 — Sửa nút "Lên"/"Xuống" trắng trơn trong khung Tuỳ chỉnh Dashboard

**Thay đổi**: phát hiện lúc demo bản 8.45 bằng ảnh chụp trình duyệt thật —
2 nút đổi thứ tự Ô trong khung "Tuỳ chỉnh" hiện trắng trơn không thấy chữ
(chữ trắng trên nền trắng, do CSS quên đổi màu chữ). Đã sửa + đổi ký hiệu
▲▼ thành chữ "Lên"/"Xuống" rõ nghĩa hơn.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. Kiểm tra: Dashboard → "⚙️ Tuỳ chỉnh" → thấy rõ chữ "Lên"/"Xuống" ở mỗi Ô.

Không đổi CSDL, không đổi backend. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.46 — Sửa nút Lên Xuống trắng trong khung Tuỳ chỉnh.md`.

---

## 8.45 — Cá nhân hoá báo cáo Dashboard

**Thay đổi**: trang Dashboard có nút "⚙️ Tuỳ chỉnh" — mỗi người tự ẩn/hiện
Ô, sắp xếp lại thứ tự Ô, nhớ nhóm/tab đã xem lần trước, đặt số ngày mặc
định khi mở lại (Hôm nay/7 ngày/30 ngày gần nhất). Lưu trên server theo
tài khoản (bảng mới `app.UserDashboardPreferences`), không ảnh hưởng
người khác, không đổi quyền xem (`app.RoleDashboardGroupAccess`).

**Các bước triển khai (KHÁC các bản trước — có bảng CSDL mới + route API
mới):**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (thêm bảng `app.UserDashboardPreferences`,
   an toàn chạy lại nhiều lần).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server` (BẮT BUỘC — có route API mới `GET`/`PUT
   /dashboards/:id/preferences`).
5. Kiểm tra: bấm "⚙️ Tuỳ chỉnh" → ẩn 1 Ô, đổi thứ tự, đổi số ngày mặc
   định → tải lại trang (hoặc đăng nhập máy khác) vẫn giữ đúng; "Khôi
   phục mặc định" → về lại như trước bản 8.45.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.45 — Cá nhân hoá Dashboard.md`.

---

## 8.44 — Bộ lọc/nhóm theo siêu thị trong danh sách Đồng bộ

**Thay đổi**: trang "Đồng bộ" (ETL) thêm ô tìm kiếm (theo tên job/tên
siêu thị) + tuỳ chọn "Nhóm theo siêu thị" (gộp job cùng nguồn dữ liệu
vào 1 khối thu/mở được). Trả lời câu hỏi "gộp hết VIEW vào 1 job có được
không" — **KHÔNG làm theo hướng gộp** (mất lịch chạy/mốc đồng bộ/log lỗi
riêng từng loại dữ liệu), giữ nguyên 1 job/1 loại dữ liệu, chỉ gọn cách
XEM.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd etl-admin && npm run build`, copy `dist/` mới.
3. Không cần restart backend, không cần chạy lại CSDL.
4. Kiểm tra: trang Đồng bộ hiện ô tìm kiếm + nhóm theo siêu thị; gõ tên
   siêu thị → đúng khối đó tự mở; tắt "Nhóm theo siêu thị" → bảng phẳng
   có thêm cột "Nguồn dữ liệu".

Không đổi CSDL, không đổi backend. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.44 — Bộ lọc nhóm theo siêu thị Sync Jobs.md`.

---

## 8.43 — Phân quyền Dashboard theo nhóm

**Thay đổi**: tách 2 quyền riêng cho mỗi nhóm Dashboard — "Xem dashboard"
và "Xem chi tiết" (xuất Excel/PDF). **CẢNH BÁO**: sau khi deploy, MỌI vai
trò (trừ Admin hệ thống) mất quyền xem 2 nhóm hiện có cho tới khi được cấp
lại thủ công (mặc định từ chối, giống RoleReportAccess).

**Các bước triển khai:**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (thêm bảng `app.RoleDashboardGroupAccess`).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server`.
5. **BẮT BUỘC**: "Hệ thống → Phân quyền" → cấp lại quyền nhóm Dashboard
   cho TỪNG vai trò đang dùng Dashboard (trước đây không cần làm gì, giờ
   phải tick lại).
6. Kiểm tra: vai trò chưa cấp quyền → không thấy nhóm; cấp "Xem dashboard"
   không cấp "Xem chi tiết" → thấy nhưng không xuất được; cấp đủ 2 → xuất
   được.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.43 — Phân quyền Dashboard theo
nhóm.md`.

---

## 8.42 — Nhóm Dashboard

**Thay đổi**: trang Dashboard có thêm bộ chọn nhóm (🏆 Top 5 chi nhánh /
⚡ Realtime) ở đầu trang — chọn nhóm mới hiện Ô bên dưới.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-server && node scripts/seedTop5ChiNhanhReports.js` (BẮT BUỘC —
   ghi đè DefinitionJson, giống bản 8.34).
3. `cd rp-user && npm run build`, copy `dist/` mới.
4. `pm2 restart hcrc-rp-server`.
5. Kiểm tra: Dashboard hiện 2 thẻ nhóm, chọn đúng nhóm hiện đúng Ô/tab
   tương ứng, xuất Excel/PDF vẫn hoạt động.

Không đổi CSDL. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.42 — Nhóm
Dashboard.md`.

---

## 8.41 — WebAuthn vân tay/Face ID — rp-user, thay bước 2FA

**Thay đổi**: đăng ký vân tay/Face ID ở "Tài khoản của tôi" (Admin hệ
thống) → lúc đăng nhập có thêm nút "Dùng vân tay/Face ID" thay HẲN bước
nhập mã 2FA. Chỉ áp dụng `rp-user` đợt này.

**Các bước triển khai (KHÁC các bản trước — có bảng CSDL mới + BẮT BUỘC
khai domain thật):**
1. `git pull origin main`
2. Chạy lại `rp-db/schema.sql` (thêm bảng `app.UserWebAuthnCredentials`,
   an toàn chạy lại nhiều lần).
3. **Thêm vào `rp-server/.env`**: `WEBAUTHN_RP_ID=<domain thật, không có
   https://>` và `WEBAUTHN_RP_ORIGIN=https://<domain thật>` — THIẾU bước
   này tính năng tự tắt (không crash, nhưng không dùng được).
4. `cd rp-server && npm install` (gói mới `@simplewebauthn/server`).
5. `cd rp-user && npm run build`, copy `dist/` mới (gói mới
   `@simplewebauthn/browser`).
6. `pm2 restart hcrc-rp-server`.
7. Kiểm tra bằng THIẾT BỊ THẬT (điện thoại/laptop có vân tay/Face ID,
   không mô phỏng được) — đăng ký 1 thiết bị, đăng xuất/đăng nhập lại,
   xác nhận bấm "Dùng vân tay/Face ID" vào thẳng hệ thống không cần gõ mã.

Chi tiết đầy đủ: `deploy/Cập nhật bản 8.41 — WebAuthn vân tay Face ID.md`.

---

## 8.40 — Tự đặt lại mã 2FA (đổi thiết bị) — rp-user

**Thay đổi**: trang "Tài khoản của tôi" (rp-user) có thêm nút "Đặt lại mã
2FA" cho tài khoản Admin hệ thống — tự quét QR mới trên thiết bị khác,
không cần nhờ admin khác. Backend đã có sẵn từ trước, chỉ thêm giao diện.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-user && npm run build`, copy `dist/` mới.
3. Kiểm tra: "Tài khoản của tôi" (tài khoản Admin hệ thống) có mục "Bảo
   mật — Xác thực hai yếu tố"; đặt lại thử 1 lần, 2FA cũ ngừng dùng được.

Không đổi CSDL, không đổi backend. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.40 — Tự đặt lại 2FA Report.md`.

---

## 8.39 — Captcha đăng nhập (4 chữ số, cả 3 app)

**Thay đổi**: thêm ô "Mã xác nhận" (captcha 4 chữ số, tự sinh trên server
bằng `svg-captcha`, không cần Internet lúc chạy) vào form đăng nhập
ETL/API/Report, kiểm tra TRƯỚC khi tra mật khẩu.

**Các bước triển khai (KHÁC các bản trước — có gói npm MỚI):**
1. `git pull origin main`
2. Cài gói mới cho CẢ 3 backend: `cd rp-server && npm install`, tương tự
   `etl`, `api-server`.
3. Build lại CẢ 3 giao diện (`npm run build` ở `rp-user`/`etl-admin`/
   `api-admin`), copy `dist/` mới.
4. Restart CẢ 3 backend: `pm2 restart hcrc-rp-server`, `hcrc-etl`,
   `hcrc-api-server`.
5. Kiểm tra: ô "Mã xác nhận" hiện ở cả 3 màn hình đăng nhập; nhập sai →
   báo lỗi + tự đổi ảnh mới; nhập đúng → đăng nhập bình thường.

Không đổi CSDL. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.39 — Captcha đăng
nhập.md`.

---

## 8.37-8.38 — Báo cáo tràn màn hình + giao diện đăng nhập mới

**Thay đổi**: bảng báo cáo (rp-user) dùng hết chiều rộng màn hình desktop
(bỏ khung hẹp 1040px cho riêng 2 trang Báo cáo); màn hình Đăng nhập cả 3
app (ETL/API/Report) bớt chữ, thêm hình minh hoạ riêng từng app.

**Các bước triển khai:**
1. `git pull origin main`
2. Build lại CẢ 3 giao diện: `cd rp-user && npm run build`, tương tự
   `etl-admin`, `api-admin`.
3. Copy `dist/` mới của từng app vào đúng chỗ Nginx/`serve-static.js`
   đang trỏ tới.
4. Kiểm tra: trang Báo cáo hiện đủ cột không cần kéo ngang; màn hình Đăng
   nhập 3 app hiện hình minh hoạ thay vì đoạn văn dài.

Không đổi CSDL, không đổi backend. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.37-8.38 — Báo cáo tràn màn hình + giao diện đăng nhập mới.md`.

---

## 8.35 — Sửa nguyên nhân THẬT của "Failed to fetch"/"Không kết nối được backend"

**Vấn đề**: Nhập hàng loạt Sync Job (68 dòng/34 siêu thị Thành viên) báo
lỗi mạng giữa chừng — bản 8.33 (tăng timeout Nginx) chưa đủ vì
`etl/server.js` tự đặt `server.timeout = 120s` cho MỌI route ở tầng Node,
đóng socket trước khi tới được Nginx/serve-static.js.

**Các bước triển khai:**
1. `git pull origin main`
2. `pm2 restart hcrc-etl`
3. Kiểm tra: Nhập hàng loạt file nhiều dòng phải chạy hết (có thể mất vài
   phút), không còn "Failed to fetch"/"Không kết nối được backend".

Không đổi CSDL, không đổi Nginx lần này. Chi tiết đầy đủ: `deploy/Cập nhật
bản 8.35 — Sửa gốc Failed to fetch backend timeout.md`.

---

## 8.34 — Dashboard Top 5 đọc Doanh thu/Giao dịch từ domain "Thành viên"

**Thay đổi**: 8 báo cáo "Top 5 chi nhánh" (MART/MINIMART x Doanh thu/Giao
dịch x Cao/Thấp) đổi từ domain gốc (phủ toàn hệ thống, đồng bộ 15 phút)
sang domain "Thành viên" (Live 2 phút, hiện có 34 site) — **đánh đổi đã
xác nhận với người dùng**: Top 5 tạm thời CHỈ còn 34 site đó cho tới khi
khai Live hết toàn bộ siêu thị còn lại.

**Các bước triển khai:**
1. `git pull origin main`
2. `cd rp-server && node scripts/seedTop5ChiNhanhReports.js` (BẮT BUỘC —
   không tự áp dụng qua merge code, dùng đúng `menuCode` đã seed lần đầu
   nếu khác mặc định `reports-kinh-doanh`)
3. `pm2 restart rp-server`
4. Kiểm tra: Dashboard "Top 5 chi nhánh" (cả 16 Ô) chỉ còn hiện 34 siêu
   thị Thành viên; số liệu khớp với Ô "Realtime" cùng ngày/siêu thị.

Không đổi cấu trúc CSDL. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.34 — Top
5 đọc domain Thành viên.md`.

---

## 8.33 — Sửa "Failed to fetch" khi Nhập hàng loạt Sync Job nhiều dòng

**Thay đổi**: Nhập hàng loạt 68 dòng Sync Job (34 siêu thị Thành viên) báo
lỗi trình duyệt "Failed to fetch" — nguyên nhân là Nginx, không phải code
Node: `proxy_read_timeout 65s` chung cho `/admin/` quá ngắn so với thời
gian đối chiếu schema THẬT từng dòng qua mạng (chạy tuần tự).

**QUAN TRỌNG — sửa `deploy/nginx.conf`, KHÔNG phải code Node** — `git
pull` + `pm2 restart` KHÔNG đủ, phải tự tay áp dụng cấu hình Nginx mới.

**Các bước triển khai:**
1. `git pull origin main`
2. Mở file Nginx thật đang dùng cho domain etl-admin, thêm 1 `location`
   RIÊNG khớp đúng 2 route Nhập hàng loạt (`/admin/sync-jobs/import`,
   `/admin/data-sources/import`), nâng `proxy_read_timeout`/
   `proxy_send_timeout` lên 600s — xem nguyên văn khối cấu hình ở
   `deploy/nginx.conf` bản mới nhất. Khối `/admin/` cũ giữ nguyên 65s.
3. `nginx -t` (phải báo "syntax is ok") rồi `systemctl reload nginx`.
4. Kiểm tra: Nhập hàng loạt file nhiều dòng (vd 68 dòng) chạy xong, không
   còn "Failed to fetch"; các route `/admin/` khác không bị ảnh hưởng.

Không đổi CSDL, không đổi code Node. Chi tiết đầy đủ: `deploy/Cập nhật bản
8.33 — Sửa Failed to fetch Nhập hàng loạt.md`.

---

## 8.32 — Sửa lỗi tương tự ở "File mẫu" Sync Job

**Thay đổi**: rà lại toàn bộ sau bug 8.31, phát hiện `buildSyncJobsTemplate()`
(`etl/lib/syncJobsImport.js`) bị ĐÚNG lỗi tương tự (bỏ sót khi sửa 8.31 —
lần đó chỉ soát `dataSourcesImport.js`) — file mẫu Sync Job cũng có 1 dòng
câu hướng dẫn trước header, trong khi `parseSyncJobsFile()` đọc header
cứng ở dòng 1.

**Các bước triển khai:**
1. `git pull origin main`
2. `pm2 restart hcrc-etl`
3. Kiểm tra: etl-admin → Đồng bộ → "Tải file mẫu" → dòng 1 phải là header,
   dòng 2-3 là 2 dòng ví dụ, không còn câu hướng dẫn phía trên header;
   nhập thử lại file Sync Job 68 dòng (34 siêu thị Thành viên) phải nhập
   đủ, không báo "không tìm thấy Nguồn dữ liệu".

Không đổi CSDL. Chi tiết đầy đủ: `deploy/Cập nhật bản 8.31-8.32 — Sửa lỗi
file mẫu Nguồn dữ liệu + Sync Job.md`.

---

## 8.31 — Sửa lỗi "File mẫu" Nguồn dữ liệu (header lệch dòng 2)

**Thay đổi**: phát hiện khi triển khai thật 34 siêu thị Thành viên (bản
8.30) — file mẫu "Nguồn dữ liệu" (`buildDataSourcesTemplate()`,
`etl/lib/dataSourcesImport.js`) tạo ra với dòng 1 là câu hướng dẫn, dòng 2
mới là header thật, nhưng `parseDataSourcesFile()` đọc header CỨNG ở dòng
1 — ai tải file mẫu, xoá CHỮ ở dòng 1 (không xoá nguyên dòng) rồi điền dữ
liệu sẽ bị báo "File thiếu cột bắt buộc 'Name'" dù đã điền đủ cột.

**Đã XÁC NHẬN không đổi cấu trúc CSDL** — chỉ sửa 2 file backend
(`etl/lib/dataSourcesImport.js`, `etl/lib/syncJobsImport.js` — xem bản
8.32 ngay trên), KHÔNG cần build lại giao diện nào.

**Các bước triển khai:**
1. `git pull origin main`
2. `pm2 restart hcrc-etl`
3. Kiểm tra: etl-admin → Nguồn dữ liệu → "Tải file mẫu" → dòng 1 phải là
   header (`Name, Server, DatabaseName, Username, Password, Engine, Port,
   Encrypt, TrustServerCert`), dòng 2 là dòng ví dụ; nhập thử lại file
   "Nguồn dữ liệu" 34 siêu thị Thành viên phải nhập được, không còn báo
   "File thiếu cột bắt buộc 'Name'".

Chi tiết đầy đủ (gộp chung 8.31+8.32): `deploy/Cập nhật bản 8.31-8.32 —
Sửa lỗi file mẫu Nguồn dữ liệu + Sync Job.md`.
