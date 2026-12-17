// sources/truyXuatHangHoa.js — Connector Type='custom' ĐẦU TIÊN thực sự
// được dùng trong dự án (xem chú thích đã thêm ở sources/_template.js) —
// cho báo cáo MỚI "Báo cáo truy xuất hàng hoá" (phòng MKT, theo yêu cầu
// người dùng 17/12/2026 — xem "bc-truy-xuat-hang-hoa.md").
//
// VÌ SAO CẦN CONNECTOR 'custom' THAY VÌ Type='table' NHƯ MỌI DOMAIN KHÁC:
// báo cáo này CHỈ cần dữ liệu của 1 DANH SÁCH MÃ HÀNG admin tự khai (xem
// `etl.TruyXuatHangHoaTargets`, quản lý qua etl-admin) — KHÔNG đồng bộ
// liên tục cho TOÀN BỘ danh mục (job Type='table' luôn đồng bộ NGUYÊN 1
// VIEW, không nhận tham số lọc nào) — nếu làm Type='table' trên VIEW
// `V_HCRC_TRUYXUAT_HANGHOA` (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết
// lập VIEW Truy xuất hàng hoá...sql"), dwh.ReportFacts sẽ phình khổng lồ —
// MỌI bill bán lẻ của TOÀN BỘ danh mục, vĩnh viễn (khác hẳn các domain
// khác vốn gộp theo NGÀY, không giữ chi tiết từng bill). Connector này tự
// đọc watchlist MỖI LƯỢT CHẠY rồi CHỈ quét đúng phạm vi mã hàng đó.
//
// KHÔNG khai `envPrefix` (xem jobs/runSync.js:runCustomJob() — ĐÃ SỬA để
// hỗ trợ nhánh này) — TÁI DÙNG thẳng "Nguồn dữ liệu" đã cấu hình sẵn qua
// etl-admin (`job.DataSourceId`, trỏ "DSMART16 - Live" hoặc "DSMART16 -
// Lịch sử (EOM)" tuỳ job — xem scripts/seedTruyXuatHangHoaSync.js, tạo 2
// job CÙNG connector này, CÙNG CustomConnectorKey, khác DataSourceId).
//
// RESCAN_LOOKBACK_DAYS=7 (mirror ĐÚNG giá trị quy ước `RescanLookbackDays`
// đã dùng cho nhiều job Type='table' khác — xem etl-db/schema.sql cột
// ExcludeCurrentMonth/RescanLookbackDays) — watermark (`lastSyncedAt`,
// tính theo WORK_DATE lớn nhất đã thấy) LÙI LẠI thêm 7 ngày mỗi lượt quét,
// KHÔNG chỉ quét đúng từ watermark — phòng đúng lớp lỗi "watermark theo
// cột NGÀY (không chắc có độ chính xác dưới-ngày) bỏ sót dữ liệu phát sinh
// THÊM trong đúng ngày watermark đã chạm tới" (xem bài học thật đã gặp ở
// `etl/jobs/pushCsPointSync.js`, domain `CRD_INFO.LAST_DATE`) — AN TOÀN vì
// ghi vào dwh.ReportFacts qua MERGE/upsert (etl/lib/upsert.js), quét lại
// cùng 1 bill nhiều lần không tạo dòng trùng.
const { sql, getPool } = require('../db');

const CONNECTOR_KEY = 'truyXuatHangHoa';
const VIEW_NAME = 'dbo.V_HCRC_TRUYXUAT_HANGHOA';
const WATCHLIST_BATCH_SIZE = 200;
const RESCAN_LOOKBACK_DAYS = 7;
// EPOCH — watermark ban đầu (chưa từng chạy, hoặc sau resync — xem
// scripts/resyncTruyXuatHangHoaWatermark.js) coi như "từ rất xa xưa", để
// nhánh tính effectiveSince bên dưới không cần phân biệt NULL riêng.
const EPOCH = new Date('1970-01-01T00:00:00Z');

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// loadWatchlist — đọc TOÀN BỘ danh sách Mã hàng admin đang theo dõi, từ
// CSDL HCRC_ETL (pool 'ADMIN' — KHÁC pool `srcPool` truyền vào extract(),
// pool đó trỏ DSMART16 Live/EOM tuỳ job).
async function loadWatchlist() {
  const adminPool = await getPool('ADMIN');
  const result = await adminPool.request().query('SELECT MaHang FROM etl.TruyXuatHangHoaTargets');
  return result.recordset.map(r => String(r.MaHang || '').trim()).filter(Boolean);
}

async function extract(srcPool, lastSyncedAt) {
  const watchlist = await loadWatchlist();
  if (!watchlist.length) return []; // CHƯA ai khai mã hàng nào -> không quét DSMART16, tránh tải thừa.

  const since = lastSyncedAt && lastSyncedAt > EPOCH ? lastSyncedAt : EPOCH;
  const effectiveSince = new Date(since.getTime() - RESCAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  const rows = [];
  for (const batch of chunk(watchlist, WATCHLIST_BATCH_SIZE)) {
    const request = srcPool.request();
    request.input('since', sql.Date, effectiveSince);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaThucThe, STK_ID, MaHang, MaHangHienThi, TenHang, MaNganhHang, TenNganhHang,
             SoBill, WORK_DATE, TransCode, CardId, SoLuong, GiaTri
      FROM ${VIEW_NAME}
      WHERE MaHangHienThi IN (${placeholders.join(',')}) AND WORK_DATE >= @since
    `);
    rows.push(...result.recordset);
  }
  // UpdatedAt (BẮT BUỘC theo hợp đồng của jobs/runSync.js:runCustomJob() —
  // dùng để tính watermark mới, KHÔNG phải 1 trường thật của VIEW nguồn)
  // = WORK_DATE — chính là lý do cần RESCAN_LOOKBACK_DAYS ở trên (cột NGÀY
  // không đủ để biết CHẮC CHẮN đã quét hết đúng 1 ngày hay chưa khi còn
  // đang DIỄN RA trong ngày đó).
  for (const r of rows) r.UpdatedAt = r.WORK_DATE;
  return rows;
}

function transform(row) {
  return {
    sourceSystem: CONNECTOR_KEY,
    domain: 'truy_xuat_hang_hoa',
    entityCode: row.MaThucThe,
    eventDate: row.WORK_DATE,
    dimensions: {
      STK_ID: row.STK_ID,
      MaHang: row.MaHang,
      MaHangHienThi: row.MaHangHienThi,
      TenHang: row.TenHang,
      MaNganhHang: row.MaNganhHang,
      TenNganhHang: row.TenNganhHang,
      SoBill: row.SoBill,
      TransCode: row.TransCode,
      CardId: row.CardId
    },
    measures: {
      SoLuong: row.SoLuong,
      GiaTri: row.GiaTri
    }
  };
}

module.exports = {
  key: CONNECTOR_KEY,
  label: 'Truy xuất hàng hoá — Chi tiết bán lẻ (DSMART16, theo watchlist)',
  domain: 'truy_xuat_hang_hoa',
  extract,
  transform
};
