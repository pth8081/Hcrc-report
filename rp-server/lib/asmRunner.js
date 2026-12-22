// lib/asmRunner.js — SourceType='asm': báo cáo "ASM" (18/12/2026, theo yêu
// cầu người dùng — "Báo cáo ASM", thuộc Mua hàng), TOÀN HỆ THỐNG (nhiều
// siêu thị, mỗi siêu thị 1 bộ Tồn min riêng, xem etl.AsmTonMinTargets).
// 6 sheet chọn qua bộ lọc nội bộ `sheet` — 'asm' (chi tiết), 'recap' (Recap 1,
// tồn kho theo siêu thị), 'recap2' (Recap 2, quy hoạch theo ngành hàng, bản
// 19/12/2026), 'canhBaoTrangThai'/'canhBaoTonKho'/'canhBaoCa2' (3 sheet cảnh
// báo, cùng bản 19/12/2026) — mirror ĐÚNG cơ chế
// lib/doanhThuMtdKeHoachRunner.js (dispatcher theo SHEET_RUNNERS, xem
// ASM_SHEET_OPTIONS/ASM_SHEET_RUNNERS cuối file).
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
const { sql, getPool } = require('../db');
const { getPoolForDataSource } = require('./dataSourcePool');
const { loadLatestDimensionsForDomainByCode, loadLatestDimensionsForDomain, loadLatestMeasure, daysAgoUTC } = require('./reportFactsHelpers');
const { loadDiemStkMapping, buildKhoStkIdSet } = require('./diemStkMapping');
const { formatDateVN, nowLabelVN } = require('./reportTitleDate');
const { loadSkuStatusDelta } = require('./skuStatusHistory');
const { loadAsmTonMinTargets, loadAsmNganhHangNhom } = require('./asmTonMinTargets');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');

const KHO_SU_DUNG_RANG_BUOC_NGAY = 35; // domain tonkho_chitiet_sku — xem daysAgoUTC()
const TEN_HANG_MAC_DINH = 'Không có tên hàng trên hệ thống';
// 3 màu cảnh báo (bản 21/12/2026, theo yêu cầu người dùng "màu sắc cảnh
// báo cho đậm thêm") — ĐẬM HƠN bản gốc (vốn là 3 màu "Light Fill" nhạt
// có sẵn của Excel, ~80% lighter) 2 nấc trên cùng dải màu đó (~40%
// lighter) — vẫn đủ tương phản với CHỮ ĐEN (kiểm tra tỷ lệ tương phản
// WCAG: Cam 11.46:1, Xanh lá 12.2:1, Đỏ 7.46:1 — đều VƯỢT xa ngưỡng
// 4.5:1 tối thiểu cho văn bản thường), KHÔNG cần đổi màu chữ.
const FILL_CAM = 'F4B183';
const FILL_XANH = 'A9D18E';
const FILL_DO = 'F47174';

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
      // Cờ nội bộ CHỈ dùng để nhóm ở sheet "recap"/"recap2"/3 sheet cảnh
      // báo MỚI bên dưới — KHÔNG phải cột hiển thị (không có trong
      // describeDetailColumns()/describeRecapColumns() nên ExcelJS/web tự
      // bỏ qua).
      __loaiCanhBao: duoiMin && khacHoatDong ? 'DO' : duoiMin ? 'CAM' : khacHoatDong ? 'XANH' : 'OK',
      // ds2026DuKien/laMaCore (bản mới, 19/12/2026, sheet "Recap 2") — xem
      // etl.AsmTonMinTargets.DS2026DuKien/LaMaCore.
      ds2026DuKien: t.ds2026DuKien,
      laMaCore: t.laMaCore,
      // __canMoLaiTrangThai/__canKhaiMaMoi (bản mới, 19/12/2026) — TÁCH
      // RIÊNG 2 trường hợp con của `khacHoatDong` ở trên (xác nhận người
      // dùng: "Cần mở lại trạng thái" = mã ĐÃ CÓ trong SKU_DEF nhưng khoá
      // mua/bán; "Cần khai mã mới" = mã CHƯA CÓ trong SKU_DEF — 2 hành
      // động XỬ LÝ KHÁC NHAU hẳn, không gộp chung như `khacHoatDong`).
      __canMoLaiTrangThai: !!catalog && trangThai !== '01',
      __canKhaiMaMoi: !catalog,
      // __coMatTaiSieuThi (bản mới, 19/12/2026, sheet "Cảnh báo trạng thái
      // mã hàng") — mã này CÓ dữ liệu tồn kho (dù 0/âm) tại ĐÚNG siêu thị
      // này hay không — Trạng thái mã hàng CHUNG TOÀN CHUỖI (không đổi
      // theo siêu thị), nên cột "siêu thị" ở sheet đó chỉ có Ý NGHĨA đánh
      // dấu "có mặt/có bán" tại đúng siêu thị đó, KHÔNG lặp lại Trạng thái.
      __coMatTaiSieuThi: tonHienTai !== null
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

  // Theo SIÊU THỊ trước, bên trong chia theo NGÀNH HÀNG — SỬA bản
  // 22/12/2026, theo yêu cầu người dùng: bỏ hẳn khối "B. Theo NGÀNH HÀNG
  // trước, bên trong mỗi ngành hàng chia theo SIÊU THỊ" (trước đây đứng
  // ngay sau khối này) — khi báo cáo chỉ xem ĐÚNG 1 siêu thị (trường hợp
  // phổ biến nhất), khối B chỉ lặp lại Y HỆT số liệu của khối A theo thứ
  // tự khác, không thêm thông tin gì mới. KHÔNG còn 2 khối để phân biệt
  // nên bỏ luôn dòng tiêu đề "A. ..." — sheet giờ chỉ còn đúng 1 bảng.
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

  return { columns, rows };
}

// ============================================================
// Sheet "Recap 2" — QUY HOẠCH NGÀNH HÀNG (bản mới, 19/12/2026, theo yêu
// cầu người dùng) — xem bc-asm.md mục "Recap 2" cho công thức ĐẦY ĐỦ từng
// cột. Tóm tắt nguồn dữ liệu:
//   - "Mã quy hoạch"/DS mã quy hoạch/Core/Pareto/2 cột cảnh báo cuối — từ
//     CHÍNH detailRows (etl.AsmTonMinTargets đã khai, GỘP CHUNG mọi siêu
//     thị đang trong phạm vi xem — KHÔNG tách theo từng siêu thị).
//   - "Mã hiện có ST <tên>" — đếm mã hàng CÓ tồn kho (kể cả 0/âm) tại ĐÚNG
//     (siêu thị, ngành hàng) — domain `tonkho_chitiet_sku` (KHÔNG phải
//     `tonkho_sku` — domain đó THIẾU hẳn dimension MaNganhHang nên không
//     thể nhóm theo ngành hàng được, xem chú thích loadMaHienCoByStore()).
//     TÁCH THÀNH NHIỀU CỘT, mỗi siêu thị ĐANG XEM (bộ lọc "Siêu thị" rỗng
//     = TẤT CẢ siêu thị đang có quy hoạch) 1 cột riêng.
//   - "Doanh số All hệ thống (<khoảng ngày>)"/"Doanh số Siêu thị Quy
//     hoạch (<khoảng ngày>)" (bản 21/12/2026, thay 1 cột "DS <năm> toàn
//     ngành" cũ — theo yêu cầu người dùng quay lại mẫu cũ) — CẢ 2 TỰ ĐỘNG
//     từ doanh số THỰC BÁN (domain `doanhthu_sku_nganhhang`, đo DoanhThu
//     TỔNG gồm cả bán lẻ/buôn), mặc định CẢ NĂM của ngày hôm nay, có thể
//     đổi qua bộ lọc tuỳ chọn "dsNganhHangRange" — CHỈ KHÁC NHAU phạm vi
//     STK_ID: "All hệ thống" cộng TOÀN BỘ hệ thống (loại Kho, không giới
//     hạn theo bộ lọc Siêu thị); "Siêu thị Quy hoạch" CHỈ cộng (các) siêu
//     thị ĐANG XEM (xem buildRecap2Rows():scopedStkIds/systemStkIds).
function vietnamTodayISO() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

// resolveDsNganhHangRange() — mirror Ý NGHĨA resolveRequestedRange() ở
// lib/compositeReportRunner.js nhưng KHÔNG import hàm đó (field khác tên,
// mặc định khác hẳn — mặc định CẢ NĂM thay vì "hôm nay") — viết bản riêng
// tại đây theo đúng quy ước "mỗi runner tự chứa bản copy nhỏ, tránh vòng
// lặp require" đã dùng ở nhiều runner khác trong dự án.
function resolveDsNganhHangRange(filterValues) {
  const raw = filterValues && filterValues.dsNganhHangRange;
  const today = vietnamTodayISO();
  if (raw && typeof raw === 'object' && (raw.from || raw.to)) {
    const from = raw.from || raw.to;
    const to = raw.to || raw.from;
    return from <= to ? { from, to } : { from: to, to: from };
  }
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

// loadDoanhThuToanNganh() — SUM DoanhThu TRỰC TIẾP qua SQL (KHÔNG dùng
// loadSumOverRange() ở reportFactsHelpers.js — hàm đó cần SẴN danh sách
// EntityCode cụ thể, trong khi "DS toàn ngành" cần CỘNG DỒN DoanhThu của
// MỌI mã hàng — kể cả mã KHÔNG nằm trong quy hoạch — tại đúng (STK_ID,
// MaNganhHang), không biết trước danh sách mã hàng). Domain
// `doanhthu_sku_nganhhang` có CẢ job Live lẫn job Lịch sử (2 SourceSystem
// chồng lấn vài tháng gần nhất — xem seedDoanhThuSkuNganhHangSync.js
// --with-history) nên BẮT BUỘC khử trùng (EntityCode, EventDate) giữ
// SyncedAt mới nhất trước khi SUM, giống ĐÚNG mẫu
// lib/reportEngine.js:DEDUP_PARTITION_KEY — nếu không sẽ CỘNG GẤP ĐÔI số
// liệu ở những ngày cả 2 job cùng có dữ liệu.
async function loadDoanhThuToanNganh(pool, stkIds, fromDate, toDate) {
  if (!stkIds.length) return new Map();
  const request = pool.request();
  request.input('domain', sql.VarChar(50), 'doanhthu_sku_nganhhang');
  request.input('tuNgay', sql.Date, fromDate);
  request.input('denNgay', sql.Date, toDate);
  const stkParams = stkIds.map((s, i) => {
    const p = `stk${i}`;
    request.input(p, sql.NVarChar(50), s);
    return `@${p}`;
  });
  const result = await request.query(`
    SELECT StkId, MaNganhHang, SUM(TongDoanhThu) AS TongDoanhThu FROM (
      SELECT StkId, MaNganhHang,
             CAST(JSON_VALUE(Measures, '$.DoanhThu') AS DECIMAL(18,4)) AS TongDoanhThu,
             ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC) AS rn
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND EventDate BETWEEN @tuNgay AND @denNgay
        AND StkId IN (${stkParams.join(', ')})
    ) t
    WHERE rn = 1
    GROUP BY StkId, MaNganhHang
  `);
  const map = new Map(); // "STK_ID|MaNganhHang" -> tổng doanh thu
  for (const row of result.recordset) {
    // .trim() BẮT BUỘC (SỬA LỖI THẬT, phát hiện 22/12/2026 qua báo cáo
    // người dùng — "Recap 2 nhiều cột không có số mà dữ liệu đã có rồi")
    // — ĐÚNG lớp lỗi đã gặp/đã sửa nhiều lần ở các file khác trong dự án
    // (vd lib/top200SaleRunner.js:buildChainTotals(),
    // lib/doanhThuNganhHangMtdKeHoachRunner.js) — cột `StkId`/`MaNganhHang`
    // trả về từ SQL Server (CAST JSON_VALUE(...) AS NVARCHAR, nguồn VIEW
    // KHÔNG RTRIM, lưu CHAR có đệm khoảng trắng, vd "12171       ") KHÔNG
    // TỰ GỌN khi SELECT — IN (...) ở WHERE phía trên vẫn khớp đúng (SQL
    // Server bỏ qua khoảng trắng THỪA Ở CUỐI khi so sánh `=`), nhưng GIÁ
    // TRỊ TRẢ VỀ dùng làm khoá Map ở đây vẫn giữ nguyên phần đệm — nơi gọi
    // (buildNganhRow() bên dưới) tra `doanhThuMap.get(\`${stk}|${maNganhHang}\`)`
    // bằng giá trị SẠCH (từ etl.DiemStkMapping/detailRows, không đệm)
    // KHÔNG BAO GIỜ khớp được khoá có đệm này — toàn bộ "Doanh số All hệ
    // thống"/"Doanh số Siêu thị Quy hoạch" ra 0 dù dữ liệu nguồn có thật.
    const stkId = (row.StkId || '').trim();
    const maNganhHang = (row.MaNganhHang || '').trim();
    map.set(`${stkId}|${maNganhHang}`, Number(row.TongDoanhThu) || 0);
  }
  return map;
}

// buildStoresForColumns() — ĐÚNG danh sách siêu thị ĐANG XEM (bộ lọc
// "Siêu thị" rỗng -> detailRows đã gồm TẤT CẢ siêu thị có quy hoạch, xem
// buildDetailRows()), dùng chung cho Recap 2 LẪN 3 sheet "Cảnh báo" —
// mỗi siêu thị 1 cột riêng (dọn theo review độc lập, tránh 4 chỗ copy
// cùng 1 đoạn code).
function buildStoresForColumns(detailRows) {
  return [...new Map(detailRows.map(r => [r.maDiem, r.tenSieuThi])).entries()]
    .map(([maDiem, tenSieuThi]) => ({ maDiem, tenSieuThi }))
    .sort((a, b) => a.maDiem.localeCompare(b.maDiem));
}

// loadMaHienCoByStore() — đếm mã hàng ĐANG CÓ TỒN KHO (kể cả 0/âm) theo
// (siêu thị, ngành hàng) — domain `tonkho_chitiet_sku` (dimension đủ
// MaChiNhanh+MaHangHienThi+MaNganhHang), quét KHÔNG giới hạn theo danh
// sách mã hàng quy hoạch (khác buildDetailRows() ở trên — hàm đó CHỈ quét
// đúng các mã ĐÃ khai, dùng cho "ASM"/"Recap 1"; ở đây cần ĐẾM TOÀN BỘ mã
// hàng hiện có tại siêu thị đó để so sánh với "Mã quy hoạch").
// Trả về { byStore, unmappedStores } — TÁCH RIÊNG 2 trường hợp (SỬA theo
// review độc lập — bản gốc gộp lẫn 2 trường hợp này thành CÙNG 1 giá trị
// 0, gây hiểu nhầm "Tăng/giảm" đọc như CẢ ngành hàng cần nhập thêm trong
// khi nguyên nhân THẬT là thiếu khai etl.DiemStkMapping cho đúng siêu thị
// đó):
//   - Siêu thị CÓ khai STK nhưng ngành hàng đó THẬT SỰ không còn mã nào
//     tồn kho -> 0 THẬT.
//   - Siêu thị CHƯA khai STK nào ở etl.DiemStkMapping (admin thiếu bước
//     ánh xạ) -> KHÔNG đọc được số thật, liệt kê riêng ở `unmappedStores`
//     để nơi gọi hiển thị khác 0 (vd "(chưa khai STK)") thay vì để lẫn
//     vào tổng.
async function loadMaHienCoByStore(pool, storesForColumns, diemMapping) {
  const stkToMaDiem = new Map();
  const unmappedStores = new Set();
  for (const s of storesForColumns) {
    const info = diemMapping.get(s.maDiem);
    if (!info || !info.maStkMoi || !info.maStkMoi.length) { unmappedStores.add(s.maDiem); continue; }
    for (const stk of info.maStkMoi) stkToMaDiem.set(stk, s.maDiem);
  }
  const allStkIds = [...stkToMaDiem.keys()];
  const byStore = new Map(); // maDiem -> maNganhHang -> Set<maHang>
  if (!allStkIds.length) return { byStore, unmappedStores };

  const dims = await loadLatestDimensionsForDomainByCode(
    pool, 'tonkho_chitiet_sku', ['MaChiNhanh', 'MaHangHienThi', 'MaNganhHang'],
    'MaChiNhanh', allStkIds, daysAgoUTC(KHO_SU_DUNG_RANG_BUOC_NGAY)
  );
  for (const [, info] of dims) {
    const d = info.dimensions;
    if (!d.MaChiNhanh || !d.MaHangHienThi) continue;
    const maDiem = stkToMaDiem.get(d.MaChiNhanh);
    if (!maDiem) continue;
    const maNganhHang = d.MaNganhHang || '';
    if (!byStore.has(maDiem)) byStore.set(maDiem, new Map());
    const byNganh = byStore.get(maDiem);
    if (!byNganh.has(maNganhHang)) byNganh.set(maNganhHang, new Set());
    byNganh.get(maNganhHang).add(d.MaHangHienThi);
  }
  return { byStore, unmappedStores };
}

// describeRecap2Columns() — bản 21/12/2026, theo yêu cầu người dùng gửi
// kèm file mẫu "ASM" cũ (trước bản 19/12/2026 đổi gộp) — QUAY LẠI đúng 3
// cột doanh số TÁCH RIÊNG như file mẫu đó (Doanh số All hệ thống/Doanh số
// Siêu thị Quy hoạch/Tỷ trọng DS STQH), THAY HẲN 2 cột "DS <năm> toàn
// ngành"/"% DS giữ lại" (bản cũ chỉ gộp lại 1 cột, không tách All hệ
// thống riêng) — xem buildRecap2Rows() để biết công thức TỪNG cột.
function describeRecap2Columns(storesForColumns, dsLabelAllHeThong, dsLabelSieuThiQuyHoach) {
  const columns = [
    { key: 'maNganhHang', label: 'Mã ngành/nhóm', width: 0.9 },
    { key: 'tenHienThi', label: 'Ngành hàng/nhóm hàng', width: 2.6 }
  ];
  for (const s of storesForColumns) {
    columns.push({ key: `maHienCo_${s.maDiem}`, label: `Mã hiện có ${s.tenSieuThi || s.maDiem}`, width: 1.3 });
  }
  columns.push(
    { key: 'maQuyHoach', label: 'Mã quy hoạch', width: 1.1 },
    { key: 'tangGiam', label: 'Tăng/giảm hệ thống DSM', width: 1.2 },
    { key: 'skuTangGiamGoc', label: 'Sku Tăng giảm sau quy hoạch gốc', width: 1.3 },
    { key: 'dsAllHeThong', label: dsLabelAllHeThong, width: 1.7 },
    { key: 'dsSieuThiQuyHoach', label: dsLabelSieuThiQuyHoach, width: 1.9 },
    { key: 'tyTrongDsStqh', label: 'Tỷ trọng DS STQH/ Tổng toàn chuỗi', width: 1.3, format: 'percent' },
    { key: 'dsMaQuyHoach', label: 'DS mã quy hoạch', width: 1.7 },
    { key: 'maCoreTrongQH', label: 'Mã Core trong QH', width: 1.1 },
    { key: 'dsCoreTrongQH', label: 'DS mã Core trong QH', width: 1.7 },
    { key: 'pctCoreDsNganh', label: '% DS Core/DS ngành', width: 1.1, format: 'percent' },
    { key: 'pareto80Count', label: 'Số mã QH tạo 80% DS', width: 1.2 },
    { key: 'pctTrenMaQuyHoach', label: '% trên mã quy hoạch', width: 1.1, format: 'percent' },
    { key: 'qhDangHetHang', label: 'QH đang hết hàng', width: 1.1 },
    { key: 'canMoLaiTrangThai', label: 'Cần mở lại trạng thái', width: 1.2 },
    { key: 'canKhaiMaMoi', label: 'Cần khai mã mới', width: 1.1 }
  );
  return columns;
}

// buildRecap2HeaderColors() — bản mới, 22/12/2026, theo yêu cầu người dùng
// gửi kèm file mẫu "ASM_2" ("Recap 2 bạn làm màu sắc tiêu đề giống trong
// file báo cáo này nhé") — ĐÚNG 3 màu lấy mẫu PIXEL thật từ file đó:
//   - "Doanh số Siêu thị Quy hoạch"/"Tỷ trọng DS STQH/ Tổng toàn chuỗi" —
//     nền XANH LÁ ĐẬM 00B050, chữ TRẮNG đậm (2 chỉ số doanh số/tỷ trọng
//     người dùng muốn nổi bật nhất).
//   - "QH đang hết hàng" — nền CAM F79646, chữ đen.
//   - MỌI cột còn lại (kể cả "Mã ngành/nhóm" — xác nhận người dùng muốn
//     đồng nhất, không giữ màu header mặc định cũ nữa) — nền XANH NHẠT
//     B7DEE8 (tương đương "Accent 5, Lighter 60%" trong theme Excel
//     gốc của file mẫu).
// Dùng standaloneColumnColors/standaloneColumnFontColors (xem lib/
// reportCellFormat.js) — Recap 2 KHÔNG khai columnGroups (sheet phẳng) nên
// PHẢI qua đúng 2 cơ chế này (vừa mở rộng áp dụng được cho sheet phẳng ở
// lib/exportExcel.js/lib/exportPdf.js/lib/emailBodyRenderer.js/
// DataTable.jsx) thay vì chỉ 1 màu `flatHeaderFill` đồng loạt như mặc định.
const RECAP2_GREEN_KEYS = new Set(['skuTangGiamGoc', 'dsSieuThiQuyHoach', 'tyTrongDsStqh']);
const RECAP2_ORANGE_KEYS = new Set(['qhDangHetHang']);
function buildRecap2HeaderColors(columns) {
  const standaloneColumnColors = {};
  const standaloneColumnFontColors = {};
  for (const col of columns) {
    // Khai rõ chữ đen: header trên web mặc định chữ xám, khác file mẫu.
    standaloneColumnFontColors[col.key] = '000000';
    if (RECAP2_GREEN_KEYS.has(col.key)) {
      standaloneColumnColors[col.key] = '00B050';
      standaloneColumnFontColors[col.key] = 'FFFFFF';
    } else if (RECAP2_ORANGE_KEYS.has(col.key)) {
      standaloneColumnColors[col.key] = 'F79646';
    } else {
      standaloneColumnColors[col.key] = 'B7DEE8';
    }
  }
  return { standaloneColumnColors, standaloneColumnFontColors };
}

// computePareto80() — số mã TỐI THIỂU (sắp DS dự kiến giảm dần) để tổng DS
// của ĐÚNG các mã đó đạt ≥80% TỔNG DS mã quy hoạch (KHÔNG phải DS toàn
// ngành — xác nhận người dùng). Mã KHÔNG có DS dự kiến (để trống lúc nhập)
// bị LOẠI khỏi xếp hạng (không có cơ sở so sánh).
function computePareto80(dsValues) {
  const total = dsValues.reduce((s, v) => s + v, 0);
  if (!total) return 0;
  const sorted = [...dsValues].sort((a, b) => b - a);
  let cum = 0;
  let count = 0;
  for (const v of sorted) {
    cum += v;
    count++;
    if (cum >= total * 0.8) break;
  }
  return count;
}

// sumMap() — SỬA LỖI THẬT (phát hiện trước khi review) — `map.get(...)` ở
// đây trả về 1 `Set<maHang>` (xem loadMaHienCoByStore()), KHÔNG PHẢI số —
// PHẢI lấy `.size` (số phần tử), không trả thẳng cái Set ra ngoài (gán Set
// vào ô báo cáo sẽ hiện "[object Set]" thay vì số đếm).
function sumMap(map, maNganhHang) {
  if (!map) return 0;
  const set = map.get(maNganhHang);
  return set ? set.size : 0;
}

async function buildRecap2Rows(definition, filterValues = {}) {
  const detailRows = await buildDetailRows(definition, filterValues);
  const range = resolveDsNganhHangRange(filterValues);
  // yearTag/2 nhãn ĐỘNG theo khoảng ngày đang xem (quy tắc CLAUDE.md "mọi
  // báo cáo PHẢI thể hiện đúng khoảng thời gian dữ liệu trên tiêu đề cột",
  // giữ nguyên tinh thần dsLabel cũ) — ÁP DỤNG cho CẢ 2 cột doanh số tách
  // riêng (bản 21/12/2026, quay lại đúng tên cột của file mẫu cũ người
  // dùng gửi, xem describeRecap2Columns()).
  const yearTag = `${range.from.slice(0, 4)}${range.from.slice(0, 4) !== range.to.slice(0, 4) ? `-${range.to.slice(0, 4)}` : ''}`;
  const dsLabelAllHeThong = `Doanh số All hệ thống (${yearTag})`;
  const dsLabelSieuThiQuyHoach = `Doanh số Siêu thị Quy hoạch (${yearTag})`;
  const pool = await resolvePool(definition);
  if (!detailRows.length) {
    const emptyColumns = describeRecap2Columns([], dsLabelAllHeThong, dsLabelSieuThiQuyHoach);
    const { startedOn } = await loadSkuStatusDelta(pool, range.from, range.to);
    return { columns: emptyColumns, rows: [], skuHistoryStartedOn: startedOn, ...buildRecap2HeaderColors(emptyColumns) };
  }

  // storesForColumns — ĐÚNG danh sách siêu thị ĐANG XEM (bộ lọc "Siêu thị"
  // rỗng -> detailRows đã gồm TẤT CẢ siêu thị có quy hoạch, xem
  // buildDetailRows()) — mỗi siêu thị 1 cột "Mã hiện có" riêng (xác nhận
  // người dùng).
  const storesForColumns = buildStoresForColumns(detailRows);

  const diemMapping = await loadDiemStkMapping();
  const nhomRows = await loadAsmNganhHangNhom();
  const nhomMap = new Map(); // "maDiem|maNganhHang" -> nhomLon
  for (const n of nhomRows) nhomMap.set(`${n.maDiem}|${n.maNganhHang}`, n.nhomLon);

  // allStkIdsOf() — CẢ mã STK mới lẫn mã STK cũ của siêu thị (bản 14.59, yêu cầu
  // người dùng): siêu thị đổi mã STK khi đóng/mở lại, doanh số thời dùng mã cũ vẫn
  // là của siêu thị đó. Bỏ mã cũ nào nay là mã MỚI của siêu thị khác, tránh cộng nhầm.
  const currentStkOwner = new Map([...diemMapping.values()].flatMap(info => info.maStkMoi.map(stk => [stk, info])));
  function allStkIdsOf(info) {
    if (!info) return [];
    return [...info.maStkMoi, ...info.maStkCu.filter(stk => !currentStkOwner.has(stk) || currentStkOwner.get(stk) === info)];
  }
  // khoStkIds TRƯỚC — dùng để loại Kho khỏi CẢ 2 tập STK_ID bên dưới (đúng
  // quy tắc CLAUDE.md "mọi báo cáo PHẢI loại trừ Kho, TRỪ đúng Báo cáo
  // tổng hợp doanh thu siêu thị" — báo cáo này KHÔNG phải ngoại lệ đó).
  const khoStkIds = buildKhoStkIdSet(diemMapping);
  // scopedStkIds — CHỈ (các) siêu thị ĐANG XEM (dùng cho "Doanh số Siêu
  // thị Quy hoạch" — ĐÚNG công thức "DS toàn ngành" cũ, chỉ đổi tên) —
  // LOẠI Kho TƯỜNG MINH ở đây nữa (review độc lập chỉ ra: dù trên thực tế
  // storesForColumns tới từ danh sách quy hoạch ASM, vốn không bao giờ
  // nhắm vào Kho, KHÔNG có gì ở code này TỰ ĐẢM BẢO điều đó — lọc rõ ràng
  // để scopedStkIds LUÔN là tập con thật của systemStkIds, tránh
  // "Tỷ trọng DS STQH/ Tổng toàn chuỗi" lỡ vượt quá 100% nếu giả định đó
  // sai trong 1 thay đổi sau này).
  const scopedStkIds = [...new Set(storesForColumns.flatMap(s => allStkIdsOf(diemMapping.get(s.maDiem))))]
    .filter(stk => !khoStkIds.has(stk));
  // systemStkIds — TOÀN BỘ hệ thống, KHÔNG giới hạn theo bộ lọc Siêu thị
  // (dùng cho "Doanh số All hệ thống" — cột MỚI, bản 21/12/2026, theo xác
  // nhận người dùng).
  const systemStkIds = [...new Set([...diemMapping.values()].flatMap(allStkIdsOf))].filter(stk => !khoStkIds.has(stk));
  // 1 truy vấn DUY NHẤT với HỢP của 2 tập STK_ID (scopedStkIds giờ CHẮC
  // CHẮN là tập con của systemStkIds nhờ cùng lọc Kho ở trên — vẫn hợp
  // lại thay vì chỉ dùng systemStkIds, để code không phụ thuộc ngầm vào
  // tính chất tập con đó) — tránh 2 lượt SQL round-trip riêng cho 2 cột
  // doanh số.
  const combinedStkIds = [...new Set([...scopedStkIds, ...systemStkIds])];
  const [doanhThuMap, maHienCoResult, skuStatus] = await Promise.all([
    loadDoanhThuToanNganh(pool, combinedStkIds, range.from, range.to),
    loadMaHienCoByStore(pool, storesForColumns, diemMapping),
    loadSkuStatusDelta(pool, range.from, range.to)
  ]);
  // Dải ngày nằm trọn trước lúc bắt đầu ghi lịch sử -> để trống, không hiện 0 gây hiểu nhầm.
  const hasSkuHistory = !!skuStatus.startedOn && skuStatus.startedOn <= range.to;
  const countSkuDelta = rows => (hasSkuHistory ? rows.reduce((sum, r) => sum + (skuStatus.deltaByMaHang.get(String(r.maHang).trim()) || 0), 0) : null);
  const { byStore: maHienCoByStore, unmappedStores } = maHienCoResult;

  // Nhóm detailRows theo maNganhHang (rỗng = "(Chưa có dữ liệu ngành
  // hàng)") rồi gán Nhóm lớn (lấy NHÓM LỚN đầu tiên tìm được trong CÁC
  // siêu thị đang xem có khai ánh xạ cho đúng ngành hàng đó — admin xác
  // nhận "Nhóm lớn" có thể khai khác nhau theo từng siêu thị, trường hợp
  // khai LỆCH giữa các siêu thị đang gộp thì ưu tiên siêu thị có Mã điểm
  // NHỎ NHẤT, không báo lỗi).
  const byNganh = new Map(); // maNganhHang -> { tenNganhHang, nhomLon, rows: [] }
  for (const r of detailRows) {
    const key = r.maNganhHang || '';
    if (!byNganh.has(key)) {
      let nhomLon = null;
      for (const s of storesForColumns) {
        const found = nhomMap.get(`${s.maDiem}|${key}`);
        if (found) { nhomLon = found; break; }
      }
      byNganh.set(key, {
        tenNganhHang: r.tenNganhHang || (key ? key : '(Chưa có dữ liệu ngành hàng)'),
        nhomLon: nhomLon || '(Chưa gán nhóm)',
        rows: []
      });
    }
    byNganh.get(key).rows.push(r);
  }

  function buildNganhRow(maNganhHang, info) {
    const groupRows = info.rows;
    const dsRows = groupRows.filter(r => r.ds2026DuKien !== null && r.ds2026DuKien !== undefined);
    const dsValues = dsRows.map(r => r.ds2026DuKien);
    const dsMaQuyHoach = dsValues.reduce((s, v) => s + v, 0);
    const coreRows = groupRows.filter(r => r.laMaCore);
    const dsCoreValues = coreRows.filter(r => r.ds2026DuKien !== null && r.ds2026DuKien !== undefined).map(r => r.ds2026DuKien);
    const dsCoreTrongQH = dsCoreValues.reduce((s, v) => s + v, 0);
    // dsSieuThiQuyHoach — ĐÚNG công thức "dsToanNganh" cũ (chỉ đổi tên
    // biến cho khớp cột mới) — CỘNG dồn doanh thu ngành hàng này qua
    // scopedStkIds (chỉ (các) siêu thị ĐANG XEM).
    const dsSieuThiQuyHoach = scopedStkIds.reduce((sum, stk) => sum + (doanhThuMap.get(`${stk}|${maNganhHang}`) || 0), 0);
    // dsAllHeThong — cột MỚI (bản 21/12/2026) — CỘNG dồn qua systemStkIds
    // (TOÀN BỘ hệ thống, đã loại Kho, KHÔNG giới hạn theo bộ lọc Siêu thị).
    const dsAllHeThong = systemStkIds.reduce((sum, stk) => sum + (doanhThuMap.get(`${stk}|${maNganhHang}`) || 0), 0);
    const pareto80Count = computePareto80(dsValues);
    // Cần mở lại trạng thái/Cần khai mã mới — ĐẾM MÃ HÀNG PHÂN BIỆT (dedup
    // theo maHang, KHÔNG đếm theo từng dòng (siêu thị,mã hàng)) — xác nhận
    // người dùng: Trạng thái mã hàng là HÀNH ĐỘNG xử lý 1 LẦN cho CẢ
    // CHUỖI, 1 mã khai ở nhiều siêu thị trong phạm vi xem KHÔNG tính thành
    // nhiều việc cần làm. KHÁC "Mã quy hoạch" (đếm theo DÒNG đã khai,
    // phản ánh đúng số lượng cặp (siêu thị,mã hàng) admin đã up).
    const canMoLaiSet = new Set(groupRows.filter(r => r.__canMoLaiTrangThai).map(r => r.maHang));
    const canKhaiMoiSet = new Set(groupRows.filter(r => r.__canKhaiMaMoi).map(r => r.maHang));
    // "Tăng/giảm" CHỈ cộng các siêu thị ĐÃ khai STK (etl.DiemStkMapping) —
    // bỏ siêu thị thiếu ánh xạ ra khỏi phép trừ, KHÔNG coi 0 mã hiện có
    // của siêu thị đó là THẬT (xem ghi chú ở loadMaHienCoByStore()).
    const maHienCoTotal = storesForColumns.reduce((sum, s) => {
      if (unmappedStores.has(s.maDiem)) return sum;
      return sum + sumMap(maHienCoByStore.get(s.maDiem), maNganhHang);
    }, 0);

    const row = {
      maNganhHang: maNganhHang || '',
      tenHienThi: info.tenNganhHang,
      maQuyHoach: groupRows.length,
      tangGiam: groupRows.length - maHienCoTotal,
      skuTangGiamGoc: countSkuDelta(groupRows),
      dsAllHeThong,
      dsSieuThiQuyHoach,
      tyTrongDsStqh: pctText(dsSieuThiQuyHoach, dsAllHeThong),
      dsMaQuyHoach,
      maCoreTrongQH: coreRows.length,
      dsCoreTrongQH,
      pctCoreDsNganh: pctText(dsCoreTrongQH, dsSieuThiQuyHoach),
      pareto80Count,
      pctTrenMaQuyHoach: pctText(pareto80Count, groupRows.length),
      qhDangHetHang: groupRows.filter(r => r.tonHienTai === 0).length,
      canMoLaiTrangThai: canMoLaiSet.size,
      canKhaiMaMoi: canKhaiMoiSet.size
    };
    for (const s of storesForColumns) {
      // Siêu thị CHƯA khai STK -> hiện rõ "(chưa khai STK)" thay vì số 0,
      // tránh đọc nhầm thành "ngành hàng này hết sạch mã" ở đúng siêu thị đó.
      row[`maHienCo_${s.maDiem}`] = unmappedStores.has(s.maDiem)
        ? '(chưa khai STK)'
        : sumMap(maHienCoByStore.get(s.maDiem), maNganhHang);
    }
    return row;
  }

  function sumRows(rows, keys) {
    const sum = {};
    for (const k of keys) sum[k] = rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    return sum;
  }
  // dsAllHeThong CỘNG DỒN ĐƯỢC qua COUNT_SUM_KEYS — mỗi dòng Ngành hàng có
  // dsAllHeThong là doanh thu TOÀN HỆ THỐNG CỦA ĐÚNG NGÀNH HÀNG ĐÓ (không
  // chồng lấn giữa các ngành hàng khác nhau), nên cộng dồn qua NHIỀU dòng
  // Ngành hàng (nhóm lớn/tổng cộng) vẫn ra ĐÚNG tổng doanh thu toàn hệ
  // thống của ĐÚNG các ngành hàng đó — AN TOÀN, KHÁC HẲN cách tính 1 giá
  // trị "tổng công ty" duy nhất rồi lặp lại ở mọi dòng (trường hợp đó mới
  // cộng dồn sai/trùng). CHỈ đúng khi vẫn nhóm theo Ngành hàng như hiện
  // tại — nếu sau này đổi sang nhóm theo chiều KHÁC (vd theo siêu thị),
  // PHẢI tính lại cách cộng dồn cột này, không dùng nguyên COUNT_SUM_KEYS.
  // COUNT_SUM_KEYS KHÔNG gồm canMoLaiTrangThai/canKhaiMaMoi — 2 cột đó
  // PHẢI tính lại bằng dedup theo maHang trên dữ liệu GỐC (xem
  // buildGroupSubtotal() bên dưới), KHÔNG được cộng dồn số đã đếm riêng
  // từng ngành hàng (SỬA LỖI THẬT phát hiện qua review độc lập — 1 mã khai
  // ở 2 ngành hàng KHÁC NHAU tuỳ theo siêu thị — có thể xảy ra vì
  // `maNganhHang` lấy từ dims tồn kho THEO TỪNG SIÊU THỊ, không phải thuộc
  // tính cố định của mã hàng — trước đây CỘNG DỒN 2 số đã đếm riêng sẽ ra
  // "2 việc cần làm" cho 1 mã hàng, sai đúng tinh thần dedup đã ghi ở
  // buildNganhRow()).
  // CHỈ cộng cột "Mã hiện có" của siêu thị ĐÃ khai STK vào COUNT_SUM_KEYS —
  // siêu thị "(chưa khai STK)" PHẢI tiếp tục hiện ĐÚNG chữ đó ở dòng
  // "Cộng <Nhóm lớn>"/"TỔNG CỘNG" (gán riêng bên dưới), KHÔNG được lọt
  // qua sumRows() rồi bị Number('(chưa khai STK)') || 0 âm thầm đổi
  // thành số 0 — SỬA LỖI THẬT phát hiện qua review độc lập: bản trước chỉ
  // sửa đúng ở dòng từng ngành hàng (buildNganhRow), quên áp dụng tiếp ở
  // dòng tổng hợp này, khiến đúng sự mơ hồ "0 THẬT hay chưa biết" mà fix
  // ban đầu muốn loại bỏ lại tái xuất hiện ở đây.
  const mappedMaHienCoKeys = storesForColumns.filter(s => !unmappedStores.has(s.maDiem)).map(s => `maHienCo_${s.maDiem}`);
  const COUNT_SUM_KEYS = ['maQuyHoach', 'tangGiam', 'dsAllHeThong', 'dsSieuThiQuyHoach', 'dsMaQuyHoach', 'maCoreTrongQH', 'dsCoreTrongQH',
    'pareto80Count', 'qhDangHetHang', ...mappedMaHienCoKeys];

  function buildGroupSubtotal(label, rows, rawRowsOfGroup) {
    const sum = sumRows(rows, COUNT_SUM_KEYS);
    const canMoLaiSet = new Set(rawRowsOfGroup.filter(r => r.__canMoLaiTrangThai).map(r => r.maHang));
    const canKhaiMoiSet = new Set(rawRowsOfGroup.filter(r => r.__canKhaiMaMoi).map(r => r.maHang));
    const row = {
      maNganhHang: '', tenHienThi: label,
      ...sum,
      skuTangGiamGoc: countSkuDelta(rawRowsOfGroup),
      canMoLaiTrangThai: canMoLaiSet.size,
      canKhaiMaMoi: canKhaiMoiSet.size,
      tyTrongDsStqh: pctText(sum.dsSieuThiQuyHoach, sum.dsAllHeThong),
      pctCoreDsNganh: pctText(sum.dsCoreTrongQH, sum.dsSieuThiQuyHoach),
      pctTrenMaQuyHoach: pctText(sum.pareto80Count, sum.maQuyHoach),
      __isSubtotal: true
    };
    for (const s of storesForColumns) {
      if (unmappedStores.has(s.maDiem)) row[`maHienCo_${s.maDiem}`] = '(chưa khai STK)';
    }
    return row;
  }

  // Nhóm theo Nhóm lớn (sắp xếp alphabet, ổn định) -> Ngành hàng (sắp theo
  // mã), có dòng "Cộng <Nhóm lớn>" sau mỗi nhóm + dòng Tổng cuối cùng —
  // ĐÚNG bố cục ảnh mẫu người dùng gửi.
  const nhomLonList = [...new Set([...byNganh.values()].map(i => i.nhomLon))].sort((a, b) => a.localeCompare(b));
  const rows = [];
  const allNganhRows = [];
  for (const nhomLon of nhomLonList) {
    const nganhEntries = [...byNganh.entries()].filter(([, info]) => info.nhomLon === nhomLon)
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const nganhRowsOfGroup = [];
    const rawRowsOfGroup = [];
    for (const [maNganhHang, info] of nganhEntries) {
      const row = buildNganhRow(maNganhHang, info);
      rows.push(row);
      nganhRowsOfGroup.push(row);
      allNganhRows.push(row);
      rawRowsOfGroup.push(...info.rows);
    }
    rows.push(buildGroupSubtotal(`Cộng ${nhomLon}`, nganhRowsOfGroup, rawRowsOfGroup));
  }
  rows.push(buildGroupSubtotal('TỔNG CỘNG', allNganhRows, detailRows));

  const finalColumns = describeRecap2Columns(storesForColumns, dsLabelAllHeThong, dsLabelSieuThiQuyHoach);
  return { columns: finalColumns, rows, skuHistoryStartedOn: skuStatus.startedOn, ...buildRecap2HeaderColors(finalColumns) };
}

async function runAsmRecap2Sheet(definition, filterValues = {}) {
  return buildRecap2Rows(definition, filterValues);
}

// ============================================================
// 3 sheet cảnh báo MỚI (bản mới, 19/12/2026, theo yêu cầu người dùng) —
// gộp detailRows (đã có __loaiCanhBao/__canMoLaiTrangThai/__canKhaiMaMoi/
// __coMatTaiSieuThi) theo TỪNG MÃ HÀNG (không theo từng dòng siêu thị —
// 1 mã hàng CHỈ hiện 1 DÒNG DUY NHẤT, mỗi siêu thị đang xem là 1 CỘT RIÊNG
// — bố cục giống Top 200 Sale, xem lib/top200SaleRunner.js:buildColumns()).
function describeCanhBaoTrangThaiColumns(storesForColumns) {
  const columns = [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maHang', label: 'Mã hàng', width: 1.1 },
    { key: 'tenHang', label: 'Tên hàng', width: 2.4 },
    { key: 'trangThaiLabel', label: 'Trạng thái mã hàng', width: 1.8 }
  ];
  for (const s of storesForColumns) {
    columns.push({ key: `coMat_${s.maDiem}`, label: `Có bán ${s.tenSieuThi || s.maDiem}`, width: 1.1 });
  }
  columns.push({ key: 'ghiChu', label: 'Ghi chú', width: 2.2 });
  return columns;
}

// pagination (bản mới, 19/12/2026) — PHẢI khai + gọi applyDisplayCap() ở
// ĐÚNG 3 sheet cảnh báo mới này — ĐÂY LÀ sheet PHẲNG (không có dòng
// __isSectionHeader/__isSubtotal, khác "Recap 1"/"Recap 2"), đủ điều kiện
// áp dụng quy tắc 200 dòng (xem REPORT_WEB_DISPLAY_CAP ở
// lib/reportCellFormat.js) — ĐÚNG lớp lỗi vừa sửa ở runAsmDetailSheet()
// phía trên (hàm RUNNER THẬT phải khai nhận `pagination`, không chỉ route
// cha truyền đúng là đủ).
async function runAsmCanhBaoTrangThaiSheet(definition, filterValues = {}, pagination) {
  const detailRows = await buildDetailRows(definition, filterValues);
  const storesForColumns = buildStoresForColumns(detailRows);
  const columns = describeCanhBaoTrangThaiColumns(storesForColumns);

  const byMaHang = new Map();
  for (const r of detailRows) {
    if (!r.__canMoLaiTrangThai && !r.__canKhaiMaMoi) continue;
    if (!byMaHang.has(r.maHang)) {
      byMaHang.set(r.maHang, {
        maHang: r.maHang, tenHang: r.tenHang, trangThaiLabel: r.trangThaiLabel,
        ghiChu: r.__canKhaiMaMoi ? 'Cần khai mã mới trước' : 'Cần mở lại trạng thái để nhập thêm',
        byStore: new Map()
      });
    }
    byMaHang.get(r.maHang).byStore.set(r.maDiem, r.__coMatTaiSieuThi);
  }
  const rows = [...byMaHang.values()].sort((a, b) => a.maHang.localeCompare(b.maHang)).map(item => {
    const row = { maHang: item.maHang, tenHang: item.tenHang, trangThaiLabel: item.trangThaiLabel, ghiChu: item.ghiChu, __rowFillColor: FILL_XANH };
    for (const s of storesForColumns) row[`coMat_${s.maDiem}`] = item.byStore.get(s.maDiem) ? 'Có' : '—';
    return row;
  });
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  return { columns, rows: cappedRows, warnings };
}

function describeCanhBaoTonKhoColumns(storesForColumns) {
  const columns = [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maHang', label: 'Mã hàng', width: 1.1 },
    { key: 'tenHang', label: 'Tên hàng', width: 2.4 }
  ];
  for (const s of storesForColumns) {
    const label = s.tenSieuThi || s.maDiem;
    columns.push({ key: `tonMin_${s.maDiem}`, label: `Tồn min ${label}`, width: 1.1 });
    columns.push({ key: `tonHienTai_${s.maDiem}`, label: `Tồn hiện tại ${label}`, width: 1.2 });
  }
  return columns;
}

// pagination — xem chú thích đầy đủ ở runAsmCanhBaoTrangThaiSheet() phía
// trên (sheet PHẲNG, PHẢI áp dụng quy tắc 200 dòng).
async function runAsmCanhBaoTonKhoSheet(definition, filterValues = {}, pagination) {
  const detailRows = await buildDetailRows(definition, filterValues);
  const storesForColumns = buildStoresForColumns(detailRows);
  const columns = describeCanhBaoTonKhoColumns(storesForColumns);

  const byMaHang = new Map();
  for (const r of detailRows) {
    if (r.__loaiCanhBao !== 'CAM' && r.__loaiCanhBao !== 'DO') continue;
    if (!byMaHang.has(r.maHang)) byMaHang.set(r.maHang, { maHang: r.maHang, tenHang: r.tenHang, byStore: new Map() });
    byMaHang.get(r.maHang).byStore.set(r.maDiem, { tonMin: r.tonMin, tonHienTai: r.tonHienTai });
  }
  // __rowFillColor = CẢ DÒNG (bản mới, 19/12/2026) — mirror cơ chế ĐÃ CÓ
  // (lib/exportExcel.js/exportPdf.js/DataTable.jsx đều CHỈ đọc field tô
  // CẢ DÒNG, KHÔNG có cơ chế tô từng Ô riêng) — tô CAM CẢ DÒNG thay vì
  // riêng đúng ô "Tồn hiện tại" dưới ngưỡng (mọi dòng ở sheet này ĐÃ lọc
  // đúng điều kiện "có ít nhất 1 siêu thị dưới Tồn min" nên tô cả dòng vẫn
  // đúng ý nghĩa, không tô nhầm dòng không liên quan).
  const rows = [...byMaHang.values()].sort((a, b) => a.maHang.localeCompare(b.maHang)).map(item => {
    const row = { maHang: item.maHang, tenHang: item.tenHang, __rowFillColor: FILL_CAM };
    for (const s of storesForColumns) {
      const d = item.byStore.get(s.maDiem);
      row[`tonMin_${s.maDiem}`] = d ? d.tonMin : null;
      row[`tonHienTai_${s.maDiem}`] = d ? d.tonHienTai : null;
    }
    return row;
  });
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  return { columns, rows: cappedRows, warnings };
}

function describeCanhBaoCa2Columns(storesForColumns) {
  const columns = [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maHang', label: 'Mã hàng', width: 1.1 },
    { key: 'tenHang', label: 'Tên hàng', width: 2.4 },
    { key: 'trangThaiLabel', label: 'Trạng thái mã hàng', width: 1.8 }
  ];
  for (const s of storesForColumns) {
    const label = s.tenSieuThi || s.maDiem;
    columns.push({ key: `tonMin_${s.maDiem}`, label: `Tồn min ${label}`, width: 1.1 });
    columns.push({ key: `tonHienTai_${s.maDiem}`, label: `Tồn hiện tại ${label}`, width: 1.2 });
  }
  return columns;
}

// pagination — xem chú thích đầy đủ ở runAsmCanhBaoTrangThaiSheet() phía
// trên (sheet PHẲNG, PHẢI áp dụng quy tắc 200 dòng).
async function runAsmCanhBaoCa2Sheet(definition, filterValues = {}, pagination) {
  const detailRows = await buildDetailRows(definition, filterValues);
  const storesForColumns = buildStoresForColumns(detailRows);
  const columns = describeCanhBaoCa2Columns(storesForColumns);

  const byMaHang = new Map();
  for (const r of detailRows) {
    if (r.__loaiCanhBao !== 'DO') continue;
    if (!byMaHang.has(r.maHang)) byMaHang.set(r.maHang, { maHang: r.maHang, tenHang: r.tenHang, trangThaiLabel: r.trangThaiLabel, byStore: new Map() });
    byMaHang.get(r.maHang).byStore.set(r.maDiem, { tonMin: r.tonMin, tonHienTai: r.tonHienTai });
  }
  const rows = [...byMaHang.values()].sort((a, b) => a.maHang.localeCompare(b.maHang)).map(item => {
    const row = { maHang: item.maHang, tenHang: item.tenHang, trangThaiLabel: item.trangThaiLabel, __rowFillColor: FILL_DO };
    for (const s of storesForColumns) {
      const d = item.byStore.get(s.maDiem);
      row[`tonMin_${s.maDiem}`] = d ? d.tonMin : null;
      row[`tonHienTai_${s.maDiem}`] = d ? d.tonHienTai : null;
    }
    return row;
  });
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  return { columns, rows: cappedRows, warnings };
}

const ASM_SHEET_OPTIONS = [
  { value: 'asm', label: 'ASM (chi tiết)', runFn: runAsmDetailSheet },
  { value: 'recap', label: 'Recap 1', runFn: runAsmRecapSheet },
  { value: 'recap2', label: 'Recap 2 - Quy hoạch ngành hàng', runFn: runAsmRecap2Sheet },
  { value: 'canhBaoTrangThai', label: 'Cảnh báo trạng thái mã hàng', runFn: runAsmCanhBaoTrangThaiSheet },
  { value: 'canhBaoTonKho', label: 'Cảnh báo tồn kho', runFn: runAsmCanhBaoTonKhoSheet },
  { value: 'canhBaoCa2', label: 'Cảnh báo cả 2', runFn: runAsmCanhBaoCa2Sheet }
];
const ASM_SHEET_RUNNERS = Object.fromEntries(ASM_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const ASM_DEFAULT_SHEET = ASM_SHEET_OPTIONS[0].value;

async function runAsmReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || ASM_DEFAULT_SHEET;
  const runFn = ASM_SHEET_RUNNERS[sheet] || ASM_SHEET_RUNNERS[ASM_DEFAULT_SHEET];
  const { skuHistoryStartedOn, ...result } = await runFn(definition, filterValues, pagination);
  // Tồn kho/trạng thái mã hàng là số liệu hiện tại; chỉ 2 cột doanh số ở
  // Recap 2 lấy theo bộ lọc khoảng ngày.
  let dataRange = { from: vietnamTodayISO(), to: vietnamTodayISO() };
  let periodLabel = `Tồn kho, trạng thái mã hàng lấy lúc ${nowLabelVN()}`;
  if (runFn === runAsmRecap2Sheet) {
    const { from, to } = resolveDsNganhHangRange(filterValues);
    dataRange = { from, to };
    const skuNote = !skuHistoryStartedOn ? ' · Sku tăng giảm: chưa có lịch sử trạng thái'
      : skuHistoryStartedOn > from ? ` · Sku tăng giảm: ghi nhận từ ${formatDateVN(skuHistoryStartedOn, '/')}` : '';
    periodLabel = `Doanh số từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}${skuNote} · ${periodLabel}`;
  }
  return { ...result, displayTitle: definition.title, periodLabel, dataRange };
}

module.exports = { runAsmReport, ASM_SHEET_OPTIONS, ASM_DEFAULT_SHEET };
