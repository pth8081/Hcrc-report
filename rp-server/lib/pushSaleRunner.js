// lib/pushSaleRunner.js — SourceType='pushSale' (bản 12.4, theo yêu cầu
// người dùng — "Báo cáo Push Sale", menu "Báo cáo Mua hàng") — 2 sheet chọn
// qua bộ lọc nội bộ `sheet`, mirror ĐÚNG cơ chế lib/brgWeeklyPostRunner.js.
// filterValues.campaignId (bắt buộc) + filterValues.periodMode ('custom'
// mặc định/'campaign', bản 12.48, xem resolveCampaignAndRange() dưới) +
// filterValues.eventDate (dateRange — khoảng ngày áp dụng "M" khi
// periodMode='custom', xem lib/pushSaleCore.js:computePeriods).
const { getPool } = require('../db');
const { loadPushSaleData, loadCampaign, listCampaigns, pctOrNull, divOrNull } = require('./pushSaleCore');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

// toIsoDate — Date (cột SQL `DATE`, driver `mssql` trả về Date lúc 00:00
// UTC) -> "YYYY-MM-DD", ĐÚNG định dạng filterValues.eventDate.from/to
// vẫn dùng xuyên suốt hàm này (chuỗi, không phải Date object).
function toIsoDate(d) {
  return d.toISOString().slice(0, 10);
}

// resolveCampaignAndRange (bản 12.48, theo yêu cầu người dùng — "tôi muốn
// bạn có thêm start date và enddate khi khai báo và khi chọn chiến dịch
// nó sẽ ra đúng ngày bắt đầu và ngày kết thúc, tuy nhiên tôi vẫn muốn giữ
// dải ngày... nếu chọn theo dải ngày thì sẽ hiện ra dải ngày để chọn và
// lấy theo đúng dải ngày") — THAY requireCampaignAndRange() cũ (đồng bộ,
// chỉ đọc eventDate). `filterValues.periodMode`:
//   - 'campaign' -> tải chiến dịch (loadCampaign(), đã có StartDate/
//     EndDate TUỲ CHỌN — xem dwh/schema.sql), dùng ĐÚNG khoảng ngày của
//     chiến dịch làm "M". Chiến dịch CHƯA khai đủ 2 ngày (cũ, tạo trước
//     bản 12.48, hoặc admin để trống) -> báo lỗi RÕ RÀNG, KHÔNG âm thầm
//     rơi về "Theo dải ngày" (người xem cần biết để tự đổi chế độ, không
//     phải đoán tại sao số liệu "hụt" so với mong đợi).
//   - KHÁC 'campaign' (mặc định 'custom', HOẶC THIẾU — API cũ/đã lưu
//     trước bản 12.48 không gửi field này) -> hành vi CŨ NGUYÊN VẸN: bắt
//     buộc "Khoảng ngày áp dụng (M)" (filterValues.eventDate).
// `periodModeLabel` trả kèm để buildPeriodLabel() nối ghi chú rõ nguồn
// khoảng ngày (bản 12.48) — KHÔNG đổi ý nghĩa from/to, chỉ thêm 1 dòng
// giải thích.
async function resolveCampaignAndRange(filterValues) {
  const campaignId = Number(filterValues && filterValues.campaignId);
  if (!campaignId) throw new Error('Thiếu "Chiến dịch Push Sale"');
  const storeFilter = Array.isArray(filterValues.maDiem) && filterValues.maDiem.length ? filterValues.maDiem : null;

  if (filterValues.periodMode === 'campaign') {
    const dwhPool = await getPool('DWH');
    const campaign = await loadCampaign(dwhPool, campaignId);
    if (!campaign) throw new Error(`Không tìm thấy chiến dịch Push Sale Id=${campaignId}`);
    if (!campaign.startDate || !campaign.endDate) {
      throw new Error(`Chiến dịch "${campaign.name}" chưa khai Ngày bắt đầu/kết thúc — chọn "Theo dải ngày" hoặc bổ sung ngày cho chiến dịch ở etl-admin.`);
    }
    // preloadedCampaign (bản 12.48, SỬA theo review độc lập) — TRẢ KÈM
    // object chiến dịch ĐÃ TẢI SẴN ở trên, để loadPushSaleData() dưới
    // KHỎI gọi loadCampaign() lần 2 (xem chú thích đầy đủ ở
    // lib/pushSaleCore.js:loadPushSaleData()).
    return {
      campaignId, from: toIsoDate(campaign.startDate), to: toIsoDate(campaign.endDate),
      storeFilter, periodModeLabel: 'theo khoảng ngày chiến dịch', preloadedCampaign: campaign
    };
  }

  const eventDate = filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) throw new Error('Thiếu "Khoảng ngày áp dụng (M)"');
  return { campaignId, from: eventDate.from, to: eventDate.to, storeFilter, periodModeLabel: null, preloadedCampaign: null };
}

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian") — "Khoảng ngày áp dụng (M)" LUÔN
// bắt buộc (resolveCampaignAndRange() ném lỗi nếu thiếu). Báo cáo này không
// khai exportTitle/token "{ngayBaoCao}" nào — an toàn tính luôn, không cần
// kiểm tra trùng lặp. `periodModeLabel` (bản 12.48, TUỲ CHỌN — xem
// resolveCampaignAndRange()) nối thêm trong ngoặc để người xem biết khoảng
// ngày này đến từ ĐÂU (chiến dịch hay tự chọn) — `null`/thiếu thì bỏ qua,
// giữ nguyên câu cũ (hành vi trước bản 12.48).
function buildPeriodLabel(from, to, periodModeLabel) {
  const base = from === to ? `Dữ liệu ngày ${formatDateVN(from, '/')}` : `Dữ liệu từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`;
  return periodModeLabel ? `${base} (${periodModeLabel})` : base;
}

// SỬA bản 12.17 (theo yêu cầu người dùng, đối chiếu ĐÚNG file mẫu thật
// "Push-Sale-chiến dịch...xlsx" đơn vị gửi, sheet "Recap (theo Ngành
// hàng)") — bản đầu (12.4) THIẾU 2 cột "% Doanh số M so Kế hoạch"/"%
// Lợi nhuận M so Kế hoạch" (chỉ có %so M-1/so N-1, chưa đối chiếu Thực
// đạt M với CHÍNH kế hoạch đã đặt ra — mất hẳn ý nghĩa "đạt bao nhiêu %
// kế hoạch" của cả khối "Doanh số"/"Lợi nhuận"), và đặt SAI THỨ TỰ cột so
// với file mẫu (file mẫu nhóm ĐỦ 3 cột % (so Kế hoạch/so M-1/so N-1) liền
// nhau trong CHÍNH khối "Doanh số"/"Lợi nhuận" của nó, không tách riêng
// 2 khối %Doanh số/%Lợi nhuận ra cuối bảng như bản cũ). Đổi lại ĐÚNG thứ
// tự + nhãn cột theo file mẫu ("Doanh số/Lợi nhuận kế hoạch" thay vì "dự
// kiến", "% Lợi nhuận KH" thay vì "% Lợi nhuận dự kiến") — KHÔNG đổi tên
// field nội bộ (doanhSoDuKien/loiNhuanDuKien/phanTramLoiNhuanDuKien vẫn
// giữ nguyên, chỉ đổi `label` hiển thị, tránh đổi vỡ chỗ khác đang dùng
// field này).
function recapColumns() {
  return [
    { key: 'stt', label: 'STT' },
    { key: 'nganhHang', label: 'Ngành hàng' },
    { key: 'doanhSoDuKien', label: 'Doanh số kế hoạch' },
    { key: 'loiNhuanDuKien', label: 'Lợi nhuận kế hoạch' },
    { key: 'phanTramLoiNhuanDuKien', label: '% Lợi nhuận KH', format: 'percent' },
    { key: 'tongDauTu', label: 'Tổng đầu tư' },
    { key: 'dauTuNcc', label: 'Đầu tư NCC' },
    { key: 'tyLeDauTuNcc', label: 'Tỷ lệ đầu tư NCC', format: 'percent' },
    { key: 'doanhSoM', label: 'Doanh số M' },
    { key: 'doanhSoM1', label: 'Doanh số M-1' },
    // doanhSoN1/loiNhuanN1/... (field nội bộ, GIỮ NGUYÊN) hiển thị nhãn
    // "Y-1" (bản 12.18, theo yêu cầu người dùng) — M = Month, Y = Year,
    // ĐÚNG chuẩn tiếng Anh, thay cho "N" (viết tắt "Năm" tiếng Việt) lệch
    // với "M" (Month) đã dùng ngay cột trước.
    { key: 'doanhSoN1', label: 'Doanh số Y-1' },
    { key: 'phanTramDoanhSoSoKeHoach', label: '% Doanh số M so Kế hoạch', format: 'percent' },
    { key: 'phanTramDoanhSoSoM1', label: '%Doanh số so M-1', format: 'percent' },
    { key: 'phanTramDoanhSoSoN1', label: '%Doanh số so Y-1', format: 'percent' },
    { key: 'loiNhuanM', label: 'Lợi nhuận M' },
    { key: 'loiNhuanM1', label: 'Lợi nhuận M-1' },
    { key: 'loiNhuanN1', label: 'Lợi nhuận Y-1' },
    { key: 'phanTramLoiNhuanSoKeHoach', label: '% Lợi nhuận M so Kế hoạch', format: 'percent' },
    { key: 'phanTramLoiNhuanSoM1', label: '%Lợi nhuận so M-1', format: 'percent' },
    { key: 'phanTramLoiNhuanSoN1', label: '%Lợi nhuận so Y-1', format: 'percent' }
  ];
}

// runPushSaleRecap — gộp SKU theo Ngành hàng (tenNganhHang, tự suy ra ở
// loadPushSaleData() — KHÔNG nhập tay, xem lib/pushSaleCore.js).
async function runPushSaleRecap(definition, filterValues) {
  const columns = recapColumns();
  const { campaignId, from, to, storeFilter, periodModeLabel, preloadedCampaign } = await resolveCampaignAndRange(filterValues);
  // customRange (bản 12.46, "So sánh tuỳ chỉnh") — null nếu người xem KHÔNG
  // chọn bộ lọc, báo cáo chạy ĐÚNG như trước.
  const customRange = getCustomComparisonRange(filterValues);
  // campaign (bản 12.45, theo yêu cầu người dùng — "tiêu đề Push Sale phải
  // có tên chiến dịch", tránh không biết số liệu là của chiến dịch nào khi
  // chạy nhiều chiến dịch khác nhau) — loadPushSaleData() ĐÃ load sẵn
  // object này (cần để tính Kế hoạch), chỉ việc lấy ra dùng, KHÔNG cần
  // truy vấn thêm.
  const { campaign, skuRows } = await loadPushSaleData(campaignId, from, to, storeFilter, customRange, preloadedCampaign);

  const byDept = new Map();
  function getAcc(dept) {
    let acc = byDept.get(dept);
    if (!acc) {
      acc = {
        nganhHang: dept, doanhSoDuKien: 0, loiNhuanDuKien: 0, tongDauTu: 0, dauTuNcc: 0,
        doanhSoM: 0, doanhSoM1: 0, doanhSoN1: 0, loiNhuanM: 0, loiNhuanM1: 0, loiNhuanN1: 0,
        // doanhSoSoSanh (bản 12.46, "So sánh tuỳ chỉnh") — null khi KHÔNG
        // chọn customRange (xem chú thích pushSaleCore.js:doanhThuSoSanh),
        // CHUYỂN sang 0 ngay khi CÓ ít nhất 1 SKU có giá trị thật (cộng dồn
        // bình thường) — mirror đúng tinh thần __hasNullPlan Ở TRÊN nhưng
        // ĐẢO NGƯỢC (ở đây null là mặc định AN TOÀN khi tính năng tắt, có
        // dữ liệu thật mới chuyển dần sang số).
        doanhSoSoSanh: customRange ? 0 : null,
        // __hasNullPlan (bản 12.23, SỬA LỖI THẬT phát hiện qua review độc
        // lập) — true nếu NGÀNH HÀNG này gồm ít NHẤT 1 mã hàng kiểu "All"
        // đang hiện Kế hoạch TRỐNG (không chia nhỏ được theo siêu thị đang
        // lọc — xem lib/pushSaleCore.js). KHÔNG được cộng dồn Kế hoạch của
        // ngành hàng này như 1 số ĐẦY ĐỦ nếu thiếu — `+=` thường trên
        // null tự ép về 0, khiến "Doanh số kế hoạch"/"Tổng" hiện 1 số TRÔNG
        // ĐẦY ĐỦ nhưng thực ra ĐÃ BỎ SÓT phần "All" chưa biết — PHẢI hiện
        // TRỐNG cả khối Kế hoạch của ngành hàng đó để không gây hiểu nhầm.
        __hasNullPlan: false
      };
      byDept.set(dept, acc);
    }
    return acc;
  }
  for (const sku of skuRows) {
    const acc = getAcc(sku.tenNganhHang);
    if (sku.doanhThuKeHoach === null) acc.__hasNullPlan = true;
    acc.doanhSoDuKien += sku.doanhThuKeHoach || 0;
    acc.loiNhuanDuKien += sku.loiNhuanKeHoach || 0;
    acc.tongDauTu += sku.tongDauTu || 0;
    acc.dauTuNcc += sku.dauTuNcc || 0;
    acc.doanhSoM += sku.doanhThuM; acc.doanhSoM1 += sku.doanhThuM1; acc.doanhSoN1 += sku.doanhThuN1;
    acc.loiNhuanM += sku.loiNhuanM; acc.loiNhuanM1 += sku.loiNhuanM1; acc.loiNhuanN1 += sku.loiNhuanN1;
    if (customRange) acc.doanhSoSoSanh += sku.doanhThuSoSanh || 0;
  }

  const rows = [...byDept.values()]
    .sort((a, b) => a.nganhHang.localeCompare(b.nganhHang, 'vi'))
    .map((acc) => {
      // __hasNullPlan -> hiện TRỐNG cả khối Kế hoạch (và mọi %/GAP suy từ
      // đó) của ngành hàng này — xem chú thích ở getAcc() trên.
      const doanhSoDuKien = acc.__hasNullPlan ? null : acc.doanhSoDuKien;
      const loiNhuanDuKien = acc.__hasNullPlan ? null : acc.loiNhuanDuKien;
      const tongDauTu = acc.__hasNullPlan ? null : acc.tongDauTu;
      const dauTuNcc = acc.__hasNullPlan ? null : acc.dauTuNcc;
      return {
        ...acc, doanhSoDuKien, loiNhuanDuKien, tongDauTu, dauTuNcc,
        phanTramLoiNhuanDuKien: pctOrNull(loiNhuanDuKien, doanhSoDuKien),
        tyLeDauTuNcc: pctOrNull(dauTuNcc, tongDauTu),
        // phanTramDoanhSoSoKeHoach/phanTramLoiNhuanSoKeHoach (bản 12.17) — TỶ
        // LỆ trực tiếp Thực đạt M ÷ Kế hoạch ("% hoàn thành kế hoạch"),
        // KHÁC hẳn phanTramDoanhSoSoM1/N1 bên dưới (chênh lệch % SO VỚI kỳ
        // trước, không phải % hoàn thành). Sheet "Theo mã hàng" (bản mới)
        // đổi sang CHÊNH LỆCH TUYỆT ĐỐI cho "So sánh với Kế hoạch" (xem
        // diffOrNull() ở runPushSaleByItem()) — KHÔNG đồng bộ ngược lại
        // sheet "Recap" này (2 sheet có thể khác đơn vị hiển thị, đã xác
        // nhận với người dùng — sheet Recap giữ NGUYÊN % như cũ).
        phanTramDoanhSoSoKeHoach: pctOrNull(acc.doanhSoM, doanhSoDuKien),
        phanTramDoanhSoSoM1: pctOrNull(acc.doanhSoM - acc.doanhSoM1, acc.doanhSoM1),
        phanTramDoanhSoSoN1: pctOrNull(acc.doanhSoM - acc.doanhSoN1, acc.doanhSoN1),
        phanTramLoiNhuanSoKeHoach: pctOrNull(acc.loiNhuanM, loiNhuanDuKien),
        phanTramLoiNhuanSoM1: pctOrNull(acc.loiNhuanM - acc.loiNhuanM1, acc.loiNhuanM1),
        phanTramLoiNhuanSoN1: pctOrNull(acc.loiNhuanM - acc.loiNhuanN1, acc.loiNhuanN1),
        phanTramDoanhSoSoSanh: customRange ? pctOrNull(acc.doanhSoM - acc.doanhSoSoSanh, acc.doanhSoSoSanh) : null
      };
    });

  // Dòng "Tổng" — cộng dồn mọi ngành hàng (__isSubtotal/__isGrandTotal mirror
  // quy ước chung đã dùng ở lib/compositeReportRunner.js/lib/reportRunner.js:
  // buildGrandTotalRow — DataTable.jsx/exportExcel.js/exportPdf.js tự nhận
  // diện 2 cờ này để tô đậm, không cần đổi gì thêm ở tầng hiển thị).
  if (rows.length) {
    const grandHasNullPlan = rows.some(r => r.__hasNullPlan);
    const total = rows.reduce((t, r) => {
      for (const k of ['doanhSoDuKien', 'loiNhuanDuKien', 'tongDauTu', 'dauTuNcc', 'doanhSoM', 'doanhSoM1', 'doanhSoN1', 'loiNhuanM', 'loiNhuanM1', 'loiNhuanN1', 'doanhSoSoSanh']) {
        t[k] = (t[k] || 0) + (r[k] || 0);
      }
      return t;
    }, {});
    const doanhSoDuKien = grandHasNullPlan ? null : total.doanhSoDuKien;
    const loiNhuanDuKien = grandHasNullPlan ? null : total.loiNhuanDuKien;
    const tongDauTu = grandHasNullPlan ? null : total.tongDauTu;
    const dauTuNcc = grandHasNullPlan ? null : total.dauTuNcc;
    rows.push({
      nganhHang: 'Tổng', ...total, doanhSoDuKien, loiNhuanDuKien, tongDauTu, dauTuNcc,
      phanTramLoiNhuanDuKien: pctOrNull(loiNhuanDuKien, doanhSoDuKien),
      tyLeDauTuNcc: pctOrNull(dauTuNcc, tongDauTu),
      phanTramDoanhSoSoKeHoach: pctOrNull(total.doanhSoM, doanhSoDuKien),
      phanTramDoanhSoSoM1: pctOrNull(total.doanhSoM - total.doanhSoM1, total.doanhSoM1),
      phanTramDoanhSoSoN1: pctOrNull(total.doanhSoM - total.doanhSoN1, total.doanhSoN1),
      phanTramLoiNhuanSoKeHoach: pctOrNull(total.loiNhuanM, loiNhuanDuKien),
      phanTramLoiNhuanSoM1: pctOrNull(total.loiNhuanM - total.loiNhuanM1, total.loiNhuanM1),
      phanTramLoiNhuanSoN1: pctOrNull(total.loiNhuanM - total.loiNhuanN1, total.loiNhuanN1),
      phanTramDoanhSoSoSanh: customRange ? pctOrNull(total.doanhSoM - total.doanhSoSoSanh, total.doanhSoSoSanh) : null,
      __isSubtotal: true, __isGrandTotal: true
    });
  }

  assignSttIfPresent(rows, columns);
  // customColumns/customGroup (bản 12.46) — CHỈ thêm khi customRange có giá
  // trị; KHÔNG chọn bộ lọc thì columns giữ NGUYÊN recapColumns().
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'doanhSoSoSanh', percentKey: 'phanTramDoanhSoSoSanh', valueLabel: 'Doanh số' })
    : [];
  const columnGroups = customRange
    ? [buildCustomComparisonGroup({ keys: ['doanhSoSoSanh', 'phanTramDoanhSoSoSanh'], baseColor: 'blue' })]
    : [];
  return {
    columns: [...columns, ...customColumns],
    rows,
    columnGroups,
    displayTitle: `Báo cáo Push Sale — Chiến dịch: ${campaign.name}`,
    periodLabel: appendCustomComparisonNote(buildPeriodLabel(from, to, periodModeLabel), customRange),
  };
}

// byItemColumns/BY_ITEM_COLUMN_GROUPS/BY_ITEM_COLUMN_SUPER_GROUPS (bản
// mới, theo yêu cầu người dùng — tách cột M-1/Y-1 theo "Bán khuyến mại"/
// "Bán thường" dựa trên domain `thaydoigia_bankhuyenmai`, PHẠM VI ĐÃ CHỐT
// gồm CẢ 3 chỉ số SL/Doanh số/Lợi nhuận, cộng thêm "So sánh với Kế hoạch"
// (3 cột, = Thực hiện M − Kế hoạch) và "So với M-1/Y-1" (tách tương tự,
// CHÊNH LỆCH ĐÃ QUY ĐỔI — xem quyDoiSoVoiPrev() ở dưới, dùng trong
// runPushSaleByItem()).
// THAY HẲN 6 cột M-1/Y-1 + 4 cột "Chênh lệch"/1 cột "%SL Thực hiện/KH" cũ
// (không giữ song song — người dùng xác nhận qua demo, xem
// deploy/Nhật ký triển khai...). "Kế hoạch chương trình"/"Thực hiện"/
// "So sánh với Kế hoạch" là columnGroups THƯỜNG (KHÔNG liệt kê trong
// BY_ITEM_COLUMN_SUPER_GROUPS[].groupLabels) — exportExcel.js/DataTable.jsx/
// exportPdf.js tự PROMOTE nhóm KHÔNG thuộc super nào lên banner 2 dòng
// (r0:r1) — xem chú thích "groups"/`superLabelSet` ở lib/exportExcel.js,
// KHÔNG cần thêm super-group riêng cho 3 khối này.
function byItemColumns() {
  return [
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    { key: 'tenNganhHang', label: 'Ngành hàng' },
    { key: 'soLuongKeHoach', label: 'Số lượng' },
    { key: 'doanhThuKeHoach', label: 'Doanh số' },
    { key: 'loiNhuanKeHoach', label: 'Lợi nhuận' },
    { key: 'tongDauTu', label: 'Tổng đầu tư' },
    { key: 'dauTuNcc', label: 'Đầu tư NCC' },
    { key: 'soLuongM', label: 'Số lượng M' },
    { key: 'doanhThuM', label: 'Doanh số M' },
    { key: 'loiNhuanM', label: 'Lợi nhuận M' },
    { key: 'soLuongM1KhuyenMai', label: 'Số lượng' },
    { key: 'doanhThuM1KhuyenMai', label: 'Doanh số' },
    { key: 'loiNhuanM1KhuyenMai', label: 'Lợi nhuận' },
    { key: 'soLuongM1Thuong', label: 'Số lượng' },
    { key: 'doanhThuM1Thuong', label: 'Doanh số' },
    { key: 'loiNhuanM1Thuong', label: 'Lợi nhuận' },
    { key: 'soLuongN1KhuyenMai', label: 'Số lượng' },
    { key: 'doanhThuN1KhuyenMai', label: 'Doanh số' },
    { key: 'loiNhuanN1KhuyenMai', label: 'Lợi nhuận' },
    { key: 'soLuongN1Thuong', label: 'Số lượng' },
    { key: 'doanhThuN1Thuong', label: 'Doanh số' },
    { key: 'loiNhuanN1Thuong', label: 'Lợi nhuận' },
    { key: 'slSoVoiKeHoach', label: 'Số lượng' },
    { key: 'doanhSoSoVoiKeHoach', label: 'Doanh số' },
    { key: 'loiNhuanSoVoiKeHoach', label: 'Lợi nhuận' },
    { key: 'slSoVoiM1KhuyenMai', label: 'Số lượng' },
    { key: 'doanhSoSoVoiM1KhuyenMai', label: 'Doanh số' },
    { key: 'loiNhuanSoVoiM1KhuyenMai', label: 'Lợi nhuận' },
    { key: 'slSoVoiM1Thuong', label: 'Số lượng' },
    { key: 'doanhSoSoVoiM1Thuong', label: 'Doanh số' },
    { key: 'loiNhuanSoVoiM1Thuong', label: 'Lợi nhuận' },
    { key: 'slSoVoiN1KhuyenMai', label: 'Số lượng' },
    { key: 'doanhSoSoVoiN1KhuyenMai', label: 'Doanh số' },
    { key: 'loiNhuanSoVoiN1KhuyenMai', label: 'Lợi nhuận' },
    { key: 'slSoVoiN1Thuong', label: 'Số lượng' },
    { key: 'doanhSoSoVoiN1Thuong', label: 'Doanh số' },
    { key: 'loiNhuanSoVoiN1Thuong', label: 'Lợi nhuận' }
  ];
}

const SO_VOI_M1_KM_LABEL = 'So với M-1 — Bán khuyến mại ( quy đổi theo số ngày áp dụng bán KM TB)';
const SO_VOI_M1_THUONG_LABEL = 'So với M-1 — Bán thường ( quy đổi theo số ngày áp dụng bán TB)';
const SO_VOI_N1_KM_LABEL = 'So với Y-1 — Bán khuyến mại ( quy đổi theo số ngày áp dụng bán KM TB)';
const SO_VOI_N1_THUONG_LABEL = 'So với Y-1 — Bán thường ( quy đổi theo số ngày áp dụng bán TB)';

function byItemColumnGroups() {
  return [
    { label: 'Kế hoạch chương trình', color: 'green', keys: ['soLuongKeHoach', 'doanhThuKeHoach', 'loiNhuanKeHoach', 'tongDauTu', 'dauTuNcc'] },
    { label: 'Thực hiện', color: 'purple', keys: ['soLuongM', 'doanhThuM', 'loiNhuanM'] },
    { label: 'M-1 — Bán khuyến mại', color: 'blue', keys: ['soLuongM1KhuyenMai', 'doanhThuM1KhuyenMai', 'loiNhuanM1KhuyenMai'] },
    { label: 'M-1 — Bán thường', color: 'gray', keys: ['soLuongM1Thuong', 'doanhThuM1Thuong', 'loiNhuanM1Thuong'] },
    { label: 'Y-1 — Bán khuyến mại', color: 'blue', keys: ['soLuongN1KhuyenMai', 'doanhThuN1KhuyenMai', 'loiNhuanN1KhuyenMai'] },
    { label: 'Y-1 — Bán thường', color: 'gray', keys: ['soLuongN1Thuong', 'doanhThuN1Thuong', 'loiNhuanN1Thuong'] },
    { label: 'So sánh với Kế hoạch', color: 'orange', keys: ['slSoVoiKeHoach', 'doanhSoSoVoiKeHoach', 'loiNhuanSoVoiKeHoach'] },
    { label: SO_VOI_M1_KM_LABEL, color: 'blue', keys: ['slSoVoiM1KhuyenMai', 'doanhSoSoVoiM1KhuyenMai', 'loiNhuanSoVoiM1KhuyenMai'] },
    { label: SO_VOI_M1_THUONG_LABEL, color: 'gray', keys: ['slSoVoiM1Thuong', 'doanhSoSoVoiM1Thuong', 'loiNhuanSoVoiM1Thuong'] },
    { label: SO_VOI_N1_KM_LABEL, color: 'blue', keys: ['slSoVoiN1KhuyenMai', 'doanhSoSoVoiN1KhuyenMai', 'loiNhuanSoVoiN1KhuyenMai'] },
    { label: SO_VOI_N1_THUONG_LABEL, color: 'gray', keys: ['slSoVoiN1Thuong', 'doanhSoSoVoiN1Thuong', 'loiNhuanSoVoiN1Thuong'] }
  ];
}

function byItemColumnSuperGroups() {
  return [
    { label: 'M-1', color: '1F4E78', groupLabels: ['M-1 — Bán khuyến mại', 'M-1 — Bán thường'] },
    { label: 'Y-1', color: '1F4E78', groupLabels: ['Y-1 — Bán khuyến mại', 'Y-1 — Bán thường'] },
    { label: 'So với M-1', color: '7F5F00', groupLabels: [SO_VOI_M1_KM_LABEL, SO_VOI_M1_THUONG_LABEL] },
    { label: 'So với Y-1', color: '7F5F00', groupLabels: [SO_VOI_N1_KM_LABEL, SO_VOI_N1_THUONG_LABEL] }
  ];
}

// diffOrNull — "So sánh với Kế hoạch" = Thực hiện M − Kế hoạch (CHÊNH LỆCH
// TUYỆT ĐỐI, theo yêu cầu người dùng) — `null` khi Kế hoạch null (mã hàng
// kiểu 'ALL' + có storeFilter, KHÔNG chia nhỏ được — xem chú thích đầy đủ
// ở lib/pushSaleCore.js đầu file), KHÔNG tự ép về 0 (tránh hiểu nhầm "đạt
// đúng kế hoạch" khi thực ra KHÔNG CÓ kế hoạch để so).
function diffOrNull(actual, plan) {
  return (plan === null || plan === undefined) ? null : actual - plan;
}

// quyDoiSoVoiPrev — "So với M-1/Y-1 (quy đổi theo số ngày áp dụng bán KM
// TB)" (theo yêu cầu người dùng, CHỈ quy đổi vế M-1/Y-1): Metric_M −
// (Metric_Prev ÷ Số ngày ĐÚNG TRẠNG THÁI của kỳ Prev × Số ngày CÙNG
// TRẠNG THÁI của kỳ M) — "M lấy số ngày thế nào thì M-1/Y-1 lấy đúng số
// ngày như vậy, không lấy full" (nguyên văn người dùng): `daysM`/`daysPrev`
// LUÔN là số ngày THẬT trong ĐÚNG khoảng ngày của từng kỳ (xem
// lib/pushSaleCore.js:periodDayCount() — M-1/Y-1 vốn CÙNG SỐ NGÀY với M
// theo computePeriods(), không phải "cả tháng"). `applied` = đúng trạng
// thái (m1Applied/n1Applied) của DÒNG NÀY cho kỳ Prev — KHÔNG đúng trạng
// thái thì trả `null` (cột kia mới có số, mirror đúng cách tách SL/Doanh
// số/Lợi nhuận M-1/Y-1 ở trên — 1 dòng chỉ ở 1 trạng thái/kỳ).
function quyDoiSoVoiPrev(applied, metricM, metricPrev, daysPrev, daysM) {
  if (!applied) return null;
  const perDay = divOrNull(metricPrev, daysPrev);
  if (perDay === null) return null;
  return metricM - perDay * daysM;
}

// applyDisplayCap (bản 12.7, theo yêu cầu người dùng — mọi báo cáo PHẲNG
// nhiều dòng phải giới hạn hiển thị web (mặc định ~200 dòng), Excel xuất
// ĐỦ — xem lib/reportCellFormat.js:applyDisplayCap(), mirror ĐÚNG mẫu
// lib/dioNganhHangRunner.js). Sheet "Theo mã hàng" PHẲNG (1 dòng/SKU,
// KHÔNG nhóm/subtotal — an toàn để cắt đơn giản), KHÁC sheet "Recap"
// (CÓ dòng __isSubtotal/__isGrandTotal — KHÔNG được applyDisplayCap, xem
// chú thích đầy đủ ở applyDisplayCap()).
async function runPushSaleByItem(definition, filterValues, pagination) {
  const columns = byItemColumns();
  const { campaignId, from, to, storeFilter, periodModeLabel, preloadedCampaign } = await resolveCampaignAndRange(filterValues);
  // customRange — xem chú thích đầy đủ ở runPushSaleRecap() (cùng lý do).
  const customRange = getCustomComparisonRange(filterValues);
  // campaign — xem chú thích đầy đủ ở runPushSaleRecap() (cùng lý do).
  // needsPromoSplit=true (SỬA theo review độc lập) — CHỈ sheet "Theo mã
  // hàng" cần fetchPromoDayCounts(), xem chú thích đầy đủ ở
  // lib/pushSaleCore.js:loadPushSaleData().
  const { campaign, skuRows } = await loadPushSaleData(campaignId, from, to, storeFilter, customRange, preloadedCampaign, true);

  // split3 — tách 1 bộ 3 chỉ số (SL/Doanh số/Lợi nhuận) THEO ĐÚNG trạng
  // thái của dòng này cho kỳ đó (m1Applied/n1Applied, xem
  // lib/pushSaleCore.js:loadPushSaleData()) — chỉ CÓ SỐ ở ĐÚNG 1 trong 2
  // bộ (Bán khuyến mại/Bán thường), bộ còn lại `null` (KHÔNG phải 0 —
  // tránh hiểu nhầm "bằng 0" khi thực ra mã hàng đó KHÔNG ở trạng thái
  // này trong kỳ).
  function split3(applied, sl, ds, ln) {
    return applied ? [sl, ds, ln] : [null, null, null];
  }

  const rows = skuRows.map(sku => {
    const [soLuongM1KhuyenMai, doanhThuM1KhuyenMai, loiNhuanM1KhuyenMai] = split3(sku.m1Applied, sku.soLuongM1, sku.doanhThuM1, sku.loiNhuanM1);
    const [soLuongM1Thuong, doanhThuM1Thuong, loiNhuanM1Thuong] = split3(!sku.m1Applied, sku.soLuongM1, sku.doanhThuM1, sku.loiNhuanM1);
    const [soLuongN1KhuyenMai, doanhThuN1KhuyenMai, loiNhuanN1KhuyenMai] = split3(sku.n1Applied, sku.soLuongN1, sku.doanhThuN1, sku.loiNhuanN1);
    const [soLuongN1Thuong, doanhThuN1Thuong, loiNhuanN1Thuong] = split3(!sku.n1Applied, sku.soLuongN1, sku.doanhThuN1, sku.loiNhuanN1);

    return {
      maHang: sku.maHang, tenHang: sku.tenHang, tenNganhHang: sku.tenNganhHang,
      soLuongKeHoach: sku.soLuongKeHoach, doanhThuKeHoach: sku.doanhThuKeHoach, loiNhuanKeHoach: sku.loiNhuanKeHoach,
      tongDauTu: sku.tongDauTu, dauTuNcc: sku.dauTuNcc,
      soLuongM: sku.soLuongM, doanhThuM: sku.doanhThuM, loiNhuanM: sku.loiNhuanM,
      soLuongM1KhuyenMai, doanhThuM1KhuyenMai, loiNhuanM1KhuyenMai,
      soLuongM1Thuong, doanhThuM1Thuong, loiNhuanM1Thuong,
      soLuongN1KhuyenMai, doanhThuN1KhuyenMai, loiNhuanN1KhuyenMai,
      soLuongN1Thuong, doanhThuN1Thuong, loiNhuanN1Thuong,
      slSoVoiKeHoach: diffOrNull(sku.soLuongM, sku.soLuongKeHoach),
      doanhSoSoVoiKeHoach: diffOrNull(sku.doanhThuM, sku.doanhThuKeHoach),
      loiNhuanSoVoiKeHoach: diffOrNull(sku.loiNhuanM, sku.loiNhuanKeHoach),
      slSoVoiM1KhuyenMai: quyDoiSoVoiPrev(sku.m1Applied, sku.soLuongM, sku.soLuongM1, sku.m1PromoDays, sku.mPromoDays),
      doanhSoSoVoiM1KhuyenMai: quyDoiSoVoiPrev(sku.m1Applied, sku.doanhThuM, sku.doanhThuM1, sku.m1PromoDays, sku.mPromoDays),
      loiNhuanSoVoiM1KhuyenMai: quyDoiSoVoiPrev(sku.m1Applied, sku.loiNhuanM, sku.loiNhuanM1, sku.m1PromoDays, sku.mPromoDays),
      slSoVoiM1Thuong: quyDoiSoVoiPrev(!sku.m1Applied, sku.soLuongM, sku.soLuongM1, sku.m1PlainDays, sku.mPlainDays),
      doanhSoSoVoiM1Thuong: quyDoiSoVoiPrev(!sku.m1Applied, sku.doanhThuM, sku.doanhThuM1, sku.m1PlainDays, sku.mPlainDays),
      loiNhuanSoVoiM1Thuong: quyDoiSoVoiPrev(!sku.m1Applied, sku.loiNhuanM, sku.loiNhuanM1, sku.m1PlainDays, sku.mPlainDays),
      slSoVoiN1KhuyenMai: quyDoiSoVoiPrev(sku.n1Applied, sku.soLuongM, sku.soLuongN1, sku.n1PromoDays, sku.mPromoDays),
      doanhSoSoVoiN1KhuyenMai: quyDoiSoVoiPrev(sku.n1Applied, sku.doanhThuM, sku.doanhThuN1, sku.n1PromoDays, sku.mPromoDays),
      loiNhuanSoVoiN1KhuyenMai: quyDoiSoVoiPrev(sku.n1Applied, sku.loiNhuanM, sku.loiNhuanN1, sku.n1PromoDays, sku.mPromoDays),
      slSoVoiN1Thuong: quyDoiSoVoiPrev(!sku.n1Applied, sku.soLuongM, sku.soLuongN1, sku.n1PlainDays, sku.mPlainDays),
      doanhSoSoVoiN1Thuong: quyDoiSoVoiPrev(!sku.n1Applied, sku.doanhThuM, sku.doanhThuN1, sku.n1PlainDays, sku.mPlainDays),
      loiNhuanSoVoiN1Thuong: quyDoiSoVoiPrev(!sku.n1Applied, sku.loiNhuanM, sku.loiNhuanN1, sku.n1PlainDays, sku.mPlainDays),
      doanhSoSoSanh: sku.doanhThuSoSanh,
      phanTramDoanhSoSoSanh: customRange ? pctOrNull(sku.doanhThuM - sku.doanhThuSoSanh, sku.doanhThuSoSanh) : null
    };
  }).sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));

  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  // customColumns/customGroup (bản 12.46) — xem chú thích đầy đủ ở
  // runPushSaleRecap() (cùng pattern) — KHÔNG cần thêm vào columnSuperGroups
  // (nhóm không liệt kê trong groupLabels nào tự promote lên banner 2 dòng,
  // xem chú thích byItemColumns() ở trên).
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'doanhSoSoSanh', percentKey: 'phanTramDoanhSoSoSanh', valueLabel: 'Doanh số' })
    : [];
  const customGroup = customRange
    ? [buildCustomComparisonGroup({ keys: ['doanhSoSoSanh', 'phanTramDoanhSoSoSanh'], baseColor: 'blue' })]
    : [];
  return {
    columns: [...columns, ...customColumns],
    rows: cappedRows,
    warnings,
    columnGroups: [...byItemColumnGroups(), ...customGroup],
    columnSuperGroups: byItemColumnSuperGroups(),
    displayTitle: `Báo cáo Push Sale — Chiến dịch: ${campaign.name}`,
    periodLabel: appendCustomComparisonNote(buildPeriodLabel(from, to, periodModeLabel), customRange),
  };
}

const PUSH_SALE_SHEET_OPTIONS = [
  { value: 'recap', label: 'Recap (theo Ngành hàng)', runFn: runPushSaleRecap },
  { value: 'byItem', label: 'Theo mã hàng', runFn: runPushSaleByItem }
];
const PUSH_SALE_SHEET_RUNNERS = Object.fromEntries(PUSH_SALE_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const PUSH_SALE_DEFAULT_SHEET = PUSH_SALE_SHEET_OPTIONS[0].value;

// pagination truyền NGUYÊN VẸN xuống sheet đang chọn — CHỈ sheet "byItem"
// (runPushSaleByItem, PHẲNG) thực sự đọc tham số này; sheet "recap" (CÓ
// nhóm/dòng Tổng) nhận thêm tham số thứ 3 nhưng bỏ qua, mirror ĐÚNG mẫu
// lib/brgWeeklyPostRunner.js.
async function runPushSaleReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || PUSH_SALE_DEFAULT_SHEET;
  const runFn = PUSH_SALE_SHEET_RUNNERS[sheet] || PUSH_SALE_SHEET_RUNNERS[PUSH_SALE_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

// listPushSaleCampaigns — dùng cho optionsSource.pushSaleCampaigns (xem
// routes/reports.js) — mirror brgWeeklyPostCore.js's listCampaigns nhưng
// tách riêng ở đây để routes/reports.js không cần import thêm
// lib/pushSaleCore.js chỉ để gọi 1 hàm (đã có sẵn require('./pushSaleCore')
// trong file này).
async function listPushSaleCampaignsForFilter() {
  const dwhPool = await getPool('DWH');
  const list = await listCampaigns(dwhPool);
  // Nối thêm (StartDate - EndDate) vào nhãn — CHỈ khi chiến dịch đã khai
  // đủ 2 ngày (bản 12.48, TUỲ CHỌN — chiến dịch cũ/chưa khai không hiện gì
  // thêm, mirror ĐÚNG optionsSource.promoCampaigns ở routes/reports.js
  // nhưng đó LUÔN có ngày, ở đây có thể KHÔNG).
  return list.map(c => {
    const dateRange = (c.startDate && c.endDate)
      ? ` (${toIsoDate(c.startDate)} - ${toIsoDate(c.endDate)})`
      : '';
    return { value: String(c.id), label: `${c.name}${dateRange}${c.isActive ? '' : ' — Đã đóng'}` };
  });
}

module.exports = {
  runPushSaleReport, PUSH_SALE_SHEET_RUNNERS, PUSH_SALE_SHEET_OPTIONS, PUSH_SALE_DEFAULT_SHEET,
  runPushSaleRecap, runPushSaleByItem, listPushSaleCampaignsForFilter
};
