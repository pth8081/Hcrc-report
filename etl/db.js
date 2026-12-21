// db.js — Quản lý nhiều connection pool MSSQL dùng chung (mỗi nguồn + Data
// Warehouse là một pool riêng, định danh bằng "prefix" đọc biến môi trường
// <PREFIX>_SERVER, <PREFIX>_DATABASE, ...). getPool("DWH") dùng cho kho dữ
// liệu; getPool(source.envPrefix) dùng cho từng nguồn — xem sources/_template.js.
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
      // Mặc định AN TOÀN cho 2 pool CỐ ĐỊNH của service này (DWH/ADMIN, khai
      // cứng trong code — KHÁC nguồn dữ liệu admin tự thêm qua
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
      max: parseInt(process.env[`${prefix}_POOL_MAX`] || '5', 10),
      min: 0,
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

// Mỗi prefix chỉ kết nối một lần — các lượt gọi getPool(prefix) sau dùng lại
// đúng promise pool đã kết nối (hoặc đang kết nối dở), giống nguyên lý getPool()
// dùng chung của vpdt-pms/server/db.js, chỉ khác là ở đây có nhiều pool song song.
async function getPool(prefix) {
  if (!pools.has(prefix)) {
    assertConfigured(prefix);
    const config = buildConfig(prefix);
    // require() TRỄ (trong hàm, không phải đầu file) — lib/systemLog.js
    // cũng require('../db'), require() ở đầu file 2 bên sẽ vòng lặp lẫn
    // nhau lúc NẠP MODULE (module.exports của bên kia chưa kịp gán xong),
    // khiến logInfo/getPool có thể undefined. require() trong hàm chỉ chạy
    // lúc GỌI THẬT (module đã nạp xong từ lâu), an toàn — Node cache theo
    // đường dẫn nên không tốn gì thêm từ lần gọi thứ 2.
    const { logInfo, logError } = require('./lib/systemLog');
    const promise = new sql.ConnectionPool(config)
      .connect()
      .then(pool => {
        logInfo(`✅ Đã kết nối [${prefix}]: ${config.server}:${config.port} - ${config.database}`);
        return pool;
      })
      .catch(err => {
        pools.delete(prefix); // cho phép thử kết nối lại ở lượt chạy sau
        logError(`⛔ Lỗi kết nối [${prefix}]: ${err.message}`);
        throw err;
      });
    pools.set(prefix, promise);
  }
  return pools.get(prefix);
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

// buildConfig xuất RIÊNG (bản mới, 21/12/2026) — cho
// jobs/dwhIndexMaintenance.js tự dựng 1 ConnectionPool RIÊNG tới CÙNG CSDL
// DWH (đọc lại đúng DWH_SERVER/DWH_DATABASE/...) nhưng với
// requestTimeout/pool.max KHÁC pool 'DWH' dùng chung (job bảo trì index có
// thể chạy nhiều phút/giờ với bảng lớn, trong khi pool 'DWH' dùng chung cho
// MỌI query báo cáo khác cần timeout ngắn để fail nhanh) — ĐÚNG nguyên tắc
// đã áp dụng ở lib/dataSourcePool.js ("requestTimeout khoá cứng lúc tạo
// pool, không đổi được sau đó" — cần pool RIÊNG cho mỗi "hồ sơ" timeout
// khác nhau, không sửa biến môi trường DWH_REQUEST_TIMEOUT_MS dùng chung).
module.exports = { sql, getPool, closeAll, assertConfigured, buildConfig };
