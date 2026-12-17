# Đồng bộ Điểm khách hàng — Push (Loyalty_SYNC)

**Bản mới, theo yêu cầu người dùng** — job ETL **Type='push' ĐẦU TIÊN**
của hệ thống: thay vì chỉ ĐỌC dữ liệu VÀO `dwh.ReportFacts` (như mọi job
`'table'`/`'custom'` khác), job này **ĐẨY DỮ LIỆU RA** một CSDL bên ngoài
— tổng điểm tích luỹ của khách hàng, để đối tác CRM đọc.

## 1. Job này làm gì

Mỗi **2 phút**, job:
1. Đọc `dbo.CRD_INFO` trên `DSMART16 - Live` — tìm các `CARD_ID` có
   `LAST_DATE` mới hơn lần chạy trước (incremental, KHÔNG quét lại toàn bộ
   ~537.000 thẻ mỗi lượt).
2. Với đúng các thẻ đó, tính lại **TOÀN BỘ lịch sử** `CRD_INFO` của thẻ để
   ra tổng điểm hiện tại — công thức: **`SUM(RFN_AMT) GROUP BY CARD_ID`**
   (đã CHỐT trực tiếp với người dùng/DBA — xem mục 3).
3. Ghi sang `Loyalty_SYNC.dbo.HCRC_CSPOINT` (máy chủ `BRSERV-DBTG`): **CHỈ
   INSERT thêm 1 dòng MỚI** mỗi khi điểm 1 khách thay đổi — **KHÔNG xoá/
   update dòng cũ** (THAY HẲN bản 17/12/2026, theo yêu cầu đối tác CRM —
   "chỉ insert không update bản ghi mới để họ bắt theo bản ghi mới", tự dò
   theo `ID`/`LAST_UPDATE` tăng dần để nhận biết dòng mới phát sinh). Bảng
   `HCRC_CSPOINT` từ nay **PHÌNH TO DẦN** theo thời gian (nhiều dòng/khách)
   — ĐÂY LÀ CHỦ Ý của đối tác, không phải thiếu dọn dẹp; việc gộp/dọn dẹp
   lịch sử (nếu cần) nay thuộc trách nhiệm phía đối tác. An toàn làm vậy vì
   khoá chính của bảng là `ID` (identity tự tăng, xem bảng cột mục 2),
   KHÔNG phải `CUST_ID` — không có ràng buộc nào chặn nhiều dòng cùng 1
   khách.

Đối tác CRM chỉ cần đọc đúng các trường của `HCRC_CSPOINT`
(`CUST_ID`/`CARD_ID`/`POINT`/`EXPIRE_DATE`/`ACTION`/`LAST_UPDATE`) — không
cần thêm thông tin cá nhân nào khác (tên/SĐT/địa chỉ... KHÔNG được đẩy
sang).

## 2. Nguồn dữ liệu

- **Nguồn (đọc)**: `dbo.CRD_INFO` trên Nguồn dữ liệu etl-admin **"DSMART16
  - Live"** (đã có sẵn, dùng chung với mọi job đọc DSMART16 Live khác —
  KHÔNG dùng DSMART16_EOM, dữ liệu điểm cần là dữ liệu HIỆN TẠI).
- **Đích (ghi)**: `dbo.HCRC_CSPOINT` trên Nguồn dữ liệu etl-admin
  **"BRSERV-DBTG - Loyalty_SYNC"** (đã có sẵn, dùng chung với job "Thẻ sử
  dụng App" đọc `CRM_CSCARD`) — bảng này do bên CRM/đối tác tạo sẵn, KHÔNG
  phải HCRC-report tạo:

  | Cột | Kiểu | Ý nghĩa |
  |---|---|---|
  | ID | bigint, PK, identity(1,1) | Khoá chính |
  | CUST_ID | char(12) | Mã khách hàng bên DSmart |
  | CARD_ID | char(12) | Mã thẻ trên hệ thống DSmart |
  | POINT | numeric(18,4) | Số điểm của khách |
  | EXPIRE_DATE | datetime | Ngày hết hạn điểm (job này LUÔN ghi NULL — chưa có nguồn xác định ngày hết hạn) |
  | ACTION | varchar(50) | Job này LUÔN ghi `'insert'` (đổi từ `'update'`, bản 17/12/2026 — xem mục 1) |
  | LAST_UPDATE | datetime | Thời điểm job ghi dòng này (`GETDATE()`) |

**⚠️ Về công thức `SUM(RFN_AMT)`**: `dbo.CRD_INFO` có các cột
`BEG_BAMT`/`BUY_AMT`/`OTH_AMT` (có vẻ là điểm CỘNG — đầu kỳ/tích luỹ/khác)
và `RFN_AMT` (có vẻ chỉ là điểm TRỪ — đổi/hoàn). Claude đã nêu nghi ngại
công thức `SUM(RFN_AMT)` CÓ THỂ chỉ ra đúng "tổng điểm đã dùng", KHÔNG phải
"tổng điểm còn lại" (thiếu phần cộng). **Người dùng xác nhận đây là công
thức đã CHỐT trực tiếp với DBA**, không cần xác minh lại qua đối chiếu 1
thẻ cụ thể. Nếu sau này phát hiện SAI (vd đối chiếu điểm thật trên app
không khớp), **chỉ cần sửa đúng câu SELECT** ở
`etl/jobs/pushCsPointSync.js:fetchChangedTotals()` — không ảnh hưởng phần
còn lại (watermark/ghi đích).

## 3. Các bước triển khai (theo đúng thứ tự)

| # | Việc | Ai làm |
|---|---|---|
| 1 | Xác nhận Nguồn dữ liệu "DSMART16 - Live" và "BRSERV-DBTG - Loyalty_SYNC" đã có sẵn trên etl-admin → "Nguồn dữ liệu" (đã có từ trước, không cần tạo mới) | — |
| 2 | **Cấp quyền INSERT trên `dbo.HCRC_CSPOINT`** cho ĐÚNG tài khoản đang dùng ở Nguồn dữ liệu "BRSERV-DBTG - Loyalty_SYNC" (từ bản 17/12/2026 KHÔNG còn cần quyền DELETE nữa — job chỉ INSERT) | DBA (Loyalty_SYNC) |
| 3 | `git pull origin main` | IT/Dev |
| 4 | Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN (thêm cột `etl.SyncJobs.DestinationDataSourceId`, an toàn chạy lại nhiều lần) | DBA (HCRC_ETL) |
| 5 | `cd etl && node scripts/seedPushCsPointSync.js` (tạo job "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)", mỗi 2 phút, idempotent) | IT/Dev |
| 6 | `pm2 restart hcrc-etl` | IT/Dev |

## 4. Cách kiểm tra sau khi triển khai xong

1. Vào etl-admin → "Đồng bộ" — phải thấy job **"Đồng bộ Điểm khách hàng -
   Push (Loyalty_SYNC)"**, cột "Loại" hiện **"Đẩy ra ngoài"**.
2. Bấm "Chạy thử" — nếu báo lỗi quyền (vd "INSERT permission denied") →
   quay lại bước 2 ở trên, nhờ DBA cấp thêm quyền.
3. Chạy SQL này trên `DSMART16` để chủ động tạo 1 thay đổi điểm cho 1 thẻ
   TEST (hoặc đợi có khách thật phát sinh điểm), rồi đợi tối đa 2 phút:
   ```sql
   SELECT TOP 5 CARD_ID, LAST_DATE FROM dbo.CRD_INFO ORDER BY LAST_DATE DESC;
   ```
4. Chạy SQL này trên `Loyalty_SYNC` — phải thấy dòng MỚI vừa được INSERT
   (`ACTION='insert'`, `LAST_UPDATE` là thời điểm GẦN ĐÂY trong vòng vài
   phút), `POINT` khớp đúng `SUM(RFN_AMT)` của thẻ đó trên `DSMART16`.
   **KHÔNG còn kiểm tra "đúng 1 dòng/khách"** như trước (bản 17/12/2026 đổi
   sang chỉ INSERT, bảng này giờ CHỦ Ý có nhiều dòng/khách theo thời gian):
   ```sql
   SELECT TOP 20 * FROM dbo.HCRC_CSPOINT ORDER BY LAST_UPDATE DESC;
   ```
5. Xác nhận đối tác CRM đọc được đúng số liệu mới.
