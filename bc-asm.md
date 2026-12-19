# Báo cáo `bc-asm` — "Báo cáo ASM"

Tài liệu triển khai riêng cho ĐÚNG 1 báo cáo này — dành cho team IT/DBA
thực hiện từng bước.

## 1. Báo cáo này làm gì

Theo yêu cầu người dùng 18/12/2026 (dựa trên file mẫu thật "Mã quy hoạch
Mở Khê — bản chốt gửi VH — có Tồn min.xlsx"): đối chiếu **Tồn hiện tại**
và **Trạng thái mã hàng** của từng cặp (Mã điểm, Mã hàng) do admin tự
khai Tồn min (`etl.AsmTonMinTargets`, etl-admin → "Tồn min ASM"), áp dụng
**TOÀN HỆ THỐNG** (nhiều siêu thị, mỗi siêu thị có bộ Tồn min RIÊNG cho
cùng 1 mã hàng — vd mã 1001315657 có thể khai Tồn min=20 ở siêu thị 001
nhưng Tồn min=30 ở siêu thị 012).

**KHÁC HẲN** báo cáo "Cảnh báo hàng tồn" (`bc-canh-bao-ton.md`, CHỈ hiện
dòng ĐANG cảnh báo, ẩn dòng an toàn) — "ASM" liệt kê **HẾT** mọi cặp đã
khai Tồn min, kể cả dòng không có vấn đề gì, CHỈ khác nhau ở **MÀU TÔ**.

### Công thức cảnh báo (ĐẦY ĐỦ, cho MỌI dòng)

Với mỗi dòng (Mã điểm, Mã hàng) đã khai:

1. **Điều kiện "Dưới Tồn min"** — `Tồn hiện tại < Tồn min` (chỉ áp dụng
   khi Tồn hiện tại CÓ dữ liệu; dòng CHƯA có dữ liệu tồn kho — mã mới quy
   hoạch, chưa từng nhập/bán ở đúng siêu thị đó — KHÔNG được coi là
   "dưới Tồn min", vì không có số để so sánh).
2. **Điều kiện "Khác trạng thái Hoạt động"** — mã hàng có
   `SKU_DEF.STATUS ≠ '01'` (tức `'02'`=Khoá cả mua và bán, `'03'`=Khoá
   mua, `'04'`=Khoá bán), **HOẶC** mã hàng hoàn toàn KHÔNG có trong danh
   mục `SKU_DEF` (domain `pmh_full_barcode` không có dòng nào khớp Mã
   hàng đó) — cả 2 trường hợp đều coi là "khác Hoạt động".
3. **Màu tô CẢ DÒNG** (áp dụng ĐÚNG 1 trong 4, không chồng màu):
   - **Cả 2 điều kiện cùng đúng** → tô **ĐỎ** (`FFC7CE`).
   - **Chỉ (1) đúng** (dưới Tồn min, vẫn Hoạt động) → tô **CAM**
     (`FCE4D6`).
   - **Chỉ (2) đúng** (khác Hoạt động, tồn vẫn đủ/chưa rõ) → tô **XANH
     LÁ** (`E2EFDA`).
   - **Không điều kiện nào đúng** → KHÔNG tô (nền trắng).
4. **Cột "Cảnh báo"** (chữ, đi kèm màu) — ghép các vế đúng bằng `" VÀ "`
   (vd "Dưới Tồn min VÀ Khác trạng thái Hoạt động"); không vế nào đúng ghi
   `"—"`; dòng CHƯA có dữ liệu tồn kho ghi thêm `"(chưa có dữ liệu tồn kho
   tại siêu thị này)"` nối vào cuối (hoặc đúng y nguyên câu đó nếu không
   có vế nào khác).

### Nguồn từng cột hiển thị (sheet "ASM", 1 dòng = 1 cặp Mã điểm+Mã hàng đã khai)

| Cột | Nguồn |
|---|---|
| Mã điểm | `etl.AsmTonMinTargets.MaDiem` (gõ tay/upload) |
| Tên siêu thị | Tra qua "Ánh xạ Điểm - STK_ID" (`etl.DiemStkMapping`) theo Mã điểm — CHƯA khai tên hiện `"<mã> (chưa khai tên)"` |
| Mã hàng | `etl.AsmTonMinTargets.MaHang` (gõ tay/upload) |
| Tên hàng (hệ thống) | Ưu tiên domain `tonkho_chitiet_sku` (đúng siêu thị đó); KHÔNG có thì dự phòng domain `pmh_full_barcode` (chung toàn chuỗi); KHÔNG CÓ GÌ → `"Không có tên hàng trên hệ thống"` |
| Tên chung TPTS | `etl.AsmTonMinTargets.TenChungTPTS` (gõ tay, hệ thống KHÔNG tự tra được — để trống nếu admin không điền) |
| Mã/Tên ngành hàng | domain `tonkho_chitiet_sku` (đúng siêu thị đó) — CHƯA có dữ liệu tồn kho thì để trống (domain `pmh_full_barcode` không có cột này) |
| Mã/Tên NCC | Ưu tiên domain `tonkho_chitiet_sku`; KHÔNG có thì dự phòng `pmh_full_barcode` |
| Tồn hiện tại | `SUM(SoLuongTon)` domain `tonkho_chitiet_sku`, dòng GẦN NHẤT/mỗi STK_ID khớp Mã điểm (CỘNG DỒN nếu 1 Mã điểm gộp nhiều kho ảo — hiếm) — để TRỐNG nếu không khớp dòng nào |
| Tồn min | `etl.AsmTonMinTargets.TonMin` |
| Trạng thái mã hàng | `pmh_full_barcode.TrangThaiLabel` (dịch từ `SKU_DEF.STATUS`) — KHÔNG có trong danh mục ghi `"Chưa có trong danh mục SKU_DEF"` |
| Cảnh báo | Xem công thức mục trên |

### Sheet "Recap" — tổng hợp 2 CHIỀU

Theo yêu cầu người dùng ("liệt kê theo vừa siêu thị trước và ứng với
ngành hàng như nào, và từ chiều ngành hàng trước và ứng với siêu thị như
nào") — 2 khối tách biệt trong CÙNG 1 sheet:

- **Khối A — "Theo SIÊU THỊ trước..."**: mỗi siêu thị 1 dòng "TỔNG CỘNG
  SIÊU THỊ" (đậm, nền xám), bên dưới là các dòng con theo TỪNG Ngành hàng
  CÓ mặt trong siêu thị đó.
- **Khối B — "Theo NGÀNH HÀNG trước..."**: mỗi ngành hàng 1 dòng "TỔNG
  CỘNG NGÀNH HÀNG", bên dưới là các dòng con theo TỪNG Siêu thị CÓ bán
  ngành hàng đó.

Mỗi dòng (tổng lẫn con) có đủ 4 cột đếm:
- **Số mã theo dõi** = tổng số dòng (Mã điểm, Mã hàng) thuộc đúng nhóm đó.
- **Cảnh báo Cam/Xanh lá/Đỏ** = đếm số dòng rơi đúng loại màu đó (xem công
  thức mục trên) trong nhóm.
- **% có cảnh báo** = `(Cam + Xanh lá + Đỏ) / Số mã theo dõi × 100`, làm
  tròn 1 chữ số thập phân — KHÔNG tính nếu Số mã theo dõi = 0.

Mã hàng CHƯA xác định được Ngành hàng (chưa có dữ liệu tồn kho ở đúng
siêu thị đó) được gộp vào nhóm `"(chưa có dữ liệu ngành hàng)"` riêng,
KHÔNG bị bỏ sót khỏi tổng.

### Loại trừ Kho

Theo đúng quy tắc CLAUDE.md "Mọi báo cáo (TRỪ Báo cáo tổng hợp doanh thu
siêu thị) PHẢI LOẠI TRỪ Kho" — ASM **KHÔNG** nằm trong ngoại lệ đó. Mã
điểm là Kho (`etl.DiemStkMapping.LoaiChuoi = 'KHO'`) bị **CHẶN NGAY LÚC
NHẬP** ở etl-admin (từ chối cả file, không ghi gì) — xem
`etl/lib/asmTonMinTargetsImport.js:rejectKhoMaDiems()`.

## 2. Nguồn dữ liệu

KHÔNG tạo VIEW/domain mới — dùng lại NGUYÊN domain đã có:
- `tonkho_chitiet_sku` (tồn kho + tên/ngành hàng/NCC theo từng siêu thị)
  — xem `bc-ton-kho-chi-tiet.md`.
- `pmh_full_barcode` (trạng thái mã hàng + tên/NCC dự phòng toàn chuỗi)
  — xem `bc-pmh-full-barcode.md`.
- "Ánh xạ Điểm - STK_ID" (`etl.DiemStkMapping`) — tra Tên siêu thị + loại
  trừ Kho.

Bảng MỚI duy nhất — `etl.AsmTonMinTargets` (xem `etl-db/schema.sql`):

```sql
CREATE TABLE etl.AsmTonMinTargets (
    Id             INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
    MaDiem         NVARCHAR(50)  NOT NULL,
    MaHang         NVARCHAR(50)  NOT NULL,
    TenChungTPTS   NVARCHAR(300) NULL,
    TonMin         DECIMAL(18,4) NOT NULL,
    ImportedAt     DATETIME2(3)  NOT NULL DEFAULT SYSUTCDATETIME(),
    ImportedBy     NVARCHAR(50)  NULL,
    CONSTRAINT UX_AsmTonMinTargets_MaDiem_MaHang UNIQUE (MaDiem, MaHang)
);
```

## 3. Các bước triển khai (theo ĐÚNG thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Chạy `etl-db/schema.sql` (tạo bảng mới `etl.AsmTonMinTargets`, CSDL `HCRC_ETL`) | IT/DBA |
| 2 | Chạy `etl-db/grants.sql` (GRANT SELECT cho `etl_diem_stk_reader`, CSDL `HCRC_ETL`) | IT/DBA |
| 3 | Chạy `rp-db/schema.sql` (thêm `'asm'` vào whitelist `CK_ReportCatalog_SourceType`, CSDL `HCRC_RP`) | IT/DBA |
| 4 | `git pull` + restart `hcrc-etl` (route admin mới) + restart `hcrc-rp-server` (báo cáo mới) | IT/Dev |
| 5 | Chạy script tạo báo cáo | IT/Dev |
| 6 | Admin khai/upload Tồn min ASM | Admin etl-admin |
| 7 | Gán quyền xem báo cáo + quyền sửa menu "Tồn min ASM" | Admin rp-user/etl-admin |
| 8 | Kiểm tra báo cáo có số liệu | IT/Dev |

Thiếu bước 1-2 → etl-admin báo lỗi "SELECT permission denied"/"Invalid
object name" khi mở trang "Tồn min ASM". **Thiếu bước 3 → chạy script
Bước 5 báo lỗi "The INSERT statement conflicted with the CHECK
constraint 'CK_ReportCatalog_SourceType'"** (`app.ReportCatalog` CHỈ
nhận các giá trị `SourceType` đã khai sẵn trong whitelist này — `'asm'`
là giá trị MỚI, PHẢI chạy `rp-db/schema.sql` TRƯỚC). Thiếu bước 6 → báo
cáo "ASM" luôn hiện RỖNG (không phải lỗi, chỉ là chưa khai gì).

## Bước 5 — Tạo báo cáo

```bash
cd rp-server
node scripts/seedAsmReport.js [menuCode]   # mặc định reports-mua-hang
```

Tạo `ReportId = bc-asm`, `SourceType = 'asm'`. Chạy lại an toàn
(idempotent, khớp theo `ReportId`).

## Bước 6 — etl-admin: khai Tồn min ASM

Vào **"Tồn min ASM"** (menu `asm-ton-min-targets`, yêu cầu quyền SỬA
ngay cả để xem — `editOnly`, mirror "Cảnh báo hàng tồn") — 2 cách:

1. **Upload Excel** — tải file mẫu (nút "Tải file mẫu"), điền 4 cột
   `MaDiem` (BẮT BUỘC, Mã điểm 3 số, KHÔNG được là Kho), `MaHang` (BẮT
   BUỘC), `TenChungTPTS` (TUỲ CHỌN, gõ tay), `TonMin` (BẮT BUỘC, số) →
   Nhập — REPLACE theo TỪNG Mã điểm CÓ trong file (Mã điểm khác không có
   trong file giữ nguyên, không bị ảnh hưởng).
2. **Xoá từng dòng/chọn nhiều xoá** — dùng khi chỉ cần xoá 1-vài dòng,
   không cần chuẩn bị lại cả file.

File có dòng MaDiem là Kho → bị từ chối CẢ FILE (400, không ghi gì),
thông báo rõ (các) Mã điểm nào là Kho.

Người dùng bị giới hạn phạm vi siêu thị (`storeScope`) chỉ khai/thấy được
Tồn min của ĐÚNG các siêu thị trong phạm vi được gán.

## Bước 7 — Gán quyền

1. Hệ thống → Phân quyền (rp-user): tick `bc-asm` cho đúng vai trò cần
   xem.
2. Vai trò (etl-admin): tick `asm-ton-min-targets` (kèm quyền Sửa) cho
   đúng vai trò cần khai Tồn min.

## Bước 8 — Kiểm tra

1. Mở báo cáo "ASM" trên rp-user, sheet "ASM (chi tiết)" — đủ mọi dòng
   ĐÃ khai ở bước 5 (kể cả dòng không cảnh báo, không bị ẩn) — đối chiếu
   1 dòng CÓ tồn thấp hơn Tồn min (tô CAM, mã vẫn Hoạt động), 1 dòng mã
   hàng đã biết bị khoá (tô XANH LÁ), và nếu có cả 2 cùng lúc thì tô ĐỎ.
2. Chuyển sheet "Recap" — xác nhận có đủ 2 khối A (theo Siêu thị) và B
   (theo Ngành hàng), mỗi khối có dòng "TỔNG CỘNG..." đậm + các dòng con,
   số đếm Cam/Xanh lá/Đỏ ở dòng tổng = TỔNG các dòng con tương ứng (đối
   chiếu tay 1 nhóm nhỏ).
3. Xác nhận KHÔNG CÓ Mã điểm nào là Kho xuất hiện trong báo cáo (đã chặn
   từ bước nhập).
