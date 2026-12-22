// jobs/dwhIndexMaintenance.js — Tự động hoá script tay
// `deploy/bao-tri-index-data-warehouse.sql` (REORGANIZE/REBUILD index +
// UPDATE STATISTICS theo từng bảng cho CSDL HCRC_DWH) theo lịch cố định
// (bản mới, 21/12/2026,
// theo yêu cầu người dùng — "chạy câu lệnh bảo trì dwh hàng ngày nhưng dùng
// job trên ETL... tôi sẽ chạy sau 23h hàng ngày"). Trước đây CHỈ chạy TAY
// qua SSMS (mở file đó, F5), ~1-2 tháng/lần theo chú thích gốc của script.
//
// DÙNG LOGIN RIÊNG `dwh_index_maintainer` (biến môi trường
// DWH_INDEX_MAINTAINER_*, KHÁC HẲN DWH_USER/etl_writer dùng cho MỌI job
// ETL khác) — xem dwh/grants.sql (mục "dwh_index_maintainer"): CẦN CHẠY
// TAY file đó TRƯỚC KHI BẬT job này (tạo login + GRANT ALTER + VIEW
// DATABASE STATE — ALTER INDEX/UPDATE STATISTICS cần ALTER,
// sys.dm_db_index_physical_stats cần VIEW DATABASE STATE, KHÔNG NẰM
// TRONG quyền của etl_writer; KHÔNG dùng sp_updatestats — thủ tục đó đòi
// quyền db_owner/db_ddladmin/sysadmin rộng hơn hẳn, xem chú thích trong
// file .sql). Review độc lập bắt lỗi THẬT: KHÔNG mở
// rộng etl_writer thêm ALTER (tài khoản dùng cho MỌI lượt ghi báo cáo
// thường ngày) — tạo login RIÊNG, CHỈ đúng 2 quyền cần, KHÔNG có SELECT/
// INSERT/UPDATE/DELETE gì (ALTER INDEX không đọc/ghi dữ liệu dòng), giữ
// đúng nguyên tắc "least privilege" đã dùng cho dwh_target_importer/
// dwh_promo_importer. Thiếu bước chạy grants.sql, job sẽ LỖI MỖI ĐÊM
// (xem logError() cuối file).
//
// AN TOÀN KHI CHẠY HÀNG NGÀY — script gốc TỰ GIỚI HẠN qua ngưỡng phân
// mảnh (@ReorganizeThreshold/@RebuildThreshold): đa số các ngày sẽ KHÔNG
// làm gì (mọi index đều dưới 5% phân mảnh) hoặc chỉ REORGANIZE nhẹ (không
// khoá bảng) — KHÔNG có rủi ro mất/sai dữ liệu (xem chú thích đầy đủ ở đầu
// file .sql). Daily KHÔNG đổi Ý NGHĨA của ngưỡng, chỉ đổi TẦN SUẤT kiểm
// tra — nếu không có gì cần xử lý, phần UPDATE STATISTICS vẫn chạy mỗi
// lần, nhưng TỰ LỌC chỉ còn bảng CÓ THAY ĐỔI THẬT (qua
// sys.sysindexes.rowmodctr, đúng cơ chế
// sp_updatestats dùng — xem chú thích đầy đủ ở file .sql, review độc
// lập bắt lỗi THẬT: UPDATE STATISTICS <bảng> đơn thuần, không lọc, LUÔN
// quét lại TOÀN BỘ dù không đổi gì, khác hẳn sp_updatestats).
//
// @DisableRebuild = 1 (review độc lập bắt lỗi THẬT) — ÉP script CHỈ
// REORGANIZE (không khoá bảng), KHÔNG BAO GIỜ REBUILD, cho lượt chạy TỰ
// ĐỘNG này — REBUILD (nếu CSDL không phải Enterprise/Developer, không hỗ
// trợ ONLINE=ON) giữ khoá độc quyền có thể CHẶN job đồng bộ "(TV)" chạy
// mỗi 2 phút ghi CÙNG bảng `dwh.ReportFacts` (nguồn 4 báo cáo "Doanh thu
// cuối ngày" — xem quy định CLAUDE.md). Đặt qua `sp_set_session_context`
// TRƯỚC khi chạy script chính, CÙNG 1 connection (SESSION_CONTEXT chỉ
// tồn tại trong phạm vi 1 session/connection — không ảnh hưởng lượt chạy
// TAY qua SSMS, vốn là session HOÀN TOÀN KHÁC, không bao giờ đặt cờ này).
//
// HỆ QUẢ của việc KHÔNG BAO GIỜ REBUILD ở lượt tự động (review độc lập chỉ
// ra) — nếu người dùng NGỪNG hẳn thói quen chạy tay script này (vì nghĩ đã
// có job tự động lo hết), 1 index vượt mãi ngưỡng REBUILD (30%) sẽ CHỈ được
// REORGANIZE lặp lại mỗi đêm, KHÔNG BAO GIỜ thực sự REBUILD — hiệu năng đọc
// có thể vẫn kém dần theo thời gian. VẪN NÊN thỉnh thoảng (vài tháng/lần,
// như trước đây) tự chạy tay script gốc qua SSMS vào giờ ít rủi ro để cho
// phép REBUILD thật khi cần — job tự động này KHÔNG thay thế hoàn toàn
// thói quen đó, chỉ xử lý phần REORGANIZE nhẹ hàng ngày.
//
// KHÔNG chép lại nội dung SQL vào đây — đọc THẲNG file .sql gốc (1 NGUỒN
// SỰ THẬT DUY NHẤT, người dùng vẫn có thể mở file đó chạy tay qua SSMS bất
// cứ lúc nào nếu cần, không lệch với bản tự động).
const fs = require('fs');
const path = require('path');
const { sql, buildConfig, assertConfigured } = require('../db');
const { logInfo, logWarn, logError } = require('../lib/systemLog');
const { LOCK_RESOURCE, createRunRecorder } = require('../lib/dwhMaintenanceHistory');

const SQL_FILE_PATH = path.join(__dirname, '..', '..', 'deploy', 'bao-tri-index-data-warehouse.sql');
const SESSION_CONTEXT_KEY = 'HCRC_DisableIndexRebuild';
// "!! LỖI" — ĐÚNG tiền tố script .sql tự PRINT khi 1 ALTER INDEX/
// sp_updatestats lỗi (TRY/CATCH riêng từng lệnh, KHÔNG dừng cả script —
// xem comment trong file .sql) — review độc lập bắt lỗi THẬT: nếu không
// soi tiền tố này, job luôn log "✅ Hoàn tất..." dù script BÁO LỖI 1/vài
// index, vì lỗi đó chỉ trồi lên qua PRINT (event 'info'), KHÔNG throw.
const ERROR_LINE_MARKER = '!! LỖI';

const MAINTENANCE_CRON = process.env.DWH_INDEX_MAINTENANCE_CRON || '30 23 * * *'; // giờ Việt Nam

function alreadyRunningError() {
  return Object.assign(new Error('Đang có 1 lượt bảo trì DWH chạy dở — đợi xong rồi thử lại'), { isAlreadyRunning: true });
}

// Chặn 2 lượt chạy CHỒNG LÊN NHAU (vd service restart đúng lúc 23:30, hoặc
// 1 lượt chạy trước đó kéo dài bất thường) — mirror ĐÚNG nguyên lý
// `runningJobs` ở jobs/scheduler.js, nhưng đơn giản hơn (job này không qua
// cơ chế etl.SyncJobs nên không dùng chung được Set đó). Biến này chỉ biết
// TRONG 1 tiến trình; ETL chạy nhiều tiến trình nên runOnce() còn giữ thêm
// khoá cấp CSDL (LOCK_RESOURCE).
let isRunning = false;

// STUCK_RUN_WATCHDOG_MS (review độc lập bắt lỗi THẬT) — `requestTimeout:
// 0` (xem chú thích đầy đủ ở buildMaintenanceConfig()) nghĩa là KHÔNG CÓ
// GIỚI HẠN nào tự huỷ 1 lượt chạy treo — nếu kết nối TCP "treo im lặng"
// (network partition/firewall drop KHÔNG gửi gói RST/FIN, hiếm nhưng có
// thể xảy ra) mà KHÔNG BAO GIỜ emit 'error' hay khiến promise
// reject/resolve, `isRunning` sẽ giữ `true` MÃI MÃI — mọi lượt chạy đêm
// SAU ĐÓ đều tự bỏ qua (xem log "⏭️ Bỏ qua lượt chạy mới") cho tới khi
// tiến trình ETL restart vì lý do khác, KHÔNG CÓ cảnh báo nào trên trang
// "Log". Đồng hồ canh RIÊNG (KHÔNG ép huỷ câu lệnh SQL đang chạy — giữ
// nguyên triết lý "không bao giờ huỷ giữa chừng" của requestTimeout=0)
// chỉ RESET cờ `isRunning` sau ngưỡng này để KHÔNG chặn vĩnh viễn các
// lượt sau — nếu lượt "treo" hoá ra chỉ CHẬM (không thật sự treo) và vẫn
// đang chạy khi lượt mới bắt đầu, 2 lượt CÙNG đụng 1 index chỉ ra đúng
// 1-2 dòng "!! LỖI" vô hại do LOCK_TIMEOUT (xem chú thích đầu file .sql
// — ĐÃ chấp nhận collision tương tự giữa lượt tay/tự động).
const STUCK_RUN_WATCHDOG_MS = parseInt(process.env.DWH_INDEX_MAINTENANCE_WATCHDOG_MS || String(4 * 60 * 60 * 1000), 10); // mặc định 4 giờ

// Pool RIÊNG (không dùng chung getPool('DWH'), và dùng login/prefix
// `DWH_INDEX_MAINTAINER` KHÁC HẲN `DWH` — xem chú thích đầu file) — xem
// chú thích đầy đủ ở db.js:buildConfig export. max=1 vì job này CHỦ Ý
// chạy TUẦN TỰ (không cần nhiều connection song song).
// requestTimeout=0 (KHÔNG giới hạn, review độc lập bắt lỗi THẬT) — mssql/
// tedious coi 0 là "không đặt timer timeout" (xem
// tedious/lib/connection.js:createRequestTimer — `if (timeout)`, 0 là
// falsy): 1 giá trị cố định (vd 2 giờ) vẫn có thể HẾT HẠN GIỮA CHỪNG 1
// REBUILD rất lớn trên `dwh.ReportFacts` — client HUỶ CẢ BATCH khi đó
// (tín hiệu "attention", KHÔNG phải lỗi T-SQL nên khối TRY/CATCH của
// chính script KHÔNG bắt được), bỏ dở nửa chừng không rõ đã xử lý tới
// đâu, và KHÔNG chạy được sp_updatestats cuối script. Job này chạy KHÔNG
// người theo dõi (khác lượt chạy tay qua SSMS) nên không có ai canh giờ
// theo `sys.dm_exec_requests.percent_complete` để tự dừng kịp. `isRunning`
// ở trên chặn chồng lượt, và @DisableRebuild giữ cho lượt tự động này
// không BAO GIỜ rơi vào REBUILD nặng/chậm (chỉ REORGANIZE) nên trên thực
// tế sẽ không kéo dài hàng giờ.
//
// LƯU Ý (review độc lập chỉ ra, KHÔNG sửa được ở phạm vi file này) — "để
// chạy tới khi THẬT SỰ xong" chỉ đúng khi KHÔNG có `pm2 reload`/restart
// ETL đúng lúc job đang chạy: pool RIÊNG của job này (`new
// sql.ConnectionPool(...)` ở trên, KHÔNG qua `getPool()`) KHÔNG được
// đăng ký vào `db.js`'s `pools` map nên `closeAll()`
// (lib/processGuards.js, chạy lúc SIGTERM/SIGINT) KHÔNG hề biết tới pool
// này, KHÔNG đợi job xong — 1 lượt restart rơi đúng lúc 23:30 sẽ cắt kết
// nối NGANG ngay khi `server.close()` xong, không liên quan hạn mức 10
// giây của `closeAll()` (hạn mức đó chỉ áp dụng cho pool ĐÃ đăng ký qua
// `getPool()`). AN TOÀN VỀ DỮ LIỆU vẫn giữ nguyên (mỗi ALTER INDEX/
// sp_updatestats là 1 câu lệnh DDL độc lập, SQL Server tự rollback SẠCH
// đúng câu đang dở nếu mất kết nối giữa chừng, không để lại index nửa
// vời) — CHỈ mất phần CÒN LẠI của lượt chạy đêm đó, tự bù lại đêm hôm
// sau (script quét lại từ đầu mỗi lần chạy).
function buildMaintenanceConfig() {
  const config = buildConfig('DWH_INDEX_MAINTAINER');
  config.requestTimeout = parseInt(process.env.DWH_INDEX_MAINTENANCE_TIMEOUT_MS || '0', 10);
  // min=1: khoá cấp CSDL + SESSION_CONTEXT gắn với kết nối này, không được để pool
  // tự đóng kết nối lúc rảnh giữa 2 câu lệnh.
  config.pool = { max: 1, min: 1, idleTimeoutMillis: 30000 };
  return config;
}

async function runOnce(recorder, onStarted) {
  assertConfigured('DWH_INDEX_MAINTAINER');
  const sqlText = fs.readFileSync(SQL_FILE_PATH, 'utf8');
  const startedAt = Date.now();
  const pool = new sql.ConnectionPool(buildMaintenanceConfig());
  // 'error' (review độc lập bắt lỗi THẬT, PHẢI gắn TRƯỚC connect()) —
  // EventEmitter không có listener 'error' nào thì Node coi sự kiện đó
  // là "ném lỗi" (throw đồng bộ), bị `process.on('uncaughtException')`
  // ở server.js bắt được và LÀM SẬP TOÀN BỘ service ETL (mọi job đồng
  // bộ khác + API etl-admin), không chỉ riêng lượt bảo trì index này —
  // vd mất kết nối mạng thoáng qua/DBA kill session giữa lúc đang chạy.
  // `.catch()` quanh runDwhIndexMaintenance() ở server.js KHÔNG bắt
  // được lỗi loại này (pool tự emit 'error' ngoài promise chain).
  // `connectionErrorLogged` (review độc lập bắt lỗi THẬT) — 1 lỗi KẾT
  // NỐI (khác lỗi quyền/T-SQL thường) thường kích hoạt CẢ 'error' ở đây
  // LẪN làm request.query()/pool.connect() bên dưới reject — nếu cả 2
  // đều tự gọi logError(), 1 sự cố DUY NHẤT ghi 2 dòng ERROR trùng lặp
  // vào etl.SystemLog, trông như 2 sự cố khác nhau trên trang "Log".
  // Đặt cờ ở đây để catch() ngoài cùng (runDwhIndexMaintenance()) biết
  // mà bỏ qua, không log lại.
  let connectionErrorLogged = false;
  pool.on('error', (err) => {
    connectionErrorLogged = true;
    logError(`⛔ [bao-tri-index] Lỗi kết nối pool riêng (giữa lúc chạy): ${err.message}`);
  });
  let connected = false;
  try {
    // pool.connect() NẰM TRONG try này (review độc lập bắt lỗi THẬT, bản
    // đầu để connect() NGOÀI khối try/catch tag lỗi — lỗi xác thực/kết
    // nối (vd sai mật khẩu `dwh_index_maintainer` do CHƯA chạy
    // grants.sql) VẪN kích hoạt CẢ 'error' lẫn làm connect() reject y hệt
    // lỗi giữa chừng, nên PHẢI tag + bỏ qua trùng lặp y hệt, không chỉ áp
    // dụng cho lỗi SAU khi đã connect xong).
    await pool.connect();
    connected = true;

    const lock = await pool.request()
      .input('resource', sql.NVarChar(255), LOCK_RESOURCE)
      .query(`DECLARE @result INT;
              EXEC @result = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0;
              SELECT @result AS Result;`);
    if (lock.recordset[0].Result < 0) throw alreadyRunningError();
    logInfo(`🔧 [bao-tri-index] Bắt đầu bảo trì index HCRC_DWH (${recorder.triggeredBy ? `bấm chạy tay: ${recorder.triggeredBy}` : 'job tự động'})...`);
    await recorder.start();
    onStarted();

    // CÙNG 1 connection với request chạy script chính bên dưới (pool
    // max=1) — đặt cờ TRƯỚC để script đọc được qua SESSION_CONTEXT().
    // Kiểm tra lại khoá: kết nối rớt trong lúc ghi lịch sử thì pool tự mở kết nối MỚI,
    // không còn giữ khoá.
    await pool.request()
      .input('resource', sql.NVarChar(255), LOCK_RESOURCE)
      .input('key', sql.NVarChar(128), SESSION_CONTEXT_KEY)
      .input('value', sql.Bit, 1)
      .query(`IF APPLOCK_MODE('public', @resource, 'Session') <> 'Exclusive'
                THROW 50000, N'Mất kết nối tới HCRC_DWH ngay khi bắt đầu, chưa xử lý gì.', 1;
              EXEC sp_set_session_context @key = @key, @value = @value, @read_only = 1;`);

    const request = pool.request();
    let hadErrors = false;
    // Chuyển tiếp từng dòng PRINT của script (tiến độ từng bảng/index)
    // ra console/pm2 log — ĐÚNG nội dung người chạy tay thấy ở tab
    // Messages của SSMS, không chờ tới khi xong mới biết đang làm gì.
    // CHỈ console.log (KHÔNG logInfo) — review độc lập bắt lỗi THẬT:
    // logInfo() CÒN ghi thêm 1 dòng vào etl.SystemLog (bảng dùng CHUNG
    // cho MỌI job, xem lib/systemLog.js) — 1 đêm có hàng chục/hàng trăm
    // index vượt ngưỡng 5% (dễ xảy ra vì `dwh.ReportFacts` ghi liên tục)
    // sẽ ghi hàng chục/trăm dòng PRINT thường quy MỖI ĐÊM vào bảng đó,
    // chôn vùi log lỗi thật trên trang "Log" (etl-admin). CHỈ 2 dòng
    // tổng kết đầu/cuối (Bắt đầu/Hoàn tất|Lỗi, qua logInfo/logWarn bên
    // dưới) mới ghi DB — đúng mật độ 1-2 dòng/lượt chạy như MỌI job
    // đồng bộ khác (xem jobs/runSync.js). Đồng thời soi tiền tố
    // ERROR_LINE_MARKER để biết script có BÁO LỖI (dù không throw) —
    // xem chú thích đầy đủ ở hằng số đó.
    request.on('info', (info) => {
      console.log(`🔧 [bao-tri-index] ${info.message}`);
      recorder.onMessage(info.message);
      if (info.message.includes(ERROR_LINE_MARKER)) hadErrors = true;
    });
    await request.query(sqlText);
    const durationSec = Math.round((Date.now() - startedAt) / 1000);
    // TRƯỚC khi đóng kết nối (nhả khoá) ở finally: trang "Bảo trì DWH" coi lượt RUNNING
    // mà khoá đã nhả là bị ngắt giữa chừng.
    await recorder.finish(hadErrors ? 'WARNING' : 'SUCCESS');
    if (hadErrors) {
      logWarn(`⚠️  [bao-tri-index] Bảo trì index HCRC_DWH xong sau ${durationSec}s NHƯNG CÓ LỖI ở 1/vài index — xem trang "Bảo trì DWH".`);
    } else {
      logInfo(`✅ [bao-tri-index] Hoàn tất bảo trì index HCRC_DWH sau ${durationSec}s, không có lỗi nào.`);
    }
  } catch (err) {
    // setImmediate (review độc lập bắt lỗi THẬT) — 1 sự cố kết nối
    // thường làm CẢ pool.on('error') (bất đồng bộ, có thể rơi vào tick
    // KHÁC) LẪN promise của connect()/query() (đã reject ngay, rơi vào
    // catch này) cùng kích hoạt GẦN NHƯ đồng thời — nếu catch này đọc
    // `connectionErrorLogged` NGAY LẬP TỨC (trước khi event loop kịp
    // chạy handler 'error'), cờ vẫn là false dù 2 sự kiện CÙNG 1 nguyên
    // nhân, dẫn đúng lại lỗi log trùng 2 dòng mà cờ này sinh ra để
    // tránh. Nhường 1 tick (setImmediate chạy SAU mọi callback I/O/
    // event đã xếp hàng, gồm cả 'error' nếu nó được emit cùng lúc) để
    // pool.on('error') (nếu có) kịp chạy trước khi kiểm tra cờ.
    await new Promise((resolve) => setImmediate(resolve));
    // connectionErrorLogged (xem chú thích đầy đủ ở pool.on('error') phía
    // trên) — nếu lỗi này CÙNG 1 sự cố kết nối đã log rồi (dù xảy ra lúc
    // connect() hay lúc chạy script), đánh dấu vào error object để
    // catch() ngoài cùng (runDwhIndexMaintenance()) biết mà KHÔNG log lại
    // lần 2.
    if (connectionErrorLogged) err.alreadyLoggedToSystemLog = true;
    throw err;
  } finally {
    // CHỈ close() nếu đã connect() thành công — gọi close() trên pool
    // CHƯA BAO GIỜ connect (connect() tự thất bại) là thừa, không cần.
    // try/catch RIÊNG quanh close() (review độc lập bắt lỗi THẬT) — nếu
    // connection ĐÃ hỏng sẵn (chính nguyên nhân của lỗi đang ném ở trên),
    // close() trên pool đó CŨNG CÓ THỂ reject; theo đúng ngữ nghĩa JS,
    // 1 lỗi ném trong `finally` sẽ THAY THẾ HẲN lỗi gốc đang bay lên từ
    // `catch` (kể cả cờ `alreadyLoggedToSystemLog` vừa gắn) — khiến
    // runDwhIndexMaintenance() nhận nhầm lỗi close() (vd "pool is
    // closed", không rõ nghĩa) thay vì lỗi THẬT đã log đúng ở trên, lặp
    // lại ĐÚNG vấn đề log trùng/khó hiểu mà connectionErrorLogged đang cố
    // tránh. Bỏ qua lỗi close() ở đây là AN TOÀN — không làm mất log hay
    // rò rỉ kết nối: pool bị bỏ (không `.close()` thành công được) sẽ tự
    // dọn khi tiến trình Node thoát, và driver `tedious` tự đóng socket
    // khi kết nối đã chết.
    if (connected) {
      try {
        await pool.close();
      } catch (closeErr) {
        console.error(`⚠️ [bao-tri-index] Lỗi khi đóng pool (bỏ qua, không ảnh hưởng lỗi gốc): ${closeErr.message}`);
      }
    }
  }
}

// triggeredBy — tài khoản bấm "Chạy ngay" (null = tự chạy theo lịch). onStarted gọi khi
// đã kết nối + giữ được khoá, tức là chắc chắn bắt đầu chạy. Đang có lượt khác thì ném
// lỗi isAlreadyRunning.
async function runDwhIndexMaintenance({ triggeredBy = null, onStarted = () => {} } = {}) {
  if (isRunning) throw alreadyRunningError();
  const recorder = createRunRecorder(triggeredBy);
  isRunning = true;
  // watchdogFired (xem chú thích đầy đủ ở STUCK_RUN_WATCHDOG_MS) — nếu
  // đồng hồ canh NỔ trước khi runOnce() tự xong, KHÔNG reset `isRunning`
  // 2 LẦN khi runOnce() cuối cùng cũng settle (dù trễ) — tránh che mất
  // 1 lượt chạy MỚI đã kịp bắt đầu sau khi watchdog reset cờ.
  let watchdogFired = false;
  const watchdogTimer = setTimeout(() => {
    watchdogFired = true;
    logError(`⛔ [bao-tri-index] Lượt chạy bảo trì index HCRC_DWH CHƯA XONG sau ${Math.round(STUCK_RUN_WATCHDOG_MS / 3600000)} giờ — coi như TREO (kết nối CÓ THỂ treo im lặng, không báo lỗi) — RESET cờ "đang chạy" để KHÔNG chặn vĩnh viễn các lượt đêm sau (KHÔNG huỷ câu lệnh SQL đang chạy dở, xem chú thích đầy đủ ở khai báo hằng số).`);
    isRunning = false;
  }, STUCK_RUN_WATCHDOG_MS);
  // unref() (đúng quy ước lib/processGuards.js dùng cho timer dài hạn
  // tương tự) — timer canh TỐI ĐA 4 giờ này không được GIỮ tiến trình
  // Node sống chỉ để chờ nó — nếu ETL cần thoát (SIGTERM/SIGINT), timer
  // này không cản trở, hạn mức 10 giây của processGuards.js vẫn là bên
  // quyết định thời điểm thoát thật sự.
  watchdogTimer.unref();
  try {
    await runOnce(recorder, onStarted);
  } catch (err) {
    // logError() (review độc lập bắt lỗi THẬT) — mirror ĐÚNG quy ước
    // jobs/runSync.js (xem logError() ở cuối hàm chạy job đó): nếu
    // runOnce() THROW HẲN (vd thiếu quyền ALTER/VIEW DATABASE STATE —
    // xem dwh/grants.sql, hoặc mất kết nối ngay lúc mở), lỗi đó KHÔNG
    // bao giờ chạy tới logWarn/logInfo tổng kết bên trong runOnce() —
    // chỉ trồi lên qua `.catch(console.error)` ở server.js, KHÔNG BAO
    // GIỜ ghi vào etl.SystemLog nên KHÔNG hiện trên trang "Log"
    // etl-admin — admin không biết job đã lỗi liên tục mỗi đêm nếu
    // không tự xem console/pm2 log. Rethrow để server.js's
    // console.error vẫn chạy như cũ (giữ nguyên hành vi hiện tại, chỉ
    // THÊM visibility qua DB, không thay thế).
    if (!err.alreadyLoggedToSystemLog && !err.isAlreadyRunning) {
      logError(`⛔ [bao-tri-index] Lỗi bảo trì index HCRC_DWH: ${err.message}`);
    }
    if (!err.isAlreadyRunning) await recorder.finish('FAILED', err.message);
    throw err;
  } finally {
    clearTimeout(watchdogTimer);
    if (!watchdogFired) isRunning = false;
  }
}

// Lượt tự động theo lịch (server.js).
async function runScheduledMaintenance() {
  try {
    await runDwhIndexMaintenance();
  } catch (err) {
    if (!err.isAlreadyRunning) throw err;
    logInfo('⏭️  [bao-tri-index] Bỏ qua lượt chạy mới — lượt trước vẫn đang chạy dở.');
  }
}

// Nút "Chạy ngay": trả về ngay khi đã bắt đầu, phần còn lại chạy tiếp ở nền (lỗi sau đó
// xem ở lịch sử). Không bắt đầu được thì ném lỗi.
function startManualMaintenance(triggeredBy) {
  return new Promise((resolve, reject) => {
    runDwhIndexMaintenance({ triggeredBy, onStarted: resolve }).then(resolve, reject);
  });
}

module.exports = { runDwhIndexMaintenance, runScheduledMaintenance, startManualMaintenance, MAINTENANCE_CRON };
