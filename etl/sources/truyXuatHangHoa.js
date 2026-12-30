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
const { startOfCurrentMonthUTC } = require('../lib/tableSyncEngine');
const { lastClosedMonth } = require('../lib/closedMonthReconcile');

const CONNECTOR_KEY = 'truyXuatHangHoa';
const VIEW_NAME = 'dbo.V_HCRC_TRUYXUAT_HANGHOA';
const WATCHLIST_BATCH_SIZE = 200;
const RESCAN_LOOKBACK_DAYS = 7;
// WINDOW_DAYS (bản 14.30, SỬA LỖI THẬT phát hiện trên production —
// job "Lịch sử (DSMART16_EOM)" FAILED "Maximum call stack size exceeded"
// ngay sau khi admin chạy resyncTruyXuatHangHoaWatermark.js --confirm) —
// NGUYÊN NHÂN: extract() TRƯỚC ĐÂY quét 1 LẦN DUY NHẤT, KHÔNG giới hạn
// trên, kể từ watermark (`WORK_DATE >= @since`) — khi watermark = EPOCH
// (reset về 1970), câu SQL cố quét NGUYÊN 8 năm lịch sử (2018-2026) ×
// toàn bộ watchlist TRONG 1 LẦN, trả về hàng trăm nghìn dòng bill-level —
// rồi `rows.push(...result.recordset)` (spread operator) TRÀN NGĂN XẾP vì
// gọi push() với HÀNG TRĂM NGHÌN tham số cùng lúc (V8 giới hạn số tham số
// 1 lời gọi hàm, KHÔNG phải đệ quy thật — "Maximum call stack size
// exceeded" dễ gây hiểu nhầm là lỗi đệ quy).
//
// SỬA 2 PHẦN:
// 1. KHÔNG còn `rows.push(...result.recordset)` — thay bằng vòng lặp
//    `for...of` (an toàn với MỌI kích thước mảng, không giới hạn tham số).
// 2. extract() tự chia CỬA SỔ: mỗi lượt gọi chỉ đọc tối đa WINDOW_DAYS ngày. Còn cửa sổ chưa đọc thì trả `hasMore: true`, bộ lập lịch
//    (jobs/scheduler.js) chạy tiếp ngay cửa sổ sau cho tới khi bắt kịp (bản 16.1). Trước đó mỗi lượt cron chỉ được 1 cửa sổ và lại đếm từ năm
//    1970, nên job Lịch sử (1 lượt/đêm) cần khoảng 59 đêm mới tới năm nay: mã mới thêm không có bill nào trên báo cáo (sự cố 28/12/2026).
//    Bản 16.5: lấy năm gần nhất TRƯỚC rồi lùi dần về năm cũ. Trước đó đọc từ năm cũ lên nên tháng vừa qua về sau cùng (người dùng báo 30/12/2026).
const WINDOW_DAYS = 365;
// Mốc "chưa từng chạy", hoặc vừa đặt lại để lấy lịch sử cho mã mới (routes/admin/truyXuatHangHoaTargets.js). extract() tự nâng lên historyStart().
const EPOCH = new Date('1970-01-01T00:00:00Z');
// Mốc của job Lịch sử cũ hơn chừng này so với tháng đã đóng gần nhất thì coi như phải lấy lại bill cũ, cũng lấy từ gần về xa.
const STALE_DAYS = 62;

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfTomorrowVn = (now) => new Date((Math.floor((now.getTime() + 7 * 60 * 60 * 1000) / DAY_MS) + 1) * DAY_MS);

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

// Ngày sớm nhất nguồn có số: DSMART16_EOM là bảng tháng STRANS_YYYYMM cũ nhất, DSMART16 chỉ giữ tháng đang mở (lùi thêm 1 tháng cho lúc chưa chốt sổ).
// Không đọc được tên bảng tháng nào thì lấy DEFAULT_HISTORY_START.
const DEFAULT_HISTORY_START = new Date('2018-01-01T00:00:00Z');
async function historyStart(srcPool, isMonthEndDb, now) {
  if (!isMonthEndDb) return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const [row] = (await srcPool.request().query(
    "SELECT MIN(SUBSTRING(name, 8, 6)) AS Thang FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]'"
  )).recordset;
  const month = String((row && row.Thang) || '');
  const first = new Date(`${month.slice(0, 4)}-${month.slice(4, 6)}-01T00:00:00Z`);
  return Number.isNaN(first.getTime()) || first > now ? DEFAULT_HISTORY_START : first;
}

// Đoạn ngày cần đọc ở lượt này của job Lịch sử. Mốc đồng bộ (`synced`) = đã đọc tới ngày nào; `readBackTo` = đang lùi dở tới ngày nào, null = không còn gì để lùi.
function monthEndWindow({ synced, readBackTo, start, limit }) {
  const back = (to) => {
    const from = new Date(Math.max(to.getTime() - WINDOW_DAYS * DAY_MS, start.getTime()));
    return { from, to, syncedTo: limit, readBackTo: from > start ? from : null };
  };
  if (!readBackTo && limit - synced > STALE_DAYS * DAY_MS) return back(limit); // chưa chạy lần nào, hoặc vừa thêm mã hàng mới
  if (readBackTo && synced >= limit) return back(readBackTo);
  // Đã đủ bill cũ, hoặc tháng mới vừa đóng trong lúc đang lùi dở: đọc phần mới trước, chỗ đang lùi giữ nguyên.
  const from = new Date(synced.getTime() - RESCAN_LOOKBACK_DAYS * DAY_MS);
  const to = new Date(Math.min(from.getTime() + WINDOW_DAYS * DAY_MS, limit.getTime()));
  return { from, to, syncedTo: to, readBackTo };
}

async function extract(srcPool, lastSyncedAt, readBackTo = null) {
  const watchlist = await loadWatchlist();
  if (!watchlist.length) return []; // CHƯA ai khai mã hàng nào -> không quét DSMART16, tránh tải thừa.

  // Job Lịch sử (bản 14.93): DSMART16_EOM có số của tháng đang mở nhưng thiếu và không chắc cập nhật bill huỷ, nên chỉ đọc các tháng đã đóng, giống cờ
  // ExcludeCurrentMonth của job Type='table'. Tháng đang mở do job Live đọc.
  const [{ Ten: dbName }] = (await srcPool.request().query('SELECT DB_NAME() AS Ten')).recordset;
  const isMonthEndDb = /_EOM$/i.test(String(dbName).trim());
  const now = new Date();
  const start = await historyStart(srcPool, isMonthEndDb, now);
  const synced = lastSyncedAt && lastSyncedAt > EPOCH ? lastSyncedAt : EPOCH;
  // Job Live (bản 14.97): lấy cả bill HÔM NAY. Cận trên KHÔNG gồm chính nó và so theo ngày, nên phải là ngày mai theo giờ Việt Nam. Trước đây dùng `now`, thành "chỉ
  // tới hết hôm qua", trong khi báo cáo mặc định xem hôm nay nên mở ra luôn trống. Mốc đồng bộ vẫn không vượt giờ hiện tại (runSync.js:applyWatermarkSafetyLag()),
  // và lượt nào cũng đọc lùi RESCAN_LOOKBACK_DAYS ngày nên bill phát sinh thêm trong ngày được ghi đè đúng dòng cũ, không tạo dòng trùng.
  let window;
  if (isMonthEndDb) {
    const limit = startOfCurrentMonthUTC(now, false);
    window = monthEndWindow({ synced, readBackTo, start, limit });
    window.hasMore = window.syncedTo < limit || !!window.readBackTo;
  } else {
    const to = startOfTomorrowVn(now);
    window = { from: new Date(Math.max(synced.getTime(), start.getTime()) - RESCAN_LOOKBACK_DAYS * DAY_MS), to, syncedTo: to, readBackTo: null, hasMore: false };
  }
  const { from: effectiveSince, to: scanUntil } = window;
  // Đọc thêm cả tháng đã chốt sổ gần nhất, để soát bill đã huỷ (bản 16.8, lib/closedMonthReconcile.js).
  const closed = isMonthEndDb ? lastClosedMonth(now) : null;

  const rows = [];
  for (const batch of chunk(watchlist, WATCHLIST_BATCH_SIZE)) {
    const request = srcPool.request();
    request.input('since', sql.Date, effectiveSince);
    request.input('until', sql.Date, scanUntil);
    if (closed) request.input('thangTu', sql.Date, closed.from).input('thangDen', sql.Date, closed.to);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaThucThe, STK_ID, MaHang, MaHangHienThi, TenHang, MaNganhHang, TenNganhHang,
             SoBill, WORK_DATE, TransCode, CardId, SoLuong, GiaTri
      FROM ${VIEW_NAME}
      WHERE MaHangHienThi IN (${placeholders.join(',')}) AND ((WORK_DATE >= @since AND WORK_DATE < @until)${closed ? ' OR (WORK_DATE >= @thangTu AND WORK_DATE < @thangDen)' : ''})
    `);
    // KHÔNG dùng `rows.push(...result.recordset)` (spread) — xem chú
    // thích WINDOW_DAYS ở đầu file, đây chính là dòng gây "Maximum call
    // stack size exceeded" trên production khi watchlist/dải ngày lớn.
    // Vòng lặp for...of an toàn với MỌI kích thước mảng.
    for (const row of result.recordset) rows.push(row);
  }
  // UpdatedAt (BẮT BUỘC theo hợp đồng của jobs/runSync.js:runCustomJob() —
  // dùng để tính watermark mới, KHÔNG phải 1 trường thật của VIEW nguồn)
  // = WORK_DATE — chính là lý do cần RESCAN_LOOKBACK_DAYS ở trên (cột NGÀY
  // không đủ để biết CHẮC CHẮN đã quét hết đúng 1 ngày hay chưa khi còn
  // đang DIỄN RA trong ngày đó).
  for (const r of rows) r.UpdatedAt = r.WORK_DATE;
  // Trả về { rows, maxUpdatedAt, hasMore } (bản 14.30, xem hợp đồng mở rộng ở
  // jobs/runSync.js:runCustomJob()) thay vì mảng thô — ÉP watermark tiến
  // ĐÚNG hết `scanUntil` dù cửa sổ này KHÔNG có bill nào (watchlist chưa
  // từng bán trong đúng khoảng ngày đó) — thiếu bước ép này, job sẽ LẶP
  // LẠI MÃI MÃI đúng 1 cửa sổ trống, không bao giờ tiến tới cửa sổ kế
  // tiếp (watermark chỉ tiến theo WORK_DATE của dòng dữ liệu THẬT, không
  // theo "đã quét xong tới đâu").
  // doiSoat (bản 14.93): bill bị huỷ sau khi đã đồng bộ thì biến mất khỏi VIEW, runSync.js dựa vào đây để xoá dòng cũ khỏi kho dữ liệu. Chỉ xét
  // mã hàng đang theo dõi: mã đã bỏ khỏi danh sách thì không đọc nữa, không phải đã huỷ.
  const watched = new Set(watchlist.map(code => code.toUpperCase()));
  const belongs = (dims) => watched.has(String(dims.MaHangHienThi || '').trim().toUpperCase());
  return {
    rows, maxUpdatedAt: window.syncedTo, readBackTo: window.readBackTo, hasMore: window.hasMore,
    doiSoat: isMonthEndDb ? null : { from: effectiveSince, to: scanUntil, belongs },
    thangDong: closed ? { ...closed, belongs } : null
  };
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
