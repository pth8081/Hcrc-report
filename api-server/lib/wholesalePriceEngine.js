// lib/wholesalePriceEngine.js — Ghi/xoá giá bán buôn (CSPRICE) hộ đối tác
// "Hệ thống Văn phòng số HCRC (HCC)", qua 3 endpoint routes/v1/wholesalePrice.js
// (/wholesale-price/apply, /wholesale-price/delete, /ping) — thay cho việc
// đối tác tự kết nối SQL Server trực tiếp xuống HO (DSmart16) VÀ từng siêu
// thị như trước (xem Yeu-Cau-API-Gia-Ban-Buon-DSmart*.docx, đối tác cung
// cấp). LUÔN ghi/xoá CẢ HO lẫn đúng các siêu thị trong storeScope — HO
// KHÔNG phụ thuộc storeScope (theo xác nhận người dùng, vì tài liệu gốc mô
// tả hệ thống cũ ghi CẢ HO lẫn fan-out từng siêu thị, không phụ thuộc lựa
// chọn phạm vi siêu thị nào).
//
// Câu lệnh SQL ghi CSPRICE (cột/giá trị cố định TYPE='04'/VAT_INCL=1/
// STATUS=1, cách tra đơn vị/hệ số quy đổi/mã thuế từ SKU_DEF) lấy NGUYÊN
// VĂN từ "Tham Khảo: Câu Lệnh SQL Ghi Vào CSPRICE" do đối tác cung cấp —
// KHÔNG tự đoán cột/giá trị. CHỈ thêm lớp an toàn OUTPUT...INTO (xem dưới).
//
// OUTPUT INSERTED.../DELETED... KHÔNG dùng INTO ngay ra client — SQL Server
// CẤM cú pháp này nếu bảng đích đang có BẤT KỲ trigger nào đang bật (lỗi
// thật đã gặp ở lib/voucherRedeemService.js bản 10.15: "The target table
// ... cannot have any enabled triggers if the statement contains an OUTPUT
// clause without INTO clause" — CSDL 1 vài siêu thị CÓ bật trigger trên
// bảng vận hành dù CSDL gốc không có). CSPRICE là bảng ERP/DSmart gốc của
// TỪNG siêu thị, không có cách nào biết trước siêu thị nào có trigger —
// LUÔN dùng `OUTPUT ... INTO @bảng_biến_tạm` vô điều kiện để né giới hạn
// này hoàn toàn, giống đúng cách đã sửa ở voucherRedeemService.js/
// realtimeWriteEngine.js, KHÔNG đổi ý nghĩa dữ liệu so với SQL gốc đối tác
// gửi (chỉ đổi NƠI OUTPUT ghi tạm, vẫn đọc lại y hệt số dòng/khoá vừa ghi).
const { sql, getPool } = require('../db');
const { getPoolForDataSource, unreachable } = require('./dataSourcePool');
const { logWarn } = require('./systemLog');

class ValidationError extends Error {} // lỗi DO DỮ LIỆU đầu vào — 400
class SkuNotFoundError extends Error {} // lỗi DO DỮ LIỆU (skuId không có trong danh mục/thiếu dữ liệu) — 400
class StoreConfigError extends Error {} // lỗi HỆ THỐNG phía mình (chưa cấu hình nguồn dữ liệu cho siêu thị/HO) — 502
class IntegrityError extends Error {} // lỗi HỆ THỐNG (khớp nhiều hơn 1 dòng — không nên xảy ra) — 500

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HO_STORE_CODE = 'HO'; // StoreCode dành riêng cho dòng api.DataSources của HO (DSmart16 Trung Tâm)

function assertNonEmptyString(value, field, maxLen) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`Thiếu ${field}`);
  if (value.length > maxLen) throw new ValidationError(`${field} vượt quá ${maxLen} ký tự`);
  return value.trim();
}

function assertDate(value, field) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new ValidationError(`${field} phải đúng định dạng YYYY-MM-DD`);
  }
  return value;
}

function validateStoreScope(storeScope) {
  if (!storeScope || typeof storeScope !== 'object') throw new ValidationError('Thiếu storeScope');
  if (storeScope.mode !== 'ALL' && storeScope.mode !== 'SPECIFIC') {
    throw new ValidationError('storeScope.mode phải là "ALL" hoặc "SPECIFIC"');
  }
  if (!Array.isArray(storeScope.storeCodes)) throw new ValidationError('storeScope.storeCodes phải là mảng chuỗi');
  const storeCodes = storeScope.storeCodes.map(c => String(c).trim()).filter(Boolean);
  // Trước bản 14.97 chỉ ghi ở HO mà vẫn báo thành công, siêu thị không có giá.
  if (storeScope.mode === 'ALL' && !storeCodes.length) {
    throw new ValidationError('storeScope.mode là "ALL" nhưng storeCodes rỗng, phải gửi đủ Mã Siêu Thị cần áp dụng');
  }
  return { mode: storeScope.mode, storeCodes };
}

function validateApplyInput(body) {
  const custId = assertNonEmptyString(body?.custId, 'custId', 50);
  const skuId = assertNonEmptyString(body?.skuId, 'skuId', 50);
  const price = Number(body?.price);
  if (!Number.isFinite(price) || price < 0) throw new ValidationError('price phải là số không âm');
  const frDate = assertDate(body?.frDate, 'frDate');
  const toDate = assertDate(body?.toDate, 'toDate');
  if (frDate > toDate) throw new ValidationError('frDate phải <= toDate');
  const storeScope = validateStoreScope(body?.storeScope);
  return { custId, skuId, price, frDate, toDate, storeScope };
}

function validateDeleteInput(body) {
  const custId = assertNonEmptyString(body?.custId, 'custId', 50);
  const skuId = assertNonEmptyString(body?.skuId, 'skuId', 50);
  const storeScope = validateStoreScope(body?.storeScope);
  return { custId, skuId, storeScope };
}

// Bản 11.23 (theo tài liệu "Yêu Cầu API Giá Bán Buôn DSmart 2.docx" đối
// tác gửi — mục "wholesale-price/validate", thay cho endpoint
// "dealer/:custId" bản 11.22 KHÔNG đúng khuôn đối tác cần) — custIds/
// skuIds mỗi cái là mảng chuỗi, CHO PHÉP RỖNG/thiếu 1 trong 2 (đối tác có
// thể chỉ cần kiểm tra riêng custId hoặc riêng skuId 1 lượt), nhưng PHẢI
// có ÍT NHẤT 1 mã ở 1 trong 2 mảng — gọi mà cả 2 rỗng không có ý nghĩa gì.
//
// SỬA giới hạn 500 → 2000 → 10000 (01/12/2026, lỗi thật production —
// đối tác "hws.hcrc.vn" gửi 1 lượt validate cho file Excel tải lên có
// nhiều hơn 500 mã hàng, bị chặn "skuIds vượt quá 500 mã mỗi lượt gọi"
// ngay bước xem trước, không validate được file thật; file thật của
// người dùng ~2000 dòng — SÁT NGAY giới hạn 2000 lúc đầu, dễ vượt lại
// nếu file tăng thêm vài dòng). Giới hạn 500/2000 CŨ dựa trên giả định
// "đủ cho 1 lượt xem trước thông thường" — KHÔNG đúng với file Giá Bán
// Buôn thật (nhiều SKU hơn dự kiến, có xu hướng tăng theo thời gian).
// Nâng hẳn lên 10000 (dư nhiều so với quy mô danh mục SKU thật của hệ
// thống, vẫn còn ý nghĩa chặn nhầm gửi danh sách khổng lồ ngoài dự kiến)
// — AN TOÀN vì validateCustIds()/validateSkuIds() bên dưới CHIA LÔ câu
// truy vấn SQL (BATCH_SIZE, xem dưới) thay vì 1 câu IN(...) duy nhất —
// SQL Server giới hạn CỨNG tối đa 2100 tham số/1 lượt gọi
// (request.input), chia lô giữ mỗi câu truy vấn luôn DƯỚI xa ngưỡng đó
// bất kể MAX_VALIDATE_IDS là bao nhiêu.
const MAX_VALIDATE_IDS = 10000;
// SQL Server giới hạn CỨNG 2100 tham số/1 lượt gọi — chia lô 1000/câu
// truy vấn để luôn an toàn, không phụ thuộc MAX_VALIDATE_IDS hiện tại.
const VALIDATE_QUERY_BATCH_SIZE = 1000;
function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
function assertIdArray(value, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${field} phải là mảng chuỗi`);
  if (value.length > MAX_VALIDATE_IDS) throw new ValidationError(`${field} vượt quá ${MAX_VALIDATE_IDS} mã mỗi lượt gọi`);
  return value.map((v, i) => assertNonEmptyString(String(v), `${field}[${i}]`, 50));
}
function validateValidateInput(body) {
  const custIds = assertIdArray(body?.custIds, 'custIds');
  const skuIds = assertIdArray(body?.skuIds, 'skuIds');
  if (!custIds.length && !skuIds.length) throw new ValidationError('Thiếu custIds/skuIds — phải có ít nhất 1 mã ở 1 trong 2 mảng');
  return { custIds, skuIds };
}

// Trả { targets, missingStoreCodes } — targets LUÔN có HO ở vị trí đầu
// (StoreCode="HO", xem HO_STORE_CODE) + đúng các storeCodes tìm thấy cấu
// hình ở api.DataSources; missingStoreCodes là các storeCode KHÔNG tìm
// thấy dòng Nguồn dữ liệu tương ứng (báo lỗi riêng cho từng mã đó, không
// lẫn với lỗi ghi CSDL thật).
async function loadStoreDataSources(storeCodes) {
  const adminPool = await getPool('ADMIN');
  const codes = [HO_STORE_CODE, ...storeCodes];
  const request = adminPool.request();
  const placeholders = codes.map((code, i) => {
    request.input(`c${i}`, sql.NVarChar(50), code);
    return `@c${i}`;
  });
  const result = await request.query(`
    SELECT Id, StoreCode, Name FROM api.DataSources WHERE IsActive = 1 AND StoreCode IN (${placeholders.join(',')})
  `);
  // Name (bản 12.1, theo yêu cầu người dùng — đối tác cần biết TÊN siêu
  // thị thành công/thất bại, không chỉ mã) — lấy ĐÚNG cột "Tên" admin đã
  // đặt cho dòng "Nguồn dữ liệu" tương ứng (trang "Nguồn dữ liệu",
  // api-admin) — KHÔNG qua "Ánh xạ Điểm - STK_ID" (etl.DiemStkMapping,
  // dùng cho báo cáo rp-server) vì api-server KHÔNG có kết nối sẵn tới
  // CSDL đó — đủ dùng cho mục đích hiển thị tên cho đối tác ở đây.
  const byCode = new Map(result.recordset.map(r => [r.StoreCode, { id: r.Id, name: r.Name }]));

  if (!byCode.has(HO_STORE_CODE)) {
    throw new StoreConfigError(`Chưa cấu hình Nguồn dữ liệu cho HO (StoreCode="${HO_STORE_CODE}") ở trang "Nguồn dữ liệu"`);
  }
  const ho = byCode.get(HO_STORE_CODE);
  const targets = [{ storeCode: HO_STORE_CODE, dataSourceId: ho.id, storeName: ho.name }];
  const missingStoreCodes = [];
  for (const code of storeCodes) {
    const found = byCode.get(code);
    if (found) targets.push({ storeCode: code, dataSourceId: found.id, storeName: found.name });
    else missingStoreCodes.push(code);
  }
  return { targets, missingStoreCodes };
}

// Bản 14.83: mỗi nơi chỉ trao đổi 1 lượt cho cả việc tra SKU_DEF, ghi giá và COMMIT (trước là 4-5 lượt). Đường truyền tới các siêu
// thị khoảng 7% số lượt bị khựng 0,2-1 giây (đo 24/12/2026), mà API phải chờ nơi chậm nhất, nên càng ít lượt càng nhanh.
//   XACT_ABORT ON + ROLLBACK_ON_ERROR: lỗi giữa chừng thì huỷ cả giao dịch. Riêng XACT_ABORT không đủ: trigger dùng RAISERROR thì lô lệnh
//   vẫn chạy tiếp tới COMMIT. Không dùng THROW vì SQL Server trước 2012 không hiểu, mà phiên bản ở từng siêu thị có thể khác nhau.
//   LOCK_TIMEOUT: dòng giá đang bị phần mềm khác giữ thì báo lỗi sau 5 giây, không chờ hết 15 giây của đối tác.
const BATCH_HEADER = 'SET NOCOUNT ON; SET XACT_ABORT ON; SET LOCK_TIMEOUT 5000;';
const ROLLBACK_ON_ERROR = `BEGIN CATCH
        DECLARE @error NVARCHAR(2048) = ERROR_MESSAGE();
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        RAISERROR(N'%s', 16, 1, @error);
        RETURN;
      END CATCH;`;
// Dòng kết quả luôn là SELECT cuối cùng: trigger trên CSPRICE (nếu có) có thể trả thêm bảng kết quả ở trước.
const lastRow = (result) => result.recordsets[result.recordsets.length - 1][0];

// Ghi (upsert) giá bán buôn trên ĐÚNG 1 pool — trả { overwritten }. Đơn vị tính/hệ số quy đổi/mã thuế lấy từ SKU_DEF của chính nơi
// đó: đây là danh mục RIÊNG từng nơi, không tra 1 lần dùng chung.
async function applyPriceOnPool(pool, { custId, skuId, price, frDate, toDate }) {
  const result = await pool.request()
    .input('custId', sql.NVarChar(50), custId)
    .input('skuId', sql.NVarChar(50), skuId)
    .input('price', sql.Decimal(18, 2), price)
    .input('frDate', sql.VarChar(10), frDate)
    .input('toDate', sql.VarChar(10), toDate)
    .query(`
      ${BATCH_HEADER}
      IF NOT EXISTS (SELECT 1 FROM dbo.SKU_DEF WHERE SKU_ID = @skuId AND PICEUNIT IS NOT NULL AND UNITCONV IS NOT NULL AND TAX_CODE IS NOT NULL)
      BEGIN
        SELECT 'noSku' AS Outcome, 0 AS Matched;
        RETURN;
      END;
      DECLARE @Written TABLE (CustId NVARCHAR(50), SkuId NVARCHAR(50));
      DECLARE @matched INT, @outcome VARCHAR(20) = 'updated';
      BEGIN TRY
      BEGIN TRANSACTION;
      UPDATE c
      SET TYPE = '04', UNIT_SYMB = k.PICEUNIT, BASE_UNIT = k.PICEUNIT, UNITCONV = k.UNITCONV,
          LASTWSPR = c.WSPRICE, WSPRICE = @price,
          VAT_INCL = 1, TAX_CODE = k.TAX_CODE, STATUS = 1, FR_DATE = @frDate, TO_DATE = @toDate,
          MODI_DATE = GETDATE(), OPEN_DATE = GETDATE()
      OUTPUT INSERTED.CUST_ID, INSERTED.SKU_ID INTO @Written
      FROM dbo.CSPRICE c JOIN dbo.SKU_DEF k ON k.SKU_ID = @skuId -- so với tham số: 2 cột có thể khác collation
      WHERE c.CUST_ID = @custId AND c.SKU_ID = @skuId;
      SELECT @matched = COUNT(*) FROM @Written;
      IF @matched = 0 -- chưa có giá: thêm dòng mới
      BEGIN
        SET @outcome = 'inserted';
        INSERT INTO dbo.CSPRICE (CUST_ID, TYPE, SKU_ID, UNIT_SYMB, BASE_UNIT, UNITCONV, WSPRICE, VAT_INCL, TAX_CODE, OPEN_DATE, MODI_DATE, STATUS, FR_DATE, TO_DATE)
        OUTPUT INSERTED.CUST_ID, INSERTED.SKU_ID INTO @Written
        SELECT @custId, '04', @skuId, PICEUNIT, PICEUNIT, UNITCONV, @price, 1, TAX_CODE, GETDATE(), GETDATE(), 1, @frDate, @toDate
        FROM dbo.SKU_DEF WHERE SKU_ID = @skuId;
        SELECT @matched = COUNT(*) FROM @Written;
      END;
      IF @matched = 1 COMMIT TRANSACTION; ELSE ROLLBACK TRANSACTION;
      END TRY
      ${ROLLBACK_ON_ERROR}
      SELECT @outcome AS Outcome, @matched AS Matched;
    `);
  const { Outcome: outcome, Matched: matched } = lastRow(result);
  if (outcome === 'noSku') {
    throw new SkuNotFoundError(`skuId "${skuId}" không tồn tại trong SKU_DEF hoặc thiếu Đơn vị tính/Hệ số quy đổi/Mã thuế`);
  }
  if (matched !== 1) {
    throw new IntegrityError(`Ghi ${matched} dòng CSPRICE cho (custId="${custId}", skuId="${skuId}") thay vì đúng 1 dòng, đã huỷ để tránh ghi sai`);
  }
  return { overwritten: outcome === 'updated' };
}

// Xoá giá bán buôn trên ĐÚNG 1 pool — trả { alreadyGone }. Khớp 0 dòng
// KHÔNG phải lỗi (coi như đã đạt mục tiêu "không còn giá này", theo đúng
// yêu cầu đối tác).
async function deletePriceOnPool(pool, { custId, skuId }) {
  const result = await pool.request()
    .input('custId', sql.NVarChar(50), custId)
    .input('skuId', sql.NVarChar(50), skuId)
    .query(`
      ${BATCH_HEADER}
      DECLARE @Deleted TABLE (CustId NVARCHAR(50));
      DECLARE @matched INT;
      BEGIN TRY
      BEGIN TRANSACTION;
      DELETE FROM dbo.CSPRICE
      OUTPUT DELETED.CUST_ID INTO @Deleted
      WHERE CUST_ID = @custId AND SKU_ID = @skuId;
      SELECT @matched = COUNT(*) FROM @Deleted;
      IF @matched <= 1 COMMIT TRANSACTION; ELSE ROLLBACK TRANSACTION;
      END TRY
      ${ROLLBACK_ON_ERROR}
      SELECT @matched AS Matched;
    `);
  const matched = lastRow(result).Matched;
  if (matched > 1) {
    throw new IntegrityError(`Khớp ${matched} dòng CSPRICE cho (custId="${custId}", skuId="${skuId}") lúc xoá — vượt quá 1, đã huỷ để tránh xoá nhầm`);
  }
  return { alreadyGone: matched === 0 };
}

// Nơi vừa không kết nối được (bản 14.83): trong 1 phút sau đó báo lỗi ngay, không thử lại. Trước đây 1 siêu thị mất mạng làm MỌI lần
// gọi chờ đủ 10 giây rồi mới báo lỗi (log thật 08/12/2026), dù các siêu thị khác đã ghi xong từ lâu.
const UNREACHABLE_MS = 60 * 1000;
// Hết 30 giây chờ mở kết nối thì pool báo lớp TimeoutError, thuộc tính name vẫn là 'Error' nên phải xem tên lớp.
const isPoolTimeout = (err) => [err, err.originalError].some(e => e?.constructor.name === 'TimeoutError');
// Pool do chính mình đóng khi admin sửa nguồn thì không phải mất mạng.
const isPoolClosedByUs = (err) => err.code === 'ECONNCLOSED' || err.code === 'ENOTOPEN';
const isConnectionFailure = (err) => !isPoolClosedByUs(err)
  && (err instanceof sql.ConnectionError || err.code === 'ETIMEOUT' || isPoolTimeout(err));

async function runOnTarget({ storeCode, storeName, dataSourceId }, fn) {
  const down = unreachable.get(dataSourceId);
  if (down && Date.now() < down.until) {
    throw Object.assign(new Error(`Đang mất kết nối, thử lại sau ${Math.ceil((down.until - Date.now()) / 1000)} giây (${down.message})`), { isLogged: true });
  }
  try {
    const value = await fn(await getPoolForDataSource(dataSourceId));
    unreachable.delete(dataSourceId);
    return value;
  } catch (err) {
    if (isConnectionFailure(err)) {
      unreachable.set(dataSourceId, { until: Date.now() + UNREACHABLE_MS, message: err.message });
      logWarn(`⚠️  [giá bán buôn] ${storeCode} (${storeName}) không kết nối được hoặc quá thời gian chờ, tạm bỏ qua nơi này 1 phút: ${err.message}`);
      err.isLogged = true;
    }
    throw err;
  }
}

// Chạy applyPriceOnPool/deletePriceOnPool trên NHIỀU target (HO + các siêu
// thị trong storeScope) song song, best-effort — 1 target lỗi không chặn
// các target khác. Trả { results, allOk } — results theo đúng thứ tự
// targets, mỗi phần tử { storeCode, ok, overwritten?/alreadyGone?, error?, kind? }.
async function runOnAllTargets(targets, fn) {
  const settled = await Promise.allSettled(targets.map(t => runOnTarget(t, fn)));
  // Mỗi lần gọi tối đa 1 dòng log: lỗi do dữ liệu gửi lên thường giống nhau ở mọi siêu thị.
  const failed = settled.flatMap((s, i) => (s.status === 'rejected' && !s.reason.isLogged && !(s.reason instanceof SkuNotFoundError)
    ? [{ storeCode: targets[i].storeCode, message: s.reason.message }] : []));
  if (failed.length) logWarn(`⚠️  [giá bán buôn] Lỗi tại ${failed.map(f => f.storeCode).join(', ')}: ${failed[0].message}`);
  const results = settled.map((s, i) => {
    const { storeCode, storeName } = targets[i];
    if (s.status === 'fulfilled') return { storeCode, storeName, ok: true, ...s.value };
    const err = s.reason;
    const kind = (err instanceof ValidationError || err instanceof SkuNotFoundError) ? 'data' : 'system';
    return { storeCode, storeName, ok: false, error: err.message, kind };
  });
  return { results, allOk: results.every(r => r.ok) };
}

// Bản 11.23 (ĐÚNG theo tài liệu "Yêu Cầu API Giá Bán Buôn DSmart
// 2.docx" đối tác gửi, mục "wholesale-price/validate" — THAY cho
// lookupDealer() bản 11.22, sai khuôn đối tác cần) — kiểm tra HÀNG LOẠT
// custId/skuId cùng lúc, dùng lúc đối tác "xem trước file tải lên" TRƯỚC
// khi gọi apply, không còn tự mở kết nối SQL trực tiếp xuống DSMART16.
//
// custId hợp lệ = tồn tại trong dbo.DEALER VÀ BLOCK_CODE = 0 (ĐÚNG 2 điều
// kiện đối tác nêu rõ — chỉ tồn tại thôi CHƯA ĐỦ, khách bị khoá
// (BLOCK_CODE <> 0) vẫn phải báo KHÔNG hợp lệ).
// skuId hợp lệ = tồn tại trong dbo.SKU_DEF (bảng ĐÃ dùng sẵn ở
// applyPriceOnPool() — cùng 1 nguồn, không cần bảng mới).
//
// Cả 2 TRÊN ĐÚNG pool HO (DEALER/SKU_DEF là bảng CHUNG, không theo từng
// siêu thị — dùng lại NGUYÊN kết nối HO đã cấu hình sẵn cho apply/delete).
async function validateCustIds(pool, custIds) {
  const results = {};
  if (!custIds.length) return results;
  const byId = new Map();
  for (const batch of chunkArray(custIds, VALIDATE_QUERY_BATCH_SIZE)) {
    const request = pool.request();
    const placeholders = batch.map((id, i) => {
      request.input(`c${i}`, sql.NVarChar(50), id);
      return `@c${i}`;
    });
    const rows = await request.query(`SELECT CUST_ID, BLOCK_CODE FROM dbo.DEALER WHERE CUST_ID IN (${placeholders.join(',')})`);
    for (const r of rows.recordset) byId.set(r.CUST_ID, r.BLOCK_CODE);
  }
  for (const id of custIds) {
    if (!byId.has(id)) {
      results[id] = { valid: false, reason: `custId "${id}" không tồn tại trong danh mục khách hàng (DEALER)` };
    } else if (Number(byId.get(id)) !== 0) {
      results[id] = { valid: false, reason: `custId "${id}" đã bị khoá (BLOCK_CODE khác 0)` };
    } else {
      results[id] = { valid: true };
    }
  }
  return results;
}

async function validateSkuIds(pool, skuIds) {
  const results = {};
  if (!skuIds.length) return results;
  const found = new Set();
  for (const batch of chunkArray(skuIds, VALIDATE_QUERY_BATCH_SIZE)) {
    const request = pool.request();
    const placeholders = batch.map((id, i) => {
      request.input(`s${i}`, sql.NVarChar(50), id);
      return `@s${i}`;
    });
    const rows = await request.query(`SELECT SKU_ID FROM dbo.SKU_DEF WHERE SKU_ID IN (${placeholders.join(',')})`);
    for (const r of rows.recordset) found.add(r.SKU_ID);
  }
  for (const id of skuIds) {
    results[id] = found.has(id)
      ? { valid: true }
      : { valid: false, reason: `skuId "${id}" không tồn tại trong danh mục hàng hoá (SKU_DEF)` };
  }
  return results;
}

module.exports = {
  ValidationError, SkuNotFoundError, StoreConfigError, IntegrityError,
  validateApplyInput, validateDeleteInput, validateValidateInput,
  loadStoreDataSources, applyPriceOnPool, deletePriceOnPool, runOnAllTargets,
  validateCustIds, validateSkuIds,
  HO_STORE_CODE
};
