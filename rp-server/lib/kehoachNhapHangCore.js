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
const { DEDUP_PARTITION_KEY } = require('./reportEngine');
const { loadNsoMaDiemSet } = require('./nsoStores');

const NHAPHANG_DOMAIN = 'nhaphang_chinhanh';
const DON_DAT_HANG_DOMAIN = 'don_dat_hang';
const TARGET_DOMAIN = 'sales-targets-kehoach-nhap-hang';
// CHO_GIAO_LOOKBACK_DAYS — 7 ngày VỪA QUA (quá khứ), KHÔNG phải 7 ngày
// tới — xem chú thích đầu file.
const CHO_GIAO_LOOKBACK_DAYS = 7;
// CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS — don_dat_hang là domain LỊCH SỬ
// NHIỀU NĂM (KeepHistory, có cả job Live lẫn "Lịch sử (DSMART16_EOM)") —
// lọc theo dimension NgayGiao (JSON_VALUE, không SARGable) trên TOÀN BỘ
// domain sẽ quét rất nặng. Đơn hàng hiếm khi còn MỞ (chưa nhận xong) quá
// vài tháng kể từ lúc đặt — bound thêm EventDate (ngày TẠO chứng từ, cột
// THẬT có index, xem dwh/schema.sql) trong 180 ngày gần nhất để SQL Server
// seek trước, chỉ còn quét JSON_VALUE trên tập đã thu hẹp nhiều (180 thay
// vì 90 — RỘNG hơn mốc đơn thuần đặt-nhận, vì ở đây cần GIỮ ĐỦ CẢ dòng
// ĐẶT ban đầu của 1 đơn CŨ vẫn còn dở dang, không chỉ dòng gần nhất) —
// KHÔNG ảnh hưởng kết quả (giả định hợp lý, không phải cắt bớt dữ liệu
// cần).
const CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS = 180;

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// firstOfMonth — mirror ĐÚNG lib/doanhThuMtdKeHoachRunner.js/
// lib/doanhThuNganhHangMtdKeHoachRunner.js: dwh.SalesTargets lưu
// PeriodMonth = NGÀY 1 của tháng (format "generic", xem
// etl/lib/salesTargetsImport.js) — PHẢI đưa khoảng ngày báo cáo (có thể
// là 1 khoảng NGẮN giữa tháng, vd 7 ngày của cột "GT chờ giao") về đầu
// tháng TRƯỚC khi query `PeriodMonth BETWEEN @from AND @to`, nếu không
// khoảng ngắn giữa tháng sẽ KHÔNG khớp được dòng PeriodMonth=ngày-1, làm
// "Kế hoạch" trống SAI dù admin ĐÃ upload chỉ tiêu tháng đó.
function firstOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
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
    entityCode: String(r.EntityCode || '').trim(), sourceSystem: null, eventDate: null,
    dimensions: {},
    measures: { GiaTriNhapNcc: r.GiaTriNhapNcc || 0, GiaTriNhapHub: r.GiaTriNhapHub || 0 }
  }));
}

// fetchChoGiao — "còn chờ giao" = Giá trị ĐẶT (130/330) TRỪ Giá trị ĐÃ
// NHẬN (133/333), gộp theo ĐÚNG TỪNG MÃ HÀNG trong đơn (MaKho+SoDon+MaHang)
// — SỬA LỖI THẬT phát hiện qua review độc lập, 2 VÒNG:
//   Vòng 1: bản ĐẦU dùng `TrangThai IN ('C','P')` rồi SUM() thẳng ThanhTien
//     MỌI dòng khớp — SAI vì 1 đơn "Đã nhập 1 phần" có CẢ dòng ĐẶT lẫn dòng
//     NHẬN cùng mang TrangThai đó, cộng chung ra GẤP ĐÔI giá trị thật.
//   Vòng 2: bản SỬA LẦN 1 gộp CHỈ theo (MaKho+SoDon) — vẫn SAI với đơn CÓ
//     NHIỀU MÃ HÀNG: 1 mã hàng giao THỪA (GiaTriNhap > GiaTriDat của mã đó)
//     bị cộng gộp CHUNG VỚI mã hàng khác còn THIẾU trong CÙNG đơn trước khi
//     trừ, làm BÙ TRỪ ẢO giữa 2 mã hàng khác nhau → ẩn bớt phần còn thiếu
//     thật (xem đúng cảnh báo tại lib/purchaseOrderRunner.js dòng ~192-198:
//     PHẢI trừ ở cấp MÃ HÀNG rồi mới SUM phần dương, KHÔNG SUM trước rồi
//     mới trừ ở cấp đơn).
// Mirror ĐÚNG công thức đã chốt với người dùng ở
// lib/purchaseOrderRunner.js:aggregateByOrder() ("So sánh đặt–nhận" — gộp
// theo MaDiem+SoDon+MaHang, `SoLuongTheoDon` từ dòng ĐẶT 130/330,
// `SoLuongThucNhan` từ dòng NHẬN 133/333, xem bản 10.12/bc-don-dat-hang.md)
// — ở ĐÂY tính theo GIÁ TRỊ (ThanhTien) thay vì số lượng, và CHỈ giữ phần
// dương (còn thiếu) của TỪNG MÃ HÀNG trước khi cộng lên cấp siêu thị.
// NgayGiao (ngày giao DỰ KIẾN) lấy từ DÒNG ĐẶT của mã hàng đó trong đơn
// (MAX() — an toàn nếu có nhiều dòng do đặt lại cùng mã hàng).
//
// domain `don_dat_hang` CÓ 2 SourceSystem chồng lấn (Live + "Lịch sử
// (DSMART16_EOM)", xem seedDonDatHangHistorySync.js) — PHẢI khử trùng
// (EntityCode,EventDate) TRƯỚC khi gộp theo đơn, cùng kỹ thuật
// lib/reportEngine.js:DEDUP_PARTITION_KEY (CTE ROW_NUMBER(), giữ SyncedAt
// mới nhất).
//
// EventDate PHẢI chặn CẢ 2 ĐẦU (>= eventDateBound VÀ <= toDate) — SỬA LỖI
// THẬT phát hiện qua review độc lập: bản ĐẦU chỉ chặn ĐẦU DƯỚI, khiến khi
// chạy báo cáo cho 1 kỳ QUÁ KHỨ, dòng NHẬN (133/333) phát sinh SAU ngày
// "đến" của kỳ đó (nhưng trước "hôm nay") vẫn bị tính vào `GiaTriNhap`,
// làm giảm ảo "GT chờ giao" của kỳ quá khứ đó — đơn THẬT SỰ còn chờ giao
// tại đúng thời điểm "đến ngày" lại biến mất khỏi báo cáo vì đã được nhận
// sau đó. Chặn `EventDate <= @toDate` để chỉ tính đúng các dòng ĐÃ PHÁT
// SINH tại thời điểm báo cáo, cho kết quả ĐÚNG với cả báo cáo CHẠY CHO
// NGÀY HIỆN TẠI lẫn chạy LẠI cho 1 kỳ quá khứ.
async function fetchChoGiao(dwhPool, toDate) {
  const fromDate = addDaysISO(toDate, -CHO_GIAO_LOOKBACK_DAYS);
  const eventDateBound = addDaysISO(toDate, -CHO_GIAO_EVENTDATE_SAFETY_BOUND_DAYS);

  const result = await dwhPool.request()
    .input('domain', sql.VarChar(50), DON_DAT_HANG_DOMAIN)
    .input('eventDateBound', sql.Date, eventDateBound)
    .input('fromDate', sql.Date, fromDate)
    .input('toDate', sql.Date, toDate)
    .query(`
      SET NOCOUNT ON;
      -- Chỉ đơn có dòng đặt hẹn giao trong kỳ mới có mặt ở kết quả, nên tìm các đơn đó trước rồi mới đọc dòng của chúng (bản 15.6). Trước đó đọc và tách JSON mọi dòng của 180 ngày.
      SELECT DISTINCT SoDon INTO #Don FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate >= @eventDateBound AND EventDate <= @toDate AND LoaiGiaoDich IN ('130', '330') AND SoDon IS NOT NULL
        AND TRY_CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayGiao')) BETWEEN @fromDate AND @toDate;
      SELECT EntityCode, EventDate, Dimensions, Measures, __rn INTO #Dong FROM (
        SELECT f.EntityCode, f.EventDate, f.Dimensions, f.Measures,
               ROW_NUMBER() OVER (PARTITION BY CASE WHEN f.EntityCode IS NULL THEN CAST(f.Id AS NVARCHAR(30)) ELSE f.EntityCode END, f.EventDate ORDER BY f.SyncedAt DESC, f.Id DESC) AS __rn
        FROM #Don d INNER LOOP JOIN dwh.ReportFacts f WITH (FORCESEEK) ON f.SoDon = d.SoDon
        WHERE f.Domain = @domain AND f.EventDate >= @eventDateBound AND f.EventDate <= @toDate
      ) x WHERE __rn = 1;
      WITH Rows AS (
        SELECT
          JSON_VALUE(Dimensions, '$.MaKho') AS MaKho,
          JSON_VALUE(Dimensions, '$.SoDon') AS SoDon,
          JSON_VALUE(Dimensions, '$.MaHang') AS MaHang,
          JSON_VALUE(Dimensions, '$.LoaiGiaoDich') AS LoaiGiaoDich,
          TRY_CONVERT(DATE, JSON_VALUE(Dimensions, '$.NgayGiao')) AS NgayGiao,
          CAST(JSON_VALUE(Measures, '$.ThanhTien') AS DECIMAL(18,4)) AS ThanhTien
        FROM #Dong
      ),
      PerItem AS (
        SELECT MaKho, SoDon, MaHang,
          MAX(CASE WHEN LoaiGiaoDich IN ('130', '330') THEN NgayGiao END) AS NgayGiaoDon,
          SUM(CASE WHEN LoaiGiaoDich IN ('130', '330') THEN ThanhTien ELSE 0 END) AS GiaTriDat,
          SUM(CASE WHEN LoaiGiaoDich IN ('133', '333') THEN ThanhTien ELSE 0 END) AS GiaTriNhap
        FROM Rows
        WHERE MaKho IS NOT NULL AND SoDon IS NOT NULL AND MaHang IS NOT NULL
        GROUP BY MaKho, SoDon, MaHang
      )
      SELECT MaKho,
             SUM(CASE WHEN (GiaTriDat - GiaTriNhap) > 0 THEN GiaTriDat - GiaTriNhap ELSE 0 END) AS GiaTriChoGiao
      FROM PerItem
      WHERE NgayGiaoDon BETWEEN @fromDate AND @toDate
      GROUP BY MaKho
    `);
  return result.recordset
    // DSMART lưu mã kho kiểu CHAR nên có dấu cách ở cuối ("12801       "), không cắt thì không khớp mã kho ở trang Ánh xạ.
    .map(r => ({ ...r, MaKho: String(r.MaKho || '').trim() }))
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
//
// filterValues.__storeScope (SỬA LỖI THẬT phát hiện qua review độc lập —
// bản ĐẦU bỏ sót, lộ số liệu MỌI siêu thị cho người dùng bị giới hạn chỉ
// xem 1 siêu thị) — SERVER tự gắn theo app.UserStoreAccess (xem
// routes/reports.js, KHÔNG tin client tự khai), null = "Toàn bộ" (HO),
// mảng MaDiem = CHỈ xem đúng các siêu thị đó. Dữ liệu báo cáo này đã ở
// ĐÚNG cấp mã Điểm chuẩn (`for (const [maDiem, ...] of diemMapping)`,
// KHÁC lib/voucherThuHoiRunner.js hiển thị ở cấp STK_ID) — lọc TRỰC TIẾP
// theo `storeScope.has(maDiem)`, KHÔNG cần resolveStoreScopeStkIds().
async function loadKeHoachNhapHangData(dwhPool, filterValues) {
  const range = filterValues.eventDate || {};
  if (!range.from || !range.to) return [];

  const storeScope = Array.isArray(filterValues.__storeScope) ? new Set(filterValues.__storeScope) : null;
  if (storeScope && !storeScope.size) return [];

  const [diemMapping, hubMaDiemSet, nsoMaDiemSet, targetRows, nhapRows, choGiaoRows] = await Promise.all([
    loadDiemStkMapping(),
    loadHubMaDiemSet(),
    // nsoMaDiemSet (bản 12.32, theo yêu cầu người dùng — "phân ra Mart/
    // Minimart, có Tổng chuỗi vs LFL") — dùng ĐÚNG quy ước "LFL" đã có sẵn
    // trong hệ thống (Tổng chuỗi TRỪ các siêu thị nằm trong "Siêu thị NSO",
    // mirror lib/doanhThuMtdKeHoachRunner.js/lib/nganhHangBrgRunner.js —
    // KHÔNG tự nghĩ định nghĩa LFL riêng cho báo cáo này).
    loadNsoMaDiemSet(),
    runSalesTargetsBlockRange(dwhPool, TARGET_DOMAIN, firstOfMonth(range.from), firstOfMonth(range.to)),
    fetchNhapNccHub(dwhPool, range.from, range.to),
    fetchChoGiao(dwhPool, range.to)
  ]);

  const targetsByDiem = new Map(targetRows.map(r => [r.entityCode, r]));
  const nhapByDiem = new Map(remapRowsToDiem(nhapRows, diemMapping, false).map(r => [r.entityCode, r.measures]));
  const choGiaoByDiem = new Map(remapRowsToDiem(choGiaoRows, diemMapping, false).map(r => [r.entityCode, r.measures]));

  const out = [];
  for (const [maDiem, info] of diemMapping) {
    if (storeScope && !storeScope.has(maDiem)) continue;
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
      // loaiChuoi ('MART'/'MINIMART', admin tự khai ở "Ánh xạ Điểm -
      // STK_ID") + isNso — CHỈ dùng để gộp nhóm/tính "Tổng LFL" ở tầng
      // runner (xem kehoachNhapHangRunner.js), KHÔNG phải cột hiển thị
      // (không khai trong describeColumns()).
      loaiChuoi: info.loaiChuoi || null,
      isNso: nsoMaDiemSet.has(maDiem),
      keHoach: target && typeof target.KeHoachNhap === 'number' ? target.KeHoachNhap : null,
      daNhapNcc: nhap.GiaTriNhapNcc || 0,
      nhanTuHub: nhap.GiaTriNhapHub || 0,
      choGiao: choGiao.GiaTriChoGiao || 0
    });
  }
  return out;
}

module.exports = { loadKeHoachNhapHangData, NHAPHANG_DOMAIN };
