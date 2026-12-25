// pages/SalesTargetsPage.jsx — Upload file Excel chỉ tiêu (target/KPI) theo
// tháng, ghi vào dwh.SalesTargets. Component DÙNG CHUNG cho 2 trang ĐỘC LẬP
// ("Chỉ tiêu Lãnh đạo Tập đoàn" + "Chỉ tiêu HCRC" — trước là 1 trang chung
// "Nhập chỉ tiêu", tách ra vì 2 báo cáo do 2 nhóm khác nhau quản lý/nhập
// liệu, xem App.jsx nơi render 2 instance với menuCode/apiBase/title khác
// nhau) — logic HỆT NHAU, chỉ khác quyền (menuCode) và route gọi (apiBase),
// mirror routes/admin/salesTargets.js createSalesTargetsRouter(menuCode, domain)
// phía server.
//
// KHÔNG có ô nhập "Domain" trên trang này nữa (TRƯỚC ĐÂY có, gõ tự do) —
// server đã KHOÁ CỨNG domain theo route (xem routes/admin/salesTargets.js)
// để 2 trang LDTD/HCRC không thể vô tình dùng trùng domain rồi ghi đè chỉ
// tiêu của nhau (dwh.SalesTargets khoá duy nhất theo Domain+EntityCode+
// PeriodMonth) — mọi request từ trang này LUÔN áp domain cố định của đúng
// trang đó, không phụ thuộc gì người dùng gõ.
//
// File .xlsx: hệ thống TỰ NHẬN DIỆN 1 trong 3 định dạng cột (xem
// etl/lib/salesTargetsImport.js) — (1) "MaSieuThi"+"Thang" (chỉ tiêu THEO
// THÁNG, cột sau tuỳ ý); (2) đúng mẫu file thật Lãnh đạo Tập đoàn gửi
// ("Điểm"+"Doanh thu"+"Bill", chỉ tiêu THEO NGÀY); (3) đúng mẫu file thật
// HCRC gửi ("Kỳ"+"Mã đối tượng chứa"+"Mã loại chỉ tiêu"+"Giá trị chỉ
// tiêu", chỉ tiêu THEO NGÀY). Cột "TrangThai"/"MaNganhHang" (cả 2 TUỲ CHỌN,
// CHỈ áp dụng cho định dạng (1)) có ý nghĩa riêng, không trở thành tên chỉ
// tiêu — xem chú thích trong etl/lib/salesTargetsImport.js.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import DateInput from '../components/DateInput';
import { useRowSelection } from '../lib/useRowSelection';
import ImportFileForm, { ImportCounts, ImportNotes } from '../components/ImportFileForm';

const EMPTY_EDIT_FORM = { entityCode: '', periodMonth: '', trangThai: false, otherTargetsJson: '{}' };

// PAGE_INFO (bản 12.52, theo yêu cầu người dùng — "nói rõ hơn là các chỉ
// tiêu này phục vụ cho báo cáo nào, giải thích các cột trong chỉ tiêu up
// lên") — TRƯỚC ĐÂY 1 khối text/danh sách TĨNH DUY NHẤT liệt kê ĐỦ CẢ 3
// định dạng cột (ldtd-daily/hcrc-daily/generic) + MỌI trường hợp đặc biệt
// CÙNG LÚC trên MỌI trang (dù mỗi route server CHỈ CHẤP NHẬN ĐÚNG 1 định
// dạng cố định, xem `shape` ở `etl/server.js`/`routes/admin/salesTargets.js`)
// — gây rối: (1) người đọc phải tự suy ra đoạn nào áp dụng cho ĐÚNG trang
// đang mở; (2) 3 trang (MTD theo kế hoạch/Doanh thu ngành hàng theo MTD/
// Kế hoạch nhập hàng) KHÔNG hề có đoạn giải thích cột nào trong khối cũ —
// admin phải tự đoán/đọc source code. Tách theo ĐÚNG `menuCode` — mỗi
// trang CHỈ hiện định dạng cột THẬT SỰ áp dụng cho CHÍNH trang đó + tên
// (các) báo cáo dùng số liệu này (tra theo `targetDomain` ở các seed
// script `rp-server/scripts/seed*.js`, xem "Danh mục báo cáo" ở
// hướng_dẫn_báo_cáo.md để đối chiếu lại nếu có báo cáo mới dùng chung).
const PAGE_INFO = {
  'sales-targets-corp': {
    reports: 'Báo cáo doanh thu cuối ngày LDTD, Báo cáo doanh thu cuối ngày LDTD (Thành viên), Báo cáo tổng hợp doanh thu siêu thị của LĐTĐ, dòng Tổng cộng của Báo cáo doanh thu theo ngành hàng (LDTD) khi xem theo siêu thị',
    docs: '"báo cáo doanh thu cuối ngày.md", "báo cáo doanh thu thành viên.md"',
    columns: (
      <ul>
        <li>Cột <code>Ngày/tháng</code> (hoặc <code>Ngày</code>) + <code>Điểm</code> (mã siêu
          thị) — BẮT BUỘC, chỉ tiêu THEO NGÀY.</li>
        <li>Cột <code>Nhóm điểm</code> (TUỲ CHỌN) — ghi chú tham khảo, báo cáo hiện KHÔNG
          dùng.</li>
        <li>Cột <code>Doanh thu</code> + <code>Bill</code> — PHẢI điền ĐỦ CẢ 2 CÙNG LÚC trên
          1 dòng (không điền riêng lẻ) — chỉ lấy số nguyên, không lấy phần lẻ.</li>
      </ul>
    )
  },
  'sales-targets-hcrc': {
    reports: 'Báo cáo doanh thu cuối ngày HCRC, Báo cáo doanh thu cuối ngày HCRC (Thành viên), Báo cáo tổng hợp doanh thu siêu thị của HCRC, dòng Tổng cộng của Báo cáo doanh thu theo ngành hàng khi xem theo siêu thị',
    docs: '"báo cáo doanh thu cuối ngày.md", "báo cáo doanh thu thành viên.md"',
    columns: (
      <ul>
        <li>Cột <code>Kỳ</code> (ngày áp dụng) + <code>Mã đối tượng chứa</code> (mã siêu thị)
          — BẮT BUỘC, chỉ tiêu THEO NGÀY.</li>
        <li>Cột <code>Mã loại chỉ tiêu</code>: <code>"01"</code> = Doanh thu, <code>"03"</code> =
          Giao dịch (Bill) — mỗi DÒNG chỉ mang 1 loại, hệ thống tự GHÉP các dòng cùng (Kỳ, Mã đối
          tượng chứa) lại.</li>
        <li>Cột <code>Giá trị chỉ tiêu</code> — giá trị tương ứng với "Mã loại chỉ tiêu" ở
          đúng dòng đó.</li>
      </ul>
    )
  },
  'sales-targets-nganhhang-dt': {
    reports: 'Báo cáo doanh thu theo ngành hàng',
    docs: '"báo cáo doanh thu-nhập hàng theo ngành hàng.md"',
    columns: <NganhHangDoanhThuColumns />
  },
  'sales-targets-nganhhang-dt-ldtd': {
    reports: 'Báo cáo doanh thu theo ngành hàng (LDTD)',
    docs: '"báo cáo doanh thu-nhập hàng theo ngành hàng.md"',
    columns: <NganhHangDoanhThuColumns />
  },
  'sales-targets-nganhhang-nh': {
    reports: 'Báo cáo nhập hàng theo ngành hàng',
    docs: '"báo cáo doanh thu-nhập hàng theo ngành hàng.md"',
    columns: (
      <ul>
        <li>Cột <code>Thang</code> (dạng <code>YYYY-MM</code>) — BẮT BUỘC.</li>
        <li>Cột <code>MaNganhHang</code> — mã ngành hàng, BẮT BUỘC (KHÔNG có cột{' '}
          <code>MaSieuThi</code> — chỉ tiêu luôn "theo toàn công ty", không tách chi
          nhánh).</li>
        <li>Cột <code>ChiTieuGiaTriNhap</code> — chỉ tiêu giá trị nhập hàng tháng đó.</li>
      </ul>
    )
  },
  'sales-targets-doanhthu-mtd': {
    reports: 'Theo dõi doanh thu MTD theo kế hoạch',
    docs: 'bc-doanhthu-mtd-ke-hoach.md',
    columns: (
      <ul>
        <li>Cột <code>MaSieuThi</code> + <code>Thang</code> (<code>YYYY-MM</code>) — BẮT
          BUỘC cả 2 (chỉ tiêu THEO TỪNG siêu thị).</li>
        <li>Cột <code>ChiTieuDoanhThu</code>, <code>ChiTieuBanLe</code>, <code>ChiTieuB2B</code> —
          chỉ tiêu doanh thu Tổng/Bán lẻ/B2B.</li>
        <li>Cột <code>CTTV</code>, <code>Horeca</code>, <code>KhachBuon</code> — KHÔNG CÒN
          dùng (bản mới) — vẫn nhập được nhưng KHÔNG ảnh hưởng báo cáo,
          không cần điền nữa. 3 cột "Thực đạt — CTTV/Horeca/Khách buôn"
          nay TÍNH TỰ ĐỘNG từ <code>dbo.DEALER.CS_LEVEL</code> trên
          DSMART16 — số sai thì sửa CS_LEVEL của khách hàng đó trên
          DSMART16, KHÔNG sửa ở đây.</li>
        <li>Cột <code>UocThucHienBanLe</code>, <code>UocThucHienBanBuon</code> (TUỲ CHỌN) —
          ước thực hiện cuối tháng.</li>
      </ul>
    )
  },
  'sales-targets-doanhthu-nganhhang-mtd': {
    reports: 'Doanh thu ngành hàng theo MTD',
    docs: 'bc-doanhthu-nganhhang-mtd.md',
    columns: (
      <ul>
        <li>Cột <code>MaSieuThi</code> + <code>Thang</code> (<code>YYYY-MM</code>) +{' '}
          <code>MaNganhHang</code> — BẮT BUỘC cả 3 (mã thực thể tự ghép{' '}
          <code>&lt;MaSieuThi&gt;_&lt;MaNganhHang&gt;</code>; báo cáo cộng dồn MỌI siêu thị
          về 1 dòng/ngành hàng).</li>
        <li>Cột <code>ChiTieuBanLe</code>, <code>ChiTieuBanBuon</code> — "Tổng" trên báo cáo
          TỰ CỘNG = Bán lẻ + Bán buôn (KHÔNG có cột Tổng riêng để điền).</li>
        <li>Cột <code>UocThucHienBanLe</code>, <code>UocThucHienBanBuon</code> (TUỲ CHỌN) —
          ước thực hiện cuối tháng.</li>
      </ul>
    )
  },
  'sales-targets-kehoach-nhap-hang': {
    reports: 'Báo cáo Kế hoạch nhập hàng',
    docs: 'bc-ke-hoach-nhap-hang.md',
    columns: (
      <ul>
        <li>Cột <code>MaSieuThi</code> + <code>Thang</code> (<code>YYYY-MM</code>) — BẮT
          BUỘC cả 2.</li>
        <li>Cột <code>KeHoachNhap</code> — kế hoạch nhập hàng (giá trị) tháng đó.</li>
      </ul>
    )
  }
};

// NganhHangDoanhThuColumns — tách riêng component nhỏ (DÙNG CHUNG cho
// 'sales-targets-nganhhang-dt'/'...-dt-ldtd' ở PAGE_INFO trên — 2 trang
// CÙNG shape/cột, chỉ khác domain/báo cáo tiêu thụ) thay vì chép lặp JSX.
function NganhHangDoanhThuColumns() {
  return (
    <ul>
      <li>Cột <code>Thang</code> (dạng <code>YYYY-MM</code>) — BẮT BUỘC.</li>
      <li>Cột <code>MaNganhHang</code> — mã ngành hàng, BẮT BUỘC (KHÔNG có cột{' '}
        <code>MaSieuThi</code> — chỉ tiêu luôn "theo toàn công ty", không tách chi
        nhánh).</li>
      <li>4 cột chỉ tiêu khối <strong>"Toàn hệ thống BRG"</strong> (Total):{' '}
        <code>ChiTieuDoanhThuBanLe</code>, <code>ChiTieuDoanhThuBanBuon</code>,{' '}
        <code>ChiTieuLaiGopBanLe</code>, <code>ChiTieuLaiGopBanBuon</code> ("Total" trên báo
        cáo tự cộng 2 cột Bán lẻ + Bán buôn, không cần điền riêng).</li>
      <li>8 cột TƯƠNG TỰ, thêm hậu tố <code>_LFL</code>/<code>_NSO</code> cho 2 khối còn lại
        (vd <code>ChiTieuDoanhThuBanLe_LFL</code>) — tổng 12 cột chỉ tiêu, 3 khối ĐỘC LẬP
        (KHÔNG tự cộng Tổng = LFL + NSO, admin tự nhập đúng kế hoạch của từng khối). Khối
        CHƯA điền cột nào sẽ hiện "—" ở "% so chỉ tiêu". Phải điền đủ cả Bán lẻ và Bán buôn: chỉ
        điền 1 trong 2 thì "Total" coi cột còn thiếu là 0, "% so chỉ tiêu" sẽ cao hơn thật.</li>
    </ul>
  );
}

// 2 trang này cùng khai chỉ tiêu doanh thu tháng của siêu thị (1 trang theo ngày, 1 trang theo tháng): lệch nhau thì nhắc, không tự sửa (bản 14.97).
const COMPARED_MENUS = ['sales-targets-hcrc', 'sales-targets-doanhthu-mtd'];
const MAX_MISMATCHES = 20;

function MismatchNote({ rows }) {
  if (!rows.length) return null;
  const vnd = (v) => Math.round(v).toLocaleString('vi-VN');
  return (
    <div className="form-warning">
      <p>⚠️ {rows.length} chỉ tiêu doanh thu tháng khác nhau giữa trang "Chỉ tiêu HCRC" và trang "Chỉ tiêu Doanh thu MTD theo kế hoạch". Hệ thống không tự sửa, bạn kiểm tra lại số nào đúng:</p>
      <ul>
        {rows.slice(0, MAX_MISMATCHES).map(r => (
          <li key={`${r.maSieuThi}|${r.thang}`}>
            {r.maSieuThi}, tháng {r.thang.split('-').reverse().join('/')}: "Chỉ tiêu HCRC" cộng {vnd(r.theoNgay)}đ{r.soNgay < r.soNgayTrongThang ? ` (mới nhập ${r.soNgay}/${r.soNgayTrongThang} ngày)` : ''}, "MTD theo kế hoạch" {vnd(r.theoThang)}đ
          </li>
        ))}
        {rows.length > MAX_MISMATCHES && <li>... và {rows.length - MAX_MISMATCHES} trường hợp khác</li>}
      </ul>
    </div>
  );
}

export default function SalesTargetsPage({ menuCode, apiBase, title, asSection = false }) {
  const [mismatches, setMismatches] = useState([]);
  // Server đã chặn đúng (requireMenuEdit(menuCode)) nếu tài khoản chỉ được
  // cấp quyền XEM trang này — nhưng trước đây giao diện vẫn hiện đủ 2 form
  // nhập/sửa bất kể quyền, khiến người chỉ-xem bấm "Nhập chỉ tiêu"/"Lưu"
  // mới thấy lỗi 403 (UX gây hiểu lầm, không phải lỗ hổng — rà soát nghiệp
  // vụ). Ẩn hẳn 2 form khi không có quyền sửa, khớp cách
  // DataSourcesPage.jsx/SyncJobsPage.jsx đã làm.
  const { canEdit } = useAuth();
  const isEditor = canEdit(menuCode);
  // isNganhHangOnly (bản 9.85, theo báo cáo người dùng — "bc ngành hàng là
  // mã ngành hàng ko phải mã siêu thị nhé") — ban đầu CHỈ 2 trang "Chỉ tiêu
  // Doanh thu theo ngành hàng"/"(LDTD)" (bản 9.73, genericNoStoreCode=true
  // ở server), "Nhập hàng theo ngành hàng" CHƯA tính vào (lúc đó nghĩ vẫn
  // cần hỗ trợ CẢ 2 kiểu, theo từng chi nhánh HOẶC toàn công ty).
  //
  // SỬA bản 10.13 (theo yêu cầu người dùng, 26/10/2026 — "Ngành hàng làm gì
  // có mã siêu thị") — thêm 'sales-targets-nganhhang-nh' vào đây: trang
  // này CŨNG LUÔN là "theo toàn công ty" như 2 trang kia, không còn khái
  // niệm siêu thị — genericNoStoreCode cũng đã bật `true` tương ứng ở
  // etl/server.js (route '/admin/sales-targets-nganhhang-nh').
  const isNganhHangOnly = menuCode === 'sales-targets-nganhhang-dt' || menuCode === 'sales-targets-nganhhang-dt-ldtd' || menuCode === 'sales-targets-nganhhang-nh';
  // pageInfo (bản 12.52) — fallback AN TOÀN nếu 1 trang MỚI quên khai
  // PAGE_INFO (hiếm, nhưng tránh crash trắng trang thay vì chỉ thiếu
  // đoạn giải thích) — xem PAGE_INFO ở đầu file.
  const pageInfo = PAGE_INFO[menuCode] || { reports: title, docs: 'hướng_dẫn_báo_cáo.md', columns: null };
  // isGenericShape (bản 12.52) — 2 trang 'sales-targets-corp'/'sales-targets-hcrc' dùng
  // shape 'ldtd-daily'/'hcrc-daily' RIÊNG (parseLdtdDailyShape()/parseHcrcDailyShape()),
  // KHÔNG nhận cột "TrangThai" — CHỈ shape 'generic' (parseGenericShape(), 6 trang còn
  // lại) mới hỗ trợ bulk-đóng qua Excel bằng cột này (ngoài ô "Sửa" từng dòng, áp dụng
  // CHUNG cho MỌI trang — xem đoạn text bên dưới).
  const isGenericShape = menuCode !== 'sales-targets-corp' && menuCode !== 'sales-targets-hcrc';
  const entityLabel = isNganhHangOnly ? 'ngành hàng' : 'siêu thị';
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [filterPeriod, setFilterPeriod] = useState('');
  const [rows, setRows] = useState([]);
  const [editForm, setEditForm] = useState(EMPTY_EDIT_FORM);
  const [editError, setEditError] = useState('');
  const [editResult, setEditResult] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  // Xoá chỉ tiêu (bản 9.84, theo yêu cầu người dùng — "chỗ nhập chỉ tiêu
  // có cho xoá đi được không? Tôi muốn chọn xoá một hoặc nhiều") — mẫu
  // chuẩn chọn nhiều + xoá hàng loạt theo CLAUDE.md (xem SyncJobsPage.jsx),
  // getId = row.id (chữ thường — GET '/' trả `id: r.Id`, KHÁC mặc định
  // row.Id của hook).
  const selection = useRowSelection(row => row.id);
  const [deletingId, setDeletingId] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    const params = new URLSearchParams();
    if (filterPeriod) params.set('periodMonth', filterPeriod);
    const qs = params.toString();
    api.get(`${apiBase}${qs ? `?${qs}` : ''}`).then(setRows).catch(err => setError(err.message));
    if (COMPARED_MENUS.includes(menuCode)) api.get(`${apiBase}/compare`).then(setMismatches).catch(err => setError(err.message));
    else setMismatches([]);
  }
  // Bản 9.82, theo báo cáo người dùng — bấm chuyển giữa các trang "Chỉ
  // tiêu ..." ở sidebar (5 route KHÁC NHAU CÙNG DÙNG 1 component này, chỉ
  // khác prop menuCode/apiBase/title — xem App.jsx) KHÔNG đổi dữ liệu hiện
  // trên bảng, phải F5 (tải lại cả trang) mới thấy đúng chỉ tiêu vừa
  // chuyển sang. Nguyên nhân: React Router GIỮ NGUYÊN 1 instance component
  // khi chuyển route (cùng kiểu component tại vị trí tương ứng trong cây),
  // KHÔNG unmount/mount lại — nhưng effect tải dữ liệu trước đây chỉ phụ
  // thuộc `filterPeriod`, KHÔNG phụ thuộc `apiBase`, nên đổi route (= đổi
  // prop apiBase) không kích hoạt tải lại, bảng vẫn hiện dữ liệu của trang
  // TRƯỚC ĐÓ. Thêm `apiBase` vào mảng phụ thuộc — đổi trang giờ tự tải lại
  // ĐÚNG dữ liệu của trang mới, không cần F5. Thêm effect riêng dọn sạch
  // các state hiển thị khác (lọc kỳ/lỗi/kết quả nhập/form sửa) khi đổi
  // trang — tránh còn sót lại báo lỗi/form dở của trang Chỉ tiêu trước đó.
  useEffect(reload, [filterPeriod, apiBase]);
  useEffect(() => {
    setFilterPeriod('');
    setImportResult(null);
    setError('');
    setEditForm(EMPTY_EDIT_FORM);
    setEditError('');
    setEditResult('');
    selection.clear();
  }, [apiBase]);

  async function deleteOne(row) {
    if (!confirm(`Xoá chỉ tiêu "${row.entityCode}" ngày ${String(row.periodMonth).slice(0, 10)}?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`${apiBase}/${row.id}`);
      selection.toggle(row); // bỏ chọn nếu đang tick, tránh sót trong lần xoá hàng loạt kế tiếp
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  // SỬA bản 12.16 (theo báo cáo người dùng — "chọn nhiều và xóa, báo lỗi")
  // — ĐÚNG lớp lỗi đã gặp + sửa ở bản 8.80 (DataSourcesPage.jsx/
  // SyncJobsPage.jsx): vòng lặp xoá hàng loạt TRƯỚC ĐÂY dừng NGAY khi gặp
  // 1 dòng bị lỗi (vd đã bị xoá sẵn ở tab khác, 404), khiến MỌI dòng SAU
  // trong danh sách đã chọn KHÔNG được thử xoá — đúng triệu chứng "chọn
  // nhiều, ấn xoá không ăn thua". Xoá TỪNG DÒNG ĐỘC LẬP, lỗi 1 dòng KHÔNG
  // còn chặn các dòng khác, gộp báo lỗi rõ tên dòng thất bại + lý do thật.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} chỉ tiêu đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`${apiBase}/${id}`);
        } catch (err) {
          const row = rows.find(r => r.id === id);
          failed.push(`${row?.entityCode || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} chỉ tiêu — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  // Điền sẵn dữ liệu HIỆN CÓ của dòng đó lên form — sửa xong gửi lại NGUYÊN
  // targets (route PUT `${apiBase}/one` ghi đè cả TargetsJson, không tự
  // merge từng phần ở server), tránh mất chỉ tiêu khác chỉ vì tick 1 ô.
  function startEdit(row) {
    const { TrangThai, ...otherTargets } = row.targets;
    setEditForm({
      entityCode: row.entityCode,
      periodMonth: String(row.periodMonth).slice(0, 10),
      trangThai: TrangThai === 'DaDong',
      otherTargetsJson: JSON.stringify(otherTargets, null, 2)
    });
    setEditError('');
    setEditResult('');
  }

  function startAdd() {
    setEditForm({ ...EMPTY_EDIT_FORM, periodMonth: filterPeriod || '' });
    setEditError('');
    setEditResult('');
  }

  async function submitEdit(e) {
    e.preventDefault();
    setEditError('');
    setEditResult('');
    if (!editForm.entityCode.trim()) return setEditError(`Thiếu mã ${entityLabel}`);
    if (!editForm.periodMonth) return setEditError('Thiếu ngày áp dụng chỉ tiêu');
    let otherTargets;
    try {
      otherTargets = JSON.parse(editForm.otherTargetsJson || '{}');
    } catch {
      return setEditError('Ô "Chỉ tiêu khác" phải là JSON hợp lệ, vd {"ChiTieuDoanhThu": 100000000}');
    }
    setSavingEdit(true);
    try {
      await api.put(`${apiBase}/one`, {
        entityCode: editForm.entityCode.trim(),
        periodMonth: editForm.periodMonth,
        trangThai: editForm.trangThai ? 'DaDong' : '',
        targets: otherTargets
      });
      setEditResult('✅ Đã lưu.');
      setEditForm(EMPTY_EDIT_FORM);
      reload();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSavingEdit(false);
    }
  }


  async function downloadTemplate() {
    setError('');
    setDownloadingTemplate(true);
    try {
      await api.downloadFile(`${apiBase}/template`, 'mau-chi-tieu.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function downloadExport() {
    setError('');
    setDownloadingExport(true);
    try {
      const params = new URLSearchParams();
      if (filterPeriod) params.set('periodMonth', filterPeriod);
      const qs = params.toString();
      await api.downloadFile(`${apiBase}/export${qs ? `?${qs}` : ''}`, 'chi-tieu.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  // Heading/sectionBody (bản 12.73, SỬA theo yêu cầu người dùng — "ấn vào
  // nó thu gọn luôn cả cái phần mà nhập chỉ tiêu ấy", kèm ảnh chụp cho
  // thấy form nhập + toàn bộ bảng "Chỉ tiêu đã nhập" vẫn hiện hết dù đã
  // thu gọn đoạn hướng dẫn ở bản 12.72) — CHỈ khi `asSection` (đang nhúng
  // cùng 1 trang "Chỉ tiêu" khác, mirror B2BTrongLeSkusPage.jsx), gói
  // NGUYÊN CẢ TRANG (từ đoạn giới thiệu tới hết bảng) vào 1 <details> DUY
  // NHẤT, mặc định ĐÓNG — bấm đúng 1 lần vào tiêu đề là ẩn/hiện TOÀN BỘ,
  // guideBlock bên dưới hiện THẲNG (không lồng thêm 1 <details> nữa).
  // KHI KHÔNG `asSection` (6 trang "Chỉ tiêu" ĐỘC LẬP khác, vd "Chỉ tiêu
  // HCRC") — GIỮ NGUYÊN hành vi bản 12.72: trang hiện bình thường (không
  // thu gọn cả trang), CHỈ đoạn hướng dẫn dài (guideBlock) được gói riêng
  // trong 1 <details> thu gọn — review độc lập phát hiện bản nháp đầu
  // XOÁ MẤT collapse này cho 6 trang kia, đã khôi phục lại ở đây.
  const Heading = asSection ? 'h2' : 'h1';
  const guideParagraphs = (
    <>
      <p>
        Tải lên file Excel (.xlsx) — nhập lại đúng siêu thị/ngày (tháng) sẽ cập nhật số liệu
        cũ, không cộng dồn; dòng không có trong file giữ nguyên. File thiếu cột nào thì giữ giá trị cũ
        của cột đó. Chọn "Thay toàn bộ" thì chỉ thay các tháng có trong file. Chỉ tiêu nhập ở trang này ĐỘC LẬP hoàn toàn với chỉ tiêu ở các
        trang "Chỉ tiêu" khác (mỗi trang khoá cứng riêng 1 domain, không thể ghi đè lẫn
        nhau). Bấm <strong>Tải file mẫu</strong> để lấy file .xlsx đúng khuôn cột của TRANG
        NÀY (xoá dòng ví dụ mã "VIDU" rồi điền số liệu thật), hoặc <strong>Xuất Excel</strong>{' '}
        ở bảng bên dưới để tải về đúng dữ liệu đang lưu (mở sửa tiếp rồi nhập lại được
        luôn). Các cột trong file:
      </p>
      {pageInfo.columns}
      <p>
        Mỗi dòng ở bảng bên dưới còn "Sửa" được riêng — form sửa có ô{' '}
        <strong>{isNganhHangOnly ? `Ngừng áp dụng (loại ${entityLabel} này khỏi báo cáo tháng này)` : 'Đã đóng cửa (loại khỏi báo cáo tháng này)'}</strong>{' '}
        — tick ô này để LOẠI HẲN đúng {entityLabel} đó khỏi báo cáo THÁNG ĐANG SỬA (không
        xoá dòng, không ảnh hưởng tháng khác) — ÁP DỤNG CHUNG cho mọi trang "Chỉ tiêu", không
        riêng trang này.{isGenericShape && (
          <>{' '}Có thể làm HÀNG LOẠT ngay trong file Excel thay vì sửa từng dòng — thêm cột{' '}
          <code>TrangThai</code> (TUỲ CHỌN, không có trong file mẫu tải sẵn — tự gõ thêm tên
          cột này), ghi <code>DaDong</code> ở dòng nào thì đúng dòng đó bị loại (để trống/
          <code>HoatDong</code> = hiện bình thường).</>
        )}
      </p>
    </>
  );
  const sectionBody = (
    <>
      <p>
        <strong>Số liệu nhập ở trang này đổ thẳng vào:</strong> {pageInfo.reports}{' '}
        (xem {pageInfo.docs}).
      </p>
      {asSection ? guideParagraphs : (
        <details>
          <summary>Hướng dẫn chi tiết — cách điền file Excel, cột, quy tắc (bấm để xem)</summary>
          {guideParagraphs}
        </details>
      )}
      {error && <p className="form-error">{error}</p>}
      {!asSection && COMPARED_MENUS.includes(menuCode) && <MismatchNote rows={mismatches} />}

      {isEditor && (
        <>
          <div className="inline-actions">
            <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
              {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
            </button>
          </div>
          <ImportFileForm
            key={apiBase}
            url={`${apiBase}/import`}
            buttonText="Nhập chỉ tiêu"
            onResult={(result) => { setImportResult(result); if (result) reload(); }}
          />
        </>
      )}

      {importResult && (
        <div className="import-result">
          <ImportCounts result={importResult} />
          <ImportNotes title={`⚠️ ${importResult.rowErrors.length} dòng cần xem lại:`} items={importResult.rowErrors} />
          {importResult.unknownEntityCodes?.length > 0 && (
            <>
              <p>
                ⚠️ {importResult.unknownEntityCodes.length} mã KHÔNG khớp bất kỳ {isNganhHangOnly ? 'ngành hàng' : 'chi nhánh'} nào
                đang có dữ liệu thực đạt — vẫn đã nhập bình thường, nhưng kiểm tra lại chính tả
                (nếu là {entityLabel} mới {isNganhHangOnly ? 'phát sinh' : 'mở'} chưa kịp có dữ liệu đồng bộ thì bỏ qua cảnh báo này):
              </p>
              <ul>{importResult.unknownEntityCodes.map((code, i) => <li key={i}>{code}</li>)}</ul>
            </>
          )}
        </div>
      )}

      <h2>Chỉ tiêu đã nhập</h2>
      <div className="inline-actions">
        <DateInput value={filterPeriod} onChange={(e) => setFilterPeriod(e.target.value)} />
        <button type="button" onClick={downloadExport} disabled={downloadingExport}>
          {downloadingExport ? 'Đang xuất...' : 'Xuất Excel'}
        </button>
      </div>

      <DataTable
        columns={[
          { key: 'entityCode', label: `Mã ${entityLabel}` },
          { key: 'periodMonth', label: 'Ngày áp dụng', render: (r) => String(r.periodMonth).slice(0, 10) },
          { key: 'targets', label: 'Chỉ tiêu', render: (r) => Object.entries(r.targets).map(([k, v]) => `${k}=${v}`).join(', ') },
          { key: 'importedBy', label: 'Người nhập' },
          { key: 'importedAt', label: 'Lúc nhập', render: (r) => new Date(r.importedAt).toLocaleString('vi-VN') },
          ...(isEditor ? [{
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => startEdit(r)}>Sửa</button>{' '}
                <button type="button" onClick={() => deleteOne(r)} disabled={deletingId === r.id}>
                  {deletingId === r.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }] : [])
        ]}
        rows={rows}
        selection={isEditor ? selection : null}
      />

      {isEditor && selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}

      {isEditor && (
        <>
          <h2>Sửa / thêm 1 {entityLabel}</h2>
          <p>
            {isNganhHangOnly
              ? 'Dùng khi giữa tháng phát sinh ngành hàng mới hoặc cần sửa riêng 1 ngành hàng — KHÔNG cần chuẩn bị lại cả file Excel. Bấm "Sửa" ở 1 dòng trên để tự điền sẵn dữ liệu hiện có, hoặc "Thêm ngành hàng mới" cho dòng trống. Lưu sẽ GHI ĐÈ nguyên chỉ tiêu của đúng ngành hàng + tháng đó — dữ liệu hiện có đã tự điền sẵn nên không lo mất, chỉ cần sửa đúng phần cần đổi.'
              : 'Dùng khi giữa tháng có siêu thị mới mở hoặc đóng cửa — KHÔNG cần chuẩn bị lại cả file Excel. Bấm "Sửa" ở 1 dòng trên để tự điền sẵn dữ liệu hiện có, hoặc "Thêm siêu thị mới" cho dòng trống. Lưu sẽ GHI ĐÈ nguyên chỉ tiêu của đúng siêu thị + tháng đó — dữ liệu hiện có đã tự điền sẵn nên không lo mất, chỉ cần sửa đúng phần cần đổi.'}
          </p>
          {editError && <p className="form-error">{editError}</p>}
          {editResult && <p className="form-success">{editResult}</p>}

          <form className="stacked-form" onSubmit={submitEdit}>
            <input
              placeholder={isNganhHangOnly ? 'Mã ngành hàng — MaNganhHang (vd THUCPHAM)' : 'Mã thực thể — MaSieuThi (vd BRGHP), hoặc MaSieuThi_MaNganhHang cho chỉ tiêu theo ngành hàng (vd BRGHP_THUCPHAM)'}
              value={editForm.entityCode}
              onChange={(e) => setEditForm({ ...editForm, entityCode: e.target.value })}
              required
            />
            <DateInput
              value={editForm.periodMonth}
              onChange={(e) => setEditForm({ ...editForm, periodMonth: e.target.value })}
              required
            />
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={editForm.trangThai}
                onChange={(e) => setEditForm({ ...editForm, trangThai: e.target.checked })}
              />
              {isNganhHangOnly ? `Ngừng áp dụng (loại ${entityLabel} này khỏi báo cáo tháng này)` : 'Đã đóng cửa (loại khỏi báo cáo tháng này)'}
            </label>
            <textarea
              placeholder={isNganhHangOnly
                ? 'Chỉ tiêu dạng JSON — 3 khối ĐỘC LẬP (Total/LFL/NSO, bản 9.89), vd {"ChiTieuDoanhThuBanLe": 100000000, "ChiTieuDoanhThuBanBuon": 50000000, "ChiTieuLaiGopBanLe": 18000000, "ChiTieuLaiGopBanBuon": 5000000, "ChiTieuDoanhThuBanLe_LFL": 70000000, "ChiTieuDoanhThuBanBuon_LFL": 35000000, "ChiTieuLaiGopBanLe_LFL": 13000000, "ChiTieuLaiGopBanBuon_LFL": 5000000, "ChiTieuDoanhThuBanLe_NSO": 30000000, "ChiTieuDoanhThuBanBuon_NSO": 15000000, "ChiTieuLaiGopBanLe_NSO": 5000000, "ChiTieuLaiGopBanBuon_NSO": 2000000}'
                : 'Chỉ tiêu khác dạng JSON, vd {"ChiTieuDoanhThu": 150000000} — nếu Mã thực thể ở trên là dạng ghép ngành hàng, nên thêm cả {"MaSieuThi": "BRGHP", "MaNganhHang": "THUCPHAM", "ChiTieuDoanhThu": 50000000} để báo cáo đọc thẳng, không phải tự tách chuỗi'}
              rows={4}
              value={editForm.otherTargetsJson}
              onChange={(e) => setEditForm({ ...editForm, otherTargetsJson: e.target.value })}
            />
            <div className="inline-actions">
              <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={startAdd}>Thêm {entityLabel} mới (form trống)</button>
            </div>
          </form>
        </>
      )}
    </>
  );

  return (
    <div className="page">
      {asSection && COMPARED_MENUS.includes(menuCode) && <MismatchNote rows={mismatches} />}
      {asSection ? (
        <details>
          <summary><Heading>{title}</Heading></summary>
          {sectionBody}
        </details>
      ) : (
        <>
          <Heading>{title}</Heading>
          {sectionBody}
        </>
      )}
    </div>
  );
}
