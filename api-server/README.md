# API Server

Cổng dữ liệu cho hệ thống ngoài **và nội bộ** (API key không phân biệt hai
bên — cấp cho app nội bộ y hệt đối tác ngoài) + trang quản trị tự cấu hình
(`api-admin/`). Ba nhóm route, ba mức xác thực hoàn toàn tách biệt:

- `/api/v1/reports/*` — báo cáo tổng hợp, đọc từ Data Warehouse (`HCRC_DWH`, chỉ đọc, nguồn mặc định qua `.env`). ĐỊNH NGHĨA (bộ lọc/cột) đọc từ `api.ReportCatalog` (CSDL `HCRC_API`, quản lý qua `api-admin/`, ĐỘC LẬP với danh mục báo cáo bên Report Server). Xác thực: API key.
- `/api/v1/realtime/{endpoint}/*` — tra cứu realtime, `endpoint` KHÔNG cố định trong code — admin tự tạo qua `api-admin/` (chọn nguồn OLTP rồi duyệt bảng/cột thật, không gõ tay — `api.RealtimeEndpointDefs`), thêm loại dữ liệu realtime mới không cần lập trình viên viết route. Mỗi endpoint có 2 route: `/{endpoint}/{key}` (tra 1 khoá) và `/{endpoint}/list` (danh sách phân trang). Xác thực: API key.
- `/admin/*` — trang quản trị (`api-admin/`): đối tác API, nguồn dữ liệu realtime, endpoint realtime, danh mục báo cáo, kết nối hiện tại/lịch sử/top truy vấn. Xác thực: cookie phiên (tài khoản riêng, CSDL riêng `HCRC_API`).

Report Server (`rp-server/`) là MỘT trong những bên gọi `/api/v1/*` này — khi
một báo cáo bên đó cấu hình `SourceType='apiReport'\|'apiRealtime'` (xem
`rp-server/README.md` mục "Báo cáo lấy dữ liệu qua API Server"), thường dùng
cho dữ liệu realtime mà API Server đã có sẵn kết nối, tránh Report Server tự
mở thêm một đường kết nối trực tiếp riêng tới cùng hệ thống đó. Cấp một API
key riêng cho `rp-server` giống bất kỳ đối tác nào khác (xem mục "Cấp API key
cho một hệ thống đối tác" bên dưới), scope `reports` và/hoặc `realtime` tuỳ
loại nguồn dùng.

## Cài đặt

```bash
cd api-server
npm install
cp .env.example .env   # điền DWH_*, ADMIN_* (CSDL HCRC_API), API_ADMIN_JWT_SECRET, API_ENCRYPTION_KEY
```

Tạo khoá mã hoá (dùng để mã hoá mật khẩu các nguồn lưu trong `api.DataSources`):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Chạy `api-db/schema.sql` trên CSDL `HCRC_API` (một lần — an toàn chạy lại
nhiều lần).

Tài khoản CSDL dùng trong `.env` (`ADMIN_USER`, `DWH_USER`) nên tạo với
quyền tối thiểu chứ không phải tài khoản `sa`/`db_owner` — xem mẫu tham khảo
`api-db/grants.sql` (CSDL của chính api-server) và `dwh/grants.sql` (CSDL
DWH, chỉ đọc) ở thư mục gốc repo. Cả 2 file KHÔNG tự chạy, cần DBA xem lại
và đổi mật khẩu mẫu trước khi dùng.

Tạo tài khoản quản trị đầu tiên cho `api-admin/`:

```bash
npm run seed:admin -- ten-dang-nhap mat-khau "Họ Tên" admin
```

## Tạo một endpoint realtime mới (không cần code)

Qua `api-admin/`, 2 bước:

1. **Trang "Nguồn dữ liệu"** — thêm một nguồn (`api.DataSources`): server/
   database/tài khoản **chỉ đọc**, kiểm tra kết nối trước khi lưu. Nhiều
   endpoint có thể dùng chung 1 nguồn, hoặc mỗi endpoint 1 nguồn khác nhau
   (nhiều máy chủ OLTP) — không giới hạn.
2. **Trang "Endpoint realtime"** — tạo endpoint mới: đặt tên (vd
   `inventory`, `don-hang-dang-xu-ly`), chọn nguồn ở bước 1, DUYỆT bảng/view
   thật của nguồn đó (không gõ tay), chọn 1 bảng, DUYỆT cột thật, chọn cột
   khoá (`KeyColumn` — dùng cho tra 1 khoá), cột sắp xếp (`OrderColumn` —
   dùng cho danh sách phân trang), và các cột muốn hiển thị.

Sau khi lưu, endpoint hoạt động NGAY qua 2 route dùng chung cho mọi endpoint
— `GET /api/v1/realtime/{endpoint}/{key}` và
`GET /api/v1/realtime/{endpoint}/list` — không deploy lại, không viết route
mới. Xem `lib/realtimeEngine.js` cho phần chạy câu SELECT động (tên bảng/cột
đã xác nhận tồn tại thật lúc lưu, kiểm tra định dạng lúc chạy chỉ là lớp
phòng thủ thứ hai — cùng nguyên tắc với ETL, xem tài liệu kiến trúc "Quản
Trị ETL HCRC" nếu muốn đối chiếu).

Endpoint chưa tồn tại/đã tắt sẽ trả lỗi 404 rõ ràng thay vì âm thầm dùng cấu
hình cũ — không có "endpoint mặc định" ngầm định cho nhóm realtime này
(khác `/api/v1/reports`, vẫn có `HCRC_DWH` làm mặc định qua `.env`).

## Cấp quyền gọi API cho một hệ thống đối tác

3 cách xác thực — chọn MỘT khi tạo đối tác (`authMethod`), không đổi được
sau đó (đổi nghĩa là tạo đối tác mới, giữ nguyên `Scopes`/`AllowedIps` cũ
nếu cần thì tự khai lại):

### 1. API key tĩnh (`authMethod: "apiKey"`, mặc định)

```bash
curl -X POST http://localhost:4002/admin/consumers \
  -H "Content-Type: application/json" -b "hcrc_api_admin_token=..." \
  -d '{"name":"HeThongDoiTacA","authMethod":"apiKey","scopes":["reports","realtime"],"rateLimitPerMinute":120}'
```

Response trả về `apiKey` — **chỉ hiện đúng một lần**, CSDL chỉ lưu bản băm
SHA-256 (`api.ApiConsumers.ApiKeyHash`). Đối tác gửi kèm header `X-API-Key`
mỗi request. Mất key thì luân chuyển (`POST /admin/consumers/:id/rotate`),
không lấy lại được key cũ.

### 2. OAuth2 Client Credentials (`authMethod: "oauth2"`)

Đối tác đổi `clientId`/`clientSecret` (cấp một lần lúc tạo, y hệt API key)
lấy access token ngắn hạn, rồi gọi API kèm token đó — không gửi bí mật qua
dây mỗi request:

```bash
# Bước 1 — đối tác đổi lấy token (client_id/secret qua form body HOẶC Basic Auth, cả 2 đều được):
curl -X POST http://localhost:4002/api/v1/oauth/token \
  -d "grant_type=client_credentials&client_id=...&client_secret=..."
# -> { "access_token": "...", "token_type": "Bearer", "expires_in": 3600 }

# Bước 2 — gọi API thật:
curl http://localhost:4002/api/v1/reports/doanh-thu-thang/run \
  -H "Authorization: Bearer <access_token>"
```

Token là JWT ký bằng `OAUTH_JWT_SECRET` (`.env`, RIÊNG khỏi `API_ADMIN_JWT_SECRET`),
tự chứa `scopes`/`allowedIps` — xác minh KHÔNG cần tra CSDL mỗi request. Đánh
đổi: đổi quyền cho 1 đối tác chỉ có hiệu lực với token phát hành SAU, token
cũ vẫn dùng được tới khi hết hạn (`OAUTH_TOKEN_TTL_SECONDS`, mặc định 1 giờ)
— đúng tinh thần token ngắn hạn của OAuth2.

### 3. HMAC ký từng request (`authMethod: "hmac"`)

Chuẩn phổ biến ở cổng thanh toán/ngân hàng (VNPay/MoMo...) — đối tác tự ký
mỗi request bằng bí mật dùng chung, không gửi bí mật qua dây:

```
X-Key-Id:    <định danh công khai, cấp lúc tạo đối tác>
X-Timestamp: <unix giây lúc ký>
X-Signature: hex(HMAC-SHA256(secret, "METHOD\npath\ntimestamp\nrawBody"))
```

`path` gồm cả query string, `rawBody` là chuỗi thô (rỗng nếu GET không body).
`X-Timestamp` phải nằm trong 5 phút quanh giờ máy chủ — chống phát lại
(replay), xem `lib/hmacAuth.js`. Bí mật (`HmacSecretEncrypted`) mã hoá bằng
`API_ENCRYPTION_KEY` — PHẢI giải mã lại được để tính chữ ký so sánh (khác
`ApiKeyHash`/`ClientSecretHash`, băm một chiều).

### Giới hạn IP theo từng đối tác

Tuỳ chọn — thêm lớp phòng thủ nữa nếu key bị lộ. Đặt trong `api.ApiConsumers.AllowedIps`
(ô "IP cho phép" trên `api-admin/`), phân tách dấu phẩy, chấp nhận cả IP đơn
lẫn dải CIDR (chỉ IPv4):

```
203.0.113.10,198.51.100.0/24
```

Để trống = không giới hạn (chỉ cần đúng key, hành vi mặc định). Kiểm tra
**sau khi** key đã xác thực hợp lệ (xem `lib/apiAuth.js`, `lib/ipMatch.js`)
— key đúng nhưng gọi từ IP ngoài danh sách vẫn bị từ chối (`403`). Khác
`lib/adminIpAllowlist.js` (đó là 1 danh sách CHUNG cho `/admin/*`, áp dụng
như nhau cho mọi người vận hành) — đây là RIÊNG từng đối tác, cho `/api/v1/*`.

**Giới hạn IP CHỈ đáng tin khi `TRUST_PROXY_HOPS` đặt đúng số lớp Nginx đứng
trước** (mặc định 1) — sai số này, `req.ip` luôn là IP của Nginx cho MỌI
request, giới hạn IP riêng từng đối tác trở nên vô nghĩa (mọi đối tác trông
như cùng gọi từ 1 IP). Xem thêm mục "Triển khai sau Nginx / public Internet".

**Giới hạn tần suất riêng theo từng đối tác** (`api.ApiConsumers.RateLimitPerMinute`,
ô "Giới hạn/phút" khi tạo/sửa đối tác) — áp dụng THẬT (`lib/consumerRateLimit.js`,
cửa sổ cố định 60 giây, đếm trong bộ nhớ tiến trình), SAU khi xác thực xong,
độc lập với bộ giới hạn theo IP nặc danh TRƯỚC xác thực (`server.js`, chặn
spam chưa biết đối tác nào; từ bản 14.97 không tính lượt gọi đúng key của đối
tác có giới hạn riêng, giới hạn riêng = 0 thì vẫn tính). Vượt quá → `429` kèm header `Retry-After`. Với
`authMethod='oauth2'`, giá trị này nhúng thẳng vào access token JWT lúc cấp
(giống `scopes`/`allowedIps`) — đổi giới hạn chỉ có hiệu lực với token cấp
SAU, token cũ vẫn theo giới hạn cũ tới khi hết hạn.

Xác thực hợp lệ (bất kỳ 1 trong 3 cách trên) + scope `reports`/`realtime` vẫn
chưa đủ để gọi được báo cáo/endpoint — xem các mục dưới.

## Tuỳ biến dữ liệu trả về cho từng đối tác

2 lớp ĐỘC LẬP, không thay được nhau:

**1. Đối tác được gọi báo cáo nào (`api.ConsumerReportAccess`)** — MẶC ĐỊNH
một đối tác mới **không gọi được báo cáo nào**, dù `apiKey` có scope
`reports` hợp lệ. Gán qua nút "Báo cáo được gọi" ở trang "Đối tác"
(`api-admin/`), hoặc thẳng `PUT /admin/consumers/:id/report-access` với
`{ "reportIds": [...] }` — GHI ĐÈ toàn bộ danh sách mỗi lần gọi (không phải
thêm/bớt từng cái). Y HỆT cơ chế này áp dụng cho endpoint realtime qua
`api.ConsumerRealtimeAccess` + nút "Realtime được gọi" + `PUT
/admin/consumers/:id/realtime-access` với `{ "endpoints": [...] }` — **quan
trọng khi nhiều chi nhánh/siêu thị dùng chung API Server** (mỗi chi nhánh 1
`api.DataSources` + endpoint riêng): thiếu bước gán này, 1 đối tác có scope
`realtime` đọc được realtime của MỌI chi nhánh, không riêng chi nhánh của họ.

**2. Chọn cột theo yêu cầu (`?fields=`)** — trong báo cáo họ ĐƯỢC gọi, đối
tác có thể chỉ lấy đúng cột cần thay vì nhận hết:

```bash
curl "http://localhost:4002/api/v1/reports/doanh-thu-thang/run?fields=entityCode,tyLeLoiNhuan" \
  -H "X-API-Key: ..."
```

Xin cột không có trong định nghĩa báo cáo → `400` rõ ràng (kèm danh sách cột
sai tên), không âm thầm bỏ qua.

## Cột tính toán (công thức)

Giống hệt cơ chế bên `rp-server/` (xem `rp-server/README.md` mục "Cột tính
toán") — một phần tử `columns` trong `DefinitionJson` có thể là công thức:

```json
{ "key": "tyLeLoiNhuan", "label": "Tỷ lệ lợi nhuận (%)", "formula": "ROUND(measures.loiNhuan / measures.doanhThu * 100, 1)" }
```

Chạy ở `lib/reportEngine.js` (qua `lib/formulaEngine.js`, KHÔNG dùng
`eval()`), cú pháp kiểm tra ngay lúc lưu. Dùng khi báo cáo đó có
`SourceType='apiReport'` bên rp-server — API Server là nơi thực sự chạy
query, nên công thức phải khai ở đây, rp-server chỉ forward kết quả.

## Triển khai sau Nginx / public Internet

`/api/v1/*` thiết kế để lộ ra Internet (đối tác gọi từ bất kỳ đâu); `/admin/*`
thì KHÔNG — Nginx chỉ nên proxy `/api/v1/*` ra ngoài, `/admin/*` chỉ mở trong
mạng nội bộ/VPN. `lib/adminIpAllowlist.js` (biến `ADMIN_ALLOWED_IPS`) chỉ là
lớp phòng thủ BỔ SUNG, không thay được cấu hình Nginx.

**`TRUST_PROXY_HOPS`** (mặc định 1) — BẮT BUỘC khớp đúng số lớp reverse proxy
đứng trước tiến trình này. Sai giá trị này, `req.ip` luôn là IP của Nginx cho
MỌI request, làm hỏng ngầm: giới hạn IP riêng từng đối tác, `ADMIN_ALLOWED_IPS`,
giới hạn tần suất theo IP nặc danh, và cột `IpAddress` trong `api.RequestLog`
(log sẽ ghi IP Nginx thay vì IP đối tác thật — mất khả năng truy vết khi có
sự cố). Xem mẫu cấu hình Nginx thật ở `deploy/nginx.conf` (thư mục gốc repo)
và hướng dẫn triển khai đầy đủ (PM2, CSDL máy chủ riêng) ở
`deploy/Hướng dẫn triển khai PM2.md` (thêm DNS/TLS/Nginx ở
`deploy/Hướng dẫn triển khai sử dụng PM2 + Nginx.md`).

**Chống dò mật khẩu đăng nhập `/admin/auth/login`** — `lib/loginRateLimit.js`,
tối đa 10 lần sai liên tiếp theo (IP + username) trong 15 phút, đăng nhập
đúng xoá ngay bộ đếm — độc lập với giới hạn tần suất chung của toàn server.

**Header bảo mật** — `helmet()` (tắt CSP mặc định, không cần cho JSON API).

**Cookie phiên admin** — `secure` tự động bật khi `NODE_ENV=production`, kể
cả khi quên đặt `ADMIN_COOKIE_SECURE` trong `.env` (tránh bẫy gửi cookie qua
HTTP thường một khi public). Nhớ đặt `NODE_ENV=production` khi chạy thật
(vd trong file cấu hình PM2/systemd), biến này không tự có nếu chỉ `npm start`.

**Bí mật ký JWT — tên biến RIÊNG cho từng service** — `API_ADMIN_JWT_SECRET`
(đổi tên từ `ADMIN_JWT_SECRET` cũ) và `OAUTH_JWT_SECRET`, khác hẳn tên biến
bên `etl`/`rp-server`, để operator không lỡ copy nhầm `.env` giữa 2 service.
Mỗi loại token còn có `issuer`/`audience` riêng, kiểm tra khi xác minh — dù
2 service lỡ dùng CHUNG giá trị secret, token phát hành bởi bên này vẫn bị
bên kia từ chối. Khởi động sẽ LỖI NGAY nếu secret còn là giá trị mẫu trong
`.env.example` — không chạy "được" với secret ai cũng đọc được từ repo.

**Chống phát lại (replay) cho HMAC** (`AuthMethod='hmac'`) — trước đây chỉ
kiểm tra `X-Timestamp` trong cửa sổ ±5 phút, một request bị chặn bắt vẫn gửi
lại y nguyên được nhiều lần trong cửa sổ đó với chữ ký vẫn hợp lệ.
`lib/hmacAuth.js` giờ nhớ chữ ký ĐÃ DÙNG, từ chối nếu thấy lại.

**CORS cho `/api/v1/*`** (`lib/corsAllowlist.js`, biến `CORS_ALLOWED_ORIGINS`)
— TẮT MẶC ĐỊNH, không set header CORS gì cả (giữ nguyên hành vi trước khi có
tính năng này). Đa số đối tác gọi API server-to-server (mobile app, backend
khác, script) — không có `Origin` header, CORS không liên quan gì tới họ. Chỉ
bật khi một đối tác thật sự cần gọi thẳng `/api/v1/*` bằng JS chạy trong
trình duyệt trên domain của họ: liệt kê CHÍNH XÁC từng origin được phép trong
`CORS_ALLOWED_ORIGINS` (phân cách dấu phẩy), vd
`https://doitac-a.com,https://app.doitac-b.vn` — KHÔNG có tuỳ chọn "*"
(cho phép mọi origin), vì `/api/v1/*` xác thực bằng API key/HMAC/OAuth token,
lộ cho origin bất kỳ đọc được là lộ khả năng gọi thay đối tác đó. Không áp
dụng cho `/admin/*` (luôn same-origin qua Nginx, không cần CORS).

**Giới hạn thời gian tầng HTTP server** (`server.requestTimeout`/
`headersTimeout`/`timeout` trong `server.js`) — chống client cố tình gửi
request/body nhỏ giọt giữ kết nối (và connection CSDL đã mượn) mở gần như
vô hạn. Lớp phòng thủ độc lập, không thay được timeout riêng của Nginx.

## Hiệu năng khi có traffic công khai

- **Pool CSDL** (`DWH_POOL_MAX`/`ADMIN_POOL_MAX`) tăng mặc định lên 20 (từ
  10) trong `.env.example` — điểm khởi đầu hợp lý hơn cho traffic công khai,
  không phải con số cuối cùng, cần chỉnh lại theo tải thật.
- **Lọc theo field Dimensions chưa có index** (`JSON_VALUE(Dimensions,
  '$.field')`, quét + parse JSON từng dòng trong Domain) — khi đã xác định
  rõ 1 báo cáo chậm vì lọc theo field cụ thể nào, thêm cột trích xuất
  PERSISTED + index thật, xem hướng dẫn đầy đủ (kèm mẫu SQL) trong
  `dwh/schema.sql` mục "Tối ưu lọc theo Dimensions" — chỉ cần thêm đúng 1
  dòng vào `PERSISTED_DIMENSION_COLUMNS` (`lib/reportEngine.js`) để câu lọc
  tự chuyển sang dùng cột mới, không cần sửa gì khác.
- **Cache TTL ngắn cho `GET /api/v1/reports/:id/run`** (`lib/reportResultCache.js`,
  biến `REPORT_CACHE_TTL_MS`, mặc định 30 giây, `=0` để tắt) — đối tác/hệ
  thống ngoài hay gọi lại cùng tham số nhiều lần liên tiếp (polling,
  dashboard), tránh chạy lại truy vấn mỗi lần. Quyền gọi
  (`api.ConsumerReportAccess`) LUÔN kiểm tra thật mỗi request, không bị
  cache bỏ qua — cache chỉ áp cho phần chạy truy vấn.

## Còn thiếu để dùng thật

- **Bộ lọc động cho endpoint realtime** — `/list` mới hỗ trợ phân trang, chưa lọc theo điều kiện (khác `/api/v1/reports` đã có `filters`) — cần nếu danh sách quá lớn để xem hết từng trang.
- **OpenAPI spec** — chưa viết, nên có trước khi giao cho hệ thống ngoài tích hợp thật.

## API — `/api/v1/*` (đối tác — API key, OAuth2, hoặc HMAC)

| Endpoint | Scope | Mô tả |
|---|---|---|
| `GET /api/v1/health` | — | Kiểm tra tình trạng, không cần xác thực |
| `POST /api/v1/oauth/token` | — | Đổi `client_id`/`client_secret` lấy access token (chỉ đối tác `authMethod='oauth2'`) |
| `GET /api/v1/reports/:reportId/run` | `reports` | Chạy báo cáo (định nghĩa trong `api.ReportCatalog`) — cần được gán quyền qua `api.ConsumerReportAccess`; lọc qua query string, `?fields=` chọn cột, trả JSON phân trang |
| `GET /api/v1/realtime/:endpoint/:key` | `realtime` | Tra 1 khoá — `endpoint` bất kỳ đã tạo qua trang "Endpoint realtime" (vd `inventory`, `loyalty`, `vouchers`, hoặc endpoint mới tự đặt) |
| `GET /api/v1/realtime/:endpoint/list` | `realtime` | Danh sách cùng endpoint, phân trang |

## Nhóm quyền (RBAC)

Trước đây phân quyền là 2 giá trị CỐ ĐỊNH trong cột `admin.AdminUsers.Role`
(`admin`/`viewer`) — và KHÔNG có gate riêng theo trang (mọi tài khoản đăng
nhập được thấy MỌI trang, chỉ nút ghi mới kiểm tra `admin`). Từ nay thay
bằng nhóm quyền ĐỘNG (mirror `rp-server`, cùng mô hình với `etl`, xem tài
liệu kiến trúc): admin tự tạo bao nhiêu vai trò tuỳ ý ở trang "Vai trò", mỗi
vai trò cấp quyền theo TỪNG trang (`admin.RoleMenuAccess`, `MenuCode` + cờ
`CanEdit`), gán 1+ vai trò cho mỗi tài khoản (`admin.AdminUserRoles`).

- **Vai trò hệ thống** (`IsSystemRole=1`, mặc định chỉ vai trò `admin` khi
  migrate) qua MỌI kiểm tra quyền. Đăng nhập vai trò hệ thống BẮT BUỘC bật
  2FA (thay kiểm tra `Role === 'admin'` cũ).
  Migrate tự động: 2 vai trò cũ (`admin`/`viewer`) được tạo sẵn trong
  `admin.Roles`, `viewer` được cấp xem (không sửa) TẤT CẢ các trang (đúng
  hành vi cũ — trước đây viewer xem được mọi trang), mọi tài khoản hiện có
  được gán lại đúng vai trò theo cột `Role` cũ (`api-db/schema.sql`, chạy
  lại an toàn — idempotent). Cột `AdminUsers.Role` GIỮ NGUYÊN — chỉ còn là
  nhãn hiển thị/lịch sử.
- Không xoá cứng tài khoản — chỉ khoá (`IsActive=0`, `PUT /admin/users/:id`,
  MỚI — trước đây phải chạy `scripts/seedAdmin.js` tay, không có route tạo/
  sửa/khoá tài khoản nào).
- Gán vai trò (`PUT /admin/users/:id/roles`) và đặt lại 2FA hộ người khác
  (`POST /admin/users/:id/reset-2fa`) cần vai trò hệ thống thật — chặt hơn
  quyền sửa `users` thông thường (chặn đường leo thang qua 1 tài khoản chỉ
  được giao quản lý tài khoản).
- Quyền được tra TƯƠI mỗi request (cache trong bộ nhớ, TTL 60 giây) thay vì
  nhúng vào JWT — đổi quyền có hiệu lực trong vòng ~60 giây, không cần đăng
  xuất/đăng nhập lại.

## API — `/admin/*` (nội bộ, cookie phiên)

| Endpoint | Quyền | Mô tả |
|---|---|---|
| `POST /admin/auth/login`, `/logout`, `GET /me` | — | Đăng nhập/đăng xuất — `GET /me` trả `isSystemRole` + `menuAccess` |
| `GET /admin/roles`, `POST /admin/roles`, `PUT/DELETE /admin/roles/:id` | menu `roles` | CRUD vai trò (không sửa/xoá được vai trò hệ thống) |
| `GET /admin/roles/menu-catalog`, `GET /admin/roles/:id/access` | menu `roles` | Danh sách trang hợp lệ + quyền hiện có của 1 vai trò |
| `PUT /admin/roles/:id/menu-access` | vai trò hệ thống | Gán quyền trang (kèm `CanEdit`) cho 1 vai trò |
| `GET /admin/users`, `POST /admin/users`, `PUT /admin/users/:id`, `POST /:id/reset-password` | menu `users` sửa | CRUD tài khoản quản trị (khoá qua `PUT` `isActive:false`, không xoá cứng) |
| `PUT /admin/users/:id/roles`, `POST /admin/users/:id/reset-2fa` | vai trò hệ thống | Gán vai trò / đặt lại 2FA hộ tài khoản khác |
| `GET/POST/PUT/DELETE /admin/consumers` | menu `consumers` xem/sửa | CRUD đối tác API |
| `POST /admin/consumers/:id/rotate` | menu `consumers` sửa | Luân chuyển bí mật (apiKey/clientSecret/hmacSecret tuỳ `AuthMethod` của đối tác) — định danh công khai (ClientId/HmacKeyId) giữ nguyên |
| `GET/PUT /admin/consumers/:id/report-access` | menu `consumers` sửa | Báo cáo đối tác được gọi (`api.ConsumerReportAccess`) |
| `GET/PUT /admin/consumers/:id/realtime-access` | menu `consumers` sửa | Endpoint realtime đối tác được gọi (`api.ConsumerRealtimeAccess`) |
| `GET/POST/PUT/DELETE /admin/data-sources` | menu `data-sources` xem/sửa | CRUD nguồn dữ liệu OLTP (kết nối vật lý) |
| `POST /admin/data-sources/test` | menu `data-sources` sửa | Kiểm tra kết nối một cấu hình chưa lưu |
| `GET /admin/data-sources/:id/tables` | menu `data-sources` xem | Duyệt bảng/view thật của một nguồn |
| `GET /admin/data-sources/:id/tables/:schema/:table/columns` | menu `data-sources` xem | Duyệt cột thật của một bảng/view |
| `GET/POST/PUT/DELETE /admin/realtime-endpoints` | menu `realtime-endpoints` xem/sửa | CRUD định nghĩa endpoint realtime (`api.RealtimeEndpointDefs`) |
| `GET/POST/PUT/DELETE /admin/realtime-write-endpoints` | menu `realtime-write-endpoints` xem/sửa | CRUD định nghĩa "Endpoint ghi" (`api.RealtimeWriteEndpointDefs`) |
| `GET/POST/PUT/DELETE /admin/report-catalog` | menu `report-catalog` xem/sửa | CRUD danh mục báo cáo tổng hợp (`api.ReportCatalog`) |
| `GET /admin/live/stream`, `GET /admin/live/pools` | menu `live` xem | SSE request đang chạy realtime + số kết nối CSDL đang dùng/tối đa (DWH) |
| `GET /admin/history` | menu `history` xem | Lịch sử request, lọc + phân trang |
| `GET /admin/stats/top?since=1h\|24h\|7d` | menu `stats` xem | Top endpoint/đối tác theo số lượt gọi |
| `GET /admin/audit-log` | menu `audit-log` xem | Nhật ký thao tác |
