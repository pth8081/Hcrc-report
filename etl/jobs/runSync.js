// jobs/runSync.js — Vòng đời một lượt đồng bộ cho MỘT job (etl.SyncJobs,
// Type='table' hoặc 'custom'), và runAll() chạy tuần tự qua toàn bộ job
// đang bật. Đã thay thế cách nạp nguồn TĨNH cũ (sources/index.js đọc một
// lần lúc khởi động) bằng đọc etl.SyncJobs mỗi lượt chạy — sources/ giờ CHỈ
// còn phục vụ job Type='custom' (logic đồng bộ tuỳ biến, viết tay).
//
// Chạy TUẦN TỰ (không song song nhiều job) — có chủ đích, giữ nguyên lý do
// đã có từ bản đầu: dễ kiểm soát tải lên từng máy chủ nguồn, dễ đọc log khi
// có lỗi. Job nào lỗi chỉ dừng riêng job đó.
const { sql, getPool } = require('../db');
const { getConnection, renewConnection } = require('../lib/dataSourcePool');
const { extractTable, transformRow, computeScanFrom, addDays, historyCap, parseColumnList } = require('../lib/tableSyncEngine');
const { SOURCE_DOMAIN: SKU_STATUS_DOMAIN, captureSkuStatusHistory } = require('../lib/skuStatusHistory');
const { PRICE_DOMAIN, reconcilePrices } = require('../lib/giaBanReconcile');
const { syncPromotions } = require('../lib/khuyenMaiGiaSync');
const { upsertReportFacts } = require('../lib/upsert');
const { SNAPSHOT_DOMAINS, getDwhNow, markSnapshotComplete } = require('../lib/snapshotDay');
const { usesSalesDayReconcile, dayJob, needsBackfill, reconcileSalesDays, dropMissingFacts } = require('../lib/salesDayReconcile');
const { CLOSED_MONTH_DOMAINS, lastClosedMonth, startCollecting, collect, cleanClosedMonth } = require('../lib/closedMonthReconcile');
const { saveReadTime } = require('../lib/readTime');
const { alertSyncFailure } = require('../lib/mailer');
const { logInfo, logWarn, logError } = require('../lib/systemLog');
const sourcesRegistry = require('../sources');
const { runPushCsPointJob } = require('./pushCsPointSync');
const { runLoyaltyJob } = require('./loyaltyPoints');

const EPOCH = new Date('1970-01-01T00:00:00.000Z');
const WATERMARK_SAFETY_LAG_MS = 5000;

// Bảng nhỏ (vài trăm dòng), nguồn có dòng không ngày (VIEW gán 1900-01-01, sớm hơn EPOCH nên bị bỏ sót mãi mãi, bản
// 14.70): mỗi lượt đọc lại toàn bộ thay vì đọc theo ngày sửa.
const FULL_SCAN_DOMAINS = new Set(['vung_gia_stk']);
const FULL_SCAN_FROM = new Date('1900-01-01T00:00:00.000Z');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// SỬA LỖI (bản 9.88, theo báo cáo người dùng thật — job "Doanh thu theo
// ngành hàng - Lịch sử (DSMART16_EOM)" timeout LIÊN TỤC, không bao giờ tiến
// được tới dữ liệu quá khứ dù chạy lại bao nhiêu lần, "tìm năm 2019 cũng
// chưa có"): hàm này TRƯỚC ĐÂY coi "lượt chạy ĐẦU TIÊN" là
// `lastSyncedAt === EPOCH` CHÍNH XÁC — nhưng watermark được LƯU TẠM SAU MỖI
// LÔ (bản 9.26, xem setLastSyncedAt() ở runTableJob()), nên NGAY KHI job
// "Lịch sử" xử lý xong DÙ CHỈ 1 LÔ ĐẦU TIÊN (rất dễ xảy ra — job tự chạy
// theo lịch cron `0 3 * * *` mỗi đêm, không cần ai bấm "Chạy thử"),
// `lastSyncedAt` KHÔNG còn = EPOCH nữa — MỌI lượt chạy SAU ĐÓ (dù job vẫn
// còn cách "bắt kịp hiện tại" NHIỀU NĂM dữ liệu) đều bị coi nhầm là "lượt
// incremental nhỏ hằng ngày" (xem requestTimeoutFor() ngay dưới) → dùng
// timeout NGẮN 90 giây thay vì 10 phút — trong khi VIEW Lịch sử (UNION ALL
// hàng chục bảng lưu trữ nhiều năm, KHÔNG index hỗ trợ ORDER BY/OFFSET) cần
// nhiều phút để trả về dù chỉ 1 lô 5000 dòng (xem chú thích EXTRACT_BATCH_SIZE
// phía dưới) — job timeout ngay từ lô kế tiếp, vĩnh viễn không tiến thêm
// được.
//
// SỬA: coi "vẫn cần timeout dài" là watermark CÒN CÁCH HIỆN TẠI QUÁ XA (>
// OLD_WATERMARK_THRESHOLD_DAYS), KHÔNG CHỈ đúng lượt chạy có watermark = EPOCH
// — job "Lịch sử" sẽ giữ được timeout dài xuyên suốt NHIỀU lượt chạy cho tới
// khi watermark thật sự tiến gần hiện tại (đã bắt kịp lịch sử), không chỉ 1
// lượt đầu tiên. Job "Live" vận hành bình thường watermark LUÔN trong vài
// ngày gần đây (không bao giờ chạm ngưỡng 1 năm này) — hành vi timeout NGẮN
// (bản 8.86, tránh VPN chập chờn chiếm connection lâu) giữ NGUYÊN không đổi.
const OLD_WATERMARK_THRESHOLD_MS = 365 * 24 * 60 * 60 * 1000; // 365 ngày
function needsLongRequestTimeout(lastSyncedAt) {
  return Date.now() - lastSyncedAt.getTime() > OLD_WATERMARK_THRESHOLD_MS;
}

// Bản 8.86 (theo yêu cầu người dùng, sau sự cố thật nhiều job "(TV)" báo lỗi
// "operation timed out for an unknown reason" dù trang "Trạng thái kết nối"
// báo CÁC NGUỒN ĐÓ vẫn kết nối được — hệ thống dùng VPN tới từng chi nhánh,
// thỉnh thoảng chập chờn VÀI GIÂY-VÀI PHÚT nhưng KHÔNG mất hẳn): trang
// "Trạng thái kết nối" (lib/connectionHealthChecker.js) chỉ mở+đóng ngay 1
// kết nối NGẮN để kiểm tra — thường vẫn qua được dù VPN đang chập chờn. Job
// đồng bộ THẬT thì giữ 1 kết nối gộp (pool) LÂU hơn nhiều để chạy cả câu
// truy vấn — trước bản này, MỌI job (kể cả job "(TV)" đọc vài dòng mới phát
// sinh mỗi vài phút) đều dùng CHUNG requestTimeout 10 PHÚT của job "Lịch sử"
// (hợp lý cho job đó, QUÁ DÀI cho job thường) — 1 lượt bị VPN làm treo giữa
// chừng phải chờ ĐỦ 10 phút mới báo lỗi, chiếm 1 connection trong pool suốt
// thời gian đó, và vì bản 8.59 CỐ Ý không thử lại lỗi xảy ra SAU KHI đã kết
// nối được (coi là lỗi dữ liệu/cấu hình, không phải lỗi mạng — đúng với lỗi
// thiếu cột/sai cú pháp, nhưng SAI với đúng kịch bản VPN chập chờn giữa
// chừng câu truy vấn), lượt đó coi như THẤT BẠI HẲN, phải chờ lượt cron kế
// tiếp (2-3 phút sau, xem CronExpression từng job) mới có cơ hội thử lại.
//
// Rút ngắn requestTimeout CHO JOB CHẠY ĐỊNH KỲ (không phải lần đầu) xuống
// mức đủ dùng cho 1 lô dữ liệu gia tăng nhỏ (EXTRACT_BATCH_SIZE dòng) — lượt
// bị treo thật sự giờ báo lỗi NHANH hơn nhiều (mặc định 90 giây thay vì 10
// phút), giải phóng connection sớm, và (xem extractBatch() ở runTableJob())
// được THỬ LẠI NGAY trong lúc job đang chạy thay vì phải chờ lượt cron kế
// tiếp — tổng thời gian tới khi có dữ liệu mới giảm đáng kể mà
// KHÔNG đổi gì cho job "Lịch sử" (vẫn đủ 10 phút cho tới khi bắt kịp hiện
// tại, qua needsLongRequestTimeout() ở trên).
const INCREMENTAL_REQUEST_TIMEOUT_MS = parseInt(process.env.DATASOURCE_INCREMENTAL_REQUEST_TIMEOUT_MS || '90000', 10);

// job (tuỳ chọn) — LỖI THẬT phát hiện bản 11.81 (xem etl-db/schema.sql,
// cột ForceLongTimeout): needsLongRequestTimeout() CHỈ xét watermark có
// "cũ" (> 365 ngày) hay không — SAI cho domain "snapshot" (DateColumn/
// UpdatedAtColumn = ngày HIỆN TẠI cho MỌI dòng, vd CAST(GETDATE() AS
// DATE)) — watermark của loại job này KHÔNG BAO GIỜ "cũ" (luôn = hôm
// nay) dù MỖI LƯỢT CHẠY vẫn phải quét lại TOÀN BỘ VIEW nguồn (không có
// watermark thật để lọc bớt) — 90 giây không đủ cho VIEW nặng, job dừng
// ngang giữa chừng mỗi lượt, không bao giờ tiến xa hơn vài lô đầu. Job
// nào BẬT `ForceLongTimeout` (etl.SyncJobs) LUÔN dùng timeout dài, bất kể
// watermark.
function requestTimeoutFor(lastSyncedAt, job) {
  if (job && job.ForceLongTimeout) return undefined; // undefined = dùng mặc định dài của adapter
  return needsLongRequestTimeout(lastSyncedAt) ? undefined : INCREMENTAL_REQUEST_TIMEOUT_MS;
}

// Nhận diện lỗi MẠNG TẠM THỜI (đáng thử lại) — KHÁC lỗi dữ liệu/cấu hình
// (thiếu cột, sai cú pháp SQL, tên bảng không tồn tại...), loại lỗi đó
// KHÔNG tự hết dù thử lại bao nhiêu lần, phải ném ngay như cũ (xem chú thích
// đầu CONNECT_RETRY_WINDOW_MS phía dưới — giữ nguyên nguyên tắc đã có từ bản
// 8.59, chỉ mở rộng DANH SÁCH NƠI ÁP DỤNG, không đổi nguyên tắc). Gồm:
// - Mã lỗi hệ điều hành/socket chuẩn (ETIMEOUT, ESOCKET, ECONNRESET,
//   ECONNREFUSED, EHOSTUNREACH, ENETUNREACH, EPIPE) — ném bởi tedious/net.
// - TimeoutError của `tarn` (pool kết nối dùng trong thư viện `mssql`) —
//   ném khi không xin được 1 connection rảnh trong pool kịp thời, thường vì
//   1 connection khác trong CÙNG pool đang "treo" do mạng chập chờn, không
//   phải vì nguồn đã từ chối kết nối rõ ràng (lỗi đó có message khác, cụ
//   thể, không rơi vào nhánh "unknown reason" này).
// - Vài chuỗi message quen thuộc khác không có err.code chuẩn (tedious đôi
//   khi chỉ có message, không có code) — xem describeSyncError() bên dưới
//   để hiểu vì sao .message có thể trống/không đủ, dùng describeSyncError()
//   khi cần GHI LOG đầy đủ, hàm NÀY chỉ cần đủ để PHÂN LOẠI, không cần đẹp.
const TRANSIENT_ERROR_CODES = new Set(['ETIMEOUT', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE']);
const TRANSIENT_MESSAGE_RE = /timed out|ECONNRESET|socket hang up|read ECONNRESET|connection is closed|no longer usable|EPIPE/i;

function isTransientNetworkError(err) {
  if (!err) return false;
  if (err.code && TRANSIENT_ERROR_CODES.has(err.code)) return true;
  if (err.name === 'TimeoutError') return true; // tarn (pool) — xem chú thích ở trên
  const texts = [err.message, ...(Array.isArray(err.errors) ? err.errors.map(e => e && e.message) : []), ...(Array.isArray(err.precedingErrors) ? err.precedingErrors.map(e => e && e.message) : [])].filter(Boolean);
  return texts.some(t => TRANSIENT_MESSAGE_RE.test(t));
}

// isMissingSyncStateColumnError — NHẬN DIỆN ĐÚNG lỗi "chưa chạy
// etl-db/schema.sql" (thiếu cột LastOffset/LastOffsetWindowStart, xem
// getResumeOffset()/saveSyncProgress()/clearResumeOffset() bên dưới) —
// SQL Server báo "Invalid column name 'X'" (mssql/tedious: err.number=207)
// — SỬA theo review phát hiện: bản trước bắt TOÀN BỘ lỗi (kể cả lỗi mạng/
// pool 'ADMIN' tạm thời) rồi ÂM THẦM coi như "chưa có offset", làm MẤT
// tiến độ offset ĐÃ LƯU hợp lệ chỉ vì 1 lỗi thoáng qua không liên quan —
// CHỈ đúng 2 hàm/thông điệp lỗi này mới được coi là "vô hại, bỏ qua được"
// — MỌI lỗi khác (mạng, pool quá tải...) PHẢI ném tiếp ra ngoài để rơi
// vào đúng cơ chế xử lý lỗi CHUNG đã có (recordFailure() ở
// runJobObjectLocked(), ghi FAILED + gửi cảnh báo + lượt cron SAU tự thử
// lại) — KHÔNG tự ý nuốt lỗi rồi coi là thành công một phần.
function isMissingSyncStateColumnError(err) {
  if (!err) return false;
  if (err.number === 207) return true;
  const texts = [err.message, ...(Array.isArray(err.errors) ? err.errors.map(e => e && e.message) : []), ...(Array.isArray(err.precedingErrors) ? err.precedingErrors.map(e => e && e.message) : [])].filter(Boolean);
  return texts.some(t => /invalid column name/i.test(t));
}

// Bản 8.59 (theo yêu cầu người dùng, sau sự cố thật mất kết nối vài chi
// nhánh — xem Log 04/10/2026): lỗi KẾT NỐI (không phải lỗi dữ liệu/cấu
// hình) tới nguồn — vd mạng chi nhánh chập chờn vài giây-vài phút — giờ
// được THỬ LẠI NGAY trong lúc job đang chạy, thay vì bỏ cuộc ngay rồi đợi
// NGUYÊN 1 chu kỳ cron (2-15 phút tuỳ job) mới thử lại. Thử lại CÀNG LÚC
// CÀNG THƯA (backoff 15s -> 30s -> 60s -> 120s, giữ 120s/lần sau đó) trong
// tối đa CONNECT_RETRY_WINDOW_MS (10 phút, người dùng xác nhận) — HẾT cửa
// sổ mà vẫn lỗi thì DỪNG HẲN, báo 1 lượt THẤT BẠI bình thường vào
// etl.SyncLog — lịch cron GỐC của job tự lo lượt kế tiếp (đúng yêu cầu
// "thời gian đã đặt áp dụng cho lần đồng bộ tiếp theo", không cần job này
// tự canh giờ tiếp theo). Trong lúc đang thử lại, job vẫn nằm trong
// `runningJobs` (jobs/scheduler.js) nên lượt cron kế tiếp của ĐÚNG job này
// tự động bị bỏ qua — không chồng lấn.
//
// QUAN TRỌNG — gọi TRƯỚC khi vào runWithCrossProcessLock(), KHÔNG phải bên
// trong: sp_getapplock giữ nguyên 1 transaction mở suốt thời gian chạy
// fn(), tức 1 kết nối từ pool 'ADMIN' (mặc định tối đa 5, xem db.js
// ADMIN_POOL_MAX) bị CHIẾM DỤNG suốt thời gian đó. Nếu retry nằm TRONG
// lúc giữ khoá, nhiều job cùng mất kết nối 1 lúc (đúng kịch bản thật đã
// xảy ra — nhiều chi nhánh cùng rớt mạng) sẽ giữ tới 10 PHÚT/job, dễ chiếm
// hết pool 'ADMIN' khiến các job/API khác (kể cả trang quản trị) không
// còn kết nối nào để dùng. Gọi TRƯỚC khi có khoá — mỗi lượt thử chỉ chiếm
// kết nối ĐÚNG lúc thử (thất bại ngay, không giữ), lúc "ngủ" chờ thử lại
// (15s/30s/60s/120s) KHÔNG giữ bất kỳ kết nối/khoá CSDL nào.
//
// CHỈ áp dụng cho bước LẤY KẾT NỐI (TCP/login tới nguồn) — đây là bước DUY
// NHẤT quan sát được lỗi mạng chi nhánh thật (log "Lỗi kết nối nguồn #N" ở
// lib/dataSourcePool.js). KHÔNG retry lỗi XẢY RA SAU KHI đã kết nối được
// (vd thiếu cột trong VIEW, lỗi cú pháp SQL) — loại lỗi này KHÔNG tự hết dù
// thử lại bao nhiêu lần, cần sửa tay ngay; thử lại chỉ phí thời gian và
// khiến admin tưởng nhầm "hệ thống đang tự xử lý" trong khi thực ra cần
// người can thiệp.
//
// KHÔNG tái dùng cho lib/connectionHealthChecker.js (bản 8.57, trang
// "Trạng thái kết nối") — trang đó CỐ Ý muốn biết NGAY nguồn nào mất kết
// nối tại đúng thời điểm kiểm tra, retry ở đó sẽ làm sai lệch kết quả hiện
// trên trang (che mất tình trạng mất kết nối thật trong vài phút đầu).
const CONNECT_RETRY_WINDOW_MS = 10 * 60 * 1000; // 10 phút
const CONNECT_RETRY_DELAYS_MS = [15000, 30000, 60000, 120000]; // 15s,30s,60s,120s (giữ 120s/lần nếu còn thời gian)

// allowRetry=false — dùng cho đường "Chạy thử" tương tác (routes/admin/syncJobs.js
// POST /:id/run-now, admin BẤM NÚT VÀ ĐANG CHỜ ngay trên trình duyệt) — giữ
// đúng hành vi CŨ (thử 1 lần, báo lỗi ngay) thay vì bắt admin chờ tới 10
// phút mới thấy kết quả. CHỈ job chạy NỀN theo lịch cron (không ai chờ
// trực tiếp) mới dùng retry đầy đủ — xem runJobObject().
async function getConnectionWithRetry(job, allowRetry = true, requestTimeout) {
  const deadline = Date.now() + CONNECT_RETRY_WINDOW_MS;
  let attempt = 0;
  for (;;) {
    try {
      return await openSource(job, requestTimeout); // cả kết nối chờ lâu của DSMART16_EOM cũng phải nằm trong phần thử lại này
    } catch (err) {
      attempt += 1;
      const remaining = allowRetry ? deadline - Date.now() : 0;
      if (remaining <= 0) {
        if (attempt === 1) throw err; // allowRetry=false (hoặc hết giờ ngay từ lần đầu, không thực tế) — ném NGUYÊN lỗi gốc, không bọc thêm chữ "đã thử lại"
        throw new Error(`Mất kết nối nguồn liên tục trong ${Math.round(CONNECT_RETRY_WINDOW_MS / 60000)} phút (đã thử lại ${attempt} lần) — ${err.message}`);
      }
      const delay = Math.min(CONNECT_RETRY_DELAYS_MS[Math.min(attempt - 1, CONNECT_RETRY_DELAYS_MS.length - 1)], remaining);
      logWarn(`⏳ [${job.Name}] Lỗi kết nối nguồn (lần ${attempt}): ${err.message} — thử lại sau ${Math.round(delay / 1000)}s...`);
      await sleep(delay);
    }
  }
}

// Số dòng đọc/biến đổi/ghi mỗi LÔ cho job Type='table' (xem runTableJob) —
// job "Lịch sử" chạy lần đầu đọc VIEW gộp UNION ALL ~93 bảng/bảng lưu trữ
// hàng chục triệu dòng không lọc ngày (đã gặp thật, xem chú thích
// DEFAULT_REQUEST_TIMEOUT_MS ở lib/dbAdapters/mssql.js) — trước đây
// extractTable() tải TOÀN BỘ kết quả vào 1 mảng JS, rồi .map() ra 1 mảng
// TOÀN BỘ thứ 2 trước khi ghi dòng đầu tiên — 2 bản sao đầy đủ trong bộ nhớ
// cùng lúc, rủi ro Node hết bộ nhớ (OOM) thật với quy mô này. Từ nay đọc-
// biến đổi-ghi TỪNG LÔ ngay khi có, không giữ quá 1 lô trong bộ nhớ.
const EXTRACT_BATCH_SIZE = 5000;

// "Watermark tie": lần chạy SAU lọc "WHERE UpdatedAt > watermark" — nếu 2
// dòng nguồn commit gần như đồng thời cùng 1 mốc UpdatedAt (độ phân giải
// thô, hoặc giao dịch B bắt đầu trước giao dịch A nhưng commit SAU khi câu
// SELECT của lượt chạy hiện tại đã đọc xong), dòng B có thể mang ĐÚNG mốc
// thời gian đã bị dùng làm watermark mới nhưng KHÔNG nằm trong lô đã lấy —
// lần chạy kế tiếp dùng "> watermark" sẽ bỏ lỡ VĨNH VIỄN dòng đó, không có
// overlap window nào bù trừ. Không đẩy watermark vượt quá "hiện tại trừ 1
// khoảng an toàn" — mọi giao dịch trong khoảng đó có đủ thời gian commit
// trước khi bị coi là "đã đồng bộ". Lần chạy sau tự quét lại đúng khoảng
// đệm đó — vô hại vì MERGE (lib/upsert.js) là upsert idempotent, chỉ tốn
// thêm chút thời gian truy vấn.
function applyWatermarkSafetyLag(rawMaxUpdatedAt) {
  const ceiling = new Date(Date.now() - WATERMARK_SAFETY_LAG_MS);
  return rawMaxUpdatedAt > ceiling ? ceiling : rawMaxUpdatedAt;
}

async function loadJob(jobId) {
  const pool = await getPool('ADMIN');
  const result = await pool.request().input('id', sql.Int, jobId).query('SELECT * FROM etl.SyncJobs WHERE Id = @id');
  return result.recordset[0] || null;
}

async function getLastSyncedAt(jobId) {
  const pool = await getPool('ADMIN');
  const result = await pool.request().input('id', sql.Int, jobId)
    .query('SELECT LastSyncedAt FROM etl.SyncState WHERE SyncJobId = @id');
  return result.recordset[0]?.LastSyncedAt || EPOCH;
}

async function setLastSyncedAt(jobId, timestamp) {
  const pool = await getPool('ADMIN');
  await pool.request()
    .input('id', sql.Int, jobId)
    .input('ts', sql.DateTime2, timestamp)
    .query(`
      MERGE etl.SyncState AS target
      USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
      WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts
      WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, @ts);
    `);
}

// Job Type='custom' (bản 16.1): chỉ ghi mốc mới khi mốc trong CSDL chưa bị lùi so với lúc bắt đầu lượt này. Trả về false nếu đã bị lùi (lib/syncStateReset.js:
// vừa thêm mã hàng mới): giữ mốc đã lùi để lượt kế tiếp đọc lại từ đầu.
// `readBackTo` (bản 16.5): connector đọc tháng gần nhất trước rồi lùi dần, đây là ngày đã lùi tới; null = đã đọc hết. Lưu ở cột LastOffsetWindowStart, job
// custom không dùng cột này cho việc khác.
async function advanceLastSyncedAt(jobId, from, timestamp, readBackTo) {
  const pool = await getPool('ADMIN');
  const result = await pool.request()
    .input('id', sql.Int, jobId)
    .input('from', sql.DateTime2, from)
    .input('ts', sql.DateTime2, timestamp)
    .input('back', sql.DateTime2, readBackTo)
    .query(`
      MERGE etl.SyncState WITH (HOLDLOCK) AS target
      USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
      WHEN MATCHED AND target.LastSyncedAt >= DATEADD(MILLISECOND, -10, @from) THEN UPDATE SET LastSyncedAt = @ts, LastOffsetWindowStart = @back
      WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt, LastOffsetWindowStart) VALUES (@id, @ts, @back);
    `);
  return result.rowsAffected[0] > 0;
}

// getResumeOffset/saveSyncProgress/clearResumeOffset (bản mới — SỬA LỖI
// THẬT, sự cố job "Doanh thu theo Mã hàng-Ngành hàng - Lịch sử
// (DSMART16_EOM)" kẹt ở watermark tháng 4/2020 nhiều ngày liền — xem chú
// thích đầy đủ ở etl-db/schema.sql cột etl.SyncState.LastOffset) — job
// "Lịch sử" đọc theo OFFSET/FETCH (xem EXTRACT_BATCH_SIZE dưới); TRƯỚC ĐÂY
// `offset` (biến cục bộ runTableJob()) KHÔNG lưu lại, nên 1 lượt chạy bị
// ngắt giữa chừng (vd lỗi mạng sau 3 lần thử, xem EXTRACT_RETRY_ATTEMPTS)
// buộc lượt SAU phải quét lại TỪ ĐẦU cùng 1 cửa sổ — rất tốn thời gian với
// VIEW không có index hỗ trợ ORDER BY/OFFSET, khiến job gần như KHÔNG BAO
// GIỜ tiến xa hơn nếu lỗi mạng lặp lại ở gần ĐÚNG vị trí cũ mỗi lượt.
// try/catch RIÊNG (SỬA theo review phát hiện) — PHÒNG đúng lớp sự cố
// "sai thứ tự deploy" đã từng gây lỗi thật (bản 12.25, xem CLAUDE.md) —
// nếu ai đó lỡ git pull/restart TRƯỚC khi chạy etl-db/schema.sql (thiếu 2
// cột LastOffset/LastOffsetWindowStart), hàm này KHÔNG được làm sập MỌI
// job Type='table' đang chạy hằng ngày (chỉ job "Lịch sử" này mới cần tới
// tính năng tiếp tục offset) — lỗi "Invalid column name" ở đây chỉ làm
// MẤT tính năng tiếp tục offset (coi như chưa có gì để tiếp tục, giống hệt
// hành vi TRƯỚC KHI có bản này), KHÔNG ném ra ngoài làm FAILED oan cả lượt
// đồng bộ.
async function getResumeOffset(jobId) {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, jobId)
      .query('SELECT LastOffset, LastOffsetWindowStart FROM etl.SyncState WHERE SyncJobId = @id');
    const row = result.recordset[0];
    return { lastOffset: row ? row.LastOffset : null, lastOffsetWindowStart: row ? row.LastOffsetWindowStart : null };
  } catch (err) {
    if (!isMissingSyncStateColumnError(err)) throw err;
    logWarn(`⚠️  Không đọc được vị trí offset đã lưu (chưa chạy etl-db/schema.sql) — coi như chưa có gì để tiếp tục: ${err.message}`);
    return { lastOffset: null, lastOffsetWindowStart: null };
  }
}

// Lưu CÙNG LÚC watermark + vị trí offset + cửa sổ (scanFrom) đang áp dụng
// — 1 lượt ghi etl.SyncState duy nhất mỗi lô, ĐÚNG tần suất setLastSyncedAt()
// cũ (không thêm round-trip CSDL nào so với trước).
// Lỗi "Invalid column name" (thiếu etl-db/schema.sql, giống chú thích ở
// getResumeOffset()) RƠI VỀ LƯU watermark THÔI qua setLastSyncedAt() —
// KHÔNG để mất luôn tiến độ watermark của CẢ lô dữ liệu vừa ghi thành công
// chỉ vì 2 cột offset chưa tồn tại.
async function saveSyncProgress(jobId, { lastSyncedAt, offset, windowStart }) {
  try {
    const pool = await getPool('ADMIN');
    await pool.request()
      .input('id', sql.Int, jobId)
      .input('ts', sql.DateTime2, lastSyncedAt)
      .input('offset', sql.Int, offset)
      .input('windowStart', sql.DateTime2, windowStart)
      .query(`
        MERGE etl.SyncState AS target
        USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
        WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts, LastOffset = @offset, LastOffsetWindowStart = @windowStart
        WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt, LastOffset, LastOffsetWindowStart) VALUES (@id, @ts, @offset, @windowStart);
      `);
  } catch (err) {
    if (!isMissingSyncStateColumnError(err)) throw err;
    logWarn(`⚠️  Không lưu được vị trí offset (chưa chạy etl-db/schema.sql) — chỉ lưu watermark: ${err.message}`);
    await setLastSyncedAt(jobId, lastSyncedAt);
  }
}

// Gọi khi 1 cửa sổ đã quét XONG HẲN (không phải bị lỗi giữa chừng) — lượt
// chạy SAU (nếu còn việc, watermark đã tiến sang cửa sổ MỚI) bắt đầu lại
// offset=0 bình thường, không dùng nhầm vị trí của cửa sổ CŨ đã xong.
//
// LUÔN best-effort (SỬA theo review phát hiện — KHÁC 2 hàm trên, vốn chỉ
// nuốt ĐÚNG lỗi thiếu cột rồi ném tiếp lỗi khác): hàm này CHỈ gọi SAU KHI
// dữ liệu + watermark của CẢ lượt chạy đã lưu THÀNH CÔNG (loop thoát bình
// thường, KHÔNG phải do throw — xem các điểm gọi) — lỗi ở ĐÂY (thiếu cột,
// HOẶC bất kỳ lỗi tạm thời nào khác của pool 'ADMIN') tuyệt đối KHÔNG
// được làm cả lượt chạy ĐÃ THÀNH CÔNG biến thành FAILED oan (gửi cảnh báo
// sai, trong khi dữ liệu đã đúng) — ĐÚNG tinh thần "giải phóng khoá là
// best-effort" đã áp dụng cho sp_getapplock ở runWithCrossProcessLock().
// Hậu quả xấu nhất nếu không xoá được: lượt chạy SAU tái sử dụng offset
// CŨ (đã lùi 1 lô, xem logic resume) — quét lại TỐI ĐA 1 lô dữ liệu đã
// xong, vô hại (MERGE idempotent) — rồi TỰ HẾT ngay khi lượt gọi
// clearResumeOffset() kế tiếp thành công, KHÔNG "kẹt vĩnh viễn".
async function clearResumeOffset(jobId) {
  try {
    const pool = await getPool('ADMIN');
    await pool.request().input('id', sql.Int, jobId)
      .query('UPDATE etl.SyncState SET LastOffset = NULL, LastOffsetWindowStart = NULL WHERE SyncJobId = @id');
  } catch (err) {
    logWarn(`⚠️  Không xoá được vị trí offset cũ sau khi đồng bộ THÀNH CÔNG (bỏ qua, không ảnh hưởng kết quả — lượt chạy sau tự khắc phục) — chi tiết: ${err.message}`);
  }
}

async function logRun({ jobId, status, rowCount = 0, errorMessage = null, startedAt, finishedAt }) {
  const pool = await getPool('ADMIN');
  await pool.request()
    .input('jobId', sql.Int, jobId)
    .input('status', sql.VarChar(20), status)
    .input('rowCount', sql.Int, rowCount)
    .input('errorMessage', sql.NVarChar(sql.MAX), errorMessage)
    .input('startedAt', sql.DateTime2, startedAt)
    .input('finishedAt', sql.DateTime2, finishedAt)
    .query(`
      INSERT INTO etl.SyncLog (SyncJobId, Status, RowsProcessed, ErrorMessage, StartedAt, FinishedAt)
      VALUES (@jobId, @status, @rowCount, @errorMessage, @startedAt, @finishedAt)
    `);
}

// Đọc-biến đổi-ghi theo LÔ (xem EXTRACT_BATCH_SIZE) — TỰ ghi luôn vào
// dwh.ReportFacts qua upsertReportFacts() cho từng lô (khác runCustomJob:
// connector tuỳ biến ở etl/sources/ thường trả về lượng dòng vừa phải, chưa
// thấy rủi ro OOM tương tự nên giữ nguyên "gom hết rồi ghi 1 lần").
//
// Watermark (LastSyncedAt) GIỜ ĐƯỢC LƯU TẠM SAU MỖI LÔ (bản 9.26, SỬA LỖI —
// theo báo cáo người dùng: job "Lịch sử" (DSMART16_EOM) quét hàng chục
// triệu dòng mất NHIỀU GIỜ, nếu tiến trình `etl` bị khởi động lại giữa
// chừng (deploy bản mới, restart thủ công...) TRƯỚC ĐÂY watermark KHÔNG hề
// được lưu cho tới khi XONG HẲN — lượt chạy sau phải quét lại TỪ ĐẦU, và
// nếu lại bị ngắt lần nữa thì KHÔNG BAO GIỜ chạy xong, admin cứ "Chạy thử"
// lại mãi mà dữ liệu xa (vd các tháng đầu) không bao giờ tới lượt). Lưu tạm
// sau mỗi lô AN TOÀN như lần ghi cuối (MERGE idempotent ở setLastSyncedAt(),
// cùng applyWatermarkSafetyLag()) — WHERE updatedCol >= watermark ở
// extractTable() tự loại các lô ĐÃ GHI RỒI trong lượt chạy KẾ TIẾP (dù job
// tự retry hay chờ cron), KHÔNG cần nhớ `offset` giữa 2 lượt chạy khác
// nhau — chỉ tốn thêm 1 lượt ghi etl.SyncState nhỏ mỗi lô, không đáng kể so
// với chi phí quét+ghi 5000 dòng của chính lô đó.
// Bản 8.86 — lỗi mạng tạm thời XẢY RA TRONG LÚC TRÍCH XUẤT (connection đã
// mở thành công nhưng VPN chập chờn GIỮA CHỪNG câu truy vấn, xem chú thích
// isTransientNetworkError() ở trên) giờ được thử lại NGAY, KHÔNG ném lỗi
// luôn như trước bản này. CHỈ 3 lần thử/5 giây — KHÔNG dùng cửa sổ 10 phút
// như getConnectionWithRetry(): hàm này chạy BÊN TRONG khoá sp_getapplock
// (runWithCrossProcessLock), giữ khoá lâu chiếm 1 connection pool 'ADMIN'
// suốt thời gian đó (đúng vấn đề bản 8.59 đã tránh — xem chú thích đầu
// CONNECT_RETRY_WINDOW_MS). Hết 3 lần thử nhanh mà vẫn lỗi mạng → ném ra
// NGOÀI khoá như bình thường (runJobObjectLocked ghi FAILED, gửi cảnh báo)
// — lượt cron KẾ TIẾP của chính job này (2-3 phút sau với job "(TV)") tự
// thử lại từ đầu qua getConnectionWithRetry() (đủ 10 phút, ngoài khoá) —
// vẫn đảm bảo "thử liên tục tới khi thành công" ở tầm job, chỉ không giữ
// khoá CSDL trong lúc chờ.
//
// renewConnection() (bản 16.5) — tránh lấy lại ĐÚNG
// connection/pool đang "kẹt" (lỗi mạng giữa chừng 1 request không có nghĩa
// các request SAU trên CÙNG socket sẽ ổn trở lại ngay).
const EXTRACT_RETRY_ATTEMPTS = 3;
const EXTRACT_RETRY_DELAY_MS = 5000;

// Nguồn KHÁC (job Live) của cùng domain đã có số của mọi ngày trong [from, to) chưa.
async function otherSourceHasEveryDay(dwhPool, job, from, to) {
  const days = Math.round((to - from) / 86400000);
  const result = await dwhPool.request()
    .input('domain', sql.VarChar(50), job.TargetDomain).input('self', sql.VarChar(50), effectiveSourceSystem(job)).input('from', sql.Date, from)
    .query(`
      SELECT COUNT(*) AS SoNgay FROM (VALUES ${Array.from({ length: days }, (_, i) => `(${i})`).join(',')}) v(n)
      WHERE EXISTS (SELECT 1 FROM dwh.ReportFacts WHERE Domain = @domain AND EventDate = DATEADD(DAY, v.n, @from) AND SourceSystem <> @self)
    `);
  const found = result.recordset[0].SoNgay;
  logInfo(`  [${job.Name}] DSMART chưa chốt sổ tháng ${from.toISOString().slice(0, 7)}: ${found === days
    ? 'đã có đủ số Live nên chờ qua mùng 10 mới đọc bản lịch sử.' : `số Live mới có ${found}/${days} ngày nên đọc luôn bản lịch sử.`}`);
  return found === days;
}

// connection — ĐÃ lấy sẵn TRƯỚC khi gọi hàm này (xem runJobObject(), lý do
// đầy đủ ở chú thích getConnectionWithRetry() phía trên: retry BƯỚC KẾT NỐI
// BAN ĐẦU phải xảy ra TRƯỚC khi giữ khoá sp_getapplock, không phải bên
// trong) — CÓ THỂ bị thay thế bằng connection MỚI giữa chừng nếu gặp lỗi
// mạng tạm thời lúc trích xuất (xem EXTRACT_RETRY_ATTEMPTS ở trên).
async function runTableJob(job, lastSyncedAt, dwhPool, connection, resumeOffset) {
  let conn = connection;
  let offset = 0;
  let rawCount = 0;
  let rawMaxUpdatedAt = lastSyncedAt;
  let inserted = 0;
  let updated = 0;

  // hardCap (bản mới — ExcludeCurrentMonth, xem chú thích đầy đủ ở
  // etl-db/schema.sql cột này) — job "Lịch sử" bật cờ này KHÔNG BAO GIỜ
  // được quét/ghi dữ liệu có WORK_DATE >= đầu THÁNG HIỆN TẠI (tháng đang
  // mở, job Live mới là nguồn đáng tin). `null` = không giới hạn gì thêm
  // (hành vi CŨ, mọi job khác không bật cờ này). Truyền `job.StrictClosingLag`
  // (bản 12.44) — CHỈ 4 domain "Doanh thu cuối ngày" giữ độ trễ an toàn
  // mùng 6-10, MỌI domain khác (so M-1/tuần trước-tuần sau) được đọc lại
  // tháng/tuần vừa đóng NGAY mùng 1 — xem chú thích đầy đủ ở
  // lib/tableSyncEngine.js:startOfCurrentMonthUTC().
  // Mùng 1 đến mùng 10, nguồn đã có đủ số Live của tháng trước thì lùi thêm 1 tháng, chờ DSMART chốt sổ (bản 14.97, xem historyCap()).
  const hardCap = job.ExcludeCurrentMonth ? await historyCap(job, (from, to) => otherSourceHasEveryDay(dwhPool, job, from, to)) : null;

  // scanFrom — truyền TRỰC TIẾP cho extractTable() (SỬA theo review phát
  // hiện: KHÔNG để extractTable tự tính lại từ `lastSyncedAt` — xem chú
  // thích đầy đủ ở quyết định resume bên dưới và ở tableSyncEngine.js).
  async function extractBatch(scanFrom, pagination, scanUntil, sourceJob = job) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await extractTable(conn, sourceJob, scanFrom, pagination, scanUntil);
      } catch (err) {
        if (!isTransientNetworkError(err) || attempt >= EXTRACT_RETRY_ATTEMPTS) throw err;
        logWarn(`⏳ [${job.Name}] Lỗi mạng khi trích xuất lô dữ liệu (lần ${attempt}/${EXTRACT_RETRY_ATTEMPTS - 1}): ${describeSyncError(err)} — làm mới kết nối, thử lại sau ${Math.round(EXTRACT_RETRY_DELAY_MS / 1000)}s...`);
        await sleep(EXTRACT_RETRY_DELAY_MS);
        conn = await renewConnection(job.DataSourceId, { requestTimeout: sourceTimeoutFor(conn, lastSyncedAt, job) }, conn);
      }
    }
  }

  // Số bán theo mã hàng (bản 14.90), bán buôn (14.91) và mọi nguồn theo phiếu, theo mã hàng (14.93): đối soát từng ngày, hôm nay trước, để đơn đã
  // huỷ không còn sót. Danh sách nguồn ở lib/salesDayReconcile.js.
  if (usesSalesDayReconcile(job) && !needsBackfill(job, lastSyncedAt) && !readsMonthEndDb(conn)) {
    const readStartedAt = new Date();
    await clearResumeOffset(job.Id);
    const r = await reconcileSalesDays({
      job, dwhPool, lastSyncedAt,
      readSource: (from, to) => extractBatch(from, null, to, dayJob(job)),
      onWarn: (message) => logWarn(`⚠️  [${job.Name}] ${message}`)
    });
    logInfo(`  [${job.Name}] Đối soát ${r.days} ngày: đọc ${r.rawCount} dòng, thêm ${r.inserted}, sửa ${r.updated} (trong đó ${r.cleared} dòng không còn trên DSMART).`);
    return { maxUpdatedAt: readStartedAt, rawCount: r.rawCount, inserted: r.inserted, updated: r.updated, hasMore: false };
  }

  // Ghi 1 lô (tối đa EXTRACT_BATCH_SIZE dòng) vào dwh.ReportFacts + lưu tạm
  // watermark — TÁCH RIÊNG khỏi việc đọc (extractBatch) để dùng chung được
  // cho cả 2 chiến lược đọc bên dưới (đọc nhiều lô qua OFFSET, hoặc đọc 1
  // lần rồi chia lô ở Node — xem ForceSinglePassExtract).
  //
  // resumeInfo (tuỳ chọn, bản mới — xem chú thích đầy đủ ở
  // etl-db/schema.sql cột etl.SyncState.LastOffset) = { offset, windowStart }
  // — CHỈ đường OFFSET/FETCH (không phải ForceSinglePassExtract) truyền vào,
  // lưu CÙNG LÚC watermark + vị trí offset để lượt chạy SAU (nếu lượt này
  // bị ngắt giữa chừng) tiếp tục ĐÚNG chỗ thay vì quét lại từ đầu.
  let closedMonth = null; // dòng của tháng đã chốt sổ gần nhất đọc được trong lượt này, để soát phiếu huỷ (bản 16.8)
  async function writeBatch(rows, meta, resumeInfo) {
    rawCount += rows.length;
    for (const r of rows) {
      const v = r[`m_${meta.updatedCol}`];
      if (v > rawMaxUpdatedAt) rawMaxUpdatedAt = v;
    }

    const transformedBatch = rows.map(r => transformRow(job, meta, r));
    if (closedMonth) collect(closedMonth, transformedBatch);
    const batchResult = await upsertReportFacts(dwhPool, transformedBatch, { keepHistory: !!job.KeepHistory });
    inserted += batchResult.inserted;
    updated += batchResult.updated;

    // Lưu TẠM watermark (+ offset nếu có) ngay sau lô này — xem chú thích
    // đầu hàm.
    const safeWatermark = applyWatermarkSafetyLag(rawMaxUpdatedAt);
    if (resumeInfo) {
      await saveSyncProgress(job.Id, { lastSyncedAt: safeWatermark, offset: resumeInfo.offset, windowStart: resumeInfo.windowStart });
    } else {
      await setLastSyncedAt(job.Id, safeWatermark);
    }
  }

  // ForceSinglePassExtract (bản 11.95, LỖI THẬT production — xem chú thích
  // đầy đủ ở etl-db/schema.sql cột này): job BẬT cờ này đọc nguồn 1 LẦN DUY
  // NHẤT, KHÔNG OFFSET/FETCH (gọi extractTable() với pagination=null —
  // tableSyncEngine.js tự bỏ hẳn mệnh đề OFFSET/FETCH khi pagination rỗng)
  // — SQL Server chỉ phải sắp xếp 1 lần cho TOÀN BỘ kết quả, giống 1 câu
  // SELECT thường, KHÔNG phải sắp lại từ đầu cho MỖI lô như đường OFFSET
  // bên dưới. Rồi mới chia nhỏ TRONG BỘ NHỚ NODE theo đúng EXTRACT_BATCH_SIZE
  // để ghi vào dwh.ReportFacts — cách ghi/lưu watermark mỗi lô GIỮ NGUYÊN
  // không đổi (writeBatch() dùng chung). CHỈ bật cho job đã biết trước tổng
  // số dòng ở mức vừa phải (hàng trăm nghìn) — toàn bộ kết quả đọc nằm tạm
  // trong bộ nhớ Node 1 lúc trước khi ghi lô đầu tiên.
  if (job.ForceSinglePassExtract) {
    // Xoá vị trí offset CŨ NGAY TỪ ĐẦU (nếu có, từ lúc job này còn ở chế độ
    // OFFSET/FETCH trước khi admin bật cờ này) — tránh để lại LastOffset
    // "mồ côi" có thể bị DÙNG NHẦM nếu sau này admin tắt cờ lại trong khi
    // watermark vẫn đang ở CÙNG cửa sổ (SỬA LỖI do review phát hiện — xoá
    // ở ĐẦU thay vì CUỐI branch để KHÔNG bỏ sót dù chính lượt chạy single-
    // pass này thất bại giữa chừng, trước khi tới được dòng xoá ở cuối).
    await clearResumeOffset(job.Id);
    // hardCap (ExcludeCurrentMonth) truyền vào ĐÂY cho ĐỦ (dù job "Lịch sử"
    // hiện KHÔNG dùng ForceSinglePassExtract — xem chú thích cột này ở
    // etl-db/schema.sql — chỉ để nhánh này LUÔN tôn trọng cờ đúng như 2
    // nhánh kia, phòng khi sau này có job cấu hình cả 2 cờ cùng lúc).
    const singlePassScanFrom = computeScanFrom(job, lastSyncedAt);
    const { rows, ...meta } = await extractBatch(singlePassScanFrom, null, hardCap || undefined);
    const snapshotStartedAt = SNAPSHOT_DOMAINS.has(job.TargetDomain) ? await getDwhNow(dwhPool) : null;
    for (let i = 0; i < rows.length; i += EXTRACT_BATCH_SIZE) {
      await writeBatch(rows.slice(i, i + EXTRACT_BATCH_SIZE), meta, null);
    }
    // Đã ghi đủ cả lượt: từ giờ nơi đọc được bỏ ngày cũ (bản 14.85). Lượt lỗi giữa chừng thì không tới đây, mốc giữ nguyên ngày cũ.
    if (SNAPSHOT_DOMAINS.has(job.TargetDomain) && rows.length) {
      await markSnapshotComplete(dwhPool, job.TargetDomain, transformRow(job, meta, rows[0]).eventDate, snapshotStartedAt);
    }
    // SỬA theo review độc lập phát hiện — mirror ĐÚNG logic "tiến watermark
    // tới hardCap dù không có dòng nào" ở đường OFFSET/chunking bên dưới
    // (xem chú thích ở đó) — thiếu nhánh này, nếu sau này có job cấu hình
    // CẢ ForceSinglePassExtract LẪN ExcludeCurrentMonth, 1 lượt chạy không
    // có dòng mới nào sẽ KHÔNG tiến watermark, khiến lượt chạy SAU quét lại
    // y hệt phạm vi ĐÃ XONG, trống rỗng này mãi mãi (không có job nào dùng
    // cả 2 cờ hiện tại — vô hại NGAY LÚC NÀY, chỉ để tránh lỗ hổng tiềm ẩn).
    if (hardCap && singlePassScanFrom.getTime() <= hardCap.getTime() && hardCap.getTime() > rawMaxUpdatedAt.getTime()) {
      rawMaxUpdatedAt = hardCap;
    }
    return { maxUpdatedAt: applyWatermarkSafetyLag(rawMaxUpdatedAt), rawCount, inserted, updated, hasMore: false };
  }

  // resumeOffset (bản mới) — CHỈ dùng lại nếu đã có offset lưu VÀ cửa sổ
  // (scanFrom) lúc offset đó được lưu KHÔNG SAU watermark hiện tại — SỬA
  // theo review phát hiện (vòng trước so scanFrom CŨ === scanFrom tính
  // LẠI từ watermark hiện tại — SAI, vì watermark TỰ TIẾN NGAY TRONG
  // CHÍNH lượt chạy đã lưu offset đó qua writeBatch()/saveSyncProgress()
  // mỗi lô — 1 lượt chạy dài [đã xác nhận thật, log cho thấy giữ khoá 6+
  // tiếng] gần như LUÔN đẩy watermark tiến thêm vài ngày trước khi thất
  // bại, khiến scanFrom tính lại ở lượt chạy SAU hầu như KHÔNG BAO GIỜ
  // khớp CHÍNH XÁC scanFrom gốc — offset bị bỏ, tái diễn ĐÚNG lỗi "kẹt
  // nhiều ngày" bản vá này định sửa).
  //
  // SỬA: DÙNG LẠI chính scanFrom ĐÃ LƯU (KHÔNG tính lại) khi tiếp tục —
  // scanFrom gốc của 1 lượt chạy KHÔNG BAO GIỜ đổi trong suốt lượt chạy đó
  // (tham số lastSyncedAt được chốt NGAY LÚC BẮT ĐẦU, xem runJobObjectLocked()),
  // nên nó vẫn ĐÚNG để tiếp tục offset bất kể watermark đã tiến bao xa.
  // Điều kiện windowStart <= watermark HIỆN TẠI (thay vì ===) xác nhận
  // offset này ĐẾN TỪ 1 lượt chạy TRƯỚC còn hợp lệ (watermark chỉ TĂNG
  // trong vận hành bình thường nên LUÔN đúng với offset "mồ côi" do lỗi
  // mạng) — CHỈ sai (và đúng ý muốn loại bỏ offset cũ) khi 1 script resync
  // đặt watermark LÙI VỀ TRƯỚC windowStart đã lưu (xem etl-db/schema.sql),
  // lúc đó offset cũ hiển nhiên không còn ý nghĩa gì với dữ liệu vừa reset.
  // ChunkWindowDays kết hợp RescanLookbackDays (SỬA LỖI do review phát
  // hiện LẦN 2 — bản đầu tính `stillDeepInHistory` rồi vẫn LUÔN áp dụng
  // `chunkDays` lên SCANFROM CUỐI CÙNG (dù là bản lookback-shifted), nên
  // khi đã gần bắt kịp hiện tại — scanFrom (CÓ lookback) + chunkDays vẫn
  // có thể cho ra chunkEnd SỚM HƠN watermark hiện tại (xảy ra CHẮC CHẮN
  // với job này: RescanLookbackDays=40 > ChunkWindowDays=30, xem
  // seedDoanhThuSkuNganhHangSync.js) — `isBoundedChunk` mãi mãi là true,
  // watermark không bao giờ tiến thêm, `hasMore` mãi mãi true -> vòng lặp
  // `for(;;)` ở runJobObject() KHÔNG BAO GIỜ DỪNG (lặp lại vô hạn đúng 1
  // chunk y hệt, giữ/nhả khoá liên tục) — TÁI DIỄN đúng lớp lỗi "job
  // không bao giờ tiến" mà bản vá này định sửa, chỉ đổi hình thức.
  //
  // SỬA: tính `stillDeepInHistory` 1 LẦN DUY NHẤT từ watermark HIỆN TẠI
  // (lastSyncedAt, KHÔNG phụ thuộc đang resume hay tính mới — đảm bảo
  // NHẤT QUÁN giữa 2 nhánh), rồi dùng ĐÚNG 1 giá trị này để quyết định CẢ
  // scanFrom (có áp dụng lookback hay không) VÀ có giới hạn trên
  // (chunkEnd) hay không — "còn sâu trong lịch sử" (stillDeepInHistory)
  // = KHÔNG áp dụng lookback + CÓ giới hạn trên (chunk tiến đều về phía
  // trước); "đã gần bắt kịp hiện tại" = áp dụng lookback NHƯ CŨ + KHÔNG
  // giới hạn trên (coi là cửa sổ CUỐI, y hệt hành vi gốc trước khi có
  // ChunkWindowDays — vòng lặp DỪNG ở đây, lượt gọi SAU mới lặp lại từ
  // đầu, đúng ý nghĩa "quét lại N ngày gần nhất MỖI LƯỢT CHẠY").
  // GIỚI HẠN CÒN LẠI đã biết (review phát hiện, CHẤP NHẬN ĐƯỢC — giống
  // tinh thần RESUME_OVERLAP ở trên, KHÔNG triệt tiêu hoàn toàn 1 rủi ro
  // hiếm/nhẹ để tránh thêm 1 cột lưu trạng thái mới): khi ĐANG resume 1
  // offset đã lưu (nhánh `if (resumeOffset...)` ngay dưới), `stillDeepInHistory`
  // vẫn tính từ watermark HIỆN TẠI (có thể đã TIẾN một chút trong CHÍNH
  // chunk đang resume, qua writeBatch()/saveSyncProgress() mỗi lô) — nếu
  // watermark đó đã tiến tới SÁT ranh giới "gần bắt kịp hiện tại", lượt
  // resume có thể bị tính NHẦM là `!stillDeepInHistory` dù chunk GỐC lúc
  // bắt đầu rõ ràng còn sâu trong lịch sử — hệ quả: lượt resume đó chạy
  // KHÔNG giới hạn trên (quét luôn tới "bây giờ") thay vì giữ đúng giới
  // hạn `chunkEnd` ban đầu. CHỈ xảy ra ở ĐÚNG 1 chunk chuyển tiếp (ranh
  // giới sâu lịch sử/gần hiện tại) VÀ CHỈ khi chunk đó thất bại giữa
  // chừng rồi được resume — vô hại (MERGE idempotent, phạm vi "không giới
  // hạn trên" lúc này đã RẤT hẹp, không còn là quét lại TOÀN BỘ lịch sử
  // như sự cố gốc) và TỰ SỬA ở lượt kế tiếp.
  const chunkDays = Number(job.ChunkWindowDays) || 0;
  const noLookbackFloor = chunkDays > 0 ? computeScanFrom({ ...job, RescanLookbackDays: 0 }, lastSyncedAt) : null;
  // effectiveNow (bản mới — ExcludeCurrentMonth, xem hardCap ở đầu hàm) —
  // hardCap (nếu có) đứng vai trò "bây giờ" cho MỌI so sánh dưới đây, để
  // job "Lịch sử" bật cờ này KHÔNG BAO GIỜ coi dữ liệu >= đầu tháng hiện
  // tại là "còn phải quét" — tự nhiên dừng đúng ở ranh giới đó (giống hệt
  // cách ChunkWindowDays đã tự dừng ở "bây giờ" thật, chỉ đổi mốc "bây
  // giờ" hẹp hơn). Job KHÔNG bật ExcludeCurrentMonth (hardCap=null) giữ
  // NGUYÊN `Date.now()` — KHÔNG đổi hành vi nào đã có.
  // hardCap (startOfCurrentMonthUTC()) LUÔN <= Date.now() (là đầu THÁNG
  // CHỨA "bây giờ"), nên không cần Math.min — ĐƠN GIẢN HOÁ theo review
  // độc lập phát hiện (bản Math.min trước đó không sai, chỉ thừa).
  const effectiveNow = hardCap ? hardCap.getTime() : Date.now();
  const stillDeepInHistory = chunkDays > 0 && addDays(noLookbackFloor, chunkDays).getTime() < effectiveNow;

  let scanFrom;
  if (resumeOffset && resumeOffset.lastOffset != null && resumeOffset.lastOffsetWindowStart
    && resumeOffset.lastOffsetWindowStart.getTime() <= lastSyncedAt.getTime()) {
    scanFrom = resumeOffset.lastOffsetWindowStart;
    // RESUME_OVERLAP (SỬA theo review phát hiện) — lùi lại 1 LÔ so với
    // offset đã lưu thay vì dùng ĐÚNG offset đó: do mỗi lô là 1 câu SELECT
    // RIÊNG (không phải 1 cursor giữ nguyên xuyên suốt, xem chú thích
    // ORDER BY ở tableSyncEngine.js), nếu nguồn ĐIỀU CHỈNH updatedCol của
    // 1 dòng đã xử lý (hiếm nhưng ĐÃ XÁC NHẬN xảy ra thật ở domain khác —
    // xem chú thích RescanLookbackDays) khiến dòng đó "nhảy" ra sau vị trí
    // đã lưu, dòng kế tiếp cũng dịch chuyển theo — dùng offset đã lưu
    // CHÍNH XÁC có rủi ro BỎ SÓT đúng 1 dòng bị dịch chuyển đó. Lùi lại 1
    // lô (quét lại tối đa EXTRACT_BATCH_SIZE dòng ĐÃ XỬ LÝ, vô hại vì
    // MERGE idempotent) giảm đáng kể rủi ro này mà không cần đổi hẳn sang
    // cơ chế cursor (đánh đổi RỦI RO BỎ SÓT KHÁC đã được cân nhắc và từ
    // chối từ đầu) — KHÔNG loại bỏ hoàn toàn rủi ro, chấp nhận được vì đây
    // vốn là hạn chế ĐÃ CÓ SẴN của thiết kế OFFSET (tồn tại y hệt GIỮA 2
    // lô bất kỳ trong CÙNG 1 lượt chạy, không phải rủi ro MỚI riêng cho
    // việc tiếp tục giữa 2 lượt chạy khác nhau).
    offset = Math.max(0, resumeOffset.lastOffset - EXTRACT_BATCH_SIZE);
    logInfo(`  [${job.Name}] Tiếp tục đọc từ vị trí đã lưu (offset=${offset}, lùi lại 1 lô so với ${resumeOffset.lastOffset} để an toàn) — KHÔNG quét lại từ đầu cửa sổ này.`);
  } else if (stillDeepInHistory) {
    scanFrom = noLookbackFloor;
  } else {
    scanFrom = computeScanFrom(job, lastSyncedAt);
  }

  // ChunkWindowDays (bản mới — xem chú thích đầy đủ ở etl-db/schema.sql) —
  // 0 (mặc định, hoặc đã gần bắt kịp hiện tại — !stillDeepInHistory) giữ
  // NGUYÊN hành vi cũ: đúng 1 "cửa sổ" không giới hạn trên. CÒN sâu trong
  // lịch sử (stillDeepInHistory): cửa sổ NÀY CÓ giới hạn trên (scanFrom +
  // chunkDays ngày).
  //
  // CHỈ xử lý ĐÚNG 1 cửa sổ/chunk MỖI LẦN GỌI runTableJob() — SỬA theo
  // review phát hiện (bản trước lặp qua TẤT CẢ chunk còn thiếu TRONG CÙNG
  // 1 lượt giữ khoá sp_getapplock/kết nối pool 'ADMIN' — với ~93 tháng
  // lịch sử, có thể giữ khoá LIÊN TỤC NHIỀU GIỜ, đúng vấn đề mà
  // CONNECT_RETRY_WINDOW_MS ở trên đã cố tránh ở quy mô nhỏ hơn, "nhiều
  // job cùng mất kết nối 1 lúc dễ chiếm hết pool 'ADMIN'"). Trả về
  // `hasMore` để runJobObject() (bên NGOÀI khoá) tự lặp gọi lại — MỖI
  // chunk xin khoá/kết nối pool 'ADMIN' RIÊNG, khoá được NHẢ RA hoàn toàn
  // giữa các chunk — vẫn giữ được trải nghiệm "1 lượt chạy/1 lần bấm Chạy
  // thử tự bắt kịp hết" như thiết kế ban đầu.
  const chunkEnd = stillDeepInHistory ? addDays(scanFrom, chunkDays) : null;
  const isBoundedChunk = chunkEnd !== null && chunkEnd.getTime() < effectiveNow;
  // scanUntil — ưu tiên chunkEnd (ChunkWindowDays, nếu CÒN giới hạn) —
  // KHÔNG thì dùng THẲNG hardCap làm giới hạn trên (bản mới —
  // ExcludeCurrentMonth — job KHÔNG dùng ChunkWindowDays, hoặc đã bắt kịp
  // hết lịch sử/!stillDeepInHistory, nhưng VẪN phải chặn không cho vượt
  // qua đầu tháng hiện tại). `undefined` (không giới hạn gì, hành vi CŨ)
  // chỉ khi CẢ 2 đều không áp dụng.
  const scanUntil = isBoundedChunk ? chunkEnd : (hardCap || undefined);
  // Soát phiếu huỷ của tháng đã chốt sổ gần nhất (bản 16.8): lượt cuối phải đọc từ đầu tháng đó. Thường "quét lại 40 ngày" đã đủ, trừ khi mốc đồng bộ vừa
  // nhảy sang tháng này trong mùng 1 đến mùng 10 (xem historyCap()). Đọc tiếp từ giữa chừng thì không biết đủ dòng: để đêm sau soát.
  if (hardCap && !isBoundedChunk && CLOSED_MONTH_DOMAINS.has(job.TargetDomain) && readsMonthEndDb(conn)) {
    if (offset) logInfo(`  [${job.Name}] Lượt này đọc tiếp từ chỗ dở nên chưa soát phiếu huỷ, đêm sau soát.`);
    else {
      const { from } = lastClosedMonth();
      if (scanFrom > from) scanFrom = from;
      closedMonth = startCollecting({ domain: job.TargetDomain, readFrom: scanFrom, readTo: hardCap });
    }
  }

  for (;;) {
    const { rows, ...meta } = await extractBatch(scanFrom, { offset, limit: EXTRACT_BATCH_SIZE }, scanUntil);
    if (!rows.length) break;

    const nextOffset = offset + rows.length;
    await writeBatch(rows, meta, { offset: nextOffset, windowStart: scanFrom });

    if (rows.length < EXTRACT_BATCH_SIZE) break;
    offset = nextOffset;
  }

  // Cửa sổ/chunk NÀY đã quét XONG HẲN (không phải ném lỗi giữa chừng, vì
  // nếu throw thì các dòng dưới đây không bao giờ chạy tới) — xoá vị trí
  // đã lưu, xem chú thích clearResumeOffset().
  await clearResumeOffset(job.Id);
  if (closedMonth) updated += await dropCancelledOfClosedMonth(job, closedMonth, dwhPool, { measureColumns: parseColumnList(job.MeasureColumnsJson) });

  // Chunk CÓ giới hạn trên đã quét XONG HẲN (dù có dòng nào hay không) —
  // toàn bộ phạm vi [scanFrom, chunkEnd) chắc chắn đã được đồng bộ, nên
  // tiến watermark tới chunkEnd NGAY CẢ KHI chunk này không có dòng nào
  // (an toàn — "quét xong, không có gì" vẫn là 1 kết quả hợp lệ) — tránh
  // lượt gọi KẾ TIẾP (runJobObject() tự lặp, xem trên) phải quét lại
  // chunk ĐÃ XONG, trống rỗng này.
  // GỘP 2 nhánh cũ (isBoundedChunk/chunkEnd VÀ !isBoundedChunk/hardCap)
  // thành 1 — ĐƠN GIẢN HOÁ theo review độc lập phát hiện: cả 2 nhánh cũ
  // đều là "tiến watermark tới đúng giới hạn trên đã quét xong, dù không
  // có dòng nào" — `scanUntil` (tính ở trên) ĐÃ LÀ chính giới hạn đó
  // (chunkEnd khi isBoundedChunk, hardCap khi không) nên dùng THẲNG, không
  // cần lặp lại logic rẽ nhánh 1 lần nữa. `scanFrom <= scanUntil` LUÔN
  // đúng ở nhánh chunkEnd (chunkEnd = scanFrom + chunkDays ngày, chunkDays
  // > 0) nên không đổi hành vi nhánh đó — chỉ có tác dụng THẬT ở nhánh
  // hardCap (ngăn lùi watermark nếu watermark hiện tại đã ở sau hardCap —
  // hiếm, vd dữ liệu cũ từ trước khi bật cờ này, hoặc sau 1 lần resync).
  if (scanUntil && scanFrom.getTime() <= scanUntil.getTime() && scanUntil.getTime() > rawMaxUpdatedAt.getTime()) {
    rawMaxUpdatedAt = scanUntil;
  }

  return { maxUpdatedAt: applyWatermarkSafetyLag(rawMaxUpdatedAt), rawCount, inserted, updated, hasMore: isBoundedChunk };
}

// Số của lượt này đã ghi xong: soát lỗi thì chỉ cảnh báo, đêm sau soát lại, không làm hỏng cả lượt.
async function dropCancelledOfClosedMonth(job, state, dwhPool, options) {
  try {
    const { dropped, waiting } = await cleanClosedMonth({ state, dwhPool, ...options, onWarn: (message) => logWarn(`⚠️  [${job.Name}] ${message}`) });
    logInfo(`  [${job.Name}] Soát phiếu huỷ tháng ${state.from.toISOString().slice(0, 7)}: bỏ ${dropped} dòng không còn trên DSMART, ${waiting} dòng chờ xác nhận ở đêm sau.`);
    return dropped;
  } catch (err) {
    logWarn(`⚠️  [${job.Name}] Chưa soát được phiếu huỷ của tháng đã chốt sổ: ${describeSyncError(err)}`);
    return 0;
  }
}

// DSMART16_EOM: VIEW gộp hơn 90 bảng tháng nên luôn cần thời gian chờ dài, kể cả khi mốc đồng bộ đã gần hôm nay (bản 16.1 cho job custom, bản 16.5 cho mọi job).
const sourceTimeoutFor = (conn, lastSyncedAt, job) => (readsMonthEndDb(conn) ? undefined : requestTimeoutFor(lastSyncedAt, job));
async function openSource(job, requestTimeout) {
  const conn = await getConnection(job.DataSourceId, { requestTimeout });
  return requestTimeout !== undefined && readsMonthEndDb(conn) ? getConnection(job.DataSourceId, {}) : conn;
}

async function runCustomJob(job, lastSyncedAt, readBackTo) {
  const connector = sourcesRegistry.find(s => s.key === job.CustomConnectorKey);
  if (!connector) throw new Error(`Không tìm thấy connector "${job.CustomConnectorKey}" trong etl/sources/`);
  // SỬA MỚI (theo yêu cầu người dùng — "Truy xuất hàng hoá") — connector
  // KHÔNG khai `envPrefix` (không cần 1 khối .env/SQL login RIÊNG) thì TÁI
  // DÙNG ĐÚNG Nguồn dữ liệu đã cấu hình qua etl-admin (`job.DataSourceId`,
  // CÙNG cơ chế job.Type='table'/'push' đang dùng — xem getConnection() ở
  // trên) — tránh phải xin thêm 1 tài khoản SQL CHỈ ĐỌC mới mỗi khi viết
  // thêm 1 connector 'custom' chỉ cần đọc ĐÚNG 1 nguồn ĐÃ CÓ SẴN trong
  // etl.DataSources (vd "DSMART16 - Live"). Connector CÓ khai `envPrefix`
  // (mẫu cũ ở sources/_template.js, dùng khi cần 1 tài khoản RIÊNG tách
  // biệt khỏi "Nguồn dữ liệu" admin-cấu-hình) vẫn hoạt động y nguyên,
  // không đổi hành vi.
  const srcPool = connector.envPrefix
    ? await getPool(connector.envPrefix)
    : (await openSource(job, requestTimeoutFor(lastSyncedAt, job))).pool;
  const extracted = await connector.extract(srcPool, lastSyncedAt, readBackTo);
  // Hợp đồng extract() (bản 14.30, MỞ RỘNG tương thích ngược — TOÀN BỘ
  // connector cũ (chỉ truyXuatHangHoa.js tại thời điểm này, xác nhận qua
  // grep "\.extract(" không còn nơi khác) vẫn trả về MẢNG THÔ như trước,
  // không đổi gì): cho phép trả về thêm `{ rows, maxUpdatedAt }` — dùng cho
  // connector TỰ CHUNK theo cửa sổ ngày bên trong extract() (xem
  // truyXuatHangHoa.js) — `maxUpdatedAt` ÉP watermark tiến ĐÚNG hết cửa sổ
  // đã quét, KỂ CẢ KHI `rows` rỗng (cửa sổ đó thật sự không có bill nào) —
  // nếu KHÔNG ép, nhánh reduce() bên dưới sẽ giữ nguyên watermark cũ khi
  // rows rỗng, khiến job LẶP LẠI MÃI MÃI đúng 1 cửa sổ trống, không bao
  // giờ tiến tới cửa sổ kế tiếp (y hệt lớp lỗi "watermark không bao giờ
  // tiến" đã gặp và sửa cho ChunkWindowDays/runTableJob() ở trên, chỉ khác
  // cơ chế vì runCustomJob() không có vòng lặp hasMore nội bộ).
  const rawRows = Array.isArray(extracted) ? extracted : extracted.rows;
  const forcedMaxUpdatedAt = Array.isArray(extracted) ? null : extracted.maxUpdatedAt;
  const transformed = rawRows.map(row => connector.transform(row));
  const rawMaxUpdatedAt = rawRows.reduce((max, r) => (r.UpdatedAt > max ? r.UpdatedAt : max), lastSyncedAt);
  const effectiveMaxUpdatedAt = forcedMaxUpdatedAt && forcedMaxUpdatedAt > rawMaxUpdatedAt ? forcedMaxUpdatedAt : rawMaxUpdatedAt;
  return { transformed, maxUpdatedAt: applyWatermarkSafetyLag(effectiveMaxUpdatedAt), rawCount: rawRows.length, doiSoat: extracted.doiSoat, thangDong: extracted.thangDong, hasMore: !!extracted.hasMore, readBackTo: extracted.readBackTo || null };
}

// DSMART16_EOM có số của tháng đang mở nhưng THIẾU (xem etl-db/schema.sql, cột ExcludeCurrentMonth), không được dùng để biết phiếu nào đã huỷ.
const readsMonthEndDb = (conn) => /_EOM$/i.test(String(conn.database || '').trim());

// Khoá tính theo KHOÁ NGHIỆP VỤ (SourceSystem + TargetDomain), KHÔNG theo
// job.Id — 2 job KHÁC NHAU (vd job backfill + job hàng ngày, hoặc lỡ tạo 2
// job trùng cấu hình) trỏ CÙNG SourceSystem+Domain vẫn có thể ghi đè cùng
// khoá UNIQUE (SourceSystem,Domain,EntityCode,EventDate) trong
// dwh.ReportFacts nếu chạy chồng nhau — sp_getapplock theo job.Id trước đây
// coi 2 job là 2 resource riêng, không chặn được race này (MERGE không có
// HOLDLOCK, 2 transaction cùng đánh giá WHEN NOT MATCHED cho cùng khoá
// UNIQUE trước khi bên kia commit -> 1 bên lỗi vi phạm UNIQUE KEY, hoặc
// deadlock giữa DELETE dọn lịch sử của job này và MERGE của job kia). ds =
// job.DataSourceId (job Type='table') hoặc CustomConnectorKey (Type='custom')
// — PHẢI khớp đúng cách etl/lib/tableSyncEngine.js:transformRow() và
// etl/sources/*.js tự gán SourceSystem cho từng dòng.
// job.Type === 'push' (bản mới — xem jobs/pushCsPointSync.js) dùng CHUNG
// nhánh với 'table': job này CŨNG có DataSourceId (nguồn, DSMART16 - Live)
// làm khoá khoá chặn trùng lượt chạy là đủ ý nghĩa (không cần phân biệt
// riêng đích Loyalty_SYNC — chỉ 1 job 'push' duy nhất hiện tại, không có
// rủi ro 2 job 'push' khác nhau trỏ CÙNG 1 DataSourceId nguồn như 'table').
function effectiveSourceSystem(job) {
  return ['table', 'push', 'loyalty'].includes(job.Type) ? `ds${job.DataSourceId}` : job.CustomConnectorKey;
}

// Khoá chồng lấn CẤP CSDL (sp_getapplock) — khác runningJobs Set trong
// jobs/scheduler.js (chỉ chặn được chồng lấn TRONG CÙNG 1 tiến trình
// node), khoá này chặn được cả khi etl/index.js (entrypoint chạy tay riêng
// biệt, KHÔNG dùng chung tiến trình với server.js) chạy đúng job đang được
// server.js tự động chạy theo lịch, hoặc 2 lượt "node index.js" chạy tay
// chồng nhau — mọi tiến trình đều nối cùng 1 CSDL etl.SyncJobs (pool
// 'ADMIN'), sp_getapplock là khoá phối hợp qua CSDL, không phụ thuộc bộ nhớ
// tiến trình. LockTimeout=0 -> không chờ, job đang chạy dở thì bỏ qua ngay
// lập tức (giống hành vi runningJobs Set), không xếp hàng chờ.
// Trả về TRỊ BOOLEAN của fn() (SỬA, bản mới — ChunkWindowDays, xem chú
// thích đầy đủ ở runJobObject()) — TRƯỚC ĐÂY bỏ qua kết quả của fn(), chỉ
// dùng để BIẾT đã chạy xong hay chưa. GIỜ cần biết CÒN CHUNK NÀO CẦN XỬ LÝ
// TIẾP không (runJobObjectLocked() trả về `hasMore`) để runJobObject() ở
// NGOÀI quyết định có gọi lại (xin khoá MỚI, NHẢ khoá RA hoàn toàn giữa 2
// lần gọi) hay dừng. false khi lỗi, LOCK_BUSY khi bị job khác giữ khoá — CHỈ true khi fn() THẬT SỰ trả về true (còn việc).
// Lượt này không chạy vì job khác đang giữ khoá cùng nguồn + domain (bản 16.1). Khác `false` (đã chạy xong) để scheduler.js biết mà chờ chạy lại.
const LOCK_BUSY = 'busy';
// Job custom lỗi mạng tạm thời lúc đang lấy bill cũ dở dang, đáng chạy lại sớm (bản 16.5). Đủ bill cũ rồi thì mốc đồng bộ không bao giờ cũ quá 90 ngày.
const RETRY_LATER = 'retry';
const UNFINISHED_HISTORY_MS = 90 * 24 * 60 * 60 * 1000;
async function runWithCrossProcessLock(job, fn) {
  // Bản 8.87 (theo yêu cầu người dùng, sau sự cố thật nhiều job "(TV)" báo
  // "operation timed out for an unknown reason" trong pm2 log nhưng KHÔNG
  // hề xuất hiện trên trang "Đồng bộ"/etl.SyncLog, KHÔNG có mail cảnh báo
  // nào — khác hẳn mọi lỗi khác trong file này, vốn LUÔN ghi FAILED + gửi
  // cảnh báo): TRƯỚC bản này, các bước xin khoá dưới đây (mở pool 'ADMIN',
  // mở transaction, chạy sp_getapplock) KHÔNG nằm trong try/catch nào cả —
  // lỗi ở đây (vd pool 'ADMIN' quá tải khi NHIỀU job cùng chạy 1 lúc, xem
  // jobs/scheduler.js:MAX_CONCURRENT_JOBS) rơi thẳng ra ngoài, chỉ được
  // scheduler.js in ra console.error, KHÔNG ai thấy ngoài soi pm2 log tay.
  // Từ bản này, MỌI lỗi ở đây đều ghi FAILED + gửi cảnh báo như mọi lỗi
  // khác, qua recordFailure() dùng chung (xem chú thích ở đó).
  const startedAt = new Date();
  let pool, transaction;
  try {
    pool = await getPool('ADMIN');
    transaction = new sql.Transaction(pool);
    await transaction.begin();
  } catch (err) {
    await recordFailure(job, err, startedAt);
    return false;
  }

  let lockResult;
  try {
    const request = new sql.Request(transaction);
    const result = await request
      .input('resource', sql.NVarChar(255), `etl_domain_${effectiveSourceSystem(job)}_${job.TargetDomain}`)
      .query(`
        DECLARE @res INT;
        EXEC @res = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 0;
        SELECT @res AS LockResult;
      `);
    lockResult = result.recordset[0].LockResult;
  } catch (err) {
    await transaction.rollback().catch(() => {});
    await recordFailure(job, err, startedAt);
    return false;
  }

  if (lockResult < 0) {
    logWarn(`⏭  [${job.Name}] bỏ qua lượt chạy này — 1 tiến trình khác đang ghi CÙNG nguồn+domain "${effectiveSourceSystem(job)}/${job.TargetDomain}" (chính job này chạy ở tiến trình khác, HOẶC 1 job KHÁC trỏ cùng nguồn+domain — server.js theo lịch, nút "Chạy thử", hoặc etl/index.js chạy tay)`);
    await transaction.rollback();
    return LOCK_BUSY;
  }
  let hasMore = false;
  try {
    hasMore = await fn();
  } catch (err) {
    // fn() (runJobObjectLocked) tự bắt lỗi của chính nó rồi, KHÔNG BAO GIỜ
    // ném ra trong điều kiện bình thường — nhánh này chỉ đề phòng lỗi THẬT
    // BẤT THƯỜNG (lỗi lập trình, OOM...), vẫn ghi FAILED thay vì để thành
    // console.error vô hình như trước bản 8.87.
    await recordFailure(job, err, startedAt);
    hasMore = false;
  } finally {
    // Giải phóng khoá là best-effort — lỗi ở ĐÂY (hiếm, vd mất kết nối
    // ngay lúc commit) chỉ cảnh báo, không ném tiếp (tránh che mất kết quả
    // THẬT của fn() ở trên, và vì transaction sẽ tự rollback khi tiến
    // trình giải phóng connection, không để khoá "kẹt" vĩnh viễn).
    await transaction.commit().catch(err => {
      logError(`⚠️  [${job.Name}] Không giải phóng được khoá sp_getapplock (bỏ qua, tiếp tục): ${err.message}`);
    });
  }
  return hasMore;
}

// Lấy kết nối nguồn (+ retry nếu lỗi mạng, xem getConnectionWithRetry() ở
// trên) TRƯỚC KHI vào khoá sp_getapplock — KHÔNG gộp vào runJobObjectLocked
// (lý do đầy đủ ở chú thích getConnectionWithRetry()): tránh giữ 1 kết nối
// pool 'ADMIN' suốt tối đa 10 phút retry mỗi job, dễ chiếm hết pool nếu
// nhiều chi nhánh cùng mất kết nối 1 lúc. Mất kết nối liên tục hết cả cửa
// sổ retry (10 phút) thì báo lỗi CUỐI ngay tại đây — giống hệt cách
// runJobObjectLocked() báo lỗi cho mọi lỗi khác, không cần giữ khoá nào để
// làm việc này.
async function runJobObject(job, { allowConnectRetry = true } = {}) {
  let connection;
  if (job.Type === 'table') {
    const startedAt = new Date();
    try {
      // requestTimeoutFor() cần lastSyncedAt để biết đây có phải lượt chạy
      // ĐẦU TIÊN hay không (xem chú thích đầy đủ ở requestTimeoutFor() phía
      // trên) — đọc TRƯỚC khi mở kết nối, không đợi vào runJobObjectLocked()
      // (vốn cũng tự đọc lại giá trị này — 1 truy vấn rẻ, KHÔNG đáng để
      // luồn tham số qua nhiều lớp hàm chỉ để tránh đọc 2 lần).
      const lastSyncedAt = await getLastSyncedAt(job.Id);
      connection = await getConnectionWithRetry(job, allowConnectRetry, requestTimeoutFor(lastSyncedAt, job));
    } catch (err) {
      await recordFailure(job, err, startedAt);
      return false;
    }
  }

  // CHỈ xử lý ĐÚNG 1 "đơn vị công việc" MỖI LẦN GỌI hàm này — job KHÔNG
  // dùng ChunkWindowDays (0, mọi job khác) luôn đúng 1 cửa sổ không giới
  // hạn trên như hành vi gốc; job CÓ dùng (vd "Lịch sử" đang sửa ở bản
  // này) có thể cần NHIỀU lượt gọi liên tiếp để bắt kịp hết lịch sử —
  // runJobObjectLocked() trả về `hasMore` cho BÊN GỌI (xem
  // jobs/scheduler.js:runJobIfNotAlreadyRunning()) tự lặp lại — SỬA theo
  // review phát hiện: lặp NGAY TẠI ĐÂY (bản trước) khiến 1 lượt bắt kịp
  // lịch sử (có thể hàng chục chunk, nhiều giờ) giữ liên tục 1 "slot"
  // đồng thời của scheduler.js (MAX_CONCURRENT_JOBS, mặc định 4) suốt
  // toàn bộ thời gian đó — đúng vấn đề mà chính MAX_CONCURRENT_JOBS được
  // tạo ra để tránh, chỉ đổi hình thức (từ "68 job (TV) tranh pool ADMIN"
  // sang "1 job Lịch sử chiếm hết slot của scheduler nhiều giờ"). Lặp ở
  // TẦNG scheduler.js (ngoài CẢ runJobObject() này) để MỖI chunk cũng xin/
  // nhả `acquireSlot()`/`releaseSlot()` RIÊNG — job khác có cơ hội chạy
  // giữa các chunk. Gọi lại hàm NÀY cho chunk kế tiếp cũng tự lấy 1 kết
  // nối MỚI qua getConnectionWithRetry() ở trên (KHÔNG tái dùng connection
  // của chunk trước) — tránh đúng rủi ro review phát hiện: dùng nhầm 1
  // connection đã hỏng từ 1 lỗi mạng tạm thời ở
  // chunk TRƯỚC (xem EXTRACT_RETRY_ATTEMPTS ở extractBatch()).
  return runWithCrossProcessLock(job, () => runJobObjectLocked(job, connection));
}

// err.message RỖNG là có thật, không phải lỗi hiển thị/log cắt bớt — gặp
// thực tế khi driver mssql/tedious ném AggregateError (Node tự gộp nhiều
// lượt thử kết nối IPv4/IPv6 "Happy Eyeballs" khi TCP chập chờn):
// AggregateError.message MẶC ĐỊNH LÀ CHUỖI RỖNG nếu không truyền tham số
// message thứ 2 lúc tạo — lý do thật nằm trong mảng .errors[], không phải
// .message. Không xử lý riêng thì console.error/etl.SyncLog.ErrorMessage
// đều ghi rỗng, không ai đọc lại được lý do thật.
//
// GẶP THẬT THÊM: lỗi driver mssql/tedious (vd RequestError) nhiều khi
// .message CHỈ là nhãn chung chung, lý do THẬT nằm ở .precedingErrors[]
// (nhiều lỗi con cùng 1 batch SQL) hoặc .originalError (lỗi gốc bên dưới,
// vd lỗi hệ điều hành/socket) — đúng những trường xem được qua pm2 log khi
// Node in cả object lỗi, nhưng trước đây describeSyncError() không đọc tới
// nên trang "Log"/etl.SyncLog.ErrorMessage chỉ hiện gọn "RequestError
// (EREQUEST)" — không đủ để chẩn đoán mà không cần SSH xem pm2 log riêng.
// Luôn CỐ GẮNG bổ sung thêm phần "chi tiết" từ các trường này (nếu có và
// chưa trùng lặp với thông điệp chính) để trang "Nhật ký hệ thống" tự đủ
// thông tin, không cần đối chiếu ngược pm2 log nữa.
function describeSyncError(err) {
  if (!err) return String(err);
  let primary;
  if (err.message) {
    primary = err.message;
  } else if (Array.isArray(err.errors) && err.errors.length) {
    primary = err.errors.map(e => (e && e.message) || String(e)).join('; ');
  } else if (Array.isArray(err.precedingErrors) && err.precedingErrors.length) {
    primary = err.precedingErrors.map(e => (e && e.message) || String(e)).join('; ');
  } else if (err.code) {
    primary = `${err.name || 'Error'} (${err.code})`;
  } else {
    primary = String(err);
  }

  const extra = [];
  const addExtra = (m) => { if (m && !primary.includes(m) && !extra.includes(m)) extra.push(m); };
  if (err.originalError && err.originalError.message) addExtra(err.originalError.message);
  if (Array.isArray(err.precedingErrors)) {
    for (const e of err.precedingErrors) addExtra(e && e.message);
  }
  if (err.code && !primary.includes(err.code)) extra.push(`mã lỗi: ${err.code}`);

  return extra.length ? `${primary} — chi tiết: ${extra.join('; ')}` : primary;
}

// Dùng CHUNG cho MỌI điểm 1 lượt chạy thất bại hẳn (bản 8.87 — gộp lại từ
// 3 chỗ trước đây tự lặp lại y hệt nhau: lỗi lấy kết nối ban đầu, lỗi BÊN
// TRONG lượt chạy, VÀ lỗi xin khoá sp_getapplock — xem
// runWithCrossProcessLock() bên dưới, bản 8.87 mới thêm nhánh thứ 3) —
// LUÔN ghi FAILED vào etl.SyncLog + gửi cảnh báo, không bao giờ để lỗi rơi
// ra ngoài thành console.error KHÔNG AI NHÌN THẤY trên trang quản trị (lỗi
// thật đã gặp: lỗi xin khoá do pool 'ADMIN' quá tải chỉ in ra pm2 log,
// KHÔNG lên trang "Đồng bộ"/không gửi mail, admin không biết job đã thất
// bại cho tới khi tự soi log server).
async function recordFailure(job, err, startedAt) {
  const message = describeSyncError(err);
  logError(`⛔ [${job.Name}] Lỗi đồng bộ: ${message}`);
  await logRun({ jobId: job.Id, status: 'FAILED', errorMessage: message, startedAt, finishedAt: new Date() }).catch(() => {});
  await alertSyncFailure({ key: job.Name, label: job.Name }, message).catch(() => {});
}

// connection — ĐÃ lấy sẵn (+ retry nếu cần) TRƯỚC KHI vào khoá
// sp_getapplock, chỉ dùng cho job.Type==='table' (xem runJobObject()).
async function runJobObjectLocked(job, connection) {
  const startedAt = new Date();
  let loadingHistory = false;
  logInfo(`▶ [${job.Name}] Bắt đầu đồng bộ...`);
  try {
    const lastSyncedAt = FULL_SCAN_DOMAINS.has(job.TargetDomain) ? FULL_SCAN_FROM : await getLastSyncedAt(job.Id);

    // job.Type === 'push' (bản mới — xem jobs/pushCsPointSync.js) KHÔNG ghi
    // vào dwh.ReportFacts (khác HẲN 'table'/'custom' — mở hẳn nhánh RIÊNG
    // sớm, không chạm `dwhPool`/upsertReportFacts()/getResumeOffset() bên
    // dưới, vốn chỉ có ý nghĩa cho job ghi vào DWH).
    if (job.Type === 'push') {
      const { rowCount, maxUpdatedAt: pushMaxUpdatedAt } = await runPushCsPointJob(job, lastSyncedAt);
      if (!rowCount) {
        logInfo(`  [${job.Name}] Không có khách hàng nào thay đổi điểm kể từ ${lastSyncedAt.toISOString()}.`);
        if (pushMaxUpdatedAt.getTime() > lastSyncedAt.getTime()) {
          await setLastSyncedAt(job.Id, pushMaxUpdatedAt);
        }
        await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount: 0, startedAt, finishedAt: new Date() });
        return false;
      }
      await setLastSyncedAt(job.Id, pushMaxUpdatedAt);
      await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount, startedAt, finishedAt: new Date() });
      logInfo(`✅ [${job.Name}] Xong — đẩy ${rowCount} khách hàng sang Loyalty_SYNC.`);
      return false;
    }

    if (job.Type === 'loyalty') { // không ghi dwh.ReportFacts, không dùng mốc đồng bộ
      const { rowCount, message } = await runLoyaltyJob(job);
      await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount, startedAt, finishedAt: new Date() });
      logInfo(`✅ [${job.Name}] ${message}`);
      return false;
    }

    const dwhPool = await getPool('DWH');

    let maxUpdatedAt, rawCount, inserted = 0, updated = 0, hasMore = false, readBackTo = null, customMoved = false;
    if (job.Type === 'table') {
      const resumeOffset = await getResumeOffset(job.Id);
      ({ maxUpdatedAt, rawCount, inserted, updated, hasMore } = await runTableJob(job, lastSyncedAt, dwhPool, connection, resumeOffset));
    } else {
      const { lastOffsetWindowStart } = await getResumeOffset(job.Id);
      loadingHistory = !!lastOffsetWindowStart || Date.now() - lastSyncedAt > UNFINISHED_HISTORY_MS;
      const custom = await runCustomJob(job, lastSyncedAt, lastOffsetWindowStart);
      readBackTo = custom.readBackTo;
      customMoved = custom.maxUpdatedAt > lastSyncedAt || (readBackTo && readBackTo.getTime()) !== (lastOffsetWindowStart && lastOffsetWindowStart.getTime());
      maxUpdatedAt = custom.maxUpdatedAt;
      rawCount = custom.rawCount;
      hasMore = custom.hasMore; // connector tự chia cửa sổ ngày: còn cửa sổ chưa đọc thì chạy tiếp ngay
      if (rawCount) {
        ({ inserted, updated } = await upsertReportFacts(dwhPool, custom.transformed, { keepHistory: !!job.KeepHistory }));
        if (custom.thangDong) {
          const state = startCollecting({ domain: job.TargetDomain, readFrom: custom.thangDong.from, readTo: custom.thangDong.to });
          if (state) {
            collect(state, custom.transformed);
            updated += await dropCancelledOfClosedMonth(job, state, dwhPool, { belongs: custom.thangDong.belongs });
          }
        }
        if (custom.doiSoat) {
          const dropped = await dropMissingFacts({
            job, dwhPool, sourceSystem: effectiveSourceSystem(job), domain: job.TargetDomain, facts: custom.transformed, ...custom.doiSoat,
            onWarn: (message) => logWarn(`⚠️  [${job.Name}] ${message}`)
          });
          if (dropped) logInfo(`  [${job.Name}] Xoá ${dropped} dòng không còn trên DSMART (bill đã huỷ).`);
        }
      }
    }

    if (job.TargetDomain === PRICE_DOMAIN && job.Type === 'table') {
      // Khuyến mại (bản 14.77) và giá đồng bộ độc lập: 1 bên lỗi thì bên kia vẫn chạy, rồi mới báo lỗi.
      let promoError = null;
      try {
        const promo = await syncPromotions(await getConnection(job.DataSourceId), job, dwhPool);
        logInfo(`  [${job.Name}] Khuyến mại: ${promo.active} chương trình, ghi ${promo.changed} dòng, xoá ${promo.removed} dòng.`);
        rawCount += promo.changed + promo.removed;
        updated += promo.changed;
      } catch (err) { promoError = err; }

      // Lấy lại kết nối: connection có thể đã bị thay khi đọc nguồn gặp lỗi mạng.
      const { written, renamed, full } = await reconcilePrices(await getConnection(job.DataSourceId), job, dwhPool).catch((err) => {
        throw promoError ? new Error(`${err.message} | Khuyến mại lỗi: ${describeSyncError(promoError)}`) : err;
      });
      logInfo(`  [${job.Name}] Đối soát ${full ? 'toàn bộ giá' : 'giá khuyến mại'}: sửa ${written} dòng giá, ${renamed} dòng tên hàng/mã vạch.`);
      rawCount += written + renamed;
      updated += written + renamed;
      if (promoError) throw new Error(`Khuyến mại lỗi (giá thường vẫn đồng bộ đúng): ${describeSyncError(promoError)}`);
    }

    if (job.TargetDomain === SKU_STATUS_DOMAIN) {
      try {
        const changed = await captureSkuStatusHistory(dwhPool);
        if (changed) logInfo(`  [${job.Name}] Ghi lịch sử trạng thái: ${changed} mã hàng.`);
      } catch (err) {
        // Lịch sử là dữ liệu phụ — không để lỗi ở đây làm hỏng job đồng bộ danh mục.
        logWarn(`⚠️  [${job.Name}] Không ghi được lịch sử trạng thái mã hàng: ${err.message}`);
      }
    }

    if (customMoved && !(await advanceLastSyncedAt(job.Id, lastSyncedAt, maxUpdatedAt, readBackTo))) {
      await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount: rawCount, startedAt, finishedAt: new Date() });
      logInfo(`  [${job.Name}] Mốc đồng bộ vừa được đặt lại trong lúc đang chạy, đọc lại từ đầu.`);
      return true;
    }

    // Còn phần chưa đọc thì chưa ghi: số liệu chưa tới được giờ này.
    if (!hasMore) await saveReadTime(dwhPool, job, connection, startedAt, (message) => logWarn(`⚠️  [${job.Name}] ${message}`));

    if (!rawCount) {
      logInfo(`  [${job.Name}] Không có dòng nào thay đổi kể từ ${lastSyncedAt.toISOString()}.`);
      // ChunkWindowDays (bản mới) — dù KHÔNG có dòng nào, watermark vẫn có
      // thể đã TIẾN (chunk NÀY trống nhưng vẫn quét xong hẳn — xem
      // runTableJob()) — PHẢI lưu lại, nếu không lượt gọi KẾ TIẾP (xem
      // runJobObject()) sẽ quét lại y hệt chunk trống này. Với MỌI job
      // khác (chunkDays=0, không có rows thì maxUpdatedAt luôn ===
      // lastSyncedAt) điều kiện dưới đây luôn false — KHÔNG đổi hành vi cũ.
      if (job.Type !== 'custom' && maxUpdatedAt.getTime() > lastSyncedAt.getTime()) {
        await setLastSyncedAt(job.Id, maxUpdatedAt);
      }
      await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount: 0, startedAt, finishedAt: new Date() });
      return hasMore;
    }

    if (job.Type !== 'custom') await setLastSyncedAt(job.Id, maxUpdatedAt);
    await logRun({ jobId: job.Id, status: 'SUCCESS', rowCount: rawCount, startedAt, finishedAt: new Date() });
    logInfo(`✅ [${job.Name}] Xong — ${inserted} dòng mới, ${updated} dòng cập nhật.`);
    return hasMore;
  } catch (err) {
    await recordFailure(job, err, startedAt);
    // Đang lấy bill cũ dở dang mà gặp lỗi mạng hoặc quá giờ: scheduler.js tự chạy tiếp sau vài phút, không chờ tới đêm sau.
    return loadingHistory && isTransientNetworkError(err) ? RETRY_LATER : false;
  }
}

async function runJob(jobId) {
  const job = await loadJob(jobId);
  if (!job) throw new Error(`Không tìm thấy job #${jobId}`);
  return runJobObject(job);
}

async function runAll() {
  const pool = await getPool('ADMIN');
  const result = await pool.request().query('SELECT * FROM etl.SyncJobs WHERE IsActive = 1 ORDER BY Name');
  for (const job of result.recordset) {
    await runJobObject(job);
  }
}

module.exports = { runJob, runJobObject, runAll, LOCK_BUSY, RETRY_LATER, UNFINISHED_HISTORY_MS };
