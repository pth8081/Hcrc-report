import { useAuth } from '../lib/AuthContext';
import SalesTargetsPage from './SalesTargetsPage';
import B2BTrongLeSkusPage from './B2BTrongLeSkusPage';

// Gộp GIAO DIỆN (bản 12.67, theo yêu cầu người dùng — "2 file chỉ tiêu
// người dùng họ sẽ rất khó") 2 trang quản lý "Chỉ tiêu Doanh thu MTD theo
// kế hoạch" (dwh.SalesTargets, domain 'sales-targets-doanhthu-mtd') và
// "Danh sách B2B trong lẻ" (etl.B2BTrongLeSkus) vào CÙNG 1 trang — báo
// cáo "Doanh thu MTD theo kế hoạch" (rp-server/lib/doanhThuMtdKeHoachRunner.js)
// đọc CẢ 2 nguồn này cùng lúc, trước đây người nhập liệu phải nhớ 2 mục
// menu riêng để nhập đủ số liệu cho 1 báo cáo.
//
// CHỈ GỘP GIAO DIỆN — KHÔNG gộp dữ liệu/file nhập như Forecast Post bản
// 12.66 (xem nghiên cứu đã trao đổi với người dùng, 12/2026): 2 bảng đích
// vẫn HOÀN TOÀN TÁCH BIỆT, ghi qua 2 pool CSDL KHÁC NHAU
// ('DWH_TARGET_IMPORTER' cố tình tách quyền hẹp hơn — xem
// routes/admin/salesTargets.js — và 'ADMIN' chung cho B2B), và 2 chu kỳ
// cập nhật khác hẳn nhau (MTD kế hoạch phải nhập LẠI mỗi tháng, B2B trong
// lẻ là danh sách ít đổi, chỉ sửa khi có mã hàng/ngưỡng mới) — gộp thành 1
// file .xlsx sẽ buộc tháng nào cũng phải mang theo/để trống sheet B2B, dễ
// nhầm nhập đè dữ liệu cũ. Vẫn giữ nguyên 2 nút "Tải file mẫu"/"Nhập"/
// "Xuất" riêng của từng phần (component gốc giữ y nguyên, không sửa logic
// nhập/xuất) — chỉ khác là cùng hiện trên 1 trang, không cần chuyển menu.
//
// Mỗi phần chỉ hiện nếu tài khoản có ÍT NHẤT quyền XEM của phần đó (2
// menuCode độc lập: 'sales-targets-doanhthu-mtd' / 'b2b-trongle-skus',
// xem NAV ở components/Layout.jsx) — 1 tài khoản chỉ được cấp 1 trong 2
// quyền vẫn chỉ thấy ĐÚNG phần mình được giao, không thấy phần kia (tránh
// hiểu nhầm "được cấp cả 2" khi chỉ 1 mục trên sidebar gộp 2 trang khác
// nhau).
//
// DÙNG can() (quyền XEM), KHÔNG dùng canEdit() — 'sales-targets-doanhthu-mtd'
// CÓ mức "chỉ xem" riêng ở backend (routes/admin/salesTargets.js: GET
// '/'/'/template'/'/export' chỉ cần requireMenuAccess, không cần
// requireMenuEdit) và SalesTargetsPage.jsx tự ẩn 2 form nhập
// (isEditor = canEdit(menuCode)) cho đúng người chỉ xem — dùng canEdit()
// ở đây sẽ chặn nhầm cả người CHỈ ĐƯỢC XEM (đã có thể xem trước bản 12.67,
// qua route /sales-targets-doanhthu-mtd cũ không gate gì ở route-level).
// ('b2b-trongle-skus' KHÔNG có mức "chỉ xem" ở backend — mọi route kể cả
// GET đều requireMenuEdit — nên can()/canEdit() tương đương với menu này,
// vẫn dùng can() cho NHẤT QUÁN; nếu lỡ có quyền "chỉ xem" được cấp, trang
// B2B sẽ hiện ra rồi tự báo lỗi 403 khi gọi API, đúng hệt hành vi gốc của
// B2BTrongLeSkusPage trước bản 12.67 — không gate riêng gì thêm).
export default function MtdKeHoachChiTieuPage() {
  const { can } = useAuth();
  const showMtd = can('sales-targets-doanhthu-mtd');
  const showB2b = can('b2b-trongle-skus');

  // Phòng khi vào thẳng URL mà không qua sidebar (NAV chỉ hiện mục gộp cho
  // người có quyền SỬA ít nhất 1 trong 2 — nhưng người chỉ có quyền XEM vẫn
  // có thể vào thẳng bằng URL/bookmark, như hành vi gốc trước bản 12.67) —
  // không render API call nào nếu thiếu cả 2 quyền XEM.
  if (!showMtd && !showB2b) {
    return <p className="form-error">Tài khoản chưa được cấp quyền xem trang này.</p>;
  }

  return (
    <div>
      {showMtd && (
        // asSection (bản 12.73, SỬA từ bản 12.67 — chỉ true khi showB2b
        // cũng true, mirror ĐÚNG logic asSection={showMtd} của
        // B2BTrongLeSkusPage bên dưới) — đổi <h1>→<h2> VÀ gói nguyên cả
        // mục vào 1 <details> thu gọn mặc định (xem SalesTargetsPage.jsx)
        // khi CẢ 2 mục cùng hiện trên trang này — tài khoản CHỈ có quyền
        // mục MTD (showB2b=false) vẫn thấy mục này hiện bình thường như
        // 1 trang độc lập, không thu gọn.
        <SalesTargetsPage
          menuCode="sales-targets-doanhthu-mtd"
          apiBase="/sales-targets-doanhthu-mtd"
          title="Chỉ tiêu Doanh thu MTD theo kế hoạch"
          asSection={showB2b}
        />
      )}
      {showB2b && (
        <div style={showMtd ? { marginTop: 32, borderTop: '2px solid #ccc', paddingTop: 16 } : undefined}>
          {/* asSection (chỉ khi showMtd cũng true) — đổi <h1>→<h2> VÀ gói
              nguyên cả mục vào 1 <details> thu gọn mặc định (bản 12.73,
              xem B2BTrongLeSkusPage.jsx); tài khoản CHỈ có quyền B2B vẫn
              thấy trang này với <h1> bình thường, không thu gọn. */}
          <B2BTrongLeSkusPage asSection={showMtd} />
        </div>
      )}
    </div>
  );
}
