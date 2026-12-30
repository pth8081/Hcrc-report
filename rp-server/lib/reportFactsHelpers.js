// lib/reportFactsHelpers.js — Hàm dùng CHUNG để đọc dwh.ReportFacts theo
// EntityCode (Measures/Dimensions lưu dạng JSON, xem etl-db/schema.sql) —
// tách ra từ lib/topSellingZeroStockRunner.js để lib/coreZeroStockRunner.js
// dùng lại NGUYÊN VẸN, không sao chép lại logic (2 báo cáo "tồn kho = 0"
// khác nhau ở cách CHỌN thực thể — tự xếp hạng vs danh sách Core cố định —
// nhưng CÙNG công thức đọc measures/dimensions bên dưới).
const { sql } = require('../db');
const { MARKER_DOMAIN } = require('./snapshotDay');
const { READ_TIME_DOMAIN } = require('./reportDataSources');

// "Hôm nay" theo giờ Việt Nam, trả dạng 0 giờ UTC của ngày đó để so với EventDate (kiểu DATE). Trước bản 14.97 lấy theo giờ quốc tế nên từ
// 0 giờ tới 7 giờ sáng báo cáo tồn kho lùi 1 ngày.
function todayUTC() {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// `daysAgoUTC(n)` (bản 9.83) — mốc ngày lùi `n` ngày trước hôm nay, dùng
// làm `sinceDate` cho loadLatestDimensionsForDomain() ở các domain tồn
// kho lớn (xem chú thích đầy đủ ở hàm đó) — 35 ngày đủ dư so với chu kỳ
// đồng bộ HẰNG NGÀY thật (an toàn qua cả những đợt mất đồng bộ vài ngày
// liên tục như sự cố mạng/ETL kẹt đã gặp), không phải con số nghiệp vụ
// cố định, chỉ cần ĐỦ RỘNG để luôn chứa dòng GẦN NHẤT của mọi thực thể
// còn hoạt động.
function daysAgoUTC(n) {
  const d = todayUTC();
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

// Whitelist ký tự cho measureKey/dimensionKey trước khi nội suy vào
// JSON_VALUE(...) — phòng thủ chiều sâu THUẦN TUÝ: mọi lời gọi hiện tại đều
// truyền literal cứng, KHÔNG có input người dùng nào chạm tới tham số này
// hôm nay — nhưng nếu 1 lần sửa sau này lỡ truyền thẳng 1 giá trị lấy từ
// definition/filterValues vào đây, assertion này chặn injection thay vì im
// lặng cho qua.
const FIELD_KEY_RE = /^[a-zA-Z0-9_]+$/;
function assertSafeFieldKey(key) {
  if (!FIELD_KEY_RE.test(key)) {
    throw new Error(`Tên field không hợp lệ: "${key}"`);
  }
}

function buildEntityCodeParams(request, entityCodes, prefix = 'code') {
  return entityCodes.map((code, i) => {
    const p = `${prefix}${i}`;
    request.input(p, sql.NVarChar(200), String(code));
    return `@${p}`;
  });
}

// SỬA LỖI (bản 9.44, phát hiện qua báo cáo người dùng — "Top bán chạy đang
// tồn kho = 0" trả 500 khi lọc "Tất cả" chi nhánh) — SQL Server CHỈ nhận
// tối đa 2100 tham số/câu lệnh. 4 hàm bên dưới gắn 1 tham số RIÊNG cho MỖI
// EntityCode trong mảng `entityCodes` (buildEntityCodeParams, phòng SQL
// injection — KHÔNG nội suy chuỗi trực tiếp) — mảng đó từ bản 9.43 không
// còn bị cắt Top N TRƯỚC khi gọi các hàm này nữa (xem
// lib/topSellingZeroStockRunner.js — tính tồn kho cho MỌI thực thể có bán
// trong kỳ TRƯỚC khi xếp hạng), nên 1 chuỗi siêu thị thật (hàng chục chi
// nhánh × hàng nghìn SKU) dễ vượt 2100 EntityCode/lượt, SQL Server từ chối
// cả câu lệnh (lỗi "The incoming request has too many parameters") ->
// 500. CHIA NHỎ `entityCodes` thành nhiều lượt query (CHUNK_SIZE an toàn,
// chừa chỗ cho 1-2 tham số khác như domain/ngày mốc), chạy song song rồi
// GỘP kết quả lại — hành vi trả về (Map EntityCode -> giá trị) giữ NGUYÊN,
// nơi gọi không cần đổi gì.
const ENTITY_CODE_CHUNK_SIZE = 1900;
function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
}

// Chạy `runChunk(chunk)` (trả về 1 Map hoặc mảng cặp [key,value]) cho từng
// lô mã, GỘP tất cả Map kết quả lại thành 1 Map duy nhất.
async function mapOverEntityCodeChunks(entityCodes, runChunk, chunkSize = ENTITY_CODE_CHUNK_SIZE) {
  const chunks = chunkArray(entityCodes, chunkSize);
  const chunkResults = await Promise.all(chunks.map(runChunk));
  const merged = new Map();
  for (const m of chunkResults) for (const [k, v] of m) merged.set(k, v);
  return merged;
}

// queryByEntityCodes (bản 15.6) — chạy 1 câu lệnh trên danh sách EntityCode dài bao nhiêu cũng được. Danh sách được đưa vào bảng tạm #codes(Code), mỗi lô 40.000 mã. Trước
// đó mỗi lô 1.900 mã viết thẳng vào câu lệnh: báo cáo tồn kho có 300.000 mã là hơn 500 câu lệnh. Truyền bằng XML vì HCRC_DWH production ở mức tương thích cũ, không có OPENJSON.
// buildSql(request) khai tham số riêng và trả câu SELECT; toEntry(row) trả cặp [mã, giá trị].
const TEMP_TABLE_CHUNK_SIZE = 40000;
const escapeXml = (value) => String(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function queryByEntityCodes(pool, domain, entityCodes, buildSql, toEntry) {
  if (!entityCodes.length) return new Map();
  return mapOverEntityCodeChunks(entityCodes, async (chunk) => {
    const request = pool.request();
    request.input('domain', sql.VarChar(50), domain);
    request.input('codesXml', sql.NVarChar(sql.MAX), `<r>${chunk.map(c => `<i>${escapeXml(c)}</i>`).join('')}</r>`);
    const select = buildSql(request);
    const result = await request.query(`
      SET NOCOUNT ON;
      DECLARE @codes XML = CAST(@codesXml AS XML);
      SELECT DISTINCT n.i.value('text()[1]', 'NVARCHAR(100)') COLLATE DATABASE_DEFAULT AS Code INTO #codes FROM @codes.nodes('/r/i') n(i);
      ${select};
      DROP TABLE #codes;
    `);
    return result.recordset.map(toEntry);
  }, TEMP_TABLE_CHUNK_SIZE);
}

// Dòng mới nhất của từng mã: tìm thẳng trên chỉ mục (Domain, EntityCode, EventDate), không đọc các ngày cũ.
const latestRowSql = (measureKey, dateCondition = '') => `
  SELECT f.EntityCode, CAST(JSON_VALUE(f.Measures, '$.${measureKey}') AS DECIMAL(18,4)) AS Value, f.EventDate
  FROM #codes c CROSS APPLY (
    SELECT TOP 1 EntityCode, Measures, EventDate FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE Domain = @domain AND EntityCode = c.Code ${dateCondition} ORDER BY EventDate DESC
  ) f`;

// Cộng theo từng mã, mỗi (mã, ngày) chỉ tính dòng đồng bộ sau cùng.
const sumSql = (selectCols, dateCondition) => `
  SELECT EntityCode, ${selectCols}
  FROM (
    SELECT EntityCode, Measures, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
    FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE Domain = @domain AND ${dateCondition} AND EntityCode IN (SELECT Code FROM #codes)
  ) Deduped WHERE __rn = 1
  GROUP BY EntityCode`;

// Dòng GẦN NHẤT TRƯỚC 1 ngày mốc (dùng cho tồn kho "hôm qua") — KHÔNG lấy
// dòng của chính ngày mốc hay sau đó, để luôn là số liệu ĐÃ CHỐT SỔ, không
// lẫn số liệu đang cập nhật dở trong ngày.
async function loadLatestMeasureBefore(pool, domain, entityCodes, measureKey, beforeDate) {
  assertSafeFieldKey(measureKey);
  return queryByEntityCodes(pool, domain, entityCodes, (request) => {
    request.input('beforeDate', sql.Date, beforeDate);
    return latestRowSql(measureKey, 'AND EventDate < @beforeDate');
  }, r => [r.EntityCode, r.Value]);
}

// Dòng GẦN NHẤT bất kỳ ngày nào (dùng cho "Chờ nhập"/"Chờ giao" — số lượng
// đang treo TẠI THỜI ĐIỂM chạy báo cáo, VIEW nguồn tự tính lại mỗi lần đồng
// bộ) — khác loadLatestMeasureBefore ở chỗ không giới hạn "trước 1 ngày
// mốc", lấy đúng số liệu MỚI NHẤT đã đồng bộ.
async function loadLatestMeasure(pool, domain, entityCodes, measureKey) {
  assertSafeFieldKey(measureKey);
  return queryByEntityCodes(pool, domain, entityCodes, () => latestRowSql(measureKey), r => [r.EntityCode, r.Value]);
}

// Như loadLatestMeasure() nhưng trả THÊM EventDate của đúng dòng đó (dùng
// cho "Ngày đặt" đi kèm "SL đang đặt" — xem lib/coreZeroStockRunner.js) —
// {value, eventDate} thay vì chỉ value.
async function loadLatestMeasureWithDate(pool, domain, entityCodes, measureKey) {
  assertSafeFieldKey(measureKey);
  return queryByEntityCodes(pool, domain, entityCodes, () => latestRowSql(measureKey), r => [r.EntityCode, { value: r.Value, eventDate: r.EventDate }]);
}

// Dòng ĐÚNG 1 ngày cụ thể (dùng cho "Số lượng bán hôm nay"/"Đã nhập hôm
// nay" — LUÔN đúng nghĩa "hôm nay", không lùi ngày nếu chưa có dữ liệu).
// Domain có nhiều dòng cùng ngày (vd nhiều chứng từ) thì SUM lại.
//
// Khử trùng (EntityCode,EventDate) qua subquery TRƯỚC khi SUM (bản 12.27,
// phát hiện qua review độc lập — lib/phuHangCoreRunner.js đọc domain
// `doanhthu_sku_nganhhang` qua loadSumOverRange() bên dưới, domain này từ
// bản 12.27 có 2 job Live+Lịch sử chồng lấn; xem chú thích đầy đủ ở
// lib/reportEngine.js:DEDUP_PARTITION_KEY) — AN TOÀN/KHÔNG đổi kết quả cho
// domain chỉ có 1 SourceSystem (khoá UNIQUE đảm bảo không bao giờ 2 dòng
// trùng (EntityCode,EventDate)). KHÔNG cần nhánh NULL-EntityCode như
// DEDUP_PARTITION_KEY (entityCodes luôn là danh sách giá trị THẬT truyền
// vào WHERE EntityCode IN (...), không bao giờ khớp dòng EntityCode NULL).
async function loadSumOnDate(pool, domain, entityCodes, measureKey, onDate) {
  assertSafeFieldKey(measureKey);
  return queryByEntityCodes(pool, domain, entityCodes, (request) => {
    request.input('onDate', sql.Date, onDate);
    return sumSql(`SUM(CAST(JSON_VALUE(Measures, '$.${measureKey}') AS DECIMAL(18,4))) AS Value`, 'EventDate = @onDate');
  }, r => [r.EntityCode, r.Value]);
}

// CỘNG DỒN 1 KHOẢNG NGÀY (KHÔNG phải đúng 1 ngày như loadSumOnDate() ở
// trên), NHIỀU measure cùng lúc trong 1 câu SQL (bản 11.34, theo yêu cầu
// người dùng — "Báo cáo phủ hàng Core" cần SL bán + Doanh số cộng dồn cả
// tuần "W"/"W-1" theo (kho, mã hàng), xem lib/phuHangCoreRunner.js) — chưa
// có báo cáo nào khác cần "tổng NHIỀU measure theo khoảng ngày" trước bản
// này nên viết hàm mới thay vì gọi loadSumOnDate() nhiều lần (tốn round-trip
// CSDL hơn, mỗi lần 1 measure).
// Khử trùng (EntityCode,EventDate) qua subquery TRƯỚC khi SUM — cùng lý do
// đầy đủ ở loadSumOnDate() phía trên (bản 12.27) — hàm NÀY chính là chỗ
// lib/phuHangCoreRunner.js đọc domain `doanhthu_sku_nganhhang` (SL
// bán/Doanh thu tuần W/W-1), LUÔN rơi trong vùng đệm 40 ngày gần nhất của
// job Lịch sử — PHẢI sửa, không chỉ "phòng xa" như loadSumOnDate().
async function loadSumOverRange(pool, domain, entityCodes, measureKeys, fromDate, toDate) {
  measureKeys.forEach(assertSafeFieldKey);
  const selectCols = measureKeys
    .map(k => `SUM(CAST(JSON_VALUE(Measures, '$.${k}') AS DECIMAL(18,4))) AS [${k}]`)
    .join(', ');
  return queryByEntityCodes(pool, domain, entityCodes, (request) => {
    request.input('fromDate', sql.Date, fromDate);
    request.input('toDate', sql.Date, toDate);
    return sumSql(selectCols, 'EventDate BETWEEN @fromDate AND @toDate');
  }, (r) => {
    const values = {};
    for (const k of measureKeys) values[k] = r[k];
    return [r.EntityCode, values];
  });
}

// QUÉT TOÀN BỘ domain (KHÔNG lọc theo entityCodes — dùng khi CHƯA biết
// trước danh sách entity nào cần, vd tra "chain" (Mart/Minimart) của MỌI
// kho, hoặc liệt kê MỌI (kho, mã hàng) đang có dữ liệu để đối chiếu với 1
// danh sách ngoài như etl.CoreItemList) — lấy dòng GẦN NHẤT của MỖI entity,
// trả về NGUYÊN dimensionKeys yêu cầu dạng object. Có thể trả nhiều dòng
// (không giới hạn topN) — chấp nhận được vì lib/topSellingZeroStockRunner.js
// cũng đã quét nguyên domain kiểu tương tự cho bước xếp hạng.
//
// `sinceDate` (TUỲ CHỌN, bản 9.83, theo sự cố thật người dùng gặp
// 20/10/2026 — báo cáo "Core stock = 0" Timeout rồi hết connection pool,
// chẩn đoán bằng SELECT Domain, COUNT(*) FROM dwh.ReportFacts GROUP BY
// Domain: domain `tonkho_sku`/`tonkho_chitiet_sku` có 5-11 TRIỆU dòng —
// domain này giữ lịch sử MỖI NGÀY (KeepHistory, khác domain doanh thu TV
// chỉ 1 dòng/thực thể "cập nhật tại chỗ") — ROW_NUMBER() OVER (PARTITION
// BY EntityCode ORDER BY EventDate DESC) phải quét/sắp xếp TOÀN BỘ hàng
// triệu dòng đó MỖI LẦN chạy báo cáo dù chỉ cần đúng 1 dòng GẦN NHẤT/thực
// thể — giữ connection CSDL rất lâu, vài báo cáo chạy cùng lúc là cạn hết
// connection pool. CÓ TRUYỀN sinceDate → chỉ quét dữ liệu TỪ ngày đó trở
// đi (đồng bộ tồn kho hằng ngày nên dòng GẦN NHẤT/thực thể LUÔN nằm trong
// vài ngày gần đây — không mất dữ liệu đúng, chỉ bớt quét hàng chục/trăm
// lần dữ liệu CŨ không cần) — nơi gọi (coreZeroStockRunner.js/
// stockThresholdRunner.js/stockAlertRunner.js) truyền sinceDate cho lệnh
// gọi quét `stockDomain` (domain lớn); KHÔNG truyền (giữ unbounded, hành
// vi CŨ) cho lệnh gọi quét `chainDomain` (domain nhỏ hơn hẳn, không nằm
// trong danh sách domain lớn ở trên, chưa có bằng chứng cần bound).
async function loadLatestDimensionsForDomain(pool, domain, dimensionKeys, sinceDate = null) {
  dimensionKeys.forEach(assertSafeFieldKey);
  const selectCols = dimensionKeys.map(k => `JSON_VALUE(Dimensions, '$.${k}') AS [${k}]`).join(', ');
  const request = pool.request();
  request.input('domain', sql.VarChar(50), domain);
  let dateFilter = '';
  if (sinceDate) {
    request.input('sinceDate', sql.Date, sinceDate);
    dateFilter = 'AND EventDate >= @sinceDate';
  }
  const result = await request.query(`
    SELECT EntityCode, EventDate, ${selectCols} FROM (
      SELECT EntityCode, EventDate, Dimensions,
        ROW_NUMBER() OVER (PARTITION BY EntityCode ORDER BY EventDate DESC) AS rn
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain ${dateFilter}
    ) latest WHERE rn = 1
  `);
  // TRIM EntityCode VÀ từng giá trị Dimensions (bản 9.58, theo báo cáo
  // người dùng — báo cáo Core stock=0 báo "KHÔNG khớp" dù SQL tay xác nhận
  // ĐÚNG mã kho có thật trong domain) — nguồn DSMART dùng cột CHAR độ dài cố
  // định cho mã kho/mã chi nhánh, tự động đệm khoảng trắng cuối chuỗi; SSMS
  // hiển thị y hệt mã sạch (vd "12061") nên mắt nhìn không phát hiện được,
  // nhưng so sánh chuỗi JS (Set.has(), ===) coi "12061" và "12061 " là 2 giá
  // trị KHÁC NHAU. Áp dụng CHUNG ở đây (thay vì sửa riêng từng nơi gọi) vì
  // MỌI domain đọc qua hàm này đều có rủi ro y hệt, không riêng tonkho_sku.
  const out = new Map();
  for (const row of result.recordset) {
    const dimensions = {};
    for (const k of dimensionKeys) {
      const v = row[k];
      dimensions[k] = typeof v === 'string' ? v.trim() : v;
    }
    const entityCode = typeof row.EntityCode === 'string' ? row.EntityCode.trim() : row.EntityCode;
    out.set(entityCode, { eventDate: row.EventDate, dimensions });
  }
  return out;
}

// loadLatestDimensionsForDomainByCode (bản 11.55, SỬA LỖI HIỆU NĂNG THẬT —
// theo báo cáo người dùng "Phủ hàng Core" tải chậm) — ĐÚNG mẫu
// loadLatestDimensionsForDomain() ở trên (cùng ROW_NUMBER()/trim/chunk),
// nhưng lọc THẲNG theo 1 cột persisted-như-không-PERSISTED ĐÃ CÓ INDEX
// RIÊNG (`codeColumn`, vd `MaHangHienThi` — xem dwh/schema.sql) thay vì
// quét TOÀN BỘ domain (lib/phuHangCoreRunner.js:computeCoreData() TRƯỚC
// ĐÂY quét nguyên domain `tonkho_sku` 35 ngày — domain này giữ lịch sử
// 5-11 TRIỆU dòng, xem chú thích daysAgoUTC() — RỒI MỚI lọc theo danh mục
// Core SAU KHI đã lấy về JS, dù danh mục Core (etl.CoreItemList) ĐÃ BIẾT
// TRƯỚC chính xác những mã hàng cần — KHÔNG như "Core stock=0"/"Top bán
// chạy" thật sự cần quét nguyên domain vì KHÔNG biết trước thực thể nào
// sẽ hết hàng). Dùng ĐÚNG mẫu này khi nơi gọi đã có sẵn danh sách GIÁ TRỊ
// của 1 cột đã index (KHÔNG PHẢI EntityCode) để lọc trước khi
// ROW_NUMBER() — seek qua index đó rồi mới PARTITION BY EntityCode trên
// tập ĐÃ LỌC (nhỏ hơn nhiều), thay vì PARTITION BY trên TOÀN domain.
//
// `also` (bản 14.64, tuỳ chọn) = { column, values } — lọc THÊM 1 cột đã index khác, vd chỉ
// lấy các kho đang xem thay vì mọi siêu thị. Danh sách quá dài thì bỏ qua điều kiện này (giới
// hạn 2100 tham số/câu) — vì vậy nơi gọi vẫn PHẢI tự lọc lại kết quả.
const MAX_ALSO_VALUES = 150;
async function loadLatestDimensionsForDomainByCode(pool, domain, dimensionKeys, codeColumn, codes, sinceDate = null, also = null) {
  dimensionKeys.forEach(assertSafeFieldKey);
  assertSafeFieldKey(codeColumn);
  if (!codes.length) return new Map();
  const selectCols = dimensionKeys.map(k => `JSON_VALUE(Dimensions, '$.${k}') AS [${k}]`).join(', ');
  // mapOverEntityCodeChunks() (bản 11.56, SỬA LỖI THẬT phát hiện qua review
  // độc lập — bản 11.55 ban đầu chạy TUẦN TỰ từng lô bằng `for...await`,
  // KHÔNG giống mọi hàm chunk khác trong file này (loadLatestMeasure*/
  // loadSumOnDate/loadSumOverRange đều chạy SONG SONG qua
  // mapOverEntityCodeChunks) — nếu danh mục Core vượt
  // ENTITY_CODE_CHUNK_SIZE (1900 mã), hàm VỪA THÊM để SỬA HIỆU NĂNG "Phủ
  // hàng Core" lại tự làm chậm đi theo đúng cách nó định sửa. Đổi sang
  // dùng CHUNG helper này cho nhất quán + chạy song song.
  return mapOverEntityCodeChunks(codes, async (chunk) => {
    const request = pool.request();
    request.input('domain', sql.VarChar(50), domain);
    let dateFilter = '';
    if (sinceDate) {
      request.input('sinceDate', sql.Date, sinceDate);
      dateFilter = 'AND EventDate >= @sinceDate';
    }
    const codeParams = buildEntityCodeParams(request, chunk, 'code');
    let alsoFilter = '';
    if (also && also.values.length && also.values.length <= MAX_ALSO_VALUES) {
      assertSafeFieldKey(also.column);
      alsoFilter = `AND ${also.column} IN (${buildEntityCodeParams(request, also.values, 'also').join(', ')})`;
    }
    const result = await request.query(`
      SELECT EntityCode, EventDate, ${selectCols} FROM (
        SELECT EntityCode, EventDate, Dimensions,
          ROW_NUMBER() OVER (PARTITION BY EntityCode ORDER BY EventDate DESC) AS rn
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND ${codeColumn} IN (${codeParams.join(', ')}) ${alsoFilter} ${dateFilter}
      ) latest WHERE rn = 1
    `);
    // TRIM — ĐÚNG mẫu loadLatestDimensionsForDomain() bản 9.58 (xem chú
    // thích ở đó) — áp dụng CHUNG, không phân biệt lọc theo cột nào.
    return result.recordset.map(row => {
      const dimensions = {};
      for (const k of dimensionKeys) {
        const v = row[k];
        dimensions[k] = typeof v === 'string' ? v.trim() : v;
      }
      const entityCode = typeof row.EntityCode === 'string' ? row.EntityCode.trim() : row.EntityCode;
      return [entityCode, { eventDate: row.EventDate, dimensions }];
    });
  });
}

// eventDateKey (bản 12.27 — chuyển từ lib/compositeReportRunner.js sang
// ĐÂY, hàm đó giờ require() lại từ file này, tránh trùng lặp 2 bản cùng 1
// logic trong CÙNG service rp-server — khác hẳn kiểu "cố ý trùng lặp" giữa
// rp-server/api-server vì lý do triển khai riêng server, xem đầu file
// reportEngine.js) — dùng chung cho CẢ aggregateDailyRowsByEntity() (gộp
// nhiều ngày thành 1 dòng/entity cho báo cáo composite) LẪN
// dedupeRowsByEntityDate() bên dưới (khử trùng do 2 SourceSystem chồng
// lấn — 2 MỤC ĐÍCH KHÁC NHAU, chỉ dùng chung cách CHUẨN HOÁ 1 ngày thành
// chuỗi để so sánh/làm khoá Map).
function eventDateKey(eventDate) {
  if (eventDate instanceof Date) return eventDate.toISOString().slice(0, 10);
  return String(eventDate).slice(0, 10);
}

// dedupeRowsByEntityDate (bản 12.27 — xem chú thích đầy đủ ở
// lib/reportEngine.js:DEDUP_PARTITION_KEY cho lý do CẦN khử trùng) — dùng
// cho nơi gọi TỰ chạy SQL thô trên dwh.ReportFacts (không qua
// reportEngine.js, vd lib/pushSaleCore.js/lib/brgWeeklyPostCore.js) rồi tự
// cộng dồn measures trong JS — PHẢI khử trùng (EntityCode, EventDate)
// TRƯỚC khi cộng, giữ bản ghi SyncedAt MỚI NHẤT, nếu KHÔNG MUỐN tính gấp
// đôi đúng những ngày bị 2 SourceSystem chồng lấn đồng bộ (domain
// KeepHistory=1 có cả job Live lẫn job Lịch sử). `rows` — mảng object CÓ
// field `EntityCode`/`EventDate`/`SyncedAt` (tên cột SQL thô, CHƯA
// parseRow) — trả về mảng con giữ ĐÚNG 1 dòng/(EntityCode,EventDate), thứ
// tự KHÔNG đảm bảo giữ nguyên.
function dedupeRowsByEntityDate(rows) {
  const byKey = new Map();
  for (const row of rows) {
    // EntityCode rỗng/null (hiếm) -> KHÁC HẲN aggregateDailyRowsByEntity()
    // (hàm đó BỎ QUA HẲN dòng không có entityCode, vì mục đích là gộp
    // NHIỀU NGÀY thành 1 dòng/entity — dòng không entity không gộp được
    // vào đâu) — ở ĐÂY mục đích chỉ là khử trùng, không gộp, nên GIỮ
    // NGUYÊN mọi dòng loại này (không entityCode -> không thể xác định có
    // trùng dòng nào khác hay không, an toàn hơn là GIỮ LẠI thay vì bỏ
    // sót dữ liệu thật).
    if (!row.EntityCode) {
      byKey.set(`__noentity_${byKey.size}`, row);
      continue;
    }
    const key = `${row.EntityCode}|${eventDateKey(row.EventDate)}`;
    const existing = byKey.get(key);
    if (!existing || (row.SyncedAt && (!existing.SyncedAt || row.SyncedAt > existing.SyncedAt))) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()];
}

// dedupeReportRows — như trên nhưng cho dòng đã qua reportEngine.js:parseRow() (entityCode, eventDate, syncedAt), giữ nguyên thứ tự. Dùng cho báo cáo liệt kê
// hoặc cộng thẳng từng phiếu: job Live và job Lịch sử cùng lưu 1 phiếu của tháng đã đóng, không bỏ bớt thì phiếu đó bị tính 2 lần (bản 14.97).
function dedupeReportRows(rows) {
  const newest = new Map();
  const keyOf = (row) => `${row.entityCode}|${eventDateKey(row.eventDate)}`;
  for (const row of rows) {
    if (!row.entityCode) continue;
    const existing = newest.get(keyOf(row));
    if (!existing || (row.syncedAt && (!existing.syncedAt || row.syncedAt > existing.syncedAt))) newest.set(keyOf(row), row);
  }
  return rows.filter(row => !row.entityCode || newest.get(keyOf(row)) === row);
}

// Mọi domain số liệu đang có trong DWH, không gồm mốc nội bộ của ETL (bản 15.7): nhảy lần lượt tới tên kế tiếp trên chỉ mục, vài chục lượt tìm. SELECT DISTINCT phải đọc hết hàng chục
// triệu dòng chỉ để ra vài chục tên.
const INTERNAL_DOMAINS = new Set([MARKER_DOMAIN, READ_TIME_DOMAIN]);
async function loadAllDomains(pool) {
  const { recordset } = await pool.request().query(`
    SET NOCOUNT ON;
    DECLARE @found TABLE (Domain VARCHAR(50));
    DECLARE @domain VARCHAR(50) = (SELECT MIN(Domain) FROM dwh.ReportFacts);
    WHILE @domain IS NOT NULL
    BEGIN
      INSERT @found VALUES (@domain);
      SET @domain = (SELECT MIN(Domain) FROM dwh.ReportFacts WHERE Domain > @domain);
    END;
    SELECT Domain FROM @found ORDER BY Domain;
  `);
  return recordset.map(r => r.Domain).filter(d => !INTERNAL_DOMAINS.has(d));
}

module.exports = {
  loadAllDomains, queryByEntityCodes,
  todayUTC, daysAgoUTC, assertSafeFieldKey, buildEntityCodeParams,
  loadLatestMeasureBefore, loadLatestMeasure, loadLatestMeasureWithDate, loadSumOnDate, loadSumOverRange,
  loadLatestDimensionsForDomain, loadLatestDimensionsForDomainByCode,
  eventDateKey, dedupeRowsByEntityDate, dedupeReportRows
};
