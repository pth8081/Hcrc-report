// lib/voucherThuHoiRunner.js — SourceType='voucherThuHoi': báo cáo "Báo
// cáo thu hồi Voucher" (bản 11.96, theo yêu cầu người dùng — domain
// `voucher_thu_hoi`, xem "bc-voucher-thu-hoi.md").
//
// KHÔNG dùng SourceType='directDb' (dù đây cũng là 1 danh sách PHẲNG đọc
// thẳng dwh.ReportFacts) — vì cột "Siêu thị" PHẢI suy ra từ `StkId` qua
// "Ánh xạ Điểm - STK_ID" (etl.DiemStkMapping, theo yêu cầu người dùng —
// xem CLAUDE.md "Tên hiển thị ... PHẢI lấy từ đúng bảng danh mục nguồn"),
// mà hệ thống cột/công thức chung của 'directDb' (lib/reportEngine.js)
// KHÔNG có khái niệm tra bảng ánh xạ này — CHỈ đọc thẳng JSON đã lưu sẵn
// trong Dimensions. Mirror đúng kỹ thuật buildStkIdLookup() đã dùng ở
// lib/purchaseOrderRunner.js (báo cáo CHI TIẾT theo từng dòng/chứng từ,
// KHÔNG gộp nhiều kho về 1 dòng như lib/compositeReportRunner.js).
//
// KHÔNG đọc `pagination` như 'directDb' thật (OFFSET/FETCH SQL, xem
// lib/reportEngine.js:runReport()) — tải TOÀN BỘ dòng khớp bộ lọc trong 1
// lượt (giống 14 SourceType tuỳ biến khác, xem chú thích
// isDirectDbSourceType() ở lib/reportRunner.js), rồi applyDisplayCap() chỉ
// cắt hiển thị trên web — Excel/PDF (/export) luôn nhận ĐỦ. An toàn ở quy
// mô domain này (nhật ký giao dịch thật nhưng KHÔNG lớn như doanh thu/giao
// dịch chi nhánh — quan sát thực tế ~5-6 nghìn dòng/tháng) — nếu sau này
// domain phình to hơn nhiều, cần đổi sang true SQL pagination như
// 'directDb', KHÔNG dùng mẫu này nữa.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, buildStkIdLookup, buildKhoStkIdSet, resolveStoreScopeStkIds } = require('./diemStkMapping');
const { assignSttIfPresent, applyDisplayCap, sumNumericField, REPORT_ROW_SAFETY_CAP: SAFETY_CAP } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');

const DOMAIN = 'voucher_thu_hoi';

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian") — "Khoảng ngày báo cáo" ở đây
// TUỲ CHỌN (như 'directDb' thật, KHÁC customerProfileRunner.js/
// pushSaleRunner.js bắt buộc) — bỏ trống nghĩa là "không lọc theo ngày,
// hiện mọi dữ liệu", KHÔNG tự suy ra "hôm nay" (mirror ĐÚNG lý do ở
// lib/reportRunner.js:buildDirectDbPeriodLabel()).
function buildPeriodLabel(eventDate) {
  if (!eventDate || (!eventDate.from && !eventDate.to)) return null;
  if (eventDate.from && eventDate.to) {
    return eventDate.from === eventDate.to ? `Dữ liệu ngày ${formatDateVN(eventDate.from, '/')}` : `Dữ liệu từ ${formatDateVN(eventDate.from, '/')} đến ${formatDateVN(eventDate.to, '/')}`;
  }
  return eventDate.from ? `Dữ liệu từ ${formatDateVN(eventDate.from, '/')}` : `Dữ liệu đến ${formatDateVN(eventDate.to, '/')}`;
}

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    // Nhãn "Số voucher"/"Mã voucher"/"Ngày voucher" (bản 12.25, theo yêu
    // cầu người dùng — đổi chữ "giao dịch" thành "voucher", tránh nhầm với
    // domain giao dịch BÁN HÀNG thật (giaodich_chinhanh) — CHỈ đổi NHÃN
    // hiển thị, tên field nội bộ (soGiaoDich/maGiaoDich/ngayGiaoDich) GIỮ
    // NGUYÊN, tránh đổi vỡ chỗ khác đang dùng field này).
    { key: 'soGiaoDich', label: 'Số voucher', width: 1.6 },
    { key: 'maGiaoDich', label: 'Mã voucher', width: 0.8 },
    { key: 'ngayGiaoDich', label: 'Ngày voucher', width: 1 },
    { key: 'trangThai', label: 'Trạng thái', width: 0.8 },
    { key: 'buId', label: 'BU_ID', width: 0.8 },
    { key: 'stkId', label: 'STK_ID', width: 0.8 },
    { key: 'sieuThi', label: 'Siêu thị', width: 1.8 },
    { key: 'maKhachHang', label: 'Mã khách hàng', width: 1.2 },
    { key: 'maThe', label: 'Mã thẻ', width: 1.2 },
    { key: 'giaTri', label: 'Giá trị', width: 1 }
  ];
}

function formatDateOnly(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

function parseRow(dbRow) {
  return {
    entityCode: dbRow.EntityCode,
    eventDate: dbRow.EventDate,
    dimensions: dbRow.Dimensions ? JSON.parse(dbRow.Dimensions) : {},
    measures: dbRow.Measures ? JSON.parse(dbRow.Measures) : {}
  };
}

// filterValues.eventDate = {from,to} (dateRange, như 'directDb' — xem
// lib/reportEngine.js). filterValues.maKho = [STK_ID,...] (multiSelect) —
// lọc Ở JS SAU khi tải (KHÔNG persisted column riêng cho StkId trong
// dwh.ReportFacts, xem dwh/schema.sql) — chấp nhận được ở quy mô domain
// này, xem chú thích đầu file.
//
// filterValues.__storeScope (bản 11.97, theo yêu cầu người dùng — "siêu
// thị nào chỉ xem được báo cáo voucher của siêu thị đó") — SERVER tự gắn
// theo app.UserStoreAccess của người đang gọi (xem routes/reports.js,
// KHÔNG tin client tự khai) — null = "Toàn bộ" (HO), mảng MaDiem = CHỈ
// xem đúng các siêu thị đó. Dịch sang tập STK_ID qua
// resolveStoreScopeStkIds() (lib/diemStkMapping.js, MIRROR đúng cách
// lib/stockThresholdRunner.js đã làm) rồi lọc TRỰC TIẾP theo StkId —
// KHÁC lib/compositeReportRunner.js (báo cáo đó remap theo mã Điểm
// TRƯỚC khi lọc), vì báo cáo này vẫn hiển thị Ở CẤP KHO (STK_ID), không
// gộp lên cấp Điểm.
async function runVoucherThuHoiReport(definition, filterValues = {}, pagination) {
  const columns = describeColumns();
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], periodLabel: buildPeriodLabel(filterValues.eventDate) };

  const pool = await getPool('DWH');
  const request = pool.request().input('domain', sql.VarChar(50), DOMAIN);
  const conditions = ['Domain = @domain'];
  const eventDate = filterValues.eventDate;
  if (eventDate && eventDate.from) {
    request.input('fromDate', sql.Date, eventDate.from);
    conditions.push('EventDate >= @fromDate');
  }
  if (eventDate && eventDate.to) {
    request.input('toDate', sql.Date, eventDate.to);
    conditions.push('EventDate <= @toDate');
  }

  // TOP (SAFETY_CAP * 2) — KHÔNG lấy đúng SAFETY_CAP (phát hiện qua review
  // độc lập) — vì mỗi voucher THẬT có thể chiếm 2 dòng thô (Live + Lịch
  // sử, xem chú thích dedupeRowsByEntityDate() dưới đây) TRƯỚC khi khử
  // trùng; lấy ĐÚNG SAFETY_CAP dòng thô rồi mới khử trùng có thể cắt mất
  // tới NỬA số voucher THẬT phân biệt (2 dòng trùng ăn mất 1 "chỗ" lẽ ra
  // dành cho 1 voucher khác) — khử trùng TRƯỚC, áp trần SAFETY_CAP SAU
  // trên kết quả ĐÃ khử trùng mới đúng ý nghĩa "trần an toàn".
  const result = await request.query(`
    SELECT TOP (${SAFETY_CAP * 2}) EntityCode, EventDate, Dimensions, Measures, SyncedAt
    FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE ${conditions.join(' AND ')}
    ORDER BY EventDate DESC, Id DESC;
  `);
  // dedupeRowsByEntityDate (bản 12.75, SỬA LỖI THẬT "double voucher" —
  // domain voucher_thu_hoi có 2 job ETL (Live + Lịch sử) CÙNG ghi
  // dwh.ReportFacts, phân biệt theo SourceSystem (khác DataSourceId,
  // KHÔNG đè lên nhau — xem seedVoucherThuHoiHistorySync.js), cả 2 đều
  // KeepHistory=1 (APPEND, không UPDATE tại chỗ) — nếu 1 voucher được job
  // Live đồng bộ LÚC CÒN "live" trên DSMART16, rồi job Lịch sử đồng bộ LẠI
  // CHÍNH voucher đó sau khi DSMART16 archive sang DSMART16_EOM, 2 dòng
  // (SourceSystem khác nhau, CÙNG EntityCode=CARD_ID + EventDate) CÙNG tồn
  // tại trong dwh.ReportFacts — SELECT trần ở trên (không lọc
  // SourceSystem) trả về CẢ 2, hiện và cộng dồn ("Tổng cộng"/"Tóm tắt theo
  // loại") thành GẤP ĐÔI đúng 1 voucher thật. Hàm này (ĐÃ viết sẵn từ bản
  // 12.27 cho đúng tình huống này, xem chú thích đầy đủ ở
  // lib/reportFactsHelpers.js) giữ ĐÚNG 1 dòng/(EntityCode,EventDate) —
  // ưu tiên bản ghi SyncedAt mới nhất — PHẢI gọi TRƯỚC vòng lặp build
  // `rows` bên dưới, VÀ trước khi áp SAFETY_CAP (xem chú thích TOP ở trên).
  let dedupedRecordset = dedupeRowsByEntityDate(result.recordset);
  const isCut = dedupedRecordset.length > SAFETY_CAP || result.recordset.length >= SAFETY_CAP * 2;
  if (isCut) {
    console.warn(`⚠️  [voucherThuHoi] Đạt trần an toàn ${SAFETY_CAP} voucher (sau khử trùng) — thu hẹp "Khoảng ngày báo cáo" nếu thiếu dữ liệu.`);
    dedupedRecordset = dedupedRecordset.slice(0, SAFETY_CAP);
  }

  const maKhoFilter = Array.isArray(filterValues.maKho) && filterValues.maKho.length ? new Set(filterValues.maKho) : null;
  // soVoucherNeedle (theo yêu cầu người dùng — "thêm lọc tìm kiếm theo
  // voucher") — tìm GẦN ĐÚNG (chứa, không phân biệt hoa/thường) trên
  // "Số voucher" (dimensions.TransNum, xem describeColumns() — ĐÚNG số
  // voucher thật, KHÁC "Mã voucher"/TransCode luôn cố định 1 giá trị nên
  // không có ý nghĩa để tìm kiếm). Lọc ở tầng JS (giống maKhoFilter ở
  // trên) vì TransNum nằm trong cột Dimensions (JSON), không lọc được
  // thẳng bằng SQL WHERE trên dwh.ReportFacts.
  const soVoucherNeedle = typeof filterValues.soVoucher === 'string' && filterValues.soVoucher.trim()
    ? filterValues.soVoucher.trim().toLowerCase() : null;

  const diemMapping = await loadDiemStkMapping();
  const stkIdLookup = buildStkIdLookup(diemMapping);
  // khoStkIdSet (lib/diemStkMapping.js, bản mới 21/12/2026) — gồm CẢ
  // MaStkCu LẪN MaStkMoi của mọi mã Điểm Kho — review độc lập bắt lỗi
  // THẬT: tra Kho qua `stkIdLookup` (CHỈ MaStkMoi) sẽ BỎ SÓT voucher ghi
  // nhận dưới mã STK CŨ của 1 Kho từng đổi mã, nhất là khi người dùng lọc
  // theo khoảng ngày trong QUÁ KHỨ (filterValues.eventDate không giới
  // hạn, có thể chọn bất kỳ khoảng ngày lịch sử nào).
  const khoStkIdSet = buildKhoStkIdSet(diemMapping);

  const rows = [];
  for (const dbRow of dedupedRecordset) {
    const r = parseRow(dbRow);
    const stkId = r.dimensions.StkId || null;
    if (scopeStkIds && !scopeStkIds.has(stkId)) continue;
    if (soVoucherNeedle && !String(r.dimensions.TransNum || '').toLowerCase().includes(soVoucherNeedle)) continue;
    if (maKhoFilter && !maKhoFilter.has(stkId)) continue;
    const info = stkId ? stkIdLookup.get(stkId) : null;
    // Loại Kho (bản mới, 21/12/2026, theo yêu cầu người dùng — "chuỗi
    // định nghĩa 'Kho' không tính", báo cáo này KHÔNG thuộc 2 ngoại lệ
    // "Báo cáo tổng hợp doanh thu siêu thị") — SỬA LỖI THẬT: "Tổng cộng"
    // trước đây cộng dồn TOÀN BỘ `rows` (xem bên dưới), KHÁC
    // lib/purchaseOrderRunner.js (Kho = bên nhận hàng hợp lệ, cố ý giữ
    // lại) — voucher là giao dịch bán lẻ cho khách hàng cuối, Kho không
    // phải điểm bán lẻ nên KHÔNG để lọt vào cả danh sách chi tiết lẫn
    // "Tổng cộng". Đặt SAU `maKhoFilter` (bộ lọc "Kho" người dùng tự
    // chọn ở trên) — loại Kho LUÔN ÁP DỤNG, không phụ thuộc người dùng
    // có chọn lọc gì hay không.
    // Tra thẳng `khoStkIdSet` (gồm CẢ MaStkCu lẫn MaStkMoi) thay vì
    // `stkIdLookup` (CHỈ MaStkMoi, xem chú thích ở `khoStkIdSet` phía
    // trên) — review độc lập bắt lỗi THẬT 2 LẦN ở đúng dòng này: lần 1
    // đọc thẳng `info.loaiChuoi` (buildStkIdLookup() không trả field đó,
    // luôn undefined); lần 2 (bản sửa đầu) tra NGƯỢC qua
    // `diemMapping.get(info.maDiem)` nhưng CHỈ khớp MaStkMoi, bỏ sót
    // voucher ghi dưới mã STK CŨ của 1 Kho từng đổi mã.
    if (stkId && khoStkIdSet.has(stkId)) continue;
    rows.push({
      soGiaoDich: r.dimensions.TransNum,
      maGiaoDich: r.dimensions.TransCode,
      ngayGiaoDich: formatDateOnly(r.eventDate),
      trangThai: r.dimensions.Status,
      buId: r.dimensions.BuId,
      stkId,
      // "(chưa khai tên)" — ĐÚNG quy ước đã chốt (bản 10.36, xem
      // CLAUDE.md "Tên hiển thị ... PHẢI lấy từ đúng bảng danh mục
      // nguồn") — KHÔNG hiện mã trần gây hiểu nhầm là lỗi đọc sai nguồn.
      sieuThi: stkId ? (info ? info.tenSieuThi || `${stkId} (chưa khai tên)` : `${stkId} (chưa khai tên)`) : null,
      maKhachHang: r.dimensions.CustId,
      maThe: r.entityCode,
      giaTri: r.measures.ValueAmt
    });
  }

  // Dòng "Tổng cộng" (bản 12.9, theo yêu cầu người dùng — "đếm số lượng
  // [giao dịch] là bao nhiêu, giá trị giao dịch là bao nhiêu") — cộng dồn
  // trên TOÀN BỘ `rows` (TRƯỚC khi applyDisplayCap() cắt hiển thị web),
  // KHÔNG phải chỉ phần hiện ra — mirror đúng appendGrandTotal() ở
  // lib/purchaseOrderRunner.js (cùng lý do: "Tổng cộng" sai nếu chỉ cộng
  // vài trăm dòng đầu).
  //
  // PHẢI tính `loaiRows`/`tongGiaTri`/số lượng NGAY TẠI ĐÂY, TRƯỚC khi gọi
  // applyDisplayCap() (bản 12.76, SỬA LỖI THẬT người dùng phát hiện — "Tổng
  // cộng" ra số gấp đôi) — applyDisplayCap() (lib/reportCellFormat.js) trả
  // về CHÍNH `rows` làm `cappedRows` (CÙNG 1 object, không copy) khi KHÔNG
  // cần cắt hiển thị (vd lúc xuất Excel/PDF, không giới hạn trang) — lúc đó
  // `cappedRows.push(...loaiRows)`/`cappedRows.push({Tổng cộng...})` ở DƯỚI
  // (nếu đặt SAU applyDisplayCap như cũ) VÔ TÌNH mutate LUÔN mảng `rows`
  // gốc, khiến `rows.length`/`sumNumericField(rows, 'giaTri')` tính SAU đó
  // cộng nhầm CẢ chính các dòng "Loại"/"Tổng cộng" vừa push vào — ra số
  // gấp đôi đúng số thật (46 voucher/11.900.000đ → báo "49 voucher"/
  // "23.800.000đ", lệch đúng bằng tổng 3 dòng "Loại" cộng thêm 1 lần nữa).
  // Tính xong rồi MỚI gọi applyDisplayCap() — thứ tự gọi khi đó không còn
  // ảnh hưởng gì tới các giá trị ĐÃ chốt.
  let loaiRows = [];
  let tongGiaTri = 0;
  const rowCountForTotal = rows.length;
  if (rowCountForTotal) {
    // Tóm tắt theo loại voucher (bản 12.9, theo yêu cầu người dùng —
    // "đếm số lượng từng loại voucher là bao nhiêu" — xác nhận "loại" =
    // ĐÚNG mệnh giá cột "Giá trị" (giaTri) ĐÃ có sẵn trên từng dòng, KHÔNG
    // cần cột/nguồn dữ liệu mới, chỉ GROUP lại) — sắp xếp GIẢM DẦN theo
    // mệnh giá cho dễ đọc. Đặt TRƯỚC dòng "Tổng cộng" chung — dùng CHUNG
    // __isSubtotal (tô màu/in đậm, xem DataTable.jsx/exportExcel.js/
    // exportPdf.js) nhưng KHÔNG gắn __isGrandTotal (chỉ dòng "Tổng cộng"
    // CUỐI CÙNG mới là tổng chung thật sự).
    const byLoai = new Map(); // mệnh giá (giaTri) -> {count, tong}
    for (const r of rows) {
      const key = typeof r.giaTri === 'number' ? r.giaTri : null;
      let acc = byLoai.get(key);
      if (!acc) { acc = { count: 0, tong: 0 }; byLoai.set(key, acc); }
      acc.count += 1;
      acc.tong += key || 0;
    }
    loaiRows = [...byLoai.entries()]
      .sort((a, b) => (b[0] ?? -Infinity) - (a[0] ?? -Infinity))
      .map(([giaTri, acc]) => ({
        soGiaoDich: giaTri === null
          ? `Loại khác (${acc.count.toLocaleString('en-US')} voucher)`
          : `Loại ${giaTri.toLocaleString('en-US')}đ (${acc.count.toLocaleString('en-US')} voucher)`,
        giaTri: acc.tong,
        __isSubtotal: true
      }));
    tongGiaTri = sumNumericField(rows, 'giaTri');
  }

  // Đặt TRƯỚC assignSttIfPresent() — hàm đó tự để trống STT cho dòng
  // __isSubtotal, không đánh số nhầm dòng Tổng.
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination);
  if (rowCountForTotal) {
    cappedRows.push(...loaiRows);
    cappedRows.push({
      soGiaoDich: `Tổng cộng (${rowCountForTotal.toLocaleString('en-US')} voucher)`,
      giaTri: tongGiaTri,
      __isSubtotal: true,
      __isGrandTotal: true
    });
  }
  assignSttIfPresent(cappedRows, columns);
  return { columns, rows: cappedRows, warnings, periodLabel: buildPeriodLabel(filterValues.eventDate), rowLimit: isCut ? SAFETY_CAP : null };
}

module.exports = { runVoucherThuHoiReport };
