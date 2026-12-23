// lib/salesTargetsReader.js — Đọc dwh.SalesTargets (nhập qua etl-admin, xem
// etl/lib/salesTargetsImport.js) cho SourceType='composite'
// (lib/compositeReportRunner.js). rp-server CHỈ ĐỌC bảng này (không ghi —
// xem dwh/grants.sql, tài khoản DWH_USER của rp-server chỉ SELECT), qua
// CÙNG pool "DWH" dùng cho dwh.ReportFacts (SELECT ON SCHEMA::dwh tự áp cho
// mọi bảng trong schema, kể cả bảng tạo sau).
const { sql } = require('../db');

// Trả về [{ entityCode, periodMonth, ...targets phẳng }] cho ĐÚNG 1 khoảng
// [fromPeriod, toPeriod] (khoảng ngày báo cáo được yêu cầu — có thể là 1
// NGÀY DUY NHẤT khi fromPeriod === toPeriod, xem
// compositeReportRunner.js:resolveRequestedRange — dùng CHUNG 1 hàm cho cả
// 2 trường hợp thay vì viết 2 bản riêng). CỘNG DỒN chỉ tiêu của mọi ngày/
// tháng trong khoảng, theo TỪNG entityCode — quyết định nghiệp vụ đã chốt
// với người dùng: chọn khoảng nhiều ngày thì "Chỉ tiêu" = tổng chỉ tiêu
// TỪNG NGÀY trong khoảng đó (không quy đổi/chia tỷ lệ).
// mapEntity(entityCode, periodMonth, row): đổi thực thể nhận chỉ tiêu theo từng kỳ, trả null = bỏ dòng đó
// (cửa hàng đóng cửa, mã điểm dùng lại — xem lib/closedStores.js).
async function runSalesTargetsBlockRange(pool, domain, fromPeriod, toPeriod, mapEntity) {
  return aggregateTargetRowsByEntity(await fetchTargetRows(pool, domain, fromPeriod, toPeriod), mapEntity);
}

async function fetchTargetRows(pool, domain, fromPeriod, toPeriod) {
  const result = await pool.request()
    .input('domain', sql.VarChar(50), domain)
    .input('fromPeriod', sql.Date, fromPeriod)
    .input('toPeriod', sql.Date, toPeriod)
    .query(`
      SELECT EntityCode, PeriodMonth, TargetsJson
      FROM dwh.SalesTargets
      WHERE Domain = @domain AND PeriodMonth BETWEEN @fromPeriod AND @toPeriod
    `);
  return result.recordset.map(r => ({
    entityCode: r.EntityCode,
    ...JSON.parse(r.TargetsJson),
    periodMonth: r.PeriodMonth
  }));
}

// Gộp nhiều dòng chỉ tiêu (1 dòng/kỳ, có thể nhiều kỳ trong khoảng) thành
// ĐÚNG 1 dòng/entityCode — bắt buộc phải gộp về 1 dòng vì
// compositeReportRunner.js coi 1 khối trả >1 dòng cho cùng entityCode là
// LỖI CẤU HÌNH (loại hẳn thực thể đó, xem cảnh báo "ambiguousEntityCodes").
//
// TrangThai='DaDong' đánh dấu THEO TỪNG KỲ (siêu thị có thể đóng cửa 1
// tháng/1 ngày cụ thể rồi vẫn có thể đã từng mở trước đó trong cùng khoảng
// đã chọn) — CHỈ loại các field số của NHỮNG KỲ ĐÃ ĐÓNG khỏi tổng (coi như
// không đóng góp, không phải "toàn bộ khoảng phải chưa từng đóng"), và CHỈ
// gắn TrangThai='DaDong' cho dòng gộp khi TẤT CẢ kỳ trong khoảng đều đóng
// (khớp đúng hành vi cũ khi khoảng chỉ có 1 kỳ duy nhất — xem
// compositeReportRunner.js phần loại thực thể "DaDong" ở BẤT KỲ khối
// target nào).
function aggregateTargetRowsByEntity(rows, mapEntity) {
  const byEntity = new Map();
  for (const row of rows) {
    if (!row.entityCode) continue;
    const entityCode = mapEntity ? mapEntity(row.entityCode, row.periodMonth, row) : row.entityCode;
    if (!entityCode) continue;
    if (!byEntity.has(entityCode)) byEntity.set(entityCode, []);
    byEntity.get(entityCode).push(row);
  }
  const out = [];
  for (const [entityCode, periodRows] of byEntity) {
    const openPeriods = periodRows.filter(r => r.TrangThai !== 'DaDong');
    const allClosed = periodRows.length > 0 && openPeriods.length === 0;
    const summed = { entityCode, periodMonth: null };
    const keys = new Set();
    for (const r of openPeriods) {
      for (const k of Object.keys(r)) {
        if (k !== 'entityCode' && k !== 'periodMonth' && k !== 'TrangThai') keys.add(k);
      }
    }
    // SỬA LỖI THẬT (bản 11.72, phát hiện qua review độc lập — báo cáo
    // "Doanh thu ngành hàng theo MTD" "Chỉ tiêu" LUÔN TRỐNG dù đã nhập đủ)
    // — TRƯỚC ĐÂY cộng MỌI key như SỐ (`typeof r[k] === 'number' ? r[k] :
    // 0`), kể cả field CHUỖI (vd `MaNganhHang`/`MaSieuThi` —
    // etl/lib/salesTargetsImport.js:parseGenericShape() tự ghi 2 field này
    // vào TargetsJson khi file nhập có cột MaNganhHang) — field chuỗi ĐÓ
    // LUÔN bị "cộng" ra 0 (không phải field số nào), làm hỏng giá trị gốc.
    // Domain MỚI `sales-targets-doanhthu-nganhhang-mtd` là nơi ĐẦU TIÊN đọc
    // lại `target.MaNganhHang` sau khi gộp (lib/doanhThuNganhHangMtdKeHoachRunner.js:
    // sumTargetsByNganhHang()) — `row.MaNganhHang` luôn = 0 (falsy) khiến
    // MỌI dòng chỉ tiêu bị coi "thiếu MaNganhHang" và bị bỏ qua, "Chỉ tiêu"
    // không bao giờ có số dù nhập đủ. CHỈ cộng field nào THẬT SỰ xuất hiện
    // dạng số ở ÍT NHẤT 1 kỳ (giữ NGUYÊN hành vi cộng dồn cũ cho mọi field
    // Chỉ tiêu số thật — kỳ nào thiếu/không phải số vẫn coi là 0, không đổi)
    // — field KHÔNG BAO GIỜ là số ở bất kỳ kỳ nào (vd MaNganhHang/MaSieuThi,
    // hằng định theo entityCode, không đổi theo kỳ) GIỮ giá trị KHÔNG RỖNG
    // đầu tiên gặp được thay vì cộng — ĐÚNG mẫu xử lý field không phải số
    // đã dùng ở lib/nganhHangBrgRunner.js (loại hẳn khỏi vòng cộng dồn).
    for (const k of keys) {
      const isNumericField = openPeriods.some(r => typeof r[k] === 'number');
      if (isNumericField) {
        summed[k] = openPeriods.reduce((sum, r) => sum + (typeof r[k] === 'number' ? r[k] : 0), 0);
      } else {
        const firstNonEmpty = openPeriods.find(r => r[k] !== undefined && r[k] !== null && r[k] !== '');
        if (firstNonEmpty) summed[k] = firstNonEmpty[k];
      }
    }
    if (allClosed) summed.TrangThai = 'DaDong';
    out.push(summed);
  }
  return out;
}

module.exports = { runSalesTargetsBlockRange, fetchTargetRows, aggregateTargetRowsByEntity };
