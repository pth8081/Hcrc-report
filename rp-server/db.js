// db.js — Hai pool kết nối TĨNH (đọc từ .env, kết nối một lần khi cần):
//   getPool('RP')  — CSDL ứng dụng HCRC_RP: Users, Roles, quyền, danh mục báo
//                    cáo, log, danh mục, cấu hình email (rp-server có ghi
//                    vào đây, khác dwh — xem rp-db/schema.sql).
//   getPool('DWH') — Data Warehouse, CHỈ ĐỌC, dùng làm nguồn mặc định cho báo
//                    cáo khi ReportCatalog.DataSourceId = NULL.
// Nguồn dữ liệu BỔ SUNG cho từng báo cáo (app.ReportDataSources) không nằm ở
// đây — đó là kết nối ĐỘNG, đọc cấu hình từ CSDL lúc chạy, xem
// lib/dataSourcePool.js.
const sql = require('mssql');
require('dotenv').config();

const pools = new Map();

function buildConfig(prefix) {
  return {
    server: process.env[`${prefix}_SERVER`],
    port: parseInt(process.env[`${prefix}_PORT`] || '1433', 10),
    database: process.env[`${prefix}_DATABASE`],
    user: process.env[`${prefix}_USER`],
    password: process.env[`${prefix}_PASSWORD`],
    options: {
      // Mặc định AN TOÀN cho 2 pool CỐ ĐỊNH của service này (RP/DWH, khai
      // cứng trong code — KHÁC nguồn dữ liệu bổ sung admin tự thêm qua
      // lib/dataSourcePool.js, nơi vẫn giữ Encrypt/TrustServerCert do admin tự
      // chọn per-source, đúng UX "tick Trust Server Certificate" quen thuộc):
      // mã hoá BẬT sẵn, xác thực chứng chỉ BẬT sẵn — operator phải CHỦ ĐỘNG
      // tắt (đặt "false") thay vì phải nhớ CHỦ ĐỘNG bật (rà soát an ninh —
      // mặc định trước đây là encrypt=false, trustServerCertificate=true).
      encrypt: process.env[`${prefix}_ENCRYPT`] !== 'false',
      trustServerCertificate: process.env[`${prefix}_TRUST_CERT`] === 'true',
      enableArithAbort: true
    },
    pool: {
      max: parseInt(process.env[`${prefix}_POOL_MAX`] || '10', 10),
      min: parseInt(process.env[`${prefix}_POOL_MIN`] || '2', 10),
      idleTimeoutMillis: 30000
    },
    requestTimeout: parseInt(process.env[`${prefix}_REQUEST_TIMEOUT_MS`] || '30000', 10),
    connectionTimeout: parseInt(process.env[`${prefix}_CONNECTION_TIMEOUT_MS`] || '15000', 10)
  };
}

// Tách riêng khỏi getPool() để server.js gọi được lúc KHỞI ĐỘNG (không mở
// kết nối thật, chỉ kiểm tra biến môi trường có điền hay chưa) — trước đây
// lỗi "thiếu cấu hình" chỉ lộ ra ở REQUEST ĐẦU TIÊN cần tới pool đó, không
// phải ngay lúc `npm start`/`pm2 start`.
function assertConfigured(prefix) {
  const server = process.env[`${prefix}_SERVER`];
  const database = process.env[`${prefix}_DATABASE`];
  if (!server || !database) {
    throw new Error(
      `Thiếu cấu hình kết nối cho "${prefix}" — kiểm tra .env (cần ${prefix}_SERVER, ${prefix}_DATABASE, ...)`
    );
  }
}

// options.requestTimeoutMs (bản 13.3, theo yêu cầu người dùng — Forecast
// Post/Top 200 Sale VẪN báo "Timeout: Request failed to complete in
// 90000ms" dù đã nới chỉ số chung qua biến môi trường DWH_REQUEST_TIMEOUT_MS
// ở các bản trước — cách CŨ phụ thuộc server tự sửa .env + restart ĐÚNG
// (dễ quên/lệch giữa nhiều tiến trình pm2 cluster), KHÔNG chắc chắn bằng
// code) — mở 1 pool KẾT NỐI RIÊNG (cùng server/database/thông tin đăng
// nhập của `prefix`, CHỈ khác requestTimeout) cho 2 báo cáo nặng này, viết
// CỨNG trong code — không phụ thuộc operator nhớ sửa/khôi phục đúng biến
// môi trường. Cache theo `${prefix}::${requestTimeoutMs}` — KHÔNG đụng gì
// tới pool 'DWH' dùng chung cho mọi báo cáo khác (timeout 30s mặc định
// vẫn áp dụng y hệt cho chúng, tránh 1 báo cáo treo lâu chiếm connection
// pool ảnh hưởng người khác). options.poolMax (mặc định theo
// `${prefix}_POOL_MAX`, giống pool thường) — ĐỂ NHỎ cho pool riêng này
// (xem 2 nơi gọi) vì chỉ phục vụ đúng 2 báo cáo nặng, không cần nhiều kết
// nối song song như pool chung — tránh cộng dồn quá nhiều kết nối idle
// tới cùng 1 server CSDL (phát hiện qua review độc lập).
async function getPool(prefix, options = {}) {
  const { requestTimeoutMs, poolMax, acquireTimeoutMs } = options;
  // SỬA LỖI THẬT (phát hiện qua review độc lập) — cacheKey TRƯỚC ĐÂY chỉ
  // tính theo requestTimeoutMs, bỏ qua poolMax — 1 lượt gọi SAU NÀY lỡ
  // truyền poolMax mà QUÊN requestTimeoutMs sẽ trùng cacheKey với pool
  // 'DWH' DÙNG CHUNG cho hàng chục báo cáo khác, khiến pool CHUNG đó bị
  // tạo với max/min NHỎ của lượt gọi lỡ tay đó (ai gọi getPool('DWH')
  // trước tiên "thắng", mọi lượt gọi sau chỉ lấy lại đúng pool đã tạo) —
  // gộp ĐỦ cả 2 tuỳ chọn vào cacheKey để không bao giờ trùng với pool mặc
  // định hay giữa 2 cấu hình khác nhau.
  const cacheKey = (requestTimeoutMs || poolMax || acquireTimeoutMs)
    ? `${prefix}::${requestTimeoutMs || ''}::${poolMax || ''}${acquireTimeoutMs ? `::${acquireTimeoutMs}` : ''}`
    : prefix;
  if (!pools.has(cacheKey)) {
    assertConfigured(prefix);
    const config = buildConfig(prefix);
    if (requestTimeoutMs) config.requestTimeout = requestTimeoutMs;
    if (poolMax) config.pool = { ...config.pool, max: poolMax, min: 0 };
    // Hết kết nối thì xếp hàng chờ tối đa bấy lâu (mặc định của thư viện là 30 giây rồi báo lỗi).
    if (acquireTimeoutMs) config.pool = { ...config.pool, acquireTimeoutMillis: acquireTimeoutMs };
    // require() TRỄ (trong hàm, không phải đầu file) — lib/systemLog.js
    // cũng require('../db'), require() ở đầu file 2 bên sẽ vòng lặp lẫn
    // nhau lúc NẠP MODULE — xem chú thích y hệt ở etl/db.js.
    const { logInfo, logError } = require('./lib/systemLog');
    const promise = new sql.ConnectionPool(config)
      .connect()
      .then(pool => {
        logInfo(`✅ Đã kết nối [${cacheKey}]: ${config.server}:${config.port} - ${config.database}`);
        return pool;
      })
      .catch(err => {
        pools.delete(cacheKey);
        logError(`⛔ Lỗi kết nối [${cacheKey}]: ${err.message}`);
        throw err;
      });
    pools.set(cacheKey, promise);
  }
  return pools.get(cacheKey);
}

// Đóng hết pool ĐANG MỞ — gọi lúc tắt tiến trình (SIGTERM/SIGINT, xem
// lib/processGuards.js) để không bỏ dở transaction/kết nối giữa chừng khi
// PM2 reload/stop. Bỏ qua pool nào chưa từng kết nối/đã đóng.
async function closeAll() {
  for (const [, poolPromise] of pools) {
    try {
      const pool = await poolPromise;
      await pool.close();
    } catch {
      // đã đóng hoặc chưa từng kết nối thành công — bỏ qua
    }
  }
  pools.clear();
}

module.exports = { sql, getPool, closeAll, assertConfigured };
