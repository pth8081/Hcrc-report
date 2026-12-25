# Hướng dẫn nghiệp vụ — trang quản trị API

Nội dung trang "Hướng dẫn nghiệp vụ" trên api-admin, được đọc thẳng từ file này. Đây là tài liệu **nội bộ**,
không gửi đối tác. Thêm API mới hoặc đổi nghiệp vụ thì sửa ở đây (quy tắc trong `CLAUDE.md`).
Khuôn bắt buộc của mỗi mục: xem đầu file `api-server/lib/businessGuide.js`.

## Bắt đầu

### Tổng quan
Quyền xem: `*`

API Server cho hệ thống khác (đối tác, HCRC Workspace, app voucher) lấy hoặc ghi số liệu của HCRC. Có 2 kiểu:

| Kiểu | Đọc từ đâu | Ví dụ |
|---|---|---|
| Báo cáo | Kho dữ liệu chung, độ trễ theo lịch đồng bộ | Tồn kho, giá bán, số lượng bán |
| Trực tiếp | CSDL đang vận hành của siêu thị, số liệu ngay lúc gọi | Voucher, endpoint realtime, giá bán buôn |

### Cấp API cho một đối tác
Quyền xem: `consumers`
Tài liệu: `deploy/api/Mục lục tài liệu API.md`

1. Trang "Đối tác" → tạo đối tác, chọn cách xác thực, tick phạm vi (scope) cần dùng.
2. **Sao chép API key ngay**: chỉ hiện 1 lần, đóng lại là không xem được nữa.
3. Bấm "Báo cáo được gọi" (hoặc "Realtime được gọi", "Ghi được gọi", "Cấu hình Voucher được gọi") và tick đúng mục.
   **Có scope mà chưa tick thì vẫn bị lỗi 403.**
4. Khai IP được phép nếu đối tác có IP cố định.
5. Gửi đối tác: API key, đường dẫn, và tài liệu tương ứng. Tài liệu chi tiết bên dưới ghi rõ file nào gửi cho ai.
   Mục "(NỘI BỘ)" trong tài liệu thì **không gửi**.

| Mã lỗi đối tác gặp | Nguyên nhân thường gặp |
|---|---|
| 401 | Thiếu hoặc sai key |
| 403 | Chưa tick quyền, hoặc gọi từ IP chưa khai |
| 429 | Gọi quá số lượt/phút đã đặt; hoặc gửi sai mã voucher 20 lần liên tiếp trong 10 phút |
| 400 | Thiếu hoặc sai tham số, nội dung lỗi ghi rõ |
| 409 | API giá bán: mã vạch đang khai cho nhiều mặt hàng khác giá trên DSMART |
| 503 | Tạm thời chưa đọc được danh sách siêu thị, hoặc voucher chưa cấu hình nguồn |

**Giới hạn lượt gọi có 2 lớp:**
- **Riêng từng đối tác**: ô "Giới hạn/phút" ở trang "Đối tác", mặc định 120. Đặt bao nhiêu thì đối tác gọi được bấy nhiêu.
- **Chung theo IP**: mặc định 120 lượt/phút, chặn các lượt gọi sai key, không có key và lượt lấy token. Lượt gọi đúng key của đối tác có giới hạn riêng
  thì không tính vào lớp này. Đặt "Giới hạn/phút" bằng 0 là không có giới hạn riêng, khi đó đối tác theo lớp chung.

Đối tác báo lỗi 429: nội dung có chữ "của đối tác này" là chạm giới hạn riêng, tăng số ở trang "Đối tác". Không có chữ đó là chạm lớp chung, thường do gọi
sai key nhiều lần. Lớp chung do IT đặt (`RATE_LIMIT_PER_MINUTE`), hiếm khi cần đổi.

## API cung cấp cho đối tác

### Tồn kho toàn hệ thống
Quyền xem: `consumers`, `report-catalog`
Tài liệu: `deploy/api/api-ton-kho-cho-doi-tac.md`

`GET /api/v1/reports/ton-kho/run`. Tồn kho hiện tại của mọi mã hàng, mọi siêu thị; đồng bộ 15 phút một lần, không có lịch sử.

- Lọc được theo siêu thị và mã hàng: `maDiem=001`, `maHang=...` (tối đa 100 mã mỗi loại). Không lọc thì trả mọi siêu thị.
- Kết quả chia trang, đối tác gọi lần lượt từng trang.
- Đối chiếu mã vạch phải dùng `dsMaVach` (mọi mã vạch của mặt hàng), không chỉ `maVach`.
- **Không trả Kho** (từ 25/12/2026). Mã kho chưa khai ở trang "Ánh xạ Điểm - STK_ID" trên ETL cũng không trả: siêu thị mới mở phải khai trước.
- Lưu trữ theo siêu thị thì dùng `maDiem`, không dùng `maKho` vì mã kho có thể đổi.
- Có thể giới hạn đối tác chỉ thấy một số siêu thị ở trang "Đối tác".

### Giá bán theo mã hàng
Quyền xem: `consumers`, `report-catalog`
Tài liệu: `deploy/api/api-gia-ban-cho-doi-tac.md`

`GET /api/v1/reports/gia-ban/run`. Tra giá của **1 mã tại 1 siêu thị** mỗi lần gọi, dùng khi quét mã ở quầy. Bắt buộc có
`maDiem` và một trong hai `maHang`, `maVach`. Giá và khuyến mại đồng bộ 15 phút một lần. Mỗi giờ hệ thống so lại toàn bộ giá với
DSMART, nên mã mới khai giá có thể chậm tối đa khoảng 1 giờ. Đổi tên hàng, mã vạch, mã hàng, đơn vị tính trên DSMART cũng được cập nhật
trong khoảng 1 giờ, kể cả khi giá không đổi.

`capNhatLuc` là lần gần nhất **giá của mã đó thay đổi**, không phải lần đồng bộ gần nhất. Chỉ đổi tên hàng, mã vạch hoặc đơn vị tính thì mốc
này giữ nguyên. Mốc mới nhất của mọi mã mà cũ hơn
1 ngày thì job "Giá bán theo SKU - Live" đang lỗi, xem trang "Log" trên ETL.

`donViTinh` là đơn vị của giá (Hộp, Gói, Kg...), lấy từ danh mục mã hàng trên DSMART; mã chưa khai thì để trống.

Giá tính tiền là **`giaApDung`**: có giá khuyến mại thì lấy giá khuyến mại, không có thì lấy giá thường. Một mã có nhiều khuyến
mại cùng lúc (cả vùng, riêng siêu thị) thì lấy giá thấp nhất, giống quầy thu ngân. Khuyến mại phải mua đủ số lượng thì không tính.
Khuyến mại lấy từ chương trình khuyến mại trên DSMART, cập nhật 15 phút một lần. `giaThuong` là giá chưa
trừ khuyến mại, không dùng để tính tiền.

Khi quét mã vạch:
- Chỉ dùng mã vạch còn trên DSMART. Mã vạch chuyển sang mặt hàng khác thì API theo kịp trong khoảng 20 phút.
- Mã vạch khai cho 2 mặt hàng cùng lúc: chỉ 1 mặt hàng có giá, hoặc 2 giá bằng nhau thì vẫn trả giá. Giá khác nhau thì báo lỗi 409 và ghi rõ các mã hàng, phải sửa mã vạch trên DSMART.
- Mã khai giá 0 đồng coi như chưa có giá, báo lỗi 404. Đang có khuyến mại thì vẫn trả giá khuyến mại.

Siêu thị có nhiều kho thì lấy theo vùng giá của **kho bán hàng** (mã kho bắt đầu bằng 1), không theo kho chế biến (mã bắt đầu
bằng 2).

### Số lượng bán theo mã hàng
Quyền xem: `consumers`, `report-catalog`
Tài liệu: `deploy/api/api-san-luong-ban-sku-cho-doi-tac.md`

`GET /api/v1/reports/san-luong-ban-sku/run`. Số lượng bán theo từng mã, từng ngày, từng siêu thị. Chỉ Mart/Minimart,
**đã loại Kho**.

- Lọc được theo siêu thị và mã hàng: `maDiem=001`, `maHang=...` (tối đa 100 mã mỗi loại).
- Mã không bán trong ngày thì không có dòng, hoặc có dòng bằng 0. Đối tác hiện 0 là đúng.
- Bắt buộc có `from`; `to` bỏ trống là hôm nay; mỗi lần gọi tối đa **31 ngày**.
- Nên lấy từng ngày một, tăng `page` đến khi số dòng trả về ít hơn `pageSize`.
- Hôm nay và hôm qua cập nhật khoảng 15 phút/lần; các ngày trong 7 ngày gần nhất khoảng 1 giờ/lần. Đối tác nên lấy lại hôm nay và 2 ngày trước.
- `capNhatLuc` cho biết số hôm nay tính tới lúc nào (giờ UTC, cộng 7 giờ ra giờ Việt Nam).
- `soLuongBan` = 0 là không có số bán trong ngày: đã huỷ, trả lại hết, hoặc mã chỉ có ghi nhận hàng hỏng huỷ.

### Kiểm tra và thu hồi voucher
Quyền xem: `consumers`, `voucher-settings`
Tài liệu: `deploy/api/api-voucher-check-redeem.md`, `deploy/api/api-voucher-check-redeem-gui-doi-tac.md`, `deploy/api/api-voucher-kiem-tra-gui-doi-tac.md`

- `POST /api/v1/vouchers/check`: xem voucher còn dùng được không, không đổi gì. Scope `voucherCheck`.
- `POST /api/v1/vouchers/redeem`: đánh dấu **đã dùng**, chỉ 1 lần, **không hoàn lại được**. Scope `voucherRedeem`.

Lưu ý:
- **Voucher hết hạn bị từ chối** (từ 25/12/2026), ở cả HCRC và Fuji. Ngày hết hạn vẫn dùng được tới 23:59 giờ Việt Nam. Voucher không khai hạn thì dùng bình thường.
- Chỉ voucher trạng thái 1 (chưa dùng) mới dùng được. Trạng thái khác báo "không ở trạng thái được sử dụng".
- App báo voucher không hợp lệ thì xem `reason`: `EXPIRED` là hết hạn, `NOT_ACTIVE` là trạng thái khác 1, `NOT_FOUND` là không có mã.
- Đối tác chỉ được kiểm tra thì gửi bản tài liệu "Kiểm tra trạng thái Voucher", không gửi bản có thu hồi.

### Voucher đã dùng
Quyền xem: `consumers`, `voucher-settings`
Tài liệu: `deploy/api/api-voucher-redeemed-gui-doi-tac.md`

`GET /api/v1/vouchers/redeemed/since`. Đối tác chạy định kỳ để lấy các voucher mới được dùng, chỉ đọc. Scope
`voucherRedeemedFeed`. Đối tác lưu `nextSinceId` của lần trước và gửi lại làm `sinceId` cho lần sau. Các trường
trả về chọn ở trang "Đối tác".

- `StkId` là siêu thị ghi trên thẻ voucher, **không phải nơi khách dùng**, vì app thu hồi chưa gửi siêu thị lên. Không đối soát theo siêu thị bằng trường này.
- Danh sách chỉ thêm. Lượt thu hồi bị huỷ sau đó vẫn còn trong danh sách.

### Voucher nhiều máy chủ (HCRC, Fuji)
Quyền xem: `consumers`, `voucher-settings`
Tài liệu: `deploy/api/api-thong-bao-duong-dan-da-may-chu.md`

Mỗi máy chủ DSMART có đường dẫn riêng: mặc định `/vouchers/check`, Fuji là `/vouchers/fuji/check`. Đối tác phải tự gọi đúng
đường dẫn của chi nhánh. Mã khác `default` phải được tick ở "Cấu hình Voucher được gọi", nếu không sẽ lỗi 403.

### Giá bán buôn
Quyền xem: `consumers`
Tài liệu: `deploy/api/Tài liệu API Giá Bán Buôn DSmart.md`

Hệ thống Văn phòng số HCRC (HCC) thiết lập và xoá giá bán buôn trên DSMART16. Đây là API **ghi dữ liệu thật**, scope
`wholesalePrice`. Mỗi lần gọi luôn ghi ở máy chủ trung tâm (HO) và ở các siêu thị trong `storeScope`. Khi xoá phải gửi đúng
`storeScope` đã dùng lúc áp giá. Gửi "tất cả siêu thị" kèm danh sách rỗng thì bị báo lỗi 400, không ghi ở đâu.

Siêu thị nào mất kết nối thì chỉ nơi đó báo lỗi, các nơi khác vẫn được ghi. Lần gọi đầu có thể chờ 10-30 giây, trong 1 phút sau đó nơi này
bị bỏ qua và báo lỗi ngay. Trang "Log" ghi rõ siêu thị nào lỗi (dòng "[giá bán buôn]"). Khi siêu thị có mạng lại, đối tác áp lại đúng nơi đó.

## Cấu hình

### Đối tác
Quyền xem: `consumers`

Mỗi hệ thống gọi API là 1 đối tác, có key, giới hạn lượt gọi/phút, IP và phạm vi riêng. Không dùng chung key giữa 2 đối tác.

| Scope | Cho phép |
|---|---|
| `reports` | Báo cáo (tồn kho, giá bán, số lượng bán...), phải tick từng báo cáo |
| `realtime` | Endpoint realtime (đọc), phải tick từng endpoint |
| `realtimeWrite` | Endpoint ghi, phải tick từng endpoint |
| `voucherCheck`, `voucherRedeem`, `voucherRedeemedFeed` | Kiểm tra, thu hồi, danh sách voucher đã dùng |
| `wholesalePrice` | Giá bán buôn |

- Lộ hoặc mất key: bấm "Luân chuyển bí mật" để cấp key mới, key cũ hết hiệu lực.
- "Nhân bản" chỉ chép cách xác thực, scope, giới hạn lượt gọi, IP, trạng thái, và luôn cấp key **mới**. Phải **tick lại** báo cáo,
  endpoint, cấu hình voucher được gọi và **siêu thị được lấy**.
- Giới hạn siêu thị chỉ áp dụng cho "Tồn kho" và "Số lượng bán". Không tick siêu thị nào = đối tác thấy **mọi** siêu thị, nên
  nhân bản một đối tác đang bị giới hạn mà quên tick lại thì bản mới không còn giới hạn.

### Báo cáo
Quyền xem: `report-catalog`

Danh mục báo cáo mà đối tác gọi được qua API. Độc lập với danh mục trên trang báo cáo. Cột "Endpoint gọi API" là đường dẫn gửi
đối tác; nếu thiếu tên miền thì nhờ IT khai `PUBLIC_API_BASE_URL`.

### Endpoint realtime
Quyền xem: `realtime-endpoints`

Cho đọc trực tiếp 1 bảng/view của CSDL đang vận hành, ghép thêm tối đa 1 bảng phụ. Gọi theo 1 mã (`/{endpoint}/{key}`) hoặc
lấy danh sách (`/{endpoint}/list`). Dòng không thoả điều kiện lọc sẽ báo "không tìm thấy" kể cả khi biết đúng mã.

### Endpoint ghi
Quyền xem: `realtime-write-endpoints`

Cho đối tác **đổi trạng thái** 1 dòng ngay trên CSDL vận hành (ví dụ đánh dấu đã dùng). Kiểm tra kỹ bảng, cột, giá trị trước khi
lưu và chỉ cấp cho đối tác thật sự cần. Gọi lại lần 2 chỉ báo "đã sử dụng trước đó", không ghi đè.

### Cấu hình Voucher
Quyền xem: `voucher-settings`

Mỗi dòng là 1 máy chủ DSMART dùng cho API voucher. Dòng `default` luôn có, không xoá được. "Mã" nằm trong đường dẫn nên không đổi
được sau khi tạo. Copy đường dẫn ở cột "Đường dẫn API" để gửi đối tác, không tự ghép tay.

### Nguồn dữ liệu
Quyền xem: `data-sources`

Kết nối tới CSDL vận hành của từng siêu thị, dùng cho voucher, endpoint realtime và endpoint ghi, giá bán buôn. Mỗi Mã Siêu
Thị chỉ khai ở 1 nguồn đang bật, nếu không giá bán buôn có thể ghi nhầm máy chủ. Vì vậy bản nhân bản để trống Mã Siêu Thị: tạo xong bấm "Sửa" để nhập
mã, máy chủ và mật khẩu của siêu thị mới.

### Trạng thái kết nối
Quyền xem: `connection-status`

Cho biết CSDL nào đang kết nối được. Tự kiểm tra định kỳ, bấm "Kiểm tra lại ngay" nếu cần biết tức thì.

## Giám sát

### Đối tác báo lỗi thì xem ở đâu
Quyền xem: `live`, `history`, `stats`, `log`

| Trang | Dùng khi |
|---|---|
| Lịch sử | Xem từng lượt gọi của đối tác: đường dẫn, mã lỗi, thời gian xử lý. Xem ở đây trước |
| Kết nối hiện tại | Các yêu cầu đang xử lý và số kết nối CSDL đang dùng |
| Top truy vấn | Đối tác nào gọi nhiều, API nào chậm |
| Log | Lỗi của chính máy chủ: mất kết nối CSDL, lỗi 500 |

### Nhật ký thao tác
Quyền xem: `audit-log`

Ghi ai đã đổi cấu hình gì trên trang này. Khác "Lịch sử" là nhật ký đối tác gọi API.

## Quản trị hệ thống

### Tài khoản quản trị và Vai trò
Quyền xem: `users`, `roles`

"Vai trò" gom quyền Xem/Sửa theo trang, "Tài khoản quản trị" gán vai trò cho người dùng. Đây là quyền vào trang quản trị,
**khác** quyền gọi API của đối tác.

### Chứng chỉ TLS
Quyền xem: `system`

Tải chứng chỉ để API Server chạy HTTPS trực tiếp. Chỉ dùng khi không có Nginx đứng trước.
