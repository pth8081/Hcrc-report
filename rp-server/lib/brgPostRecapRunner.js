// lib/brgPostRecapRunner.js — SourceType='brgPostRecap' (bản 11.24, "BRG
// Weekly Post" — Báo cáo 3 MKT, sheet "Recap" của file mẫu thật) — 2
// khối: (1) Tổng quan Toàn chuỗi/Mart/Mini Mart (Doanh số Post, Kế hoạch,
// Dự kiến theo xu hướng, Doanh số thiếu hụt), (2) Doanh số theo Ngành
// hàng cùng cấu trúc.
//
// ⚠️ PHẠM VI — KHÔNG replicate khối "TRỪ DS BÁN BUÔN BIA 333" của file
// mẫu: đối chiếu số liệu cho thấy đây là 1 ĐIỀU CHỈNH TAY, MỘT LẦN, CHỈ
// cho ĐÚNG 1 SKU cụ thể (Bia 333) của ĐÚNG chiến dịch mẫu đó (tổng Doanh
// số Post bảng này = 548,717,752.28 khớp đúng "By Store"/combined
// DoanhThu; bảng "TRỪ..." = 385,161,967.51 khớp đúng tổng "By items" —
// chênh lệch đúng bằng phần bán buôn của riêng Bia 333) — KHÔNG phải quy
// tắc chung áp cho mọi chiến dịch/mọi SKU, không có cách suy ra tự động
// — báo cáo này CHỈ dùng số liệu TỔNG (combined bán lẻ+bán buôn, giống
// "By Store"), không trừ riêng SKU nào. Xem "bc-brg-weekly-post.md".
//
// "Xu hướng dự kiến" dùng ĐÚNG projectionFactor/elapsedDays/totalCampaignDays
// đã tính ở lib/brgWeeklyPostCore.js:loadCampaignData() — đã dò ngược
// khớp đúng số liệu mẫu thật ở cả 2 khối.
const { loadCampaignData, buildStoreRows, divOrNull, buildCampaignHeader, weightWarnings } = require('./brgWeeklyPostCore');
const { describeColumns } = require('./reportEngine');
const { sumNumericField } = require('./reportCellFormat');

const LOAI_LABEL = { MART: 'Mart', MINIMART: 'Mini Mart' };

function buildColumns() {
  return [
    { key: 'chuoi', label: 'Chuỗi / Ngành hàng' },
    { key: 'doanhSoPost', label: 'Doanh số Post' },
    { key: 'soLuongDonVi', label: 'Số lượng đơn vị SP Post' },
    { key: 'keHoachDoanhSo', label: 'Kế hoạch — Doanh số' },
    { key: 'tyLeHoanThanhDoanhSo', label: 'Kế hoạch — Tỷ lệ hoàn thành doanh số', format: 'percent' },
    { key: 'keHoachSoLuong', label: 'Kế hoạch — Số lượng đơn vị' },
    { key: 'tyLeHoanThanhSoLuong', label: 'Kế hoạch — Tỷ lệ hoàn thành số lượng', format: 'percent' },
    { key: 'xuHuongTbNgay', label: 'Xu hướng — DS dự kiến TB/ngày' },
    { key: 'xuHuongTbNgayKeHoach', label: 'Xu hướng — DS TB/ngày theo kế hoạch' },
    { key: 'tyLeXuHuong', label: 'Xu hướng — Tỷ lệ dự kiến/kế hoạch', format: 'percent' },
    { key: 'doanhSoDuKienCuoiKy', label: 'Xu hướng — DS dự kiến đến cuối kỳ' },
    { key: 'doanhSoThieuHut', label: 'Doanh số thiếu hụt' },
    { key: 'soLuongTon', label: 'SL sản phẩm KM còn tồn' },
    { key: 'giaTriTon', label: 'Giá trị sản phẩm KM còn tồn' }
  ];
}

function buildOverviewRow(label, storeRows, data) {
  const doanhSoPost = storeRows.reduce((s, r) => s + r.doanhThuThucTe, 0);
  const soLuongDonVi = storeRows.reduce((s, r) => s + r.soLuongThucTe, 0);
  const keHoachDoanhSo = storeRows.reduce((s, r) => s + r.doanhThuKeHoach, 0);
  const keHoachSoLuong = storeRows.reduce((s, r) => s + r.soLuongKeHoach, 0);
  const soLuongTon = storeRows.reduce((s, r) => s + r.tonKho, 0);
  const giaTriTon = storeRows.reduce((s, r) => s + r.giaTriTon, 0);

  const xuHuongTbNgay = doanhSoPost / data.elapsedDays;
  const xuHuongTbNgayKeHoach = keHoachDoanhSo / data.totalCampaignDays;
  const tyLeDoanhSo = divOrNull(doanhSoPost, keHoachDoanhSo);
  const tyLeSoLuong = divOrNull(soLuongDonVi, keHoachSoLuong);
  const tyLeXuHuong = divOrNull(xuHuongTbNgay, xuHuongTbNgayKeHoach);

  return {
    chuoi: label,
    doanhSoPost, soLuongDonVi,
    keHoachDoanhSo, tyLeHoanThanhDoanhSo: tyLeDoanhSo !== null ? tyLeDoanhSo * 100 : null,
    keHoachSoLuong, tyLeHoanThanhSoLuong: tyLeSoLuong !== null ? tyLeSoLuong * 100 : null,
    xuHuongTbNgay, xuHuongTbNgayKeHoach,
    tyLeXuHuong: tyLeXuHuong !== null ? tyLeXuHuong * 100 : null,
    doanhSoDuKienCuoiKy: xuHuongTbNgay * data.totalCampaignDays,
    doanhSoThieuHut: doanhSoPost - keHoachDoanhSo,
    soLuongTon, giaTriTon
  };
}

// planRows: các dòng chỉ tiêu; productRows: mỗi mã 1 dòng, để hàng bán và tồn kho của mã khai nhiều dòng không bị cộng lặp.
function buildDeptRow(deptName, planRows, productRows, data) {
  const doanhSoPost = productRows.reduce((s, r) => s + r.doanhThuThucTe, 0);
  const keHoachDoanhSo = planRows.reduce((s, r) => s + r.doanhThuKeHoachTotal, 0);
  const soLuongTon = productRows.reduce((s, r) => s + r.tonKho, 0);
  const giaTriTon = productRows.reduce((s, r) => s + r.giaTriTon, 0);
  const xuHuongTbNgay = doanhSoPost / data.elapsedDays;
  const xuHuongTbNgayKeHoach = keHoachDoanhSo / data.totalCampaignDays;
  const tyLeDoanhSo = divOrNull(doanhSoPost, keHoachDoanhSo);
  const tyLeXuHuong = divOrNull(xuHuongTbNgay, xuHuongTbNgayKeHoach);

  return {
    chuoi: deptName || '(chưa khai ngành hàng)',
    doanhSoPost,
    keHoachDoanhSo, tyLeHoanThanhDoanhSo: tyLeDoanhSo !== null ? tyLeDoanhSo * 100 : null,
    xuHuongTbNgay, xuHuongTbNgayKeHoach,
    tyLeXuHuong: tyLeXuHuong !== null ? tyLeXuHuong * 100 : null,
    doanhSoDuKienCuoiKy: xuHuongTbNgay * data.totalCampaignDays,
    doanhSoThieuHut: doanhSoPost - keHoachDoanhSo,
    soLuongTon, giaTriTon
  };
}

async function runBrgPostRecapReport(definition, filterValues) {
  const campaignId = Number((filterValues && filterValues.campaignId) || 0);
  if (!campaignId) throw new Error('Thiếu bộ lọc "Chiến dịch khuyến mãi" — chọn 1 chiến dịch trước khi chạy báo cáo.');

  const data = await loadCampaignData(campaignId, filterValues);
  const storeRows = buildStoreRows(data);

  const martRows = storeRows.filter(r => r.loaiChuoi === 'MART');
  const miniRows = storeRows.filter(r => r.loaiChuoi === 'MINIMART');

  // SỬA LỖI THẬT (bản 11.35, phát hiện qua audit theo yêu cầu người dùng —
  // "số liệu đang bị lệch") — TRƯỚC ĐÂY dòng "Toàn chuỗi" dùng NGUYÊN
  // `storeRows` (MỌI mã Điểm, kể cả LoaiChuoi='KHO'/chưa khai), trong khi
  // "Mart"/"Mini Mart" CHỈ lọc đúng 2 nhóm — mã Điểm nào thuộc nhóm khác mà
  // CÓ phát sinh bán hàng sẽ khiến "Toàn chuỗi" > "Mart"+"Mini Mart" cộng
  // lại, sai đúng quy tắc kiểm tra đã ghi ở bc-brg-weekly-post.md ("Toàn
  // chuỗi = TỔNG Mart + Mini Mart"). Cùng lớp lỗi đã sửa cho 2 báo cáo
  // "theo tuần" ở bản 11.27 (bỏ hẳn nhóm "Kho") nhưng bị bỏ sót ở đây —
  // đổi "Toàn chuỗi" sang CHỈ gộp martRows+miniRows (loại hẳn Kho/chưa
  // phân loại khỏi recap này, nhất quán với 2 báo cáo kia).
  const overview = [
    buildOverviewRow('Toàn chuỗi', [...martRows, ...miniRows], data),
    buildOverviewRow('Mart', martRows, data),
    buildOverviewRow('Mini Mart', miniRows, data)
  ];

  const groupByDept = (rows) => {
    const groups = new Map();
    for (const r of rows) {
      const key = r.deptName || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    return groups;
  };
  const productsByDept = groupByDept(data.productRows);
  const deptRows = [...groupByDept(data.skuRows).entries()]
    .map(([deptName, rows]) => buildDeptRow(deptName, rows, productsByDept.get(deptName) || [], data))
    .sort((a, b) => (a.tyLeHoanThanhDoanhSo || 0) - (b.tyLeHoanThanhDoanhSo || 0));

  // Dòng "Tổng cộng" cuối khối "DOANH SỐ THEO NGÀNH HÀNG" (bản 12.11, theo
  // yêu cầu người dùng — rà soát toàn bộ báo cáo có giá trị tiền, thiếu
  // dòng Tổng) — cộng Doanh số Post/Kế hoạch/SL-Giá trị tồn, KHÔNG cộng
  // "Tỷ lệ hoàn thành"/"Xu hướng"/"Tỷ lệ xu hướng" (đều là TỶ LỆ/chỉ số
  // bình quân theo ngày, cộng dồn qua nhiều ngành hàng vô nghĩa). Số này
  // khớp đúng dòng "Toàn chuỗi" ở khối TỔNG QUAN phía trên (cùng 1 chiến
  // dịch, chỉ khác góc nhìn) — vẫn thêm ở đây để người xem không phải cuộn
  // lên khi đang xem riêng khối ngành hàng.
  const deptTotal = deptRows.length ? {
    chuoi: 'Tổng cộng',
    doanhSoPost: sumNumericField(deptRows, 'doanhSoPost'),
    keHoachDoanhSo: sumNumericField(deptRows, 'keHoachDoanhSo'),
    soLuongTon: sumNumericField(deptRows, 'soLuongTon'),
    giaTriTon: sumNumericField(deptRows, 'giaTriTon'),
    __isSubtotal: true, __isGrandTotal: true
  } : null;

  const allRows = [
    { __isSectionHeader: true, __sectionLabel: 'TỔNG QUAN TOÀN CHUỖI' },
    ...overview,
    { __isSectionHeader: true, __sectionLabel: 'DOANH SỐ THEO NGÀNH HÀNG' },
    ...deptRows,
    ...(deptTotal ? [deptTotal] : [])
  ];

  const columns = describeColumns(buildColumns());
  // displayTitle/periodLabel (bản 11.35) — xem buildCampaignHeader() ở
  // brgWeeklyPostCore.js.
  return { columns, rows: allRows, columnGroups: null, columnSuperGroups: null, warnings: weightWarnings(data), ...buildCampaignHeader(data) };
}

module.exports = { runBrgPostRecapReport, buildColumns };
