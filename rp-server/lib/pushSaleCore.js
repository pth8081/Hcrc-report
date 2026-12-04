// lib/pushSaleCore.js — Lõi dùng CHUNG cho 2 sheet của "Báo cáo Push Sale"
// (bản 12.4, theo yêu cầu người dùng, menu "Báo cáo Mua hàng") — ghép "chỉ
// tiêu" của 1 chiến dịch Push Sale (dwh.PushSaleCampaigns/PushSaleCampaignSkus
// — admin tự upload, xem etl/lib/pushSaleImport.js) VỚI số liệu THỰC TẾ đọc
// từ domain ĐÃ CÓ SẴN `doanhthu_sku_nganhhang` (xem "bc-doanh-thu-sku-nganhhang.md").
//
// KHÁC lib/brgWeeklyPostCore.js ở 2 điểm:
//   1. CHAIN-WIDE DUY NHẤT — không phân bổ/tổng hợp theo từng siêu thị (Push
//      Sale không có khái niệm "trọng số siêu thị").
//   2. Khoảng ngày KHÔNG cố định ở campaign (không có StartDate/EndDate) —
//      nhận TRỰC TIẾP [from, to] của kỳ "M" từ bộ lọc báo cáo, rồi TỰ TÍNH
//      M-1 (kỳ liền trước, CÙNG số ngày) và N-1 (đúng khoảng ngày này của
//      NĂM TRƯỚC) — xem computePeriods().
//
// "Ngành hàng" KHÔNG nhập tay (khác dwh.PromoCampaignSkus.DeptName) — suy ra
// từ dimension TenNganhHang của domain `doanhthu_sku_nganhhang` (theo yêu
// cầu người dùng: "nhập theo từng mã hàng, hệ thống tự cộng dồn lên Ngành
// hàng") — xem fetchActuals() bên dưới.
const { sql, getPool } = require('../db');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';

// SKU_BATCH_SIZE (mirror lib/brgWeeklyPostCore.js — SỬA LỖI HIỆU NĂNG THẬT
// bản 11.38, xem chú thích đầy đủ ở đó: tránh hàng nghìn tham số/câu lệnh
// khiến SQL Server biên dịch chậm).
const SKU_BATCH_SIZE = 400;

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function divOrNull(numerator, denominator) {
  if (!denominator) return null;
  return numerator / denominator;
}

// pctOrNull (bản 12.12, SỬA LỖI THẬT phát hiện qua review độc lập — cột
// `format: 'percent'` trên TOÀN HỆ THỐNG (xem lib/reportCellFormat.js:
// formatCellText()) BẮT BUỘC giá trị đã tự nhân 100 sẵn (vd 87.3 cho
// "87.3%") — web/PDF CHỈ thêm dấu "%" khi hiển thị, numFmt Excel cũng
// CHỈ ghép literal "%" (KHÔNG tự nhân 100 như numFmt phần trăm chuẩn của
// Excel). divOrNull() ở trên trả về TỶ LỆ THÔ (vd 0.371 cho 37.1%) — mọi
// cột `format: 'percent'` TỪNG dùng divOrNull() trực tiếp (pushSaleRunner.js
// bản 12.4, customerProfileRunner.js bản 12.8/12.12) ĐÃ hiện SAI trên
// production (vd 37.1% hiện thành "0%" do Math.round(0.371) = 0) — xem
// mirror đúng pctOrNull() đã có sẵn ở lib/nganhHangBrgRunner.js (tiền lệ
// ĐÚNG, chỉ không export dùng chung được). CHỈ dùng hàm NÀY cho cột khai
// `format: 'percent'` — cột tỷ lệ KHÔNG phải % (vd AOV = Doanh số/Số bill,
// đơn vị tiền) VẪN dùng divOrNull() thô như cũ, KHÔNG đổi.
function pctOrNull(numerator, denominator) {
  const ratio = divOrNull(numerator, denominator);
  return ratio === null ? null : ratio * 100;
}

async function loadCampaign(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query(`
    SELECT Id, Name, IsActive FROM dwh.PushSaleCampaigns WHERE Id = @id
  `);
  if (!result.recordset.length) return null;
  const r = result.recordset[0];
  return { id: r.Id, name: r.Name, isActive: !!r.IsActive };
}

// listCampaigns — liệt kê ĐỦ CẢ chiến dịch đã đóng (mirror
// brgWeeklyPostCore.js:listCampaigns — đóng chiến dịch KHÔNG ẩn báo cáo,
// chỉ chặn sửa/nhập thêm dữ liệu ở etl-admin).
async function listCampaigns(pool) {
  const result = await pool.request().query(`
    SELECT Id, Name, IsActive FROM dwh.PushSaleCampaigns ORDER BY CreatedAt DESC
  `);
  return result.recordset.map(r => ({ id: r.Id, name: r.Name, isActive: !!r.IsActive }));
}

async function loadSkuMaster(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaHang, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc
    FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang
  `);
  return result.recordset.map(r => ({
    maHang: r.MaHang, skuName: r.SkuName,
    soLuongKeHoach: r.SoLuongKeHoach || 0, doanhThuKeHoach: r.DoanhThuKeHoach || 0,
    loiNhuanKeHoach: r.LoiNhuanKeHoach || 0, tongDauTu: r.TongDauTu || 0, dauTuNcc: r.DauTuNcc || 0
  }));
}

function emptyActual() {
  return { qty: 0, revenue: 0, profit: 0, tenHang: null, tenNganhHang: null };
}

// fetchActuals — số lượng/doanh số/lợi nhuận BÁN LẺ thực tế trong [from, to]
// CHO TOÀN CHUỖI (không tách siêu thị), CỘNG LUÔN tên hàng/ngành hàng suy ra
// từ chính dòng dữ liệu khớp được. Mirror ĐÚNG kỹ thuật "khớp CẢ 2 ứng viên
// cột MaHang/MaHangHienThi" của lib/brgWeeklyPostCore.js:fetchActualSales
// (bản 11.49/11.50, LỖI THẬT đã sửa: "Mã hàng" admin nhập THỰC RA là
// SKU_CODE, không phải SKU_ID đầy đủ — domain lọc được qua CẢ 2 cột, tách
// thành 2 câu SEEK riêng theo đúng 1 index/câu, tránh OR non-SARGable).
// Trả Map<maHang (canonical, = giá trị admin nhập), {qty, revenue, profit, tenHang, tenNganhHang}>.
async function fetchActuals(dwhPool, maHangList, from, to) {
  const byMaHang = new Map();
  if (!maHangList.length) return byMaHang;

  const candidateToMaHang = new Map();
  for (const m of maHangList) candidateToMaHang.set(m, m);
  const candidates = [...candidateToMaHang.keys()];

  const seenIds = new Set();
  function applyRow(row) {
    if (seenIds.has(row.Id)) return;
    seenIds.add(row.Id);
    const maHang = candidateToMaHang.get(row.MaHang) || candidateToMaHang.get(row.MaHangHienThi);
    if (!maHang) return; // an toàn — không nên xảy ra vì WHERE đã lọc đúng ứng viên
    const dims = JSON.parse(row.Dimensions || '{}');
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    if (!byMaHang.has(maHang)) byMaHang.set(maHang, emptyActual());
    const acc = byMaHang.get(maHang);
    acc.qty += measures.SoLuongBanLe || 0;
    acc.revenue += measures.DoanhThuBanLe || 0;
    acc.profit += measures.LaiGopBanLe || 0;
    if (!acc.tenHang && dims.TenHang) acc.tenHang = dims.TenHang;
    if (!acc.tenNganhHang && dims.TenNganhHang) acc.tenNganhHang = dims.TenNganhHang;
  }

  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    for (const column of ['MaHang', 'MaHangHienThi']) {
      const request = dwhPool.request();
      request.input('domain', sql.VarChar(50), SALES_DOMAIN);
      request.input('from', sql.Date, from);
      request.input('to', sql.Date, to);
      const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
      const inClause = placeholders.join(',');
      const result = await request.query(`
        SELECT Id, MaHang, MaHangHienThi, Dimensions, Measures
        FROM dwh.ReportFacts
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND ${column} IN (${inClause})
      `);
      for (const row of result.recordset) applyRow(row);
    }
  }
  return byMaHang;
}

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addYearsISO(iso, years) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

// computePeriods — M = [from,to] (đúng bộ lọc "Khoảng ngày áp dụng" người
// dùng chọn — có thể là 1 tháng hoặc bất kỳ khoảng ngày nào, KHÔNG cần tách
// riêng 2 "chế độ" vì chọn cả 1 tháng CŨNG CHÍNH LÀ chọn 1 khoảng ngày).
// M-1 = khoảng NGAY TRƯỚC [from,to], CÙNG số ngày, kết thúc đúng 1 ngày
// trước `from`. N-1 = ĐÚNG khoảng ngày này của năm trước (from/to trừ 1
// năm) — mirror cách tính ngày UTC thuần của
// brgWeeklyPostCore.js:loadCampaignData (totalCampaignDays).
function computePeriods(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  const dayCount = Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
  const prevTo = addDaysISO(from, -1);
  const prevFrom = addDaysISO(prevTo, -(dayCount - 1));
  return {
    m: { from, to },
    m1: { from: prevFrom, to: prevTo },
    n1: { from: addYearsISO(from, -1), to: addYearsISO(to, -1) }
  };
}

// loadPushSaleData — gọi CHUNG cho cả 2 sheet (Recap/Theo mã hàng), mỗi lần
// gọi báo cáo CHỈ xem 1 sheet nên KHÔNG tốn kém trùng lặp (mirror đúng tinh
// thần mỗi lib/brgPost*Runner.js tự gọi loadCampaignData() riêng).
async function loadPushSaleData(campaignId, from, to) {
  const dwhPool = await getPool('DWH');
  const campaign = await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Push Sale Id=${campaignId}`);

  const skuMaster = await loadSkuMaster(dwhPool, campaignId);
  const maHangList = skuMaster.map(s => s.maHang);
  const periods = computePeriods(from, to);

  const [actualM, actualM1, actualN1] = await Promise.all([
    fetchActuals(dwhPool, maHangList, periods.m.from, periods.m.to),
    fetchActuals(dwhPool, maHangList, periods.m1.from, periods.m1.to),
    fetchActuals(dwhPool, maHangList, periods.n1.from, periods.n1.to)
  ]);

  const skuRows = skuMaster.map(sku => {
    const m = actualM.get(sku.maHang) || emptyActual();
    const m1 = actualM1.get(sku.maHang) || emptyActual();
    const n1 = actualN1.get(sku.maHang) || emptyActual();
    return {
      ...sku,
      tenHang: m.tenHang || m1.tenHang || n1.tenHang || sku.skuName || sku.maHang,
      tenNganhHang: m.tenNganhHang || m1.tenNganhHang || n1.tenNganhHang || '(Chưa xác định)',
      soLuongM: m.qty, doanhThuM: m.revenue, loiNhuanM: m.profit,
      soLuongM1: m1.qty, doanhThuM1: m1.revenue, loiNhuanM1: m1.profit,
      soLuongN1: n1.qty, doanhThuN1: n1.revenue, loiNhuanN1: n1.profit
    };
  });

  return { campaign, skuRows, periods };
}

module.exports = {
  SALES_DOMAIN, loadCampaign, listCampaigns, loadSkuMaster, fetchActuals,
  computePeriods, loadPushSaleData, divOrNull, pctOrNull
};
