// lib/asmRunner.js — SourceType='asm': báo cáo "ASM" (18/12/2026, theo yêu
// cầu người dùng — "Báo cáo ASM", thuộc Mua hàng), TOÀN HỆ THỐNG (nhiều
// siêu thị, mỗi siêu thị 1 bộ Tồn min riêng, xem etl.AsmTonMinTargets).
// 2 sheet chọn qua bộ lọc nội bộ `sheet` ('asm'/'recap'), mirror ĐÚNG cơ
// chế lib/doanhThuMtdKeHoachRunner.js (dispatcher theo SHEET_RUNNERS).
//
// KHÁC HẲN lib/stockAlertRunner.js ("Cảnh báo hàng tồn") — báo cáo đó CHỈ
// hiện dòng ĐANG cảnh báo (ẩn dòng an toàn); ASM liệt kê HẾT mọi cặp
// (MaDiem, MaHang) đã khai ở etl.AsmTonMinTargets, CHỈ tô màu khác nhau:
//   - CAM — Tồn hiện tại DƯỚI Tồn min (mã hàng vẫn đang "Hoạt động").
//   - XANH LÁ — Mã hàng KHÁC trạng thái "Hoạt động" (SKU_DEF.STATUS khác
//     '01' — bị khoá mua/bán/cả 2, hoặc KHÔNG có trong danh mục SKU_DEF),
//     tồn vẫn ở TRÊN/BẰNG Tồn min.
//   - ĐỎ — CẢ 2 đúng cùng lúc.
//   - Không tô — tồn >= Tồn min VÀ mã hàng đang Hoạt động.
// Dòng KHÔNG xác định được tồn kho (chưa từng đồng bộ ở đúng siêu thị đó)
// vẫn hiện (không bị ẩn), cột "Tồn hiện tại" để trống, KHÔNG tô cam/đỏ
// (không đủ căn cứ so sánh) — chỉ ghi chú ở cột "Cảnh báo".
//
// Nguồn dữ liệu:
//   - Tồn hiện tại + Tên hàng/Ngành hàng/NCC THEO SIÊU THỊ — domain
//     `tonkho_chitiet_sku` (xem bc-ton-kho-chi-tiet.md), EntityCode =
//     STK_ID + SKU_ID (mã nội bộ) — PHẢI quét toàn bộ domain rồi đối
//     chiếu NGƯỢC theo (MaChiNhanh, MaHangHienThi), Y HỆT
//     lib/stockAlertRunner.js (không tự dựng lại EntityCode được).
//   - Trạng thái mã hàng (CHUNG TOÀN CHUỖI, KHÔNG theo siêu thị —
//     SKU_DEF.STATUS chỉ có 1 giá trị/mã hàng) + TÊN HÀNG/NCC dự phòng khi
//     mã hàng CHƯA có dữ liệu tồn kho ở đúng siêu thị đó (vd mã mới quy
//     hoạch, chưa từng nhập/bán) — domain `pmh_full_barcode` (xem
//     bc-pmh-full-barcode.md).
//   - Tên siêu thị — "Ánh xạ Điểm - STK_ID" (lib/diemStkMapping.js).
// Mã điểm là Kho bị CHẶN NGAY LÚC NHẬP (etl/lib/asmTonMinTargetsImport.js),
// không cần lọc lại ở đây.
const { getPool } = require('../db');
const { getPoolForDataSource } = require('./dataSourcePool');
const { loadLatestDimensionsForDomainByCode, loadLatestDimensionsForDomain, loadLatestMeasure, daysAgoUTC } = require('./reportFactsHelpers');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { loadAsmTonMinTargets } = require('./asmTonMinTargets');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');

const KHO_SU_DUNG_RANG_BUOC_NGAY = 35; // domain tonkho_chitiet_sku — xem daysAgoUTC()
const TEN_HANG_MAC_DINH = 'Không có tên hàng trên hệ thống';
const FILL_CAM = 'FCE4D6';
const FILL_XANH = 'E2EFDA';
const FILL_DO = 'FFC7CE';

async function resolvePool(definition) {
  if (definition.dataSourceId) return getPoolForDataSource(definition.dataSourceId);
  return getPool('DWH');
}

function describeDetailColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maDiem', label: 'Mã điểm', width: 0.7 },
    { key: 'tenSieuThi', label: 'Tên siêu thị', width: 1.6 },
    { key: 'maHang', label: 'Mã hàng', width: 1.0 },
    { key: 'tenHang', label: 'Tên hàng (hệ thống)', width: 2.0 },
    { key: 'tenChungTPTS', label: 'Tên chung TPTS', width: 1.4 },
    { key: 'maNganhHang', label: 'Mã ngành hàng', width: 1.0 },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', width: 1.8 },
    { key: 'maNCC', label: 'Mã NCC', width: 0.8 },
    { key: 'tenNCC', label: 'Tên NCC', width: 2.0 },
    { key: 'tonHienTai', label: 'Tồn hiện tại', width: 0.9 },
    { key: 'tonMin', label: 'Tồn min', width: 0.8 },
    { key: 'trangThaiLabel', label: 'Trạng thái mã hàng', width: 1.5 },
    { key: 'canhBao', label: 'Cảnh báo', width: 2.2 }
  ];
}

function describeRecapColumns() {
  return [
    { key: 'maDiem', label: 'Mã điểm', width: 0.7 },
    { key: 'tenSieuThi', label: 'Tên siêu thị', width: 1.6 },
    { key: 'maNganhHang', label: 'Mã ngành hàng', width: 1.0 },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', width: 2.2 },
    { key: 'soMaTheoDoi', label: 'Số mã theo dõi', width: 1.0 },
    { key: 'soMaCam', label: 'Cảnh báo Cam (dưới Tồn min)', width: 1.4 },
    { key: 'soMaXanh', label: 'Cảnh báo Xanh lá (khác trạng thái)', width: 1.6 },
    { key: 'soMaDo', label: 'Cảnh báo Đỏ (cả 2)', width: 1.0 },
    { key: 'tyLeCanhBao', label: '% có cảnh báo', width: 1.0, format: 'percent' }
  ];
}

// buildDetailRows() — nạp mọi nguồn + tính cảnh báo cho MỖI dòng đã khai ở
// etl.AsmTonMinTargets. Trả về mảng "phẳng" (đã gắn __rowFillColor), dùng
// lại được CHO CẢ 2 sheet (sheet "asm" dùng thẳng, sheet "recap" nhóm lại).
async function buildDetailRows(definition, filterValues = {}) {
  let targets = await loadAsmTonMinTargets();
  // maDiem (TUỲ CHỌN, optionsSource.storeCatalog — mirror
  // seedPurchaseOrderReports.js) — rỗng = toàn hệ thống (hành vi mặc
  // định). filterValues.__storeScope (SERVER tự gắn theo phạm vi tài
  // khoản, bản 8.51) LUÔN áp dụng, không phụ thuộc người xem có tự chọn
  // "Siêu thị" hay không.
  const storeFilter = Array.isArray(filterValues.maDiem) && filterValues.maDiem.length ? new Set(filterValues.maDiem) : null;
  const storeScope = filterValues.__storeScope ? new Set(filterValues.__storeScope) : null;
  if (storeFilter) targets = targets.filter(t => storeFilter.has(t.maDiem));
  if (storeScope) targets = targets.filter(t => storeScope.has(t.maDiem));
  if (!targets.length) return [];

  const diemMapping = await loadDiemStkMapping();
  const pool = await resolvePool(definition);

  // Loại trừ Kho NGAY TẠI ĐÂY (KHÔNG chỉ ở lúc nhập — etl/lib/
  // asmTonMinTargetsImport.js:rejectKhoMaDiems()) — theo đúng quy tắc
  // CLAUDE.md "LOẠI TRỪ Kho" phải chặn ở ĐÚNG bước gắn STK_ID -> Mã Điểm,
  // ĐỘC LẬP với mọi lớp lọc khác (vd phòng trường hợp Mã điểm được nhập
  // Tồn min TRƯỚC khi có/được gán lại "Ánh xạ Điểm - STK_ID" là Kho).
  targets = targets.filter(t => {
    const info = diemMapping.get(t.maDiem);
    return !info || (info.loaiChuoi || '').toUpperCase() !== 'KHO';
  });
  if (!targets.length) return [];

  // Bước 1 — quét domain tồn kho CHI TIẾT THEO SIÊU THỊ, dựng lookup
  // NGƯỢC (STK_ID|MaHangHienThi) -> entityCode/dims, Y HỆT
  // lib/stockAlertRunner.js (EntityCode nội bộ, không tự dựng lại được).
  // Lọc TRƯỚC theo cột `MaHangHienThi` ĐÃ CÓ INDEX RIÊNG qua
  // loadLatestDimensionsForDomainByCode() (bản 11.55/14.33 — xem chú
  // thích đầy đủ ở reportFactsHelpers.js) thay vì quét NGUYÊN domain rồi
  // mới lọc trong JS — domain này giữ hàng trăm nghìn dòng, chỉ cần đúng
  // (các) mã hàng đã khai ở etl.AsmTonMinTargets.
  const wantedKeys = new Set();
  const wantedMaHang = new Set();
  for (const t of targets) {
    wantedMaHang.add(t.maHang);
    const info = diemMapping.get(t.maDiem);
    if (!info) continue;
    for (const stk of info.maStkMoi) wantedKeys.add(`${stk}|${t.maHang}`);
  }
  const stockDomain = definition.stockDomain || 'tonkho_chitiet_sku';
  const stockDims = await loadLatestDimensionsForDomainByCode(
    pool, stockDomain,
    ['MaChiNhanh', 'TenChiNhanh', 'MaHangHienThi', 'TenHang', 'MaNganhHang', 'TenNganhHang', 'MaNCC', 'TenNCC'],
    'MaHangHienThi', [...wantedMaHang],
    daysAgoUTC(KHO_SU_DUNG_RANG_BUOC_NGAY)
  );
  const stockByStkAndHang = new Map(); // "STK|MaHang" -> [entityCode, ...]
  for (const [entityCode, info] of stockDims) {
    const d = info.dimensions;
    if (!d.MaChiNhanh || !d.MaHangHienThi) continue;
    const key = `${d.MaChiNhanh}|${d.MaHangHienThi}`;
    if (!wantedKeys.has(key)) continue;
    if (!stockByStkAndHang.has(key)) stockByStkAndHang.set(key, []);
    stockByStkAndHang.get(key).push(entityCode);
  }
  const allMatchedEntityCodes = [...new Set([...stockByStkAndHang.values()].flat())];
  const stockMeasureByEntity = await loadLatestMeasure(pool, stockDomain, allMatchedEntityCodes, 'SoLuongTon');

  // Bước 2 — danh mục CHUNG TOÀN CHUỖI (Trạng thái + dự phòng Tên hàng/
  // NCC khi chưa có dữ liệu tồn kho ở đúng siêu thị) — domain nhỏ (~91
  // nghìn barcode, KHÔNG phải domain lớn như tonkho_chitiet_sku), quét
  // KHÔNG giới hạn ngày (giống cách lib/coreZeroStockRunner.js đọc
  // chainDomain nhỏ).
  const catalogDomain = definition.catalogDomain || 'pmh_full_barcode';
  const catalogDims = await loadLatestDimensionsForDomain(
    pool, catalogDomain, ['MaHangHienThi', 'TenHang', 'MaNCC', 'TenNCC', 'TrangThai', 'TrangThaiLabel']
  );
  const catalogByMaHang = new Map(); // MaHang -> dims (1 trong các barcode của mã đó, đủ dùng — xem chú thích)
  for (const [, info] of catalogDims) {
    const d = info.dimensions;
    if (!d.MaHangHienThi || catalogByMaHang.has(d.MaHangHienThi)) continue;
    catalogByMaHang.set(d.MaHangHienThi, d);
  }

  const rows = [];
  for (const t of targets) {
    const storeInfo = diemMapping.get(t.maDiem);
    const tenSieuThi = (storeInfo && storeInfo.tenSieuThi) || `${t.maDiem} (chưa khai tên)`;

    // Cộng dồn tồn qua MỌI STK_ID khớp siêu thị này (hiếm khi 1 Mã điểm
    // gộp nhiều kho ảo — xem lib/diemStkMapping.js) — lấy dims của
    // ENTITY ĐẦU TIÊN khớp làm đại diện (TenHang/NganhHang/NCC như nhau
    // giữa các STK cùng chuỗi, không cần gộp).
    let tonHienTai = null;
    let stockDimsMatched = null;
    if (storeInfo) {
      for (const stk of storeInfo.maStkMoi) {
        const entityCodes = stockByStkAndHang.get(`${stk}|${t.maHang}`);
        if (!entityCodes || !entityCodes.length) continue;
        for (const ec of entityCodes) {
          const v = stockMeasureByEntity.get(ec);
          if (v === undefined || v === null) continue;
          tonHienTai = (tonHienTai || 0) + v;
          if (!stockDimsMatched) stockDimsMatched = stockDims.get(ec).dimensions;
        }
      }
    }

    const catalog = catalogByMaHang.get(t.maHang) || null;
    const tenHang = (stockDimsMatched && stockDimsMatched.TenHang) || (catalog && catalog.TenHang) || TEN_HANG_MAC_DINH;
    const maNganhHang = (stockDimsMatched && stockDimsMatched.MaNganhHang) || null;
    const tenNganhHang = (stockDimsMatched && stockDimsMatched.TenNganhHang) || null;
    const maNCC = (stockDimsMatched && stockDimsMatched.MaNCC) || (catalog && catalog.MaNCC) || null;
    const tenNCC = (stockDimsMatched && stockDimsMatched.TenNCC) || (catalog && catalog.TenNCC) || null;

    const trangThai = catalog ? catalog.TrangThai : null;
    const trangThaiLabel = catalog ? catalog.TrangThaiLabel : 'Chưa có trong danh mục SKU_DEF';

    const duoiMin = tonHienTai !== null && tonHienTai < t.tonMin;
    const khacHoatDong = !catalog || trangThai !== '01';

    const canhBaoParts = [];
    if (duoiMin) canhBaoParts.push('Dưới Tồn min');
    if (khacHoatDong) canhBaoParts.push(catalog ? 'Khác trạng thái Hoạt động' : 'Mã hàng không có trong danh mục SKU_DEF');
    let canhBao = canhBaoParts.length ? canhBaoParts.join(' VÀ ') : '—';
    if (tonHienTai === null) {
      canhBao = canhBao === '—' ? 'Chưa có dữ liệu tồn kho' : `${canhBao} (chưa có dữ liệu tồn kho tại siêu thị này)`;
    }

    let fill = null;
    if (duoiMin && khacHoatDong) fill = FILL_DO;
    else if (duoiMin) fill = FILL_CAM;
    else if (khacHoatDong) fill = FILL_XANH;

    rows.push({
      maDiem: t.maDiem,
      tenSieuThi,
      maHang: t.maHang,
      tenHang,
      tenChungTPTS: t.tenChungTPTS,
      maNganhHang,
      tenNganhHang,
      maNCC,
      tenNCC,
      tonHienTai,
      tonMin: t.tonMin,
      trangThaiLabel,
      canhBao,
      __rowFillColor: fill,
      // Cờ nội bộ CHỈ dùng để nhóm ở sheet "recap" — KHÔNG phải cột hiển
      // thị (không có trong describeDetailColumns()/describeRecapColumns()
      // nên ExcelJS/web tự bỏ qua).
      __loaiCanhBao: duoiMin && khacHoatDong ? 'DO' : duoiMin ? 'CAM' : khacHoatDong ? 'XANH' : 'OK'
    });
  }
  return rows;
}

// pagination (bản mới, 19/12/2026, SỬA LỖI THẬT — người dùng báo cáo sheet
// "ASM (chi tiết)" hiện tới 300+ dòng trên web KHÔNG bị cắt, trong khi
// runAsmReport() bên dưới ĐÃ nhận đúng `pagination` từ route /run nhưng
// hàm này trước đây KHÔNG khai tham số thứ 3 nên âm thầm bỏ qua — ĐÂY là
// sheet PHẲNG (không có dòng __isSectionHeader/__isSubtotal như sheet
// "recap" bên dưới) nên ĐỦ ĐIỀU KIỆN dùng applyDisplayCap() như mọi báo
// cáo phẳng khác, theo đúng quy tắc 200 dòng (xem REPORT_WEB_DISPLAY_CAP ở
// lib/reportCellFormat.js). STT vẫn đánh theo TOÀN BỘ rows TRƯỚC khi cắt
// (đúng số dòng thật của báo cáo), applyDisplayCap() chỉ cắt mảng hiển thị
// CUỐI CÙNG, không đổi số STT của các dòng còn lại.
async function runAsmDetailSheet(definition, filterValues = {}, pagination) {
  const rows = await buildDetailRows(definition, filterValues);
  const columns = describeDetailColumns();
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  return { columns, rows: cappedRows, warnings };
}

function pctText(n, d) {
  return d ? Math.round((n / d) * 1000) / 10 : null;
}

function buildSubtotalRow(labelCols, groupRows) {
  const total = groupRows.length;
  const cam = groupRows.filter(r => r.__loaiCanhBao === 'CAM').length;
  const xanh = groupRows.filter(r => r.__loaiCanhBao === 'XANH').length;
  const do_ = groupRows.filter(r => r.__loaiCanhBao === 'DO').length;
  return {
    ...labelCols,
    soMaTheoDoi: total, soMaCam: cam, soMaXanh: xanh, soMaDo: do_,
    tyLeCanhBao: pctText(cam + xanh + do_, total),
    __isSubtotal: true
  };
}

async function runAsmRecapSheet(definition, filterValues = {}) {
  const detailRows = await buildDetailRows(definition, filterValues);
  const columns = describeRecapColumns();
  if (!detailRows.length) return { columns, rows: [] };

  const rows = [];

  // Khối A — theo SIÊU THỊ trước, bên trong chia theo NGÀNH HÀNG.
  rows.push({ __isSectionHeader: true, __sectionLabel: 'A. Theo SIÊU THỊ trước, bên trong mỗi siêu thị chia theo NGÀNH HÀNG' });
  const stores = [...new Map(detailRows.map(r => [r.maDiem, r.tenSieuThi])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [maDiem, tenSieuThi] of stores) {
    const rowsStore = detailRows.filter(r => r.maDiem === maDiem);
    rows.push(buildSubtotalRow({ maDiem, tenSieuThi, maNganhHang: '', tenNganhHang: 'TỔNG CỘNG SIÊU THỊ' }, rowsStore));
    const nganhList = [...new Map(rowsStore.map(r => [r.maNganhHang || '', r.tenNganhHang || '(chưa có dữ liệu ngành hàng)'])).entries()]
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    for (const [maNganhHang, tenNganhHang] of nganhList) {
      const rowsSub = rowsStore.filter(r => (r.maNganhHang || '') === maNganhHang);
      rows.push(buildSubtotalRow({ maDiem: '', tenSieuThi: '', maNganhHang, tenNganhHang }, rowsSub));
    }
  }

  // Khối B — theo NGÀNH HÀNG trước, bên trong chia theo SIÊU THỊ.
  rows.push({ __isSectionHeader: true, __sectionLabel: 'B. Theo NGÀNH HÀNG trước, bên trong mỗi ngành hàng chia theo SIÊU THỊ' });
  const nganhHangs = [...new Map(detailRows.map(r => [r.maNganhHang || '', r.tenNganhHang || '(chưa có dữ liệu ngành hàng)'])).entries()]
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  for (const [maNganhHang, tenNganhHang] of nganhHangs) {
    const rowsNganh = detailRows.filter(r => (r.maNganhHang || '') === maNganhHang);
    rows.push(buildSubtotalRow({ maDiem: '', tenSieuThi: '', maNganhHang, tenNganhHang: `TỔNG CỘNG NGÀNH HÀNG — ${tenNganhHang}` }, rowsNganh));
    const storesInNganh = [...new Map(rowsNganh.map(r => [r.maDiem, r.tenSieuThi])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [maDiem, tenSieuThi] of storesInNganh) {
      const rowsSub = rowsNganh.filter(r => r.maDiem === maDiem);
      rows.push(buildSubtotalRow({ maDiem, tenSieuThi, maNganhHang: '', tenNganhHang: '' }, rowsSub));
    }
  }

  return { columns, rows };
}

const ASM_SHEET_OPTIONS = [
  { value: 'asm', label: 'ASM (chi tiết)', runFn: runAsmDetailSheet },
  { value: 'recap', label: 'Recap', runFn: runAsmRecapSheet }
];
const ASM_SHEET_RUNNERS = Object.fromEntries(ASM_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const ASM_DEFAULT_SHEET = ASM_SHEET_OPTIONS[0].value;

async function runAsmReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || ASM_DEFAULT_SHEET;
  const runFn = ASM_SHEET_RUNNERS[sheet] || ASM_SHEET_RUNNERS[ASM_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

module.exports = { runAsmReport, ASM_SHEET_OPTIONS, ASM_DEFAULT_SHEET };
