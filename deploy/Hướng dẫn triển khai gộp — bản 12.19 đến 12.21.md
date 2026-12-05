# Hướng dẫn triển khai gộp — bản 12.19 đến 12.21 (làm 1 lần)

**Mục đích**: gộp các bước triển khai từ bản 12.19 tới bản 12.21 hiện tại
thành **1 lượt làm duy nhất**, cho server đang chạy bản 12.18 (hoặc cũ
hơn trong khoảng này) và cần bắt kịp bản mới nhất. Xem đầy đủ chi tiết
kỹ thuật/lý do từng bản ở `VERSION.md` và
`deploy/Nhật ký triển khai (từ bản 8.31).md`.

Cả 3 bản trong khoảng này đều **CHỈ sửa code** — không đổi schema CSDL,
không đổi VIEW DSMART16, không cần chạy lại script ETL/seed nào, không
có thao tác tay nào trên giao diện. Cùng 1 tính năng: tiêu đề báo cáo
hiện rõ khoảng thời gian dữ liệu đang xem (`periodLabel`/`displayTitle`),
làm theo đúng 3 phần liên tiếp.

---

## Tóm tắt những gì thay đổi (12.19 → 12.21)

| Bản | Nội dung | File sửa |
|---|---|---|
| 12.19 | `periodLabel` cho báo cáo `SourceType='directDb'` có bộ lọc "Khoảng ngày" (Phần 1/3) — đa số báo cáo của hệ thống. | `rp-server/lib/reportRunner.js`, `rp-server/lib/reportTitleDate.js` |
| 12.20 | **SỬA LỖI THẬT** — file mẫu + file xuất lại "Chỉ tiêu Doanh thu MTD theo kế hoạch" thiếu 7 cột tuỳ chọn (rủi ro mất dữ liệu đã nhập nếu xuất rồi nhập lại). | `etl/server.js` |
| 12.21 | `periodLabel` cho 9 báo cáo dùng runner riêng (Phần 3/3, hoàn tất) — Chân dung khách hàng, Push Sale, Voucher thu hồi, Mua hàng, Doanh thu theo ngành hàng, Doanh thu tổng hợp, DIO ngành hàng, Top bán chạy tồn kho=0, và TOÀN BỘ báo cáo `SourceType='composite'`. Gộp luôn 1 hàm trùng lặp phát hiện qua review độc lập. | 11 file trong `rp-server/lib/` |

---

## A. Code — lấy về 1 lần

```bash
git pull origin main
```

---

## B. Khởi động lại dịch vụ

```bash
pm2 restart hcrc-rp-server    # nạp các file lib/*.js đã sửa ở bản 12.19 + 12.21
pm2 restart hcrc-etl          # nạp etl/server.js đã sửa ở bản 12.20
```

Không cần build lại `rp-user`/`etl-admin`/`api-admin` — cả 3 bản đều
không đổi frontend (`ReportsPage.jsx` đã sẵn hiện `periodLabel` từ bản
11.35, tự nhận field mới server trả về).

---

## C. Kiểm tra sau khi triển khai

- [ ] **(12.19 + 12.21)** Mở lần lượt vài báo cáo đại diện mỗi nhóm —
  1 báo cáo `directDb` bất kỳ có bộ lọc "Khoảng ngày báo cáo" (vd "Bán
  buôn chi tiết theo khách hàng"), "Chân dung khách hàng", "Báo cáo Push
  Sale", "Báo cáo thu hồi Voucher", 1 trong 6 báo cáo "Mua hàng", "Doanh
  thu theo ngành hàng", "Doanh thu tổng hợp", "DIO theo ngành hàng", "Top
  bán chạy đang tồn kho = 0", và 1 báo cáo bất kỳ `SourceType='composite'`
  (vd "Báo cáo nhanh doanh thu chi nhánh") — lọc 1 khoảng ngày bất kỳ,
  phải thấy dòng chữ nhỏ thể hiện khoảng thời gian ngay dưới tiêu đề trên
  web.
- [ ] Với báo cáo đã có sẵn ngày trong tiêu đề xuất Excel/PDF (vd 4 báo
  cáo "Doanh thu cuối ngày", 2 báo cáo "Doanh thu theo ngành hàng", 2 báo
  cáo "Doanh thu tổng hợp", 6 báo cáo "Mua hàng"...) — xuất thử, xác nhận
  tiêu đề tài liệu CHỈ hiện ngày ĐÚNG 1 LẦN (không lặp lại 2 định dạng
  khác nhau).
- [ ] **(12.20)** etl-admin → "Chỉ tiêu Doanh thu MTD theo kế hoạch" →
  Tải file mẫu → phải thấy đủ 10 cột (`MaSieuThi`/`Thang`/
  `ChiTieuDoanhThu`/`ChiTieuBanLe`/`ChiTieuB2B`/`CTTV`/`Horeca`/
  `KhachBuon`/`UocThucHienBanLe`/`UocThucHienBanBuon`). Nếu trước đây đã
  nhập dữ liệu có 7 cột này — tải "Xuất" lại, xác nhận các giá trị đã
  nhập trước đó vẫn hiện đúng (không bị mất).

---

Không có bước nào ở 3 bản này làm mất dữ liệu đã có — thuần hiển thị
thêm thông tin (khoảng ngày) và sửa 1 danh sách cột đọc/ghi (bản 12.20),
không đụng tới dữ liệu đã lưu trong CSDL.
