// lib/adhocReportEngine.js — "Báo cáo tự do" (self-service, hướng Power BI,
// xem hướng_dẫn_báo_cáo.md mục "Báo cáo tự do"): người dùng CUỐI (không
// phải admin) tự chọn Domain + trường nhóm (dimensions) + số liệu tổng hợp
// (measures, kèm hàm tổng hợp) rồi hệ thống tự dựng câu GROUP BY.
//
// KHÁC HẲN lib/reportEngine.js (definition.columns/filters do ADMIN khai
// trong DefinitionJson — nguồn tin cậy được kiểm soát): input ở ĐÂY tới
// thẳng từ request của NGƯỜI DÙNG CUỐI bất kỳ — domain/dimensionFields/
// measureFields/agg đều phải được coi là KHÔNG đáng tin và re-validate lại
// ngay trong module này (không chỉ ở route), không ghép thẳng chuỗi người
// dùng gửi lên vào SQL dưới bất kỳ hình thức nào.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, buildKhoStkIdSet, buildKhoBuIdSet, khoExclusionSql } = require('./diemStkMapping');
const { FACTS, FIELD_NAME_RE, DEDUP_PARTITION_KEY } = require('./reportEngine');
const { loadStoreScope, storeScopeConditions, SHARED_DOMAIN_RE, STORE_FIELDS } = require('./storeScope');
const { loadRevenueStores, isRevenueDomain } = require('./closedStores');

// Số dòng MẪU (mới nhất theo EventDate) dùng để dò field thật có trong 1
// Domain — KHÔNG quét toàn bộ Domain (có thể hàng triệu dòng nếu bật "Giữ
// lịch sử theo ngày") để tránh chậm. Đánh đổi: field CHỈ xuất hiện ở dữ
// liệu cũ hơn 500 dòng gần nhất có thể không được liệt kê — ghi rõ trong
// hướng dẫn sử dụng, không coi là lỗi.
const FIELD_SAMPLE_SIZE = 500;

// Giới hạn số dòng KẾT QUẢ SAU GROUP BY — phòng người dùng lỡ chọn field
// gần như duy nhất mỗi dòng (cardinality cao, vd chọn nhầm 1 field định
// danh) làm query nặng bất thường, ảnh hưởng chung pool DWH (nhiều báo cáo
// khác đang dùng chung). Không phải giới hạn dữ liệu THÔ đọc vào (đó vẫn
// giới hạn qua Domain + khoảng ngày).
const MAX_RESULT_ROWS = 5000;

const AGG_SQL = { sum: 'SUM', avg: 'AVG', count: 'COUNT', min: 'MIN', max: 'MAX' };
const AGGS = Object.keys(AGG_SQL);

function assertFieldName(field, label) {
  if (typeof field !== 'string' || !FIELD_NAME_RE.test(field)) {
    throw Object.assign(new Error(`Tên field không hợp lệ (${label}): "${field}"`), { status: 400 });
  }
}

// entityCode là cột THẬT (không nằm trong Dimensions JSON) nhưng vẫn hữu
// ích để nhóm theo — cho phép chọn như 1 "dimension" đặc biệt, không cần
// JSON_VALUE.
function dimensionColumnSql(field) {
  return field === 'entityCode' ? 'EntityCode' : `JSON_VALUE(Dimensions, '$.${field}')`;
}

// Tên field có trong các dòng mẫu. Tách JSON ở đây (bản 15.7), không dùng OPENJSON: lệnh đó cần compatibility level 130, HCRC_DWH production ở mức cũ
// hơn nên trang báo lỗi "Invalid object name 'OPENJSON'".
function fieldKeys(jsonTexts) {
  const keys = new Set();
  for (const text of jsonTexts) for (const key of Object.keys(JSON.parse(text) || {})) keys.add(key);
  return [...keys].sort();
}

async function loadFieldNames(domain) {
  assertFieldName(domain, 'domain');
  const dwhPool = await getPool('DWH');
  const sample = async (column) => {
    const { recordset } = await dwhPool.request().input('domain', sql.VarChar(50), domain).query(`
      SELECT TOP (${FIELD_SAMPLE_SIZE}) ${column} AS Json
      FROM ${FACTS} WHERE Domain = @domain AND ${column} IS NOT NULL ORDER BY EventDate DESC
    `);
    return fieldKeys(recordset.map(r => r.Json));
  };
  const [dimensionFields, measureFields] = await Promise.all([sample('Dimensions'), sample('Measures')]);
  return { dimensionFields, measureFields };
}

async function discoverDomainFields(domain) {
  const fields = await loadFieldNames(domain);
  const { recordset } = await (await getPool('DWH')).request().input('domain', sql.VarChar(50), domain).query(`
    SELECT DISTINCT TOP (${FIELD_SAMPLE_SIZE}) EntityCode
    FROM ${FACTS} WHERE Domain = @domain AND EntityCode IS NOT NULL
    ORDER BY EntityCode
  `);
  return { ...fields, entityCodes: recordset.map(r => r.EntityCode) };
}

// Không tính Kho (quy tắc A1), dùng chung cho "Báo cáo tự do" và "Hỏi đáp AI". Giữ Kho ở domain đặt hàng, nhập
// hàng, tổng hợp doanh thu siêu thị và danh mục mã hàng (PMH).
const KHO_KEPT_DOMAIN_RE = /^(nhaphang_|don_dat_hang|doanhthu_tonghop|pmh_)/;
async function khoConditions(request, domain, dimensionFields) {
  if (KHO_KEPT_DOMAIN_RE.test(domain)) return [];
  const diemMapping = await loadDiemStkMapping();
  const khoStkIds = buildKhoStkIdSet(diemMapping);
  const storeField = ['STK_ID', 'StkId', 'MaChiNhanh'].find(f => dimensionFields.has(f));
  const byStore = storeField && khoExclusionSql(request, dimensionColumnSql(storeField), khoStkIds);
  // Domain "..._chinhanh": mã kho (doanh thu) hoặc BU_ID (giao dịch) nằm ở EntityCode.
  const byEntity = /_chinhanh(_thanhvien)?$/.test(domain)
    && khoExclusionSql(request, 'EntityCode', domain.startsWith('giaodich_') ? buildKhoBuIdSet(diemMapping) : khoStkIds, 'khoEntity');
  return [byStore, byEntity].filter(Boolean);
}

// Doanh thu, số giao dịch: mặc định không tính cửa hàng đã đóng cửa tới ngày cuối kỳ (quy tắc A8), như báo cáo thường.
async function closedStoreConditions(request, domain, dimensionFields, asOf) {
  const isBill = domain.startsWith('giaodich_');
  if (!isRevenueDomain(domain) && !isBill) return [];
  const stores = await loadRevenueStores({}, asOf);
  if (isBill) return [khoExclusionSql(request, 'EntityCode', stores.excludedBuIds(asOf), 'closedBu')].filter(Boolean);
  const storeField = STORE_FIELDS.find(f => dimensionFields.has(f));
  const column = storeField ? dimensionColumnSql(storeField) : 'EntityCode';
  return [khoExclusionSql(request, column, stores.excludedStkIds, 'closedStk')].filter(Boolean);
}

async function runAdhocQuery({ domain, dimensionFields = [], measures = [], dateFrom, dateTo, entityCodes = [], storeScope = null }) {
  assertFieldName(domain, 'domain');
  if (!dateFrom || !dateTo) {
    throw Object.assign(new Error('Thiếu khoảng ngày (dateFrom/dateTo)'), { status: 400 });
  }
  if (!dimensionFields.length && !measures.length) {
    throw Object.assign(new Error('Chọn ít nhất 1 trường nhóm hoặc 1 số liệu'), { status: 400 });
  }

  // KHÔNG tin field/measure client gửi lên — dò lại field THẬT của đúng
  // Domain này ngay trong request, đối chiếu trước khi ghép vào SQL.
  const { dimensionFields: validDims, measureFields: validMeasures } = await loadFieldNames(domain);
  const validDimSet = new Set([...validDims, 'entityCode']);
  const validMeasureSet = new Set(validMeasures);

  for (const field of dimensionFields) {
    assertFieldName(field, 'dimensionFields');
    if (!validDimSet.has(field)) {
      throw Object.assign(new Error(`Trường nhóm "${field}" không tồn tại trong Domain "${domain}"`), { status: 400 });
    }
  }
  for (const m of measures) {
    assertFieldName(m.field, 'measures[].field');
    if (!validMeasureSet.has(m.field)) {
      throw Object.assign(new Error(`Số liệu "${m.field}" không tồn tại trong Domain "${domain}"`), { status: 400 });
    }
    if (!AGGS.includes(m.agg)) {
      throw Object.assign(new Error(`Hàm tổng hợp không hợp lệ: "${m.agg}" (chỉ nhận ${AGGS.join('/')})`), { status: 400 });
    }
  }

  const pool = await getPool('DWH');
  const request = pool.request();
  request.input('domain', sql.VarChar(50), domain);
  request.input('dateFrom', sql.Date, dateFrom);
  request.input('dateTo', sql.Date, dateTo);

  const conditions = ['Domain = @domain', 'EventDate >= @dateFrom', 'EventDate <= @dateTo'];
  if (entityCodes.length) {
    const names = entityCodes.map((code, i) => {
      request.input(`entity${i}`, sql.NVarChar(100), String(code));
      return `@entity${i}`;
    });
    conditions.push(`EntityCode IN (${names.join(', ')})`);
  }

  conditions.push(...await khoConditions(request, domain, validDimSet));
  conditions.push(...await closedStoreConditions(request, domain, validDimSet, dateTo));
  const scope = await loadStoreScope({ __storeScope: storeScope });
  const scopeConditions = storeScopeConditions(request, scope, domain, f => validDimSet.has(f), dimensionColumnSql);
  if (scope && !scopeConditions.length && !SHARED_DOMAIN_RE.test(domain)) {
    throw Object.assign(new Error(`Dữ liệu "${domain}" không tách được theo siêu thị nên tài khoản chỉ được xem một số siêu thị không mở được.`), { status: 403 });
  }
  conditions.push(...scopeConditions);

  // Chỉ lấy đúng trường cần dùng ra trước rồi mới khử trùng và cộng (bản 15.7), không kéo theo cả nội dung JSON của từng dòng.
  const innerParts = [
    ...dimensionFields.map((f, i) => `${dimensionColumnSql(f)} AS g${i}`),
    ...measures.map((m, i) => `TRY_CONVERT(FLOAT, JSON_VALUE(Measures, '$.${m.field}')) AS m${i}`)
  ];
  const selectParts = [
    ...dimensionFields.map((f, i) => `g${i} AS [${f}]`),
    ...measures.map((m, i) => `${AGG_SQL[m.agg]}(m${i}) AS [${m.field}_${m.agg}]`)
  ];
  const where = conditions.join(' AND ');

  // Khử trùng (bản 12.27, lý do ở lib/reportEngine.js:DEDUP_PARTITION_KEY): domain có job Live và job Lịch sử cùng ghi 1 ngày thì cộng thẳng
  // sẽ tính 2 lần. Bản 15.7: khoảng ngày đang xem chỉ có 1 nguồn ghi thì không thể trùng (ràng buộc UNIQUE của bảng), bỏ bước sắp xếp này.
  const sources = await request.query(`
    SELECT TOP 2 SourceSystem FROM ${FACTS}
    WHERE Domain = @domain AND EventDate >= @dateFrom AND EventDate <= @dateTo GROUP BY SourceSystem
  `);
  const from = sources.recordset.length > 1
    ? `(SELECT ${innerParts.join(', ')},
               ROW_NUMBER() OVER (PARTITION BY ${DEDUP_PARTITION_KEY}, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
        FROM ${FACTS} WHERE ${where}) AS Deduped WHERE __rn = 1`
    : `(SELECT ${innerParts.join(', ')} FROM ${FACTS} WHERE ${where}) AS Facts`;

  // Không chọn trường nhóm nào -> 1 dòng tổng cộng duy nhất, không GROUP BY.
  const groupBy = dimensionFields.length
    ? `GROUP BY ${dimensionFields.map((_, i) => `g${i}`).join(', ')} ORDER BY ${dimensionFields.map((_, i) => i + 1).join(', ')}`
    : '';
  // RECOMPILE: khoảng 1 ngày và khoảng cả năm cần cách chạy khác nhau, không dùng lại cách chạy của người chọn trước.
  const sqlText = `SELECT TOP (${MAX_RESULT_ROWS}) ${selectParts.join(', ')} FROM ${from} ${groupBy} OPTION (RECOMPILE)`;

  const result = await request.query(sqlText);

  const columns = [
    ...dimensionFields.map(f => ({ key: f, label: f })),
    ...measures.map(m => ({ key: `${m.field}_${m.agg}`, label: `${m.field} (${m.agg})` }))
  ];

  return {
    columns,
    rows: result.recordset,
    truncated: result.recordset.length >= MAX_RESULT_ROWS
  };
}

module.exports = { discoverDomainFields, runAdhocQuery, AGGS };
