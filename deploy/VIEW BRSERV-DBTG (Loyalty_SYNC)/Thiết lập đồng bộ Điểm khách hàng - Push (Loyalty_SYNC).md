# Đồng bộ Điểm khách hàng — Push (Loyalty_SYNC)

**Bản mới, theo yêu cầu người dùng** — job ETL **Type='push' ĐẦU TIÊN**
của hệ thống: thay vì chỉ ĐỌC dữ liệu VÀO `dwh.ReportFacts` (như mọi job
`'table'`/`'custom'` khác), job này **ĐẨY DỮ LIỆU RA** một CSDL bên ngoài
— tổng điểm tích luỹ của khách hàng, để đối tác CRM đọc.

## 1. Job này làm gì

Mỗi **2 phút**, job:
1. Đọc `dbo.CRD_INFO` trên `DSMART16 - Live` — tìm các `CARD_ID` có
   `LAST_DATE` thay đổi, theo **2 CHẾ ĐỘ** tự chuyển đổi (bản ĐÍNH CHÍNH
   17/12/2026, xem **LỖI THẬT đã sửa** ngay dưới đây):
   - **"Đuổi kịp lịch sử"** (watermark còn cách HÔM NAY ít nhất 1 ngày) —
     `LAST_DATE > watermark` theo cursor tăng dần (incremental, KHÔNG quét
     lại toàn bộ ~537.000 thẻ mỗi lượt) — giữ nguyên cơ chế cũ, phù hợp vì
     dữ liệu NGÀY ĐÃ QUA không bao giờ bị ghi thêm `LAST_DATE` của chính
     ngày đó nữa.
   - **"Sống"** (watermark đã đuổi kịp, tức đang ở ĐÚNG hôm nay) — QUÉT
     LẠI TOÀN BỘ `LAST_DATE >= đầu ngày hôm qua` ở MỖI lượt chạy (không
     dùng cursor tăng dần nữa), watermark GIỮ NGUYÊN trong suốt chế độ
     này (không tiến tiếp) — tự quay lại "đuổi kịp lịch sử" khi sang ngày
     mới.
2. Với đúng các thẻ tìm được, tính lại **TOÀN BỘ lịch sử** `CRD_INFO` của
   thẻ để ra tổng điểm hiện tại — công thức: **`SUM(RFN_AMT) GROUP BY
   CARD_ID`** (đã CHỐT trực tiếp với người dùng/DBA — xem mục 3).
3. **So sánh điểm vừa tính với điểm LẦN CUỐI đã đẩy** cho ĐÚNG khách đó
   (lưu ở bảng MỚI `etl.CsPointLastPushed`, xem mục 2) — CHỈ đẩy
   (INSERT) khi điểm THẬT SỰ khác (hoặc khách chưa từng có dòng) — bản
   ĐÍNH CHÍNH 17/12/2026, THAY cơ chế chống trùng cũ dựa vào watermark
   (không còn phù hợp vì chế độ "Sống" quét lại CÙNG 1 ngày nhiều lần).
4. Ghi sang `Loyalty_SYNC.dbo.HCRC_CSPOINT` (máy chủ `BRSERV-DBTG`): **CHỈ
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

**LỖI THẬT đã gặp trên production (16-17/12/2026) khiến job "treo" 1 giờ
liền báo "Không có khách hàng nào thay đổi điểm"** — nguyên nhân: cột
`CRD_INFO.LAST_DATE` tuy khai kiểu `datetime` (có độ chính xác tới mili
giây) nhưng DSMART **LUÔN LUÔN ghi phần GIỜ là đúng NỬA ĐÊM** (đã xác
nhận bằng SQL thật trên production — mọi dòng đổi "hôm nay" đều có
`LAST_DATE` kết thúc bằng `00:00:00.000`, không có dòng nào khác) — thực
chất chỉ có ĐỘ CHÍNH XÁC THEO NGÀY, không phải theo giây/phút như tên
kiểu cột gợi ý. Watermark kiểu cũ (`LAST_DATE > watermark`, watermark
cũng là 1 giá trị `LAST_DATE` đã đọc được) vì vậy **vĩnh viễn bỏ sót**
bất kỳ khách nào đổi điểm THÊM LẦN NỮA trong CÙNG 1 ngày watermark đã
chạm tới — đúng sự cố thật đã xảy ra. Thiết kế 2 chế độ ở mục 1 trên
chính là cách sửa tận gốc lỗi này (không chỉ nới thời gian chờ/retry).

**Khách đổi điểm cuối ngày (bản 14.97)**: trước đây khách đổi điểm sau lượt chạy cuối cùng của ngày (vd 23:59) bị sót, vì sang ngày mới cả 2 chế độ đều không đọc
lại ngày đó. Ví dụ: khách từ 100 lên 180 điểm, CRM vẫn giữ 100 tới khi khách có giao dịch mới. Từ bản này, chế độ "Sống" đọc từ đầu ngày **hôm qua**, chế độ "Đuổi kịp"
đọc lại cả ngày của mốc. Khách chưa đổi điểm vẫn không bị đẩy trùng.

**Soát bù khách đã sót trước đó** (chạy 1 lần sau khi triển khai, trong thư mục `etl`):
- `node scripts/soatBuDiemKhachHang.js`: chỉ xem có bao nhiêu khách lệch điểm, không đẩy gì.
- `node scripts/soatBuDiemKhachHang.js --confirm`: đẩy bù tối đa 1.000 khách mỗi lần chạy, chạy lại tới khi hết. Đổi số lượng bằng `--gioi-han=5000`.

Chạy lại nhiều lần không sao: khách đã khớp điểm thì bỏ qua. Script gồm khách đã từng đẩy nhưng điểm đang khác, và khách có giao dịch từ 17/12/2026 mà chưa từng đẩy.
Khách chưa từng đẩy và không có giao dịch từ ngày đó chỉ được đếm; thêm `--tat-ca` mới đẩy (hỏi đối tác trước vì có thể rất nhiều dòng).

Vì chế độ "Sống" quét lại CÙNG 1 ngày NHIỀU LẦN, cơ chế **chống đẩy
trùng** cũng phải đổi theo — KHÔNG còn dựa vào watermark (mỗi khách
"thấy thay đổi" có thể lặp lại nhiều lượt dù điểm chưa đổi thêm gì) mà
dựa vào **SO SÁNH GIÁ TRỊ ĐIỂM** với lần đẩy gần nhất (bảng MỚI
`etl.CsPointLastPushed`, xem mục 3).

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

**Bảng MỚI `etl.CsPointLastPushed`** (CSDL ETL/ADMIN, xem `etl-db/schema.sql`,
bản ĐÍNH CHÍNH 17/12/2026) — lưu điểm LẦN CUỐI job đã đẩy cho MỖI khách,
dùng để so sánh chống trùng (xem mục 1):

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| CustId | char(12), PK | Mã khách hàng (khớp `CUST_ID` ở đích) |
| CardId | char(12), NULL | Mã thẻ lần đẩy gần nhất |
| Point | decimal(18,4) | Điểm lần đẩy gần nhất |
| PushedAt | datetime2(3) | Thời điểm đẩy gần nhất |

Mỗi lần đẩy thành công, job ghi (MERGE) 1 dòng vào bảng này NGAY SAU KHI
INSERT thành công sang đích — 2 CÂU LỆNH TRÊN 2 CSDL KHÁC NHAU, KHÔNG
gộp 1 transaction được (giới hạn driver). Nếu INSERT đích thành công
nhưng bước ghi bảng này lỗi tạm thời (vd mất kết nối ADMIN đúng lúc đó),
job THỬ LẠI tối đa 3 lần — nếu vẫn lỗi, lượt sau sẽ đẩy TRÙNG THÊM 1 dòng
cho đúng khách đó (tự phục hồi ngay khi kết nối trở lại, không mất dữ
liệu, chỉ thừa vài dòng điểm giống nhau — chấp nhận được, xem thêm chú
thích `retryUpsertLastPushedPoint()`/`MERGE_CIRCUIT_BREAKER_THRESHOLD`
trong code). Nếu sự cố kết nối ADMIN kéo dài ẢNH HƯỞNG NHIỀU khách liên
tiếp trong CÙNG 1 lượt (≥ 3 khách liên tiếp lỗi hết cả 3 lần thử), job TỰ
GIẢM xuống còn 1 lần thử/khách cho phần còn lại của lượt đó (tránh kéo
dài vô ích cả lượt chạy "Sống" — có thể quét hàng trăm khách) — tự khôi
phục về 3 lần thử ngay khi có 1 khách đẩy thành công trở lại.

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
| 3 | **Chạy `etl-db/schema.sql` trên CSDL ETL/ADMIN TRƯỚC KHI git pull/restart** (thêm cột `etl.SyncJobs.DestinationDataSourceId` + bảng MỚI `etl.CsPointLastPushed`, bản ĐÍNH CHÍNH 17/12/2026 — xem mục 2; an toàn chạy lại nhiều lần) | DBA (HCRC_ETL) |
| 4 | `git pull origin main` | IT/Dev |
| 5 | `cd etl && node scripts/seedPushCsPointSync.js` (tạo job "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)", mỗi 2 phút, idempotent — CHỈ cần chạy lại nếu job này CHƯA từng tồn tại) | IT/Dev |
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
6. **(Bản ĐÍNH CHÍNH 17/12/2026)** Kiểm tra lại ĐÚNG lỗi thật đã gặp: cho
   1 khách đổi điểm 2 LẦN TRONG CÙNG 1 NGÀY (vd mua hàng buổi sáng rồi
   mua tiếp buổi chiều) — đợi tối đa 2 phút sau MỖI lần, job phải ghi
   THÊM 1 dòng MỚI ở `HCRC_CSPOINT` cho CẢ 2 lần (không chỉ lần đầu) —
   chạy:
   ```sql
   -- Trên Loyalty_SYNC
   SELECT * FROM dbo.HCRC_CSPOINT WHERE CUST_ID = '<mã khách TEST>' ORDER BY LAST_UPDATE DESC;
   ```
   Đồng thời xác nhận KHÔNG đẩy trùng vô hạn: chạy lại job NHIỀU lần liên
   tiếp (etl-admin → "Chạy thử") khi điểm khách đó CHƯA đổi thêm gì — số
   dòng của khách đó trong `HCRC_CSPOINT` KHÔNG tăng thêm.
7. Kiểm tra bảng `etl.CsPointLastPushed` (CSDL ETL/ADMIN) có đúng 1 dòng/
   khách, `Point` khớp đúng điểm vừa đẩy gần nhất:
   ```sql
   SELECT TOP 20 * FROM etl.CsPointLastPushed ORDER BY PushedAt DESC;
   ```
