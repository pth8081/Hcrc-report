# Tài liệu API — Kiểm tra & Thu hồi (cập nhật) Voucher

Phiên bản: 1.1 · Ngày phát hành: 25/12/2026

> **Thay đổi ở bản 1.1**
> - Voucher **hết hạn** hoặc **không ở trạng thái được sử dụng** nay bị từ chối ở cả `/check` và `/redeem`, `status` là `INVALID`. Trước đây vẫn thu
>   hồi được.
> - `/redeem` có thêm phản hồi `200` với `success: false`, `status: "INVALID"`. Ứng dụng phải xem `success`, không coi mọi `200` là thành công.
> - Thêm trường `reason` (có thể bỏ qua) cho biết vì sao voucher không dùng được.
> - `expiryDate` nay là đúng 23:59:59 ngày hết hạn, giờ Việt Nam. Trước đây lệch 7 tiếng.
> - Các mã lỗi và trường cũ giữ nguyên.

**Hệ thống cung cấp:** HCRC API Server
**Base URL:** `/api/v1/vouchers`
**Xác thực:** bắt buộc header `X-API-Key: <api-key-được-HCRC-cấp>` (API key riêng cho hệ thống của quý đối tác, cấp lúc kết nối — mất key cần báo HCRC luân chuyển key mới, không lấy lại được key cũ)

Ghi chú: API key được cấp đúng phạm vi (scope) cho từng thao tác — key có
thể được cấp quyền gọi `/check`, `/redeem`, hoặc cả hai tuỳ theo yêu cầu
tích hợp đã thống nhất với HCRC.

---

## 1. `POST /api/v1/vouchers/check` — Kiểm tra thông tin voucher

Endpoint chỉ đọc, **không** làm thay đổi trạng thái voucher. Dùng ngay sau khi quét mã, trước khi cho phép người dùng bấm "Xác nhận thu hồi".

### Request

```json
{
  "voucherCode": "ABC123456789",
  "scanMethod": "HID_SCANNER"
}
```

| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `voucherCode` | string | Có | Tự động `trim()`. **Tối đa 24 ký tự** — mã quá dài bị từ chối ngay ở tầng validate |
| `scanMethod` | string | Không | Chỉ nhận và ghi log phía HCRC, không ảnh hưởng kết quả trả về |

Gửi nguyên `voucherCode` đúng y như máy quét/camera trả về, **không cần tự
cắt/chỉnh sửa định dạng** — hệ thống HCRC tự chuẩn hoá mã trước khi tra
cứu/cập nhật.

### Response

**200 — còn dùng được:**
```json
{
  "success": true,
  "data": {
    "canRedeem": true,
    "status": "UNUSED",
    "voucherSerial": "SR-000123",
    "valueAmt": 200000,
    "issueDate": "2026-01-01T00:00:00.000Z",
    "expiryDate": "2026-12-31T16:59:59.000Z"
  }
}
```

**200 — đã sử dụng:**
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "USED",
    "message": "Voucher nay da duoc su dung. Vui long quet ma voucher khac."
  }
}
```

**200 — không hợp lệ/không tồn tại:**
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "INVALID",
    "reason": "NOT_FOUND",
    "message": "Voucher khong hop le hoac khong ton tai."
  }
}
```

**200 — hết hạn, hoặc không ở trạng thái được sử dụng** (từ 25/12/2026):
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "status": "INVALID",
    "reason": "EXPIRED",
    "message": "Voucher da het han su dung.",
    "expiryDate": "2026-12-31T16:59:59.000Z"
  }
}
```
`reason` cho biết vì sao voucher là `INVALID`:

| `reason` | Ý nghĩa |
|---|---|
| `NOT_FOUND` | Mã không tồn tại |
| `EXPIRED` | Đã hết hạn. Có kèm `expiryDate` |
| `NOT_ACTIVE` | Mã có thật nhưng không ở trạng thái được sử dụng (chưa kích hoạt, bị khoá...) |

### Hạn sử dụng (`expiryDate`)

- Voucher dùng được **tới hết ngày hết hạn** (23:59:59 giờ Việt Nam). HCRC tự chặn voucher hết hạn, đối tác không cần tự tính.
- `expiryDate` là đúng thời điểm hết hạn, ghi theo giờ UTC: `2026-12-31T16:59:59.000Z` là 23:59:59 ngày 31/12/2026 giờ Việt Nam. Muốn hiện
  ngày thì đổi sang giờ Việt Nam.
- `expiryDate` là `null` nếu voucher không có hạn: vẫn dùng được.
- `issueDate` chỉ có ý nghĩa phần ngày: lấy 10 ký tự đầu, không đổi múi giờ.

**400 — lỗi input:**
```json
{ "success": false, "message": "Thieu voucherCode" }
```
```json
{ "success": false, "message": "Ma voucher qua dai (toi da 24 ky tu)" }
```

**401/403 — lỗi xác thực:** thiếu/sai `X-API-Key`, hoặc key chưa được cấp quyền gọi `/check`.

**429 — vượt giới hạn tần suất gọi** (kèm header `Retry-After`).

---

## 2. `POST /api/v1/vouchers/redeem` — Xác nhận thu hồi (cập nhật trạng thái voucher)

Gọi sau khi người dùng bấm "Xác nhận thu hồi" trên giao diện. Đây là bước **duy nhất** làm thay đổi trạng thái voucher thật sự.

### Request

Giống hệt `/check` — chỉ cần `voucherCode` (bắt buộc, ≤24 ký tự) và `scanMethod` (tùy chọn).

```json
{ "voucherCode": "ABC123456789", "scanMethod": "HID_SCANNER" }
```

### Response

**200 — thu hồi thành công:**
```json
{
  "success": true,
  "data": {
    "success": true,
    "status": "REDEEMED",
    "pendingSync": false,
    "transNum": "260927153000A1B2C3",
    "valueAmt": 200000,
    "redeemedAt": "2026-09-27T15:30:00Z"
  }
}
```
`pendingSync` LUÔN là `false` — mọi lượt thu hồi được xử lý và xác nhận NGAY LẬP TỨC, không có cơ chế hàng đợi/đồng bộ trễ phía HCRC.

**200 — voucher đã ở trạng thái "đã dùng" từ trước** (gọi trùng do thử lại
sau timeout/lỗi mạng, hoặc voucher đã được thu hồi qua kênh khác gần như
đồng thời — 2 tình huống này trả về CÙNG 1 response, không phân biệt):
```json
{
  "success": false,
  "data": {
    "success": false,
    "status": "USED",
    "message": "Voucher nay da duoc su dung. Vui long quet ma khac."
  }
}
```
Gọi lại nhiều lần với CÙNG 1 mã đã redeem thành công là AN TOÀN (idempotent)
— không có rủi ro thu hồi 2 lần hay trả lỗi bất thường.

**200 — hết hạn, hoặc không ở trạng thái được sử dụng** (từ 25/12/2026): voucher KHÔNG bị thu hồi.
```json
{
  "success": false,
  "data": {
    "success": false,
    "status": "INVALID",
    "reason": "EXPIRED",
    "message": "Voucher da het han su dung."
  }
}
```
`reason` là `EXPIRED` hoặc `NOT_ACTIVE`, ý nghĩa như ở `/check`. Hiện `message` cho nhân viên, gọi lại cũng ra kết quả này. Voucher đã thu hồi thành
công rồi mới hết hạn thì gọi lại vẫn nhận `USED`.

**404 — không tìm thấy mã:**
```json
{ "error": "Khong tim thay ma" }
```

**400 — lỗi input:** giống hệt `/check` (thiếu mã hoặc mã quá 24 ký tự).

**401/403 — lỗi xác thực:** thiếu/sai `X-API-Key`, hoặc key chưa được cấp quyền gọi `/redeem`.

**429 — vượt giới hạn tần suất gọi** (kèm header `Retry-After`).

**5xx — lỗi hệ thống tạm thời:** hệ thống HCRC tạm thời không xử lý được —
**AN TOÀN để gọi lại** (chưa có thay đổi nào được ghi nhận nếu nhận lỗi
này; nếu redeem đã thành công thì các lần gọi lại sau đó sẽ nhận response
"đã dùng" ở trên thay vì lỗi).

**500 (trường hợp riêng) — voucher ĐÃ ĐƯỢC THU HỒI THÀNH CÔNG nhưng ghi
nhận nội bộ phía HCRC bị lỗi:**
```json
{ "success": false, "message": "Voucher da duoc xac nhan thu hoi THANH CONG nhung he thong ghi nhan cuc bo bi loi. KHONG quet lai ma nay - vui long bao quan tri vien de doi soat thu cong." }
```
KHÁC hẳn 5xx thông thường ở trên — nhận đúng message này nghĩa là voucher
ĐÃ bị đổi trạng thái thật (không lùi lại được), **KHÔNG được quét lại/gọi
lại `/redeem` cho mã này** — báo nhân viên vận hành để HCRC đối soát thủ
công. Rất hiếm gặp (chỉ khi hệ thống ghi nhận nội bộ của HCRC gặp sự cố
đúng lúc), nhưng cần phân biệt rõ với 5xx thông thường vì hành động đúng
là NGƯỢC LẠI (không retry).

---

## 3. Nhiều máy chủ (chỉ áp dụng nếu HCRC có thông báo riêng)

Phần lớn đối tác dùng ĐÚNG 2 đường dẫn ở mục 1-2 (`/check`, `/redeem`) —
không cần đọc mục này. Nếu HCRC có thông báo riêng rằng hệ thống của quý
đối tác dùng 1 máy chủ RIÊNG (vd mã `fuji`), thay `/check`/`/redeem` bằng
`/api/v1/vouchers/fuji/check` và `/api/v1/vouchers/fuji/redeem` (chèn
đúng mã HCRC cung cấp vào giữa đường dẫn) — request/response giữ NGUYÊN
như mục 1-2, chỉ khác đường dẫn. Dùng sai mã, hoặc dùng mã chưa được HCRC
cấp quyền cho API key của quý đối tác, trả về `403`.

## 4. Ghi chú tích hợp

- **Luôn gọi `/check` trước `/redeem`** để hiển thị đúng trạng thái cho người dùng trước khi xác nhận — `/redeem` tự kiểm tra lại trạng thái mới nhất ngay lúc xử lý (không dựa vào kết quả `/check` trước đó), nên vẫn an toàn nếu có độ trễ giữa 2 lần gọi.
- **`transNum`** là mã tham chiếu HCRC tự sinh cho mỗi lượt thu hồi thành công — dùng để đối chiếu khi cần tra soát với HCRC.
- **Không cần retry logic phức tạp phía đối tác** cho lỗi 5xx/timeout — gọi lại `/redeem` với CÙNG `voucherCode` là an toàn (xem mục 2).
- Liên hệ HCRC để được cấp `X-API-Key` và xác nhận phạm vi quyền (check/redeem) trước khi tích hợp.
