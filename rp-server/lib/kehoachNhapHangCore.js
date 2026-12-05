// lib/kehoachNhapHangCore.js — Lõi cho báo cáo MỚI "Kế hoạch nhập hàng"
// (bản 12.28, theo yêu cầu người dùng — xem "bc-ke-hoach-nhap-hang.md") —
// ghép 4 nguồn số liệu THEO TỪNG SIÊU THỊ (mã Điểm) thành 1 dòng:
//   1. Kế hoạch — nhập tay/upload Excel mỗi tháng, dwh.SalesTargets domain
//      'sales-targets-kehoach-nhap-hang' (field "KeHoachNhap").
//   2. Đã nhập NCC / 3. Nhận từ HUB — domain `nhaphang_chinhanh` (VIEW
//      `V_HCRC_NHAPHANG_CHINHANH`, measures GiaTriNhapNcc/GiaTriNhapHub)
//      cộng dồn theo ĐÚNG khoảng ngày báo cáo (filter "eventDate").
//   4. GT chờ giao — domain `don_dat_hang` đã có (đơn CÒN MỞ, TrangThai
//      'C'/'P' = chưa nhập/đã nhập 1 phần), lọc theo dimension `NgayGiao`
//      (ngày giao DỰ KIẾN) trong 7 NGÀY VỪA QUA tính đến ngày "đến" của bộ
//      lọc — NGƯỜI DÙNG XÁC NHẬN rõ: "không phải ngày báo cáo cộng 7, mà
//      trừ 7" (đơn trễ hẹn chưa nhận, KHÔNG phải đơn sắp tới).
//
// NGƯỜI DÙNG XÁC NHẬN (qua AskUserQuestion) — CHỈ 4 cột thô này, KHÔNG thêm
// % tính sẵn, KHÔNG thêm lại các cột phức tạp của file mẫu gốc (Tồn đầu/
// Tồn Nonmoving/Tồn trưng bày tối thiểu/Chỉ tiêu bán/lịch sử 6 tháng/
// "Add in"/cờ điều chỉnh thủ công...) — xem toàn bộ trao đổi trong phiên
// làm việc tạo báo cáo này.
const { sql } = require('../db');
const { loadDiemStkMapping, remapRowsToDiem } = require('./diemStkMapping');
const { loadHubMaDiemSet } = require('./hubStores');
const { runSalesTargetsBlockRange } = require('./salesTargetsReader');

const NHAPHANG_DOMAIN = 'nhaphang_chinhanh';
const DON_DAT_HANG_DOMAIN = 'don_dat_hang';
const TARGET_DOMAIN = 'sales-targets-kehoach-nhap-hang';
// CHO_GIAO_LOOKBACK_DAYS — 7 ngày VỪA QUA (quá khứ), KHÔNG phải 7 ngày
// tới — xem chú thích đầu file.
const CHO_GIAO_LOOKBACK_DAYS = 7;
// CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS — don_dat_hang là domain LỊCH SỬ
// NHIỀU NĂM (KeepHistory, có cả job Live lẫn "Lịch sử (DSMART16_EOM)") —
// lọc theo dimension NgayGiao (JSON_VALUE, không SARGable) trên TOÀN BỘ
// domain sẽ quét rất nặng. Đơn hàng hiếm khi đặt trước ngày giao dự kiến
// quá vài tháng — bound thêm EventDate (ngày TẠO chứng từ, cột THẬT có
// index, xem dwh/schema.sql) trong 90 ngày gần nhất để SQL Server seek
// trước, chỉ còn quét JSON_VALUE trên tập đã thu hẹp nhiều — KHÔNG ảnh
// hưởng kết quả (giả định hợp lý, không phải cắt bớt dữ liệu cần).
const CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS = 90;

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// fetchNhapNccHub — cộng dồn GiaTriNhapNcc/GiaTriNhapHub theo STK_ID (=
// EntityCode của domain này, xem seedNhapHangChinhanhSync.js) trong khoảng
// ngày báo cáo. Domain NHỎ (1 dòng/siêu thị/ngày, CHỈ 1 SourceSystem — job
// Live DUY NHẤT, KHÔNG có job Lịch sử chồng lấn) — SUM() trần AN TOÀN,
// không cần khử trùng (EntityCode,EventDate) như domain có 2 SourceSystem
// (xem lib/reportEngine.js:DEDUP_PARTITION_KEY).
async function fetchNhapNccHub(dwhPool, from, to) {
  const result = await dwhPool.request()
    .input('domain', sql.VarChar(50), NHAPHANG_DOMAIN)
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query(`
      SELECT EntityCode,
             SUM(CAST(JSON_VALUE(Measures, '$.GiaTriNhapNcc') AS DECIMAL(18,4))) AS GiaTriNhapNcc,
             SUM(CAST(JSON_VALUE(Measures, '$.GiaTriNhapHub') AS DECIMAL(18,4))) AS GiaTriNhapHub
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
      GROUP BY EntityCode
    `);
  return result.recordset.map(r => ({
    entityCode: r.EntityCode, sourceSystem: null, eventDate: null,
    dimensions: {},
    measures: { GiaTriNhapNcc: r.GiaTriNhapNcc || 0, GiaTriNhapHub: r.GiaTriNhapHub || 0 }
  }));
}

// fetchChoGiao — domain `don_dat_hang` CÓ 2 SourceSystem chồng lấn (Live +
// "Lịch sử (DSMART16_EOM)", xem seedDonDatHangHistorySync.js) — PHẢI khử
// trùng (EntityCode,EventDate) TRƯỚC khi lọc/cộng dồn, cùng kỹ thuật
// lib/reportEngine.js:DEDUP_PARTITION_KEY (CTE ROW_NUMBER(), giữ SyncedAt
// mới nhất) — KHÔNG dùng được dedupeRowsByEntityDate() JS-side ở đây vì
// cần GROUP BY theo 1 DIMENSION field (MaKho, không phải EntityCode thật)
// — khử trùng PHẢI làm Ở SQL trước GROUP BY đó, không làm được sau khi đã
// gộp theo MaKho.
async function fetchChoGiao(dwhPool, toDate) {
  const fromDate = addDaysISO(toDate, -CHO_GIAO_LOOKBACK_DAYS);
  const eventDateBound = addDaysISO(toDate, -CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS);

  const result = await dwhPool.request()
    .input('domain', sql.VarChar(50), DON_DAT_HANG_DOMAIN)
    .input('eventDateBound', sql.Date, eventDateBound)
    .input('fromDate', sql.Date, fromDate)
    .input('toDate', sql.Date, toDate)
    .query(`
      WITH Deduped AS (
        SELECT EntityCode, EventDate, Dimensions, Measures,
               ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
        FROM dwh.ReportFacts
        WHERE Domain = @domain AND EventDate >= @eventDateBound
      )
      SELECT JSON_VALUE(Dimensions, '$.MaKho') AS MaKho,
             SUM(CAST(JSON_VALUE(Measures, '$.ThanhTien') AS DECIMAL(18,4))) AS GiaTriChoGiao
      FROM Deduped
      WHERE __rn = 1
        AND JSON_VALUE(Dimensions, '$.TrangThai') IN ('C', 'P')
        AND TRY_CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayGiao')) BETWEEN @fromDate AND @toDate
      GROUP BY JSON_VALUE(Dimensions, '$.MaKho')
    `);
  return result.recordset
    .filter(r => r.MaKho)
    .map(r => ({
      entityCode: r.MaKho, sourceSystem: null, eventDate: null,
      dimensions: {}, measures: { GiaTriChoGiao: r.GiaTriChoGiao || 0 }
    }));
}

// loadKeHoachNhapHangData — hàm CHÍNH, gọi từ routes/reports.js (SourceType
// MỚI 'kehoachNhapHang', xem đăng ký ở rp-server/scripts/seedKeHoachNhapHangReport.js).
// Trả về mảng phẳng, 1 dòng/mã Điểm — đã có đủ Mã Điểm/Tên siêu thị/Là kho
// HUB/4 cột số, sẵn sàng cho reportEngine chung chiếu columns.
async function loadKeHoachNhapHangData(dwhPool, filterValues) {
  const range = filterValues.eventDate || {};
  if (!range.from || !range.to) return [];

  const [diemMapping, hubMaDiemSet, targetRows, nhapRows, choGiaoRows] = await Promise.all([
    loadDiemStkMapping(),
    loadHubMaDiemSet(),
    runSalesTargetsBlockRange(dwhPool, TARGET_DOMAIN, range.from, range.to),
    fetchNhapNccHub(dwhPool, range.from, range.to),
    fetchChoGiao(dwhPool, range.to)
  ]);

  const targetsByDiem = new Map(targetRows.map(r => [r.entityCode, r]));
  const nhapByDiem = new Map(remapRowsToDiem(nhapRows, diemMapping, false).map(r => [r.entityCode, r.measures]));
  const choGiaoByDiem = new Map(remapRowsToDiem(choGiaoRows, diemMapping, false).map(r => [r.entityCode, r.measures]));

  const out = [];
  for (const [maDiem, info] of diemMapping) {
    const nhap = nhapByDiem.get(maDiem) || {};
    const choGiao = choGiaoByDiem.get(maDiem) || {};
    const target = targetsByDiem.get(maDiem);
    out.push({
      maDiem,
      // "<mã> (chưa khai tên)" — ĐÚNG quy ước bắt buộc (bản 10.36, xem
      // CLAUDE.md "Tên hiển thị ... PHẢI lấy từ đúng bảng danh mục nguồn")
      // — KHÔNG để trống/hiện mã trần gây hiểu nhầm là lỗi đọc sai nguồn,
      // mirror đúng lib/voucherThuHoiRunner.js.
      tenSieuThi: info.tenSieuThi || `${maDiem} (chưa khai tên)`,
      laKhoHub: hubMaDiemSet.has(maDiem),
      keHoach: target && typeof target.KeHoachNhap === 'number' ? target.KeHoachNhap : null,
      daNhapNcc: nhap.GiaTriNhapNcc || 0,
      nhanTuHub: nhap.GiaTriNhapHub || 0,
      choGiao: choGiao.GiaTriChoGiao || 0
    });
  }
  return out;
}

module.exports = { loadKeHoachNhapHangData };
