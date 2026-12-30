// lib/voucherRedeemService.js — API check/redeem cho app "HCRC Voucher
// Redemption" (xem deploy/api/api-voucher-check-redeem.md) — api-server đóng vai trò
// "Core API" mà tài liệu app đó gọi tới, đọc/ghi TRỰC TIẾP bảng thật của
// DSMART16 (Live) — KHÔNG qua Data Warehouse.
//
// Bảng/cột CỐ ĐỊNH trong code (PMCRDINF: CARD_ID/BARCODE/VALUE_AMT/BAL_AMT/
// STATUS/DUE_DATE/ISS_DATE/STK_ID — xem hướng_dẫn_báo_cáo.md mục 13, đã xác
// nhận với người dùng: STATUS=1 là CHƯA thu hồi, STATUS=0/khác 1 là ĐÃ thu
// hồi) — KHÔNG cấu hình linh hoạt qua UI như RealtimeEndpointDefs/
// RealtimeWriteEndpointDefs, vì hợp đồng JSON của app voucher đã cố định sẵn
// theo tài liệu app đó, không cần tổng quát hoá. Chỉ CHỌN NGUỒN (api.
// DataSources nào trỏ DSMART16 Live) là cấu hình được.
//
// NHIỀU cấu hình (bản 9.59, theo yêu cầu người dùng — nhiều máy chủ DSMART
// khác nhau, vd thêm chi nhánh "Fuji") — api.VoucherSettings giờ là DANH
// SÁCH (khoá ConfigKey, xem api-db/schema.sql + routes/admin/voucherSettings.js),
// không còn 1 dòng duy nhất. checkVoucher()/redeemVoucher() nhận thêm
// `configKey` (mặc định 'default' — ĐÚNG hành vi cũ, app hiện tại gọi
// /vouchers/check|redeem KHÔNG kèm configKey không cần đổi gì) — xem
// routes/v1/vouchers.js cho cách URL ánh xạ sang configKey.
//
// KHÔNG có local cache/hàng đợi retry như tài liệu app gốc mô tả (app đó có
// DB riêng + Core API riêng) — ở đây api-server LÀ nguồn duy nhất, mỗi lượt
// check/redeem đọc/ghi thẳng DSMART16, mất kết nối thì báo lỗi ngay (đã xác
// nhận với người dùng, không xây hàng đợi đồng bộ lại).
//
// redeemVoucher() CHỈ đổi STATUS (như quyết định cũ ở mục 13, KHÔNG ghi
// PMCRDRCV) — nhưng PMCRDINF không có cột "ngày đã dùng", nên ghi thêm 1
// dòng vào api.VoucherRedemptions (bảng CỦA HCRC, không đụng schema DSMART16)
// để giữ mốc thời gian — nguồn DUY NHẤT cho phần "đã dùng" của báo cáo
// voucher (bc-voucher.md khối C). Xác nhận với người dùng: hiện tại CHỈ CÓ 1
// kênh redeem (app này).
//
// KEY_COL = CARD_ID, KHÔNG phải BARCODE (bản 9.19, SỬA LỖI THẬT phát hiện
// qua báo cáo người dùng — tra trực tiếp DSMART16 bằng SSMS): cột BARCODE
// của PMCRDINF THƯỜNG RỖNG trên dữ liệu thật, tra theo cột này khiến MỌI
// voucher hợp lệ đều báo "INVALID — không tồn tại" dù voucher có thật và đã
// dùng/còn hạn. Mã quét ra từ máy quét/camera của app cũng KHÔNG khớp thẳng
// CARD_ID lưu trong CSDL — LUÔN thừa đúng 1 ký tự 'C' ở đầu (xác nhận thật
// với người dùng: mã quét "CE34000089252" nhưng CARD_ID lưu là
// "E34000089252") — normalizeCardId() bên dưới LUÔN bỏ ký tự này (không chỉ
// thử khi không khớp — đúng theo yêu cầu người dùng), áp dụng CẢ cho
// checkVoucher() lẫn redeemVoucher(), để 2 hàm không bao giờ lệch nhau (vd
// check báo "còn dùng được" nhưng redeem lại báo "không tìm thấy").
const { sql, getPool } = require('../db');
const { getPoolForDataSource } = require('./dataSourcePool');
const { expiryMoment, isExpired, vnToday, NOT_EXPIRED_SQL } = require('./voucherExpiry');

const TABLE = 'PMCRDINF';
const KEY_COL = 'CARD_ID';
const STATUS_COL = 'STATUS';
const USED_VALUE = 0; // đã xác nhận: 0 = đã thu hồi/đã dùng, 1 = chưa thu hồi
const UNUSED_VALUE = 1;

// Vì sao voucher có thật mà không dùng được (bản 14.97, người dùng chốt 25/12/2026: chỉ trạng thái 1, còn hạn mới được dùng). Trả null nếu
// dùng được. Đã dùng xét trước hết hạn: đối tác gọi lại voucher vừa thu hồi thì luôn nhận "đã dùng".
function blockReason(row) {
  if (row[STATUS_COL] === null || Number(row[STATUS_COL]) !== UNUSED_VALUE) {
    return row[STATUS_COL] !== null && Number(row[STATUS_COL]) === USED_VALUE ? 'USED' : 'NOT_ACTIVE';
  }
  return isExpired(row.DUE_DATE) ? 'EXPIRED' : null;
}
const BLOCK_MESSAGES = {
  EXPIRED: 'Voucher da het han su dung.',
  NOT_ACTIVE: 'Voucher khong o trang thai duoc su dung.'
};

// LUÔN bỏ đúng 1 ký tự 'C'/'c' đầu nếu mã quét bắt đầu bằng ký tự đó (theo
// yêu cầu người dùng, bản 9.19) — mã còn lại mới là CARD_ID thật khớp CSDL.
function normalizeCardId(code) {
  return /^[Cc]/.test(code) ? code.slice(1) : code;
}

class ConfigError extends Error {}
class NotFoundError extends Error {}

// STATUS đã đổi thật (không lùi lại được) nhưng KHÔNG ghi được dòng vào
// api.VoucherRedemptions (mất kết nối CSDL ADMIN đúng lúc, timeout...) — xem
// redeemVoucher() bên dưới. Đây LÀ tình huống "Core đã xác nhận thu hồi
// THÀNH CÔNG nhưng hệ thống ghi nhận cục bộ bị lỗi" mà tài liệu app voucher
// gốc mô tả (mục mã lỗi 500) — route (routes/v1/vouchers.js) bắt riêng lớp
// này để trả đúng cảnh báo "KHÔNG quét lại mã này", KHÔNG để rơi vào lỗi
// 500 chung chung.
class RedeemAuditFailedError extends Error {
  constructor(message, { barcode, transNum, valueAmt, redeemedAt }) {
    super(message);
    this.barcode = barcode;
    this.transNum = transNum;
    this.valueAmt = valueAmt;
    this.redeemedAt = redeemedAt;
  }
}

// configKey (bản 9.59, theo yêu cầu người dùng — nhiều máy chủ DSMART khác
// nhau, vd "Fuji") — mặc định 'default' (đúng cấu hình DUY NHẤT trước đây,
// hành vi KHÔNG đổi cho đối tác hiện tại gọi /vouchers/check|redeem không
// kèm :configKey) — xem api-db/schema.sql api.VoucherSettings.
async function loadDataSourceId(configKey) {
  const adminPool = await getPool('ADMIN');
  const result = await adminPool.request().input('configKey', sql.VarChar(50), configKey)
    .query('SELECT DataSourceId FROM api.VoucherSettings WHERE ConfigKey = @configKey');
  if (!result.recordset.length) {
    throw new ConfigError(`Không tìm thấy cấu hình Voucher "${configKey}" — kiểm tra lại đường dẫn gọi API hoặc vào api-admin → "Cấu hình Voucher" tạo cấu hình này`);
  }
  const dataSourceId = result.recordset[0].DataSourceId;
  if (!dataSourceId) {
    throw new ConfigError(`Chưa cấu hình Nguồn dữ liệu cho Voucher ("${configKey}") — vào api-admin → "Cấu hình Voucher" chọn đúng Nguồn dữ liệu trỏ DSMART16 (Live)`);
  }
  return dataSourceId;
}

// yyMMddHHmmss (giờ UTC — cùng mốc với RedeemedAt lưu ở
// api.VoucherRedemptions, DEFAULT SYSUTCDATETIME()) + 6 ký tự ngẫu nhiên viết
// hoa — api-server tự sinh, KHÔNG phải số giao dịch thật của DSMART16 (không
// ghi PMCRDRCV, xem chú thích đầu file).
function generateTransNum(date) {
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${pad(date.getUTCFullYear() % 100)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `${stamp}${suffix}`;
}

async function fetchByCardId(pool, cardId) {
  const result = await pool.request()
    .input('cardId', sql.NVarChar(24), cardId)
    .query(`SELECT TOP 1 CARD_ID, BARCODE, VALUE_AMT, BAL_AMT, ${STATUS_COL}, DUE_DATE, ISS_DATE, STK_ID FROM ${TABLE} WHERE ${KEY_COL} = @cardId`);
  return result.recordset[0];
}

// Đọc trạng thái 1 voucher — KHÔNG làm thay đổi gì (chỉ SELECT). Trả
// {canRedeem, status: 'UNUSED'|'USED'|'INVALID', ...}.
async function checkVoucher(code, configKey = 'default') {
  const dataSourceId = await loadDataSourceId(configKey);
  const pool = await getPoolForDataSource(dataSourceId);

  const row = await fetchByCardId(pool, normalizeCardId(code));
  if (!row) {
    return { canRedeem: false, status: 'INVALID', reason: 'NOT_FOUND', message: 'Voucher khong hop le hoac khong ton tai.' };
  }
  const blocked = blockReason(row);
  if (blocked === 'USED') {
    return { canRedeem: false, status: 'USED', message: 'Voucher nay da duoc su dung. Vui long quet ma voucher khac.' };
  }
  // Dùng lại status INVALID mà app đã xử lý, chỉ thêm `reason` để phân biệt.
  if (blocked) {
    return { canRedeem: false, status: 'INVALID', reason: blocked, message: BLOCK_MESSAGES[blocked], expiryDate: expiryMoment(row.DUE_DATE) };
  }
  // voucherSerial: PMCRDINF không có cột "số serial" riêng — dùng tạm
  // CARD_ID (mã thẻ/voucher gốc, xem hướng_dẫn_báo_cáo.md mục 13). Đối
  // chiếu lại với team app nếu họ cần đúng 1 mã serial khác.
  return {
    canRedeem: true,
    status: 'UNUSED',
    voucherSerial: row.CARD_ID != null ? String(row.CARD_ID) : null,
    valueAmt: row.VALUE_AMT,
    issueDate: row.ISS_DATE,
    expiryDate: expiryMoment(row.DUE_DATE)
  };
}

// Đổi STATUS 1(chưa dùng) -> 0(đã dùng) — atomic (UPDATE...OUTPUT...WHERE,
// cùng kỹ thuật đã kiểm chứng ở lib/realtimeWriteEngine.js:runRedeem) + ghi
// api.VoucherRedemptions. Trả {result: 'redeemed'|'alreadyUsed'|'blocked'|'notFound', ...}.
//
// SỬA bản 10.15 (SỬA LỖI THẬT, báo cáo người dùng — voucher Fuji thu hồi
// LUÔN báo lỗi 500, log SQL thật: "The target table 'PMCRDINF' of the DML
// statement cannot have any enabled triggers if the statement contains an
// OUTPUT clause without INTO clause.") — SQL Server CẤM dùng `OUTPUT ...`
// (không có `INTO`) trên UPDATE/INSERT/DELETE nếu bảng đích đang có BẤT KỲ
// trigger nào đang BẬT — không liên quan tới nội dung trigger đó làm gì.
// CSDL Fuji có bật ít nhất 1 trigger trên `PMCRDINF` (CSDL HCRC gốc không
// có, nên trước đây chưa từng gặp lỗi này). Khắc phục: đổi sang `OUTPUT ...
// INTO @bảng_biến_tạm` — quy tắc trên CHỈ áp dụng cho OUTPUT trả THẲNG ra
// client, KHÔNG áp dụng khi ghi vào 1 bảng biến tạm, nên né được giới hạn
// hoàn toàn mà KHÔNG cần biết/đổi gì về trigger phía Fuji. Kiểu dữ liệu 2
// cột tạm (`DECIMAL(18,2)`/`NVARCHAR(50)`) khớp ĐÚNG kiểu cột đích cuối
// cùng ở `api.VoucherRedemptions` (xem INSERT bên dưới) — không mất thêm
// độ chính xác nào so với trước.
async function redeemVoucher(barcode, consumerId, configKey = 'default') {
  const dataSourceId = await loadDataSourceId(configKey);
  const pool = await getPoolForDataSource(dataSourceId);
  const cardId = normalizeCardId(barcode); // mã THẬT khớp CARD_ID — barcode gốc (có thể còn 'C' đầu) chỉ giữ lại để ghi log/đối soát

  const now = new Date();
  const updateResult = await pool.request()
    .input('cardId', sql.NVarChar(24), cardId)
    .input('usedValue', sql.Int, USED_VALUE)
    .input('unusedValue', sql.Int, UNUSED_VALUE)
    .input('vnToday', sql.VarChar(8), vnToday(now))
    .query(`
      DECLARE @Updated TABLE (ValueAmt DECIMAL(18,2), StkId NVARCHAR(50));
      UPDATE ${TABLE} SET ${STATUS_COL} = @usedValue
      OUTPUT INSERTED.VALUE_AMT, INSERTED.STK_ID INTO @Updated
      WHERE ${KEY_COL} = @cardId AND ${STATUS_COL} = @unusedValue AND ${NOT_EXPIRED_SQL};
      SELECT ValueAmt, StkId FROM @Updated;
    `);

  if (updateResult.recordset.length > 0) {
    const { ValueAmt, StkId } = updateResult.recordset[0];
    const transNum = generateTransNum(now);
    const redeemedAt = now.toISOString();

    // STATUS đã đổi thật ở trên (không lùi lại được) — bước ghi audit này là
    // CSDL/kết nối KHÁC (pool 'ADMIN', xem chú thích đầu file). Không có
    // giao dịch chung bao trùm được cả 2 (2 máy chủ SQL Server khác nhau).
    // Thử lại vài lần để thu hẹp cửa sổ rủi ro (mất kết nối tạm thời) trước
    // khi coi là thất bại thật — mất dòng audit nghĩa là mất mốc "ngày đã
    // dùng" DUY NHẤT của voucher này (PMCRDINF không có cột này).
    const INSERT_RETRY_ATTEMPTS = 3;
    let lastErr;
    for (let attempt = 1; attempt <= INSERT_RETRY_ATTEMPTS; attempt++) {
      try {
        const adminPool = await getPool('ADMIN');
        await adminPool.request()
          .input('cardId', sql.VarChar(24), cardId)
          .input('stkId', sql.VarChar(50), StkId != null ? String(StkId) : null)
          .input('valueAmt', sql.Decimal(18, 2), ValueAmt)
          .input('transNum', sql.VarChar(50), transNum)
          .input('consumerId', sql.Int, consumerId || null)
          .input('configKey', sql.VarChar(50), configKey)
          .query(`
            INSERT INTO api.VoucherRedemptions (Barcode, StkId, ValueAmt, TransNum, ConsumerId, ConfigKey)
            VALUES (@cardId, @stkId, @valueAmt, @transNum, @consumerId, @configKey)
          `);
        return { result: 'redeemed', transNum, valueAmt: ValueAmt, redeemedAt };
      } catch (err) {
        lastErr = err;
        if (attempt < INSERT_RETRY_ATTEMPTS) await new Promise(r => setTimeout(r, 200 * attempt));
      }
    }

    console.error(`🚨 [voucher] STATUS đã đổi thật cho CARD_ID "${cardId}" (mã quét gốc "${barcode}", transNum ${transNum}) NHƯNG ghi api.VoucherRedemptions thất bại sau ${INSERT_RETRY_ATTEMPTS} lần thử — mất mốc thời gian đã dùng, cần đối soát tay. Lỗi gốc: ${lastErr.message}`);
    throw new RedeemAuditFailedError(
      'Voucher đã được xác nhận thu hồi THÀNH CÔNG nhưng hệ thống ghi nhận cục bộ bị lỗi. KHÔNG quét lại mã này — vui lòng báo quản trị viên để đối soát thủ công.',
      { barcode: cardId, transNum, valueAmt: ValueAmt, redeemedAt }
    );
  }

  // Không đổi dòng nào: phân biệt không tồn tại (404), hết hạn hoặc trạng thái không dùng được, và đã dùng từ trước (idempotent/race thua,
  // không báo lỗi 500).
  const row = await fetchByCardId(pool, cardId);
  if (!row) return { result: 'notFound' };
  const blocked = blockReason(row);
  if (blocked && blocked !== 'USED') return { result: 'blocked', reason: blocked, message: BLOCK_MESSAGES[blocked] };
  return { result: 'alreadyUsed' };
}

/** Kết nối DSMART16 (Live) của cấu hình voucher, chỉ dùng để đọc. */
const getVoucherPool = async (configKey = 'default') => getPoolForDataSource(await loadDataSourceId(configKey));

module.exports = { getVoucherPool, fetchByCardId, blockReason, normalizeCardId, checkVoucher, redeemVoucher, ConfigError, NotFoundError, RedeemAuditFailedError };
