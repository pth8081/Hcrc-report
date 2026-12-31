// lib/reportEngine.js — Đọc định nghĩa báo cáo (dwh.ReportCatalog) và chạy
// truy vấn tham số hoá trên dwh.ReportFacts. KHÔNG dựng SELECT động theo từng
// cột — luôn lấy nguyên dòng (EntityCode, EventDate, Dimensions, Measures) rồi
// projectColumns() ở tầng JS chọn đúng cột cần hiển thị theo definition.columns.
// Cách này giữ câu SQL đơn giản, cố định — chỉ phần WHERE thay đổi theo filter.
//
// definition.columns có 2 dạng phần tử: chuỗi (tên field thô, hành vi cũ) hoặc
// object { key, label, formula } — CỘT TÍNH TOÁN, đánh giá bằng
// lib/formulaEngine.js (bộ đánh giá biểu thức giới hạn, không eval()) SAU khi
// đã có đủ dữ liệu thô của dòng, nên công thức tham chiếu được cả field gốc
// lẫn kết hợp nhiều measures. Đây là nơi công thức nghiệp vụ THẬT SỰ chạy khi
// SourceType='directDb' — rp-user chỉ hiển thị kết quả đã tính sẵn.
//
// Bản 14.84: api-server lấy trang theo cách khác (nhanh hơn), chưa áp dụng ở đây, kết quả trả về giống nhau.
// Bản sao CÙNG NỘI DUNG cũng có ở api-server/lib/reportEngine.js — cố ý trùng
// lặp, không dùng chung qua thư mục "shared/", để mỗi server tự chứa đủ code
// khi copy riêng lên máy chủ triển khai (xem tài liệu kiến trúc, mục 08).
const { sql } = require('../db');
const { khoExclusionSql } = require('./diemStkMapping');
const { storeScopeConditions, fieldsOf } = require('./storeScope');
const { evaluateFormula } = require('./formulaEngine');

const FIELD_NAME_RE = /^[a-zA-Z0-9_]+$/;

// Field Dimensions nào đã có CỘT TRÍCH XUẤT PERSISTED + INDEX thật trong
// dwh.ReportFacts (xem dwh/schema.sql mục "Tối ưu lọc theo Dimensions") —
// resolveColumn() ưu tiên dùng cột thật (SQL Server seek được qua index)
// thay vì JSON_VALUE(...) (luôn phải quét + parse JSON từng dòng trong
// Domain, không index được). RỖNG mặc định — chỉ thêm dòng ở đây SAU KHI đã
// thực sự chạy ALTER TABLE thêm đúng cột đó trên CSDL thật; một cột
// persisted không ai dùng vẫn tốn chỗ lưu + chi phí tính lại mỗi lần ETL
// upsert, nên KHÔNG thêm "phòng khi cần" — chỉ khi đã xác định rõ 1 báo cáo
// lọc chậm vì field cụ thể nào. Bản sao CÙNG NỘI DUNG cũng có ở
// api-server/lib/reportEngine.js — sửa cả 2 nơi khi thêm cột mới.
const PERSISTED_DIMENSION_COLUMNS = {
  // Bản 11.15, theo báo cáo người dùng — dropdown/lọc "Nhà cung cấp"/"Mã
  // hàng" ở báo cáo "Đơn đặt hàng"/"Đơn nhập hàng" (domain don_dat_hang)
  // tải rất chậm (domain nhiều năm lịch sử) — xem ALTER TABLE tương ứng ở
  // dwh/schema.sql mục "Tối ưu lọc theo Dimensions".
  maNCC: 'MaNCC',
  maHang: 'MaHang',
  // SỬA bản 11.18 (lỗi thật phát hiện qua báo cáo người dùng — "Báo cáo
  // doanh thu theo ngành hàng (LDTD) - theo mã hàng"/"Tồn kho chi tiết"
  // VẪN lọc chậm dù CÙNG domain ReportFacts đã có cột persisted/index
  // MaNCC/MaHang — nguyên nhân: 2 báo cáo đó khai filterDef.field dạng
  // PASCALCASE ĐÚNG TÊN CỘT ('MaNCC'/'MaHang' — xem
  // seedTonKhoChiTietReport.js/seedDoanhThuSkuNganhHangReports.js), KHÁC
  // field dạng lowerCamel ('maNCC'/'maHang') seedPurchaseOrderReports.js
  // dùng — resolveColumn() bên dưới tra Map CHÍNH XÁC theo field (phân
  // biệt hoa/thường), nên 2 field PascalCase này KHÔNG khớp key cũ, rơi về
  // JSON_VALUE(...) như chưa tối ưu gì). THÊM alias PascalCase trỏ ĐÚNG
  // cùng 1 cột persisted — KHÔNG đổi filterDef.field ở bất kỳ report nào
  // (tránh vỡ dữ liệu đã lưu, vd Lịch gửi email đã cấu hình theo field cũ).
  MaNCC: 'MaNCC',
  MaHang: 'MaHang',
  // Bản 11.19, theo log lỗi timeout 90000ms thật của người dùng (cả /run
  // lẫn /filter-options/nganhHang ở báo cáo Đơn đặt hàng) — xem
  // seedPurchaseOrderReports.js (NGANH_HANG_FILTER thêm `column:
  // 'MaNganhHang'` cùng bản này) + ALTER TABLE tương ứng ở dwh/schema.sql.
  MaNganhHang: 'MaNganhHang',
  // Bản 11.74, theo yêu cầu người dùng — thêm bộ lọc "Kênh mua" (133/333)
  // cho domain `nhaphang_sku_nganhhang` (domain lớn, hàng trăm/nghìn lần
  // số dòng thường, cùng lớp lỗi hiệu năng đã sửa ở trên) — `LoaiGiaoDich`
  // ĐÃ CÓ SẴN cột computed+index CHUNG ở dwh.ReportFacts từ bản 11.51 (xem
  // dwh/schema.sql, domain don_dat_hang dùng tên này trước), chỉ cần thêm
  // alias vào đây để resolveColumn() dùng cột thật thay vì JSON_VALUE(...).
  LoaiGiaoDich: 'LoaiGiaoDich',
  // Bản 12.8, "Báo cáo chân dung khách hàng" (lib/customerProfileCore.js —
  // tra "ngày giao dịch đầu tiên/gần nhất" theo Mã thẻ, domain
  // `khach_hang_giao_dich`) — xem ALTER TABLE tương ứng ở dwh/schema.sql.
  CardId: 'CardId'
};

// "measures.<tên>" (bản 9.43, theo yêu cầu người dùng — báo cáo Tồn kho cần
// lọc "điều kiện lớn hơn/nhỏ hơn" trên 1 MEASURE, vd SoLuongTon) — đọc từ
// cột Measures thay vì Dimensions, cùng quy ước prefix "measures." đã dùng
// ở projectColumns()/resolveField() bên dưới (cho CỘT hiển thị) — giờ áp
// dụng THÊM cho filterDef.field (lọc trong WHERE). Field KHÔNG có prefix
// này vẫn đọc Dimensions như cũ, không đổi hành vi báo cáo hiện có nào
// (chưa từng có filterDef.field nào bắt đầu bằng "measures." trước bản
// này — rà soát `grep "field:.*'measures\."` toàn bộ scripts/ ra rỗng).
function resolveColumn(field) {
  if (field === 'entityCode') return 'EntityCode';
  if (field === 'eventDate') return 'EventDate';
  if (field === 'sourceSystem') return 'SourceSystem';
  if (PERSISTED_DIMENSION_COLUMNS[field]) return `[${PERSISTED_DIMENSION_COLUMNS[field]}]`;
  if (field.startsWith('measures.')) {
    const measureName = field.slice('measures.'.length);
    if (!FIELD_NAME_RE.test(measureName)) {
      throw new Error(`Tên field không hợp lệ trong định nghĩa báo cáo: "${field}"`);
    }
    return `JSON_VALUE(Measures, '$.${measureName}')`;
  }
  if (!FIELD_NAME_RE.test(field)) {
    throw new Error(`Tên field không hợp lệ trong định nghĩa báo cáo: "${field}"`);
  }
  // Không khớp cột thật nào -> coi là khoá trong Dimensions JSON.
  return `JSON_VALUE(Dimensions, '$.${field}')`;
}

function parseRow(row) {
  return {
    id: row.Id,
    sourceSystem: row.SourceSystem,
    entityCode: row.EntityCode,
    eventDate: row.EventDate,
    dimensions: JSON.parse(row.Dimensions || '{}'),
    measures: row.Measures ? JSON.parse(row.Measures) : {},
    syncedAt: row.SyncedAt
  };
}

// Hôm nay theo giờ Việt Nam, viết đúng dạng ngày lưu trong Dimensions ("2026-12-25T00:00:00.000Z") để so sánh được bằng công thức, vd "NgayKetThuc < homNay".
const vnToday = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
const todayAsStored = () => `${vnToday()}T00:00:00.000Z`;

// Cách đọc field TỪ DÒNG DỮ LIỆU ĐÃ LẤY VỀ (khác resolveColumn — đó là đọc
// field để dựng SQL) — dùng chung cho cột thường (chuỗi) lẫn công thức.
function resolveField(row, path) {
  const [head, ...rest] = path;
  if (rest.length === 0) {
    if (head === 'entityCode') return row.entityCode;
    if (head === 'eventDate') return row.eventDate;
    if (head === 'sourceSystem') return row.sourceSystem;
    // syncedAt (bản 10.46, theo yêu cầu người dùng — API Tồn kho cho đối
    // tác cần hiện "Tồn kho cập nhật lúc HH:mm") — cột hệ thống ĐÃ CÓ SẴN
    // trên mọi dòng (parseRow() đã gán), chỉ CHƯA từng expose được qua
    // columns/formula trước bản này. Thuần tuý ĐỌC THÊM, không đổi hành vi
    // field nào khác.
    if (head === 'syncedAt') return row.syncedAt;
    if (head === 'homNay') return todayAsStored();
    return row.dimensions ? row.dimensions[head] : undefined;
  }
  if (head === 'measures' && rest.length === 1) return row.measures ? row.measures[rest[0]] : undefined;
  throw new Error(`Đường dẫn field không hợp lệ: "${path.join('.')}"`);
}

function projectColumns(row, columns) {
  const out = {};
  for (const col of columns) {
    if (col && typeof col === 'object' && col.formula) {
      out[col.key] = evaluateFormula(col.formula, (path) => resolveField(row, path));
      continue;
    }
    if (col === 'entityCode') out[col] = row.entityCode;
    else if (col === 'eventDate') out[col] = row.eventDate;
    else if (col === 'sourceSystem') out[col] = row.sourceSystem;
    else if (col === 'syncedAt') out[col] = row.syncedAt; // bản 10.46, xem resolveField()
    else if (col.startsWith('measures.')) out[col] = row.measures[col.slice('measures.'.length)];
    else out[col] = row.dimensions[col];
  }
  return out;
}

// Chuẩn hoá definition.columns (chuỗi HOẶC object công thức) thành
// [{key, label, format?, width?}] — hình dạng DUY NHẤT mà mọi response trả
// về cho bên gọi (rp-user, hoặc hệ ngoài qua API Server), để nơi hiển thị
// không cần biết cột nào là field thô hay cột tính toán. `format`/`width`
// (TUỲ CHỌN) giữ nguyên từ định nghĩa gốc — dùng ở lib/exportExcel.js/
// lib/exportPdf.js để định dạng số/phần trăm và chia cột PDF (xem chú thích
// đầu lib/compositeReportRunner.js) — KHÔNG ảnh hưởng hiển thị bảng web
// thường (rp-user tự đọc số/chuỗi thô).
function describeColumns(columns) {
  return columns.map(col => (
    col && typeof col === 'object'
      ? { key: col.key, label: col.label || col.key, ...(col.format ? { format: col.format } : {}), ...(col.decimals ? { decimals: col.decimals } : {}), ...(col.width ? { width: col.width } : {}), ...(col.excelMinWidth ? { excelMinWidth: col.excelMinWidth } : {}) }
      : { key: col, label: col }
  ));
}

// latestEventDateOnly (bản 10.60) — mirror ĐÚNG api-server/lib/reportEngine.js
// (xem chú thích đầy đủ ở đó, tìm sự cố thật ton-kho/run 7-16s/lần, có lần
// timeout -> 500) — domain GIỮ LỊCH SỬ MỖI NGÀY, triệu dòng, chỉ bật cho
// báo cáo nào thật sự cần ĐÚNG ngày gần nhất (vd "tồn kho LIVE"), KHÔNG đổi
// hành vi mặc định (false) của bất kỳ báo cáo nào khác.
// buildFilterConditions (bản 11.73, tách ra từ runReport() — theo yêu cầu
// người dùng, thêm dòng "Tổng" cuối bảng cho báo cáo SourceType='directDb'
// phẳng, xem fetchGrandTotal() bên dưới) — ĐÚNG NGUYÊN VẸN logic dựng WHERE
// trước đây nằm trực tiếp trong runReport(), tách thành hàm riêng để
// fetchGrandTotal() DÙNG CHUNG (tính tổng PHẢI lọc ĐÚNG y hệt điều kiện của
// báo cáo, không viết lại/chép lại — tránh lệch kết quả nếu sau này sửa 1
// nơi quên sửa nơi kia). KHÔNG đổi hành vi runReport() hiện có — chỉ đổi
// CÁCH TỔ CHỨC code.
// Nguồn mà 1 dòng trên DSMART khi sửa thì đổi luôn ngày (EventDate = ngày sửa): kho dữ liệu còn giữ dòng của ngày sửa trước, chỉ dòng có ngày mới nhất là đúng (bản 14.97).
// Phải xét trước khi lọc ngày: lọc đúng khoảng có ngày cũ thì dòng cũ cũng không được hiện lại.
const LATEST_VERSION_DOMAINS = new Set(['thaydoigia_tuthoidiem']);

function buildFilterConditions(request, definition, filterValues) {
  const conditions = ['Domain = @domain'];
  request.input('domain', sql.VarChar(50), definition.domain);

  if (LATEST_VERSION_DOMAINS.has(definition.domain)) {
    conditions.push(`NOT EXISTS (
      SELECT 1 FROM dwh.ReportFacts newer
      WHERE newer.Domain = @domain AND newer.EntityCode = dwh.ReportFacts.EntityCode AND newer.SourceSystem = dwh.ReportFacts.SourceSystem
        AND newer.EventDate > dwh.ReportFacts.EventDate)`);
  }

  if (definition.latestEventDateOnly) {
    conditions.push('EventDate = (SELECT MAX(EventDate) FROM dwh.ReportFacts WHERE Domain = @domain)');
  }

  (definition.filters || []).forEach((filterDef, idx) => {
    const value = filterValues[filterDef.field];
    // LỖI THẬT (bản 11.86, phát hiện qua báo cáo người dùng — báo cáo
    // "Trạng thái mã hàng theo kho" ra "Không có dữ liệu" khi bấm "Bỏ
    // chọn tất cả" ở bộ lọc multiSelect): mảng RỖNG `[]` không khớp điều
    // kiện bỏ qua ở trên (không phải undefined/null/''), lọt xuống nhánh
    // `multiSelect` (yêu cầu `value.length` nên KHÔNG khớp, mảng rỗng có
    // length=0) rồi RƠI TIẾP xuống nhánh `else` cuối cùng — `String([])`
    // = `''`, sinh điều kiện SAI `<cột> = ''`, KHÔNG BAO GIỜ khớp dòng
    // nào. Ảnh hưởng MỌI báo cáo SourceType='directDb' có multiSelect +
    // nút "Bỏ chọn tất cả" (SearchableSelect.jsx:clearAll() gửi đúng
    // mảng rỗng này), không riêng báo cáo nào.
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) return;
    // filterDef.column (TUỲ CHỌN, bản 9.43) — cột THẬT dùng để dựng SQL,
    // KHÁC filterDef.field (khoá đọc trong filterValues) khi 2 filter cần
    // CÙNG 1 cột nhưng filterValues riêng (vd "điều kiện lớn hơn"/"điều
    // kiện nhỏ hơn" trên measures.SoLuongTon — field='tonKhoMin'/'tonKhoMax'
    // để nhận 2 giá trị độc lập, column='measures.SoLuongTon' dùng chung).
    // KHÔNG khai -> rơi về field như cũ, không đổi hành vi filter hiện có.
    const column = resolveColumn(filterDef.column || filterDef.field);
    const p = `f${idx}`;

    if (filterDef.type === 'dateRange') {
      if (value.from) {
        request.input(`${p}From`, sql.Date, value.from);
        conditions.push(`${column} >= @${p}From`);
      }
      if (value.to) {
        request.input(`${p}To`, sql.Date, value.to);
        conditions.push(`${column} <= @${p}To`);
      }
    } else if (filterDef.type === 'multiSelect' && filterDef.hieuLuc) {
      // Trạng thái theo ngày hiệu lực (bản 14.97, "BC thay đổi GBKM"): '0' = đã huỷ; '1' trên DSMART chỉ nghĩa là chưa huỷ, phải xét thêm ngày bắt đầu, ngày kết thúc.
      const day = (field) => `TRY_CONVERT(date, LEFT(${resolveColumn(field)}, 10))`;
      const start = day(filterDef.hieuLuc.tuNgay), end = day(filterDef.hieuLuc.denNgay);
      request.input(`${p}Today`, sql.Date, vnToday());
      const byStatus = {
        0: `${column} = '0'`,
        1: `(${column} = '1' AND ISNULL(${start}, '19000101') <= @${p}Today AND ISNULL(${end}, '99991231') >= @${p}Today)`,
        chuaBatDau: `(${column} = '1' AND ${start} > @${p}Today AND ISNULL(${end}, '99991231') >= @${p}Today)`,
        hetHan: `(${column} = '1' AND ${end} < @${p}Today)`
      };
      const picked = (Array.isArray(value) ? value : [value]).map(v => byStatus[v]).filter(Boolean);
      conditions.push(picked.length ? `(${picked.join(' OR ')})` : '1 = 0');
    } else if (filterDef.type === 'multiSelect' && Array.isArray(value) && value.length) {
      const paramNames = value.map((v, i) => {
        const name = `${p}_${i}`;
        request.input(name, sql.NVarChar(200), String(v));
        return `@${name}`;
      });
      conditions.push(`${column} IN (${paramNames.join(', ')})`);
    } else if (filterDef.type === 'numberMin' || filterDef.type === 'numberMax') {
      // Bản 9.43 (theo yêu cầu người dùng — báo cáo Tồn kho: "điều kiện lớn
      // hơn"/"điều kiện nhỏ hơn" nhập số TỰ DO, 2 ô tách biệt, khác hẳn
      // 'thresholdNumber' đã có ở stockThresholdRunner.js/topSellingZeroStockRunner.js
      // (1 ô + chọn chiều trên/dưới — dành riêng 2 SourceType custom đó,
      // KHÔNG áp dụng cho 'directDb' chung). So sánh SỐ THẬT (TRY_CAST — ô
      // dữ liệu nguồn không phải số, vd NULL/rác, tự thành NULL, KHÔNG khớp
      // điều kiện thay vì lỗi 500 lúc query) — column thường là
      // "measures.<tên>" (xem resolveColumn()), nhưng không bắt buộc, lọc
      // được cả 1 Dimension dạng số nếu cần.
      const num = Number(value);
      if (Number.isFinite(num)) {
        request.input(p, sql.Decimal(18, 4), num);
        conditions.push(`TRY_CAST(${column} AS DECIMAL(18,4)) ${filterDef.type === 'numberMin' ? '>' : '<'} @${p}`);
      }
    } else if (filterDef.type === 'checkbox') {
      // Tuỳ chọn của báo cáo (vd "Gồm cửa hàng đã đóng cửa"), không phải điều kiện lọc theo cột.
    } else if (filterDef.type === 'onlyFutureDate') {
      // Bản 11.11 (theo yêu cầu người dùng — báo cáo "Thay đổi giá từ thời
      // điểm": checkbox "Chỉ hiện giá áp dụng trong tương lai", lọc trên
      // cột Ngày áp dụng — KHÁC HẲN filter 'eventDate'/"Khoảng ngày báo
      // cáo" đã có (đó lọc theo ngày ĐỢT GIÁ ĐƯỢC LÊN LỊCH/sửa, cột
      // EventDate=MODI_DATE; đây lọc theo ngày giá SẼ ÁP DỤNG, cột khác
      // qua filterDef.column, vd "NgayApDung"). So với NGÀY HIỆN TẠI của
      // SERVER (GETDATE(), không phải ngày máy khách gửi lên) — value !==
      // true/'true' (bỏ tick) = KHÔNG lọc gì thêm, hiện như cũ (không đổi
      // hành vi mặc định của báo cáo nào khác).
      //
      // SỬA bản 11.15 (theo yêu cầu người dùng — làm rõ lại ý nghĩa "tương
      // lai"): ĐỔI `>` thành `>=` — "ngày tương lai" TÍNH TỪ hôm nay (bao
      // gồm cả hôm nay), KHÔNG phải chỉ từ ngày mai trở đi như bản 11.11
      // ban đầu.
      if (value === true || value === 'true') {
        conditions.push(`${column} >= CAST(GETDATE() AS DATE)`);
      }
    } else {
      request.input(p, sql.NVarChar(200), String(value));
      conditions.push(`${column} = @${p}`);
    }
  });

  // Loại Kho (xem lib/diemStkMapping.js:KHO_FIELD_BY_DOMAIN), gắn ở lib/reportRunner.js.
  if (definition.excludeKho) {
    const khoCondition = khoExclusionSql(request, resolveColumn(definition.excludeKho.field), definition.excludeKho.stkIds);
    if (khoCondition) conditions.push(khoCondition);
  }

  // Siêu thị người xem được cấp (lib/storeScope.js); definition.storeScope chỉ có khi người đó bị giới hạn.
  if (definition.storeScope) {
    const fields = fieldsOf(definition);
    conditions.push(...storeScopeConditions(request, definition.storeScope, definition.domain, f => fields.has(f), resolveColumn));
  }
  if (definition.extraCondition) conditions.push(definition.extraCondition(request));

  return conditions;
}

// DEDUP_CTE (bản 12.27, theo lỗi THẬT phát hiện qua review độc lập khi
// thêm job "Lịch sử" cho domain `doanhthu_sku_nganhhang` — xem chú thích
// đầy đủ ở etl/scripts/seedDoanhThuSkuNganhHangSync.js) — 1 domain
// `KeepHistory=1` có thể được đồng bộ bởi NHIỀU job khác nhau (khác
// SourceSystem, vd "... - Live (DSMART16)" và "... - Lịch sử
// (DSMART16_EOM)") mà khoảng ngày nguồn CHỒNG LẤN NHAU (CSDL Lịch sử có
// "vùng đệm" vài tháng gần nhất, vẫn đồng bộ được cả những ngày job Live
// cũng đã đồng bộ) — dwh.ReportFacts cho phép 2 dòng cùng
// (EntityCode,EventDate) MIỄN LÀ khác SourceSystem (khoá UNIQUE gồm cả
// SourceSystem, xem dwh/schema.sql) — SELECT trần ở đây trước giờ trả về
// CẢ 2 dòng cho cùng 1 ngày thật, bị TÍNH GẤP ĐÔI khi cộng dồn (sumColumns/
// fetchGrandTotal bên dưới, hoặc nơi gọi tự cộng dồn như
// lib/pushSaleCore.js). lib/compositeReportRunner.js:aggregateDailyRowsByEntity()/
// lib/nganhHangBrgRunner.js ĐÃ xử lý đúng việc này ở tầng JS cho domain
// doanhthu_chinhanh/doanhthu_nganhhang từ lâu — reportEngine.js (dùng
// CHUNG cho MỌI báo cáo SourceType='directDb') lại CHƯA có, vì trước bản
// 12.27 CHƯA domain nào dùng SourceType='directDb' có 2 job chồng lấn.
// ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt
// DESC) chỉ giữ ĐÚNG 1 dòng/(EntityCode,EventDate) — ưu tiên bản ghi mới
// đồng bộ nhất (SyncedAt), mirror ĐÚNG tiêu chí aggregateDailyRowsByEntity()
// đã dùng. AN TOÀN cho MỌI domain CHỈ có 1 SourceSystem (toàn bộ domain
// 'directDb' khác hiện có) — khoá UNIQUE (SourceSystem,Domain,EntityCode,
// EventDate) đảm bảo domain đó KHÔNG BAO GIỜ có 2 dòng cùng
// (EntityCode,EventDate), nên ROW_NUMBER() luôn = 1, KHÔNG đổi kết quả nào
// đã có — chỉ có tác dụng ĐÚNG lúc domain thật sự có 2 SourceSystem chồng
// lấn. PARTITION BY dùng CASE thay vì EntityCode trần khi EntityCode NULL
// (hiếm, 1 vài domain không khai EntityCode) — SQL Server coi NHIỀU dòng
// NULL là "cùng 1 nhóm" trong PARTITION BY, sẽ xoá nhầm dữ liệu của NHIỀU
// thực thể khác nhau nếu không có nhánh này (Id luôn khác nhau -> mỗi dòng
// NULL tự thành 1 nhóm riêng, không dedup nhầm).
//
// `definition.dedupeOverlapSync` (CỜ TUỲ CHỌN, mặc định false/không khai —
// KHÔNG tự bật cho MỌI báo cáo) — phát hiện qua review độc lập VÒNG 2: bật
// CTE này VÔ ĐIỀU KIỆN cho MỌI lời gọi runReport() làm CHẬM hẳn
// lib/compositeReportRunner.js:fetchAllReportRows() — hàm đó gọi
// runReport() NHIỀU LƯỢT (phân trang OFFSET tăng dần) cho CÙNG 1 bộ lọc để
// quét HẾT 1 domain lớn (khoảng ngày rộng, nhiều chi nhánh) — CTE tính lại
// ROW_NUMBER() trên TOÀN BỘ tập đã lọc ở MỖI lượt gọi thay vì 1 lần, dù
// compositeReportRunner.js đã TỰ khử trùng ĐÚNG việc này ở tầng JS
// (aggregateDailyRowsByEntity(), xem chú thích ở đó) — vừa THỪA vừa CHẬM
// cho domain đã an toàn. Chỉ khai `true` ở ĐÚNG definition cần (vd 2 báo
// cáo "theo mã hàng" domain `doanhthu_sku_nganhhang`, xem
// rp-server/scripts/seedDoanhThuSkuNganhHangReports.js) — definition KHÔNG
// khai cờ này giữ NGUYÊN câu SELECT cũ, không tốn thêm chi phí nào.
// FACTS (bản 15.6): luôn đi theo chỉ mục. Khoảng ngày rộng thì SQL Server hay tính nhầm là quét cả bảng rẻ hơn, và vì các báo cáo dùng chung câu lệnh này nên báo cáo vài trăm
// dòng cũng bị quét lây cả bảng hàng chục triệu dòng.
const FACTS = 'dwh.ReportFacts WITH (FORCESEEK)';
const DEDUP_PARTITION_KEY = "CASE WHEN EntityCode IS NULL THEN CAST(Id AS NVARCHAR(30)) ELSE EntityCode END";

// `skip` (tuỳ chọn): bỏ qua đúng bấy nhiêu dòng đầu, thay cho `page`.
async function runReport(pool, definition, filterValues = {}, { page = 1, pageSize = 200, skip } = {}) {
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);

  const offset = skip === undefined ? Math.max(0, (page - 1) * pageSize) : skip;
  request.input('offset', sql.Int, offset);
  request.input('pageSize', sql.Int, pageSize);

  const sqlText = definition.dedupeOverlapSync
    ? `
      WITH Deduped AS (
        SELECT Id, SourceSystem, EntityCode, EventDate, Dimensions, Measures, SyncedAt,
               ROW_NUMBER() OVER (PARTITION BY ${DEDUP_PARTITION_KEY}, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
        FROM ${FACTS}
        WHERE ${conditions.join(' AND ')}
      )
      SELECT Id, SourceSystem, EntityCode, EventDate, Dimensions, Measures, SyncedAt
      FROM Deduped
      WHERE __rn = 1
      ORDER BY EventDate DESC, Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
    `
    : `
      SELECT Id, SourceSystem, EntityCode, EventDate, Dimensions, Measures, SyncedAt
      FROM ${FACTS}
      WHERE ${conditions.join(' AND ')}
      ORDER BY EventDate DESC, Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
    `;

  const result = await request.query(sqlText);

  return result.recordset.map(parseRow);
}

// fetchGroupedWeightedAverage (bản 14.19, theo yêu cầu người dùng — báo cáo
// "Nhập hàng theo ngành hàng - theo mã hàng": "giá vốn chính là bình quân
// gia quyền giá trị tổng các lần nhập của 1 mã (bao gồm khuyến mại 0 đồng)
// lấy tổng giá trị chia tổng số lượng, đó mới là giá vốn cho mặt hàng đó
// TOÀN SIÊU THỊ") — KHÁC fetchGrandTotal() (1 dòng Tổng DUY NHẤT cho CẢ báo
// cáo): hàm này GROUP BY theo 1 field (vd MaHang), trả Map<giá trị field,
// SUM(valueField)/SUM(qtyField)> — tính trên TOÀN BỘ dòng khớp bộ lọc
// (không phụ thuộc phân trang, CÙNG nguyên tắc fetchGrandTotal() — web
// `/run` chỉ tải 1 trang, cộng trên dòng đã tải sẽ sai). Nơi gọi tự GHÉP
// giá trị Map này vào MỌI dòng cùng field đó (vd mọi dòng cùng 1 Mã hàng,
// dù khác siêu thị/NCC/kênh mua) — ra 1 "giá vốn bình quân TOÀN CHUỖI"
// thay vì đơn giá riêng từng dòng.
//
// GIẢ ĐỊNH (ghi rõ để người dùng tự đối chiếu) — hàm này CHỈ SUM() thẳng
// valueField/qtyField qua bộ lọc đang áp dụng (ngày/NCC/kênh mua/siêu thị
// nếu có chọn) — tự động NETTING đúng các dòng "trả lại" (đã đổi dấu ÂM
// sẵn trong VIEW nguồn, xem "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành
// hàng"), KHÔNG tách riêng loại trừ "trả lại" ra khỏi phép tính bình quân.
// Nếu người dùng CHỌN RIÊNG 1 siêu thị ở bộ lọc, "bình quân" này cũng chỉ
// tính trong phạm vi siêu thị đã lọc đó (nhất quán với MỌI cột/dòng Tổng
// khác của báo cáo — không có nghĩa "bất kể bộ lọc").
async function fetchGroupedWeightedAverage(pool, definition, filterValues, { groupByField, valueField, qtyField }) {
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  const groupExpr = resolveColumn(groupByField);
  const valueExpr = resolveColumn(valueField);
  const qtyExpr = resolveColumn(qtyField);
  // DEDUP_CTE + `definition.dedupeOverlapSync` — xem chú thích đầy đủ ở
  // runReport()/fetchGrandTotal() phía trên (bản 12.27). SỬA (phát hiện qua
  // review độc lập trước khi merge bản 14.19) — bản ĐẦU TIÊN của hàm này
  // THIẾU nhánh khử trùng, khác hẳn fetchGrandTotal() tuy tài liệu đầu hàm
  // tự nhận "CÙNG nguyên tắc fetchGrandTotal()" — báo cáo nào bật
  // `dedupeOverlapSync: true` (vd mẫu "theo mã hàng" ở
  // seedDoanhThuSkuNganhHangReports.js) mà dùng CHUNG cơ chế
  // `groupedWeightedAverageColumn` này sẽ ra SUM() PHÌNH TO do đếm trùng
  // dòng đồng bộ chồng lấn, SAI ÂM THẦM không có lỗi gì báo trước — phải
  // theo CÙNG cờ để 2 hàm đọc CÙNG 1 bảng luôn nhất quán hành vi.
  const sqlText = definition.dedupeOverlapSync
    ? `
      WITH Deduped AS (
        SELECT ${groupExpr} AS GroupKey, ${valueExpr} AS ValueRaw, ${qtyExpr} AS QtyRaw,
               ROW_NUMBER() OVER (PARTITION BY ${DEDUP_PARTITION_KEY}, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
        FROM ${FACTS}
        WHERE ${conditions.join(' AND ')}
      )
      SELECT GroupKey,
             SUM(TRY_CAST(ValueRaw AS DECIMAL(18,4))) AS TotalValue,
             SUM(TRY_CAST(QtyRaw AS DECIMAL(18,4))) AS TotalQty
      FROM Deduped
      WHERE __rn = 1
      GROUP BY GroupKey;
    `
    : `
      SELECT ${groupExpr} AS GroupKey,
             SUM(TRY_CAST(${valueExpr} AS DECIMAL(18,4))) AS TotalValue,
             SUM(TRY_CAST(${qtyExpr} AS DECIMAL(18,4))) AS TotalQty
      FROM ${FACTS}
      WHERE ${conditions.join(' AND ')}
      GROUP BY ${groupExpr};
    `;
  const result = await request.query(sqlText);
  const map = new Map();
  for (const row of result.recordset) {
    const qty = row.TotalQty === null ? 0 : Number(row.TotalQty);
    const value = row.TotalValue === null ? 0 : Number(row.TotalValue);
    // qty=0 (vd mã hàng CHỈ có dòng trả lại, netting ra 0) -> null ("—"),
    // KHÔNG chia 0 (tránh Infinity/NaN hiện ra báo cáo).
    map.set(row.GroupKey, qty ? value / qty : null);
  }
  return map;
}

// fetchGrandTotal (bản 11.73, theo yêu cầu người dùng — "cho tôi thêm dòng
// tổng tiền ở bên dưới" cho báo cáo SourceType='directDb' phẳng, trên CẢ
// web/Excel/PDF) — CỘNG DỒN qua SQL (SUM trên TOÀN BỘ dòng khớp bộ lọc,
// KHÔNG phụ thuộc trang/giới hạn hiển thị đang xem — mirror đúng nguyên tắc
// "Tổng cộng phải cộng đúng TOÀN BỘ dữ liệu đã lọc" đã áp dụng ở
// lib/purchaseOrderRunner.js:appendGrandTotal(), nhưng ở ĐÂY dùng 1 câu SQL
// SUM() thay vì cộng trên mảng JS đã tải về — vì web/`/run` CHỈ tải 200 dòng
// đầu (OFFSET/FETCH thật, xem runReport() ở trên) — cộng trên mảng JS sẽ ra
// SAI nếu bộ lọc khớp hơn 200 dòng).
//
// `sumColumns` — mảng KEY cột (trong definition.columns) cần cộng — PHẢI
// trỏ đúng formula dạng "measures.<tên>" (cột tiền/số lượng thật, không
// phải đơn giá/tỷ lệ — xem chú thích appendGrandTotal() ở
// purchaseOrderRunner.js cho lý do không cộng đơn giá). Field formula khác
// dạng "measures.X" bị BỎ QUA (không cộng được an toàn qua SQL, tránh cộng
// nhầm 1 cột không phải số tiền/số lượng thật).
//
// Trả về `null` nếu KHÔNG có dòng nào khớp bộ lọc (COUNT(*)=0) — nơi gọi
// dùng để QUYẾT ĐỊNH có thêm dòng "Tổng" hay không (không thêm dòng toàn số
// 0 gây hiểu nhầm là có dữ liệu, ĐÚNG mẫu purchaseOrderRunner.js).
// `timeoutMs` (tuỳ chọn): quá thời gian thì trả { timedOut: true } thay vì báo lỗi.
async function fetchGrandTotal(pool, definition, filterValues, sumColumns, timeoutMs) {
  const columnByKey = new Map((definition.columns || []).map(c => [typeof c === 'string' ? c : c.key, c]));
  const sumExprs = [];
  for (const key of sumColumns) {
    const col = columnByKey.get(key);
    const formula = col && typeof col === 'object' ? col.formula : null;
    if (!formula || !formula.startsWith('measures.')) continue; // cột không hợp lệ để cộng -- bỏ qua, không đoán bừa
    sumExprs.push({ key, expr: resolveColumn(formula) });
  }
  if (!sumExprs.length) return null;

  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  const selectList = sumExprs.map(s => `SUM(TRY_CAST(${s.expr} AS DECIMAL(18,4))) AS [${s.key}]`).join(', ');
  // LỖI THẬT trên production (01/12/2026) — `RowCount` KHÔNG ngoặc vuông là
  // TỪ KHOÁ DÀNH RIÊNG của SQL Server (dùng trong `SET ROWCOUNT`), dùng làm
  // tên cột alias trần gây lỗi "Incorrect syntax near the keyword
  // 'RowCount'." (SQL Server error 156) — PHẢI ngoặc vuông `[RowCount]`.
  //
  // DEDUP_CTE + `definition.dedupeOverlapSync` — xem chú thích đầy đủ ở
  // runReport() phía trên (bản 12.27). fetchGrandTotal() CHỈ gọi 1
  // lần/lượt chạy báo cáo (không nằm trong vòng lặp phân trang nào —
  // KHÔNG có rủi ro hiệu năng như runReport()), nhưng vẫn theo CÙNG cờ để
  // 2 hàm đọc CÙNG 1 bảng luôn nhất quán hành vi (1 báo cáo không thể vừa
  // khử trùng ở "Tổng" vừa KHÔNG khử trùng ở từng dòng hiển thị).
  const sqlText = definition.dedupeOverlapSync
    ? `
      WITH Deduped AS (
        SELECT Measures,
               ROW_NUMBER() OVER (PARTITION BY ${DEDUP_PARTITION_KEY}, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
        FROM ${FACTS}
        WHERE ${conditions.join(' AND ')}
      )
      SELECT COUNT(*) AS [RowCount], ${selectList}
      FROM Deduped
      WHERE __rn = 1;
    `
    : `
      SELECT COUNT(*) AS [RowCount], ${selectList}
      FROM ${FACTS}
      WHERE ${conditions.join(' AND ')};
    `;
  const result = await queryWithin(request, sqlText, timeoutMs);
  if (!result) return { timedOut: true };
  const row = result.recordset[0];
  if (!row || !row.RowCount) return null;
  const totals = {};
  for (const s of sumExprs) totals[s.key] = row[s.key] === null ? 0 : Number(row[s.key]);
  return { totals, rowCount: row.RowCount };
}

// FIELD_NAME_RE xuất thêm CHỈ để lib/adhocReportEngine.js dùng lại đúng 1
// quy tắc validate tên field JSON (chữ/số/gạch dưới) — cùng service, không
// có lý do "mỗi server tự chứa đủ code khi triển khai riêng" như 2 bản sao
// rp-server/api-server nói ở đầu file, nên tái dùng thẳng thay vì chép lại.
// DEDUP_PARTITION_KEY xuất thêm CHỈ để lib/adhocReportEngine.js dùng lại
// (cùng lý do FIELD_NAME_RE ở trên — cùng service, không phải 2 bản sao
// triển khai riêng như rp-server/api-server).
// fetchInBatches — gọi fetchPage({ skip, pageSize }) cho tới khi hết dòng hoặc đủ `cap` dòng (bản 15.6). Mỗi lượt gọi SQL Server phải đọc và xếp lại toàn bộ từ đầu, nên
// càng ít lượt càng nhanh: trước đây lấy đều 5.000 dòng, 400.000 dòng là 80 lần đọc. Lượt đầu giữ 5.000 dòng cho báo cáo nhỏ, các lượt sau 100.000 dòng (không lấy hết
// một lần để mỗi câu lệnh vẫn xong trong thời gian chờ cho phép). `first`: số dòng của lượt đầu nếu cần khác. Thứ tự dòng giống hệt cách cũ.
const FIRST_BATCH_ROWS = 5000;
const NEXT_BATCH_ROWS = 100000;
async function fetchInBatches(fetchPage, { cap = Infinity, first = FIRST_BATCH_ROWS } = {}) {
  const rows = [];
  for (;;) {
    const pageSize = Math.min(rows.length ? NEXT_BATCH_ROWS : first, cap - rows.length);
    const batch = await fetchPage({ skip: rows.length, pageSize });
    for (const row of batch) rows.push(row);
    if (batch.length < pageSize || rows.length >= cap) return rows;
  }
}

// Các dòng khớp bộ lọc của báo cáo, đã khử trùng nếu báo cáo khai dedupeOverlapSync. Dùng cho đếm dòng và đọc theo ngày (bản 16.4).
function matchingRowsSql(definition, conditions, columns) {
  if (!definition.dedupeOverlapSync) return `SELECT ${columns} FROM ${FACTS} WHERE ${conditions.join(' AND ')}`;
  return `SELECT ${columns} FROM (
    SELECT ${columns}, ROW_NUMBER() OVER (PARTITION BY ${DEDUP_PARTITION_KEY}, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
    FROM ${FACTS} WHERE ${conditions.join(' AND ')}
  ) matched WHERE __rn = 1`;
}

// Chạy câu lệnh, quá `timeoutMs` thì huỷ và trả null (web không chờ quá lâu). Không khai thì chờ theo cấu hình kết nối như cũ.
async function queryWithin(request, sqlText, timeoutMs) {
  if (!timeoutMs) return request.query(sqlText);
  const timer = setTimeout(() => request.cancel(), timeoutMs);
  try {
    return await request.query(sqlText);
  } catch (err) {
    if (err.code === 'ECANCEL' || err.code === 'ETIMEOUT') return null;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Trang đầu của báo cáo có khử trùng (bản 16.4): dòng xếp theo ngày mới trước nên đọc riêng ngày mới nhất, đủ dòng thì đó chính là trang đầu. Khử trùng cả
 * tháng (hàng triệu dòng) chỉ để lấy 200 dòng thì mất hơn 10 giây.
 */
async function runFirstPage(pool, definition, filterValues, pageSize) {
  if (!definition.dedupeOverlapSync) return runReport(pool, definition, filterValues, { page: 1, pageSize });
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  const newest = await request.query(`SELECT TOP 1 CONVERT(CHAR(10), EventDate, 23) AS day FROM ${FACTS} WHERE ${conditions.join(' AND ')} ORDER BY EventDate DESC`);
  if (!newest.recordset.length) return [];
  const { day } = newest.recordset[0];
  const { extraCondition } = definition;
  const oneDay = {
    ...definition,
    extraCondition: (req) => {
      req.input('newestDay', sql.Date, day);
      return `EventDate = @newestDay${extraCondition ? ` AND (${extraCondition(req)})` : ''}`;
    }
  };
  const rows = await runReport(pool, oneDay, filterValues, { page: 1, pageSize });
  return rows.length >= pageSize ? rows : runReport(pool, definition, filterValues, { page: 1, pageSize });
}

/** Tổng số dòng khớp bộ lọc. Quá `timeoutMs` thì thôi đếm và trả null, để trang web không phải chờ. */
async function countRows(pool, definition, filterValues, timeoutMs) {
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  const result = await queryWithin(request, `SELECT COUNT(*) AS n FROM (${matchingRowsSql(definition, conditions, 'EventDate')}) counted`, timeoutMs);
  return result ? result.recordset[0].n : null;
}

/** [{ day: 'yyyy-mm-dd', rows }] theo thứ tự ngày mới trước, đúng thứ tự dòng của báo cáo. */
async function countRowsByDay(pool, definition, filterValues) {
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  const result = await request.query(`
    SELECT CONVERT(CHAR(10), EventDate, 23) AS day, COUNT(*) AS rows
    FROM (${matchingRowsSql(definition, conditions, 'EventDate')}) counted
    GROUP BY EventDate ORDER BY EventDate DESC`);
  return result.recordset;
}

/** Đọc lần lượt các dòng từ ngày `from` tới ngày `to` (bỏ trống thì mọi ngày), không giữ cả kết quả trong bộ nhớ. Cùng thứ tự dòng với runReport(). */
async function* streamRowsBetween(pool, definition, filterValues, { from, to } = {}) {
  const request = pool.request();
  const conditions = buildFilterConditions(request, definition, filterValues);
  if (from) {
    request.input('chunkFrom', sql.Date, from);
    request.input('chunkTo', sql.Date, to);
    conditions.push('EventDate BETWEEN @chunkFrom AND @chunkTo');
  }
  const stream = request.toReadableStream({ highWaterMark: 2000 });
  request.query(`${matchingRowsSql(definition, conditions, 'Id, SourceSystem, EntityCode, EventDate, Dimensions, Measures, SyncedAt')} ORDER BY EventDate DESC, Id DESC`)
    .catch(() => {}); // lỗi đi ra theo stream
  let done = false;
  try {
    for await (const row of stream) yield parseRow(row);
    done = true;
  } finally {
    if (!done) request.cancel(); // nơi gọi dừng sớm: trả lại kết nối, không để câu lệnh treo
  }
}

async function fetchAllRows(pool, definition, filterValues, options) {
  return fetchInBatches(page => runReport(pool, definition, filterValues, page), options);
}

module.exports = { FACTS, runReport, runFirstPage, fetchInBatches, fetchAllRows, buildFilterConditions, parseRow, fetchGroupedWeightedAverage, fetchGrandTotal, countRows, countRowsByDay, streamRowsBetween, projectColumns, describeColumns, FIELD_NAME_RE, PERSISTED_DIMENSION_COLUMNS, DEDUP_PARTITION_KEY };
