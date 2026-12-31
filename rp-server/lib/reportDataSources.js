// lib/reportDataSources.js — Mỗi báo cáo lấy số từ những bộ dữ liệu nào, để ghi "Số liệu cập nhật đến ..." (bản 16.7, quy tắc B1).
//
// THÊM BÁO CÁO MỚI có SourceType riêng: thêm 1 dòng vào SOURCES, nguồn CHÍNH đứng đầu. Bộ dữ liệu mới: thêm tên gọi vào SOURCE_NAMES.
// Không liệt kê danh mục (nhóm hàng, siêu thị) và số nhập tay (chỉ tiêu): không phải số liệu bán hàng, tồn kho lấy từ DSMART.

const READ_TIME_DOMAIN = 'gio_doc_nguon'; // giờ đọc nguồn của từng job, ETL ghi ở etl/lib/readTime.js

const SOURCE_NAMES = {
  doanhthu_chinhanh: 'doanh thu',
  doanhthu_chinhanh_thanhvien: 'doanh thu',
  giaodich_chinhanh: 'số giao dịch',
  giaodich_chinhanh_thanhvien: 'số giao dịch',
  doanhthu_nganhhang: 'doanh thu ngành hàng',
  nhaphang_nganhhang: 'nhập hàng',
  doanhthu_sku_nganhhang: 'số bán theo mã hàng',
  doanhthu_the_chinhanh: 'doanh thu theo thẻ',
  hoadon_khoanggia_chinhanh: 'hoá đơn theo khoảng giá trị',
  banbuon_chitiet: 'bán buôn',
  donhang_sku_caogiatri: 'B2B trong lẻ',
  tonkho_sku: 'tồn kho',
  tonkho_chitiet_sku: 'tồn kho',
  tonkho_gtri_nganhhang: 'giá trị tồn',
  banhang_sku: 'số bán hôm nay',
  pmh_full_barcode: 'trạng thái mã hàng',
  don_dat_hang: 'đơn đặt hàng',
  core_dang_dat: 'hàng đang đặt',
  chonhap_dieuchuyen: 'hàng chờ điều chuyển',
  danhap_dieuchuyen: 'hàng đã nhập điều chuyển',
  nhaphang_chinhanh: 'nhập hàng',
  khuyenmai_sku_diem: 'khuyến mại',
  khach_hang_giao_dich: 'bill của khách',
  khach_hang_nganh_hang: 'ngành hàng khách mua',
  voucher_thu_hoi: 'voucher'
};

const WEEKLY_POST = ['doanhthu_sku_nganhhang', 'tonkho_chitiet_sku', 'doanhthu_chinhanh', 'giaodich_chinhanh'];
const stockAndSales = (d) => [d.stockDomain, d.salesDomain];

const SOURCES = {
  directDb: (d) => [d.domain, d.b2bTrongLe && 'donhang_sku_caogiatri'],
  nganhHangSku: ['doanhthu_sku_nganhhang', 'donhang_sku_caogiatri'],
  composite: (d) => (d.blocks || []).filter(b => !b.isTarget && !b.dateOffsetYears).map(b => b.domain), // số năm trước đã chốt, không cần giờ
  topZeroStock: (d) => [...stockAndSales(d), d.useDonDatHangForNcc ? 'don_dat_hang' : d.pendingSupplierDomain, !d.useDonDatHangForNcc && d.receivedSupplierDomain, d.pendingTransferDomain, d.receivedTransferDomain],
  coreZeroStock: (d) => [...stockAndSales(d), d.pendingOrderDomain, d.useDonDatHangForNgayNhapCuoi && 'don_dat_hang'],
  stockThreshold: stockAndSales,
  stockAlert: stockAndSales,
  purchaseOrder: ['don_dat_hang'],
  nganhHangBrg: ['doanhthu_nganhhang', 'donhang_sku_caogiatri'], // sheet MCH3, MCH5 đọc nguồn theo mã hàng nên runner tự trả giờ
  doanhThuTongHopHcrc: ['doanhthu_nganhhang', 'giaodich_chinhanh'],
  kinhDoanhTuan: ['doanhthu_the_chinhanh'],
  khachHangTuan: ['doanhthu_the_chinhanh', 'hoadon_khoanggia_chinhanh'],
  brgPostByItems: WEEKLY_POST,
  brgPostByStore: WEEKLY_POST,
  brgPostRankings: WEEKLY_POST,
  brgPostRecap: WEEKLY_POST,
  brgPostDetail: WEEKLY_POST,
  brgWeeklyPost: WEEKLY_POST,
  dioNganhHang: ['tonkho_gtri_nganhhang', 'doanhthu_nganhhang'],
  doanhThuMtdKeHoach: ['doanhthu_chinhanh', 'giaodich_chinhanh', 'banbuon_chitiet', 'donhang_sku_caogiatri', 'doanhthu_nganhhang'],
  doanhThuMtdSieuThi: ['doanhthu_sku_nganhhang', 'donhang_sku_caogiatri'],
  doanhThuMtdNHang: ['doanhthu_nganhhang'],
  phuHangCoreChiTiet: ['tonkho_sku', 'banhang_sku', 'doanhthu_sku_nganhhang', 'doanhthu_nganhhang'],
  phuHangCoreRecap: ['tonkho_sku', 'banhang_sku', 'doanhthu_sku_nganhhang', 'doanhthu_nganhhang'],
  voucherThuHoi: ['voucher_thu_hoi'],
  pushSale: ['doanhthu_sku_nganhhang', 'khuyenmai_sku_diem'],
  forecastPost: ['doanhthu_sku_nganhhang', 'tonkho_sku'],
  top200Sale: ['doanhthu_sku_nganhhang', 'tonkho_sku'],
  truyXuatHangHoa: ['truy_xuat_hang_hoa'],
  tichDiem: [], // runner tự trả giờ: giờ tính điểm của chương trình, hoặc giờ của bill khi ước tính ngày cũ
  asm: (d) => [d.stockDomain || 'tonkho_chitiet_sku', d.catalogDomain || 'pmh_full_barcode', 'doanhthu_sku_nganhhang'],
  khachHangChanDung: ['khach_hang_giao_dich', 'khach_hang_nganh_hang', 'voucher_thu_hoi'],
  kehoachNhapHang: ['nhaphang_chinhanh', 'don_dat_hang'],
  theKhachHang: ['the_khach_hang_so_du_diem']
};

/** Các bộ dữ liệu của báo cáo, nguồn chính đứng đầu. Rỗng: báo cáo lấy thẳng từ API, không qua đồng bộ. */
function dataSourcesOf(definition) {
  const entry = SOURCES[definition.sourceType || 'directDb'];
  const list = typeof entry === 'function' ? entry(definition) : entry || [];
  return [...new Set(list.filter(Boolean))];
}

const sourceName = (domain) => SOURCE_NAMES[domain] || domain;

module.exports = { READ_TIME_DOMAIN, dataSourcesOf, sourceName, SOURCES, SOURCE_NAMES };
