import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import UpdateBanner from './UpdateBanner';

// menuCode dùng để lọc nav theo quyền THẬT (xem etl/lib/adminPermissions.js)
// — diem-stk-mapping yêu cầu CanEdit ngay cả để XEM (ảnh hưởng trực tiếp số
// liệu báo cáo doanh thu/giao dịch, không có mức "chỉ xem" riêng — xem
// etl/routes/admin/diemStkMapping.js).
//
// Bản 10.11 — gộp các mục "Chỉ tiêu ..." và các mục cấu hình ít dùng vào 2
// nhóm có thể đóng/mở (field `group`, xem GROUPS bên dưới) cho menu gọn lại
// — path/menuCode của từng mục GIỮ NGUYÊN, không đổi quyền/route/báo cáo.
//
// Bản MỚI (19/12/2026, theo yêu cầu người dùng — "nó bị che những cái chức
// năng vì nó dài quá", xem demo đã gửi) — THÊM 1 LỚP "nhóm con" (field
// `subgroup`, xem SUBGROUPS bên dưới) bên TRONG 2 nhóm "target"/"config":
// 2 nhóm này đã phình tới 8/12 mục — mở ra là thấy hết NGAY, dài tới mức che
// khuất các mục "Phân quyền"/"Vai trò"/"Hướng dẫn nghiệp vụ" phía dưới trên mobile. Giờ
// mở nhóm lớn CHỈ hiện 3-4 dòng tiêu đề nhóm con (đóng sẵn), bấm đúng nhóm
// con mới xổ tiếp — path/menuCode/editOnly của TỪNG MỤC GIỮ NGUYÊN, chỉ ĐỔI
// THỨ TỰ hiển thị (gom theo đúng nhóm con) + thêm field `subgroup` thuần hiển
// thị, KHÔNG đổi gì về quyền/route/báo cáo.
const GROUPS = {
  target: { label: 'Chỉ tiêu', icon: '🎯' },
  config: { label: 'Cấu hình khác', icon: '⚙️' }
};
const SUBGROUPS = {
  'target-doanhthu': { label: 'Doanh thu', icon: '💰' },
  'target-nganhhang': { label: 'Ngành hàng', icon: '🏷️' },
  'target-nhaphang': { label: 'Nhập hàng', icon: '📦' },
  'config-chiendich': { label: 'Chiến dịch & MKT', icon: '🎁' },
  'config-danhmuc': { label: 'Danh mục & ánh xạ', icon: '🧩' },
  'config-canhbao': { label: 'Cảnh báo tồn kho', icon: '⚠️' },
  'config-hethong': { label: 'Hệ thống', icon: '🔑' }
};

const NAV = [
  { path: '/dashboard', label: 'Dashboard', icon: '📊', menuCode: 'dashboard' },
  { path: '/data-sources', label: 'Nguồn dữ liệu', icon: '🔌', menuCode: 'data-sources' },
  { path: '/connection-status', label: 'Trạng thái kết nối', icon: '📶', menuCode: 'connection-status' },
  { path: '/log-space-status', label: 'Giám sát Log CSDL', icon: '📈', menuCode: 'log-space-status' },
  { path: '/dwh-maintenance', label: 'Bảo trì DWH', icon: '🔧', menuCode: 'dwh-maintenance' },
  { path: '/sync-jobs', label: 'Đồng bộ', icon: '🔄', menuCode: 'sync-jobs' },
  { path: '/schema-monitor', label: 'Giám sát cấu trúc CSDL', icon: '🧬', menuCode: 'schema-monitor' },
  { path: '/log', label: 'Log', icon: '🧾', menuCode: 'log' },
  { path: '/audit-log', label: 'Nhật ký thao tác', icon: '📜', menuCode: 'audit-log' },
  // Trước là 1 mục "Nhập chỉ tiêu" chung — tách 2 mục ĐỘC LẬP theo đúng 2
  // báo cáo tiêu thụ chỉ tiêu (Lãnh đạo Tập đoàn / HCRC), mỗi báo cáo do 1
  // nhóm khác nhau quản lý/nhập liệu, cần MenuCode riêng để giao quyền
  // tách bạch (xem etl/routes/admin/roles.js MENU_CATALOG).
  //
  // editOnly (bản 10.14, theo yêu cầu người dùng — "không phải chỉ xem các
  // mục chỉ tiêu đâu, cho phép phân quyền để up chỉ tiêu ấy. Sửa giống 4
  // mục kia") — TRƯỚC ĐÂY dùng `can(menuCode)` như mục thường (chỉ cần
  // quyền XEM là thấy mục trên sidebar, dù trang thật bên trong vẫn ẩn form
  // "Nhập chỉ tiêu" nếu không có quyền SỬA — xem SalesTargetsPage.jsx
  // `isEditor = canEdit(menuCode)`), dễ gây hiểu nhầm là cấp quyền XONG mà
  // không nhập được gì. Giờ ĐỔI giống hệt 4 mục "Cấu hình khác" bên dưới —
  // BẮT BUỘC quyền SỬA mới thấy mục trên sidebar, không còn mức "chỉ xem"
  // riêng cho 5 mục chỉ tiêu này nữa.
  //
  // Nhóm con "target-doanhthu" (3 mục đã XẾP LẠI liền nhau — vốn nằm rải
  // rác, mục "Doanh thu MTD..." trước đây đứng SAU 3 mục ngành hàng).
  { path: '/sales-targets-corp', label: 'Chỉ tiêu Lãnh đạo Tập đoàn', icon: '🎯', menuCode: 'sales-targets-corp', editOnly: true, group: 'target', subgroup: 'target-doanhthu' },
  { path: '/sales-targets-hcrc', label: 'Chỉ tiêu HCRC', icon: '🎯', menuCode: 'sales-targets-hcrc', editOnly: true, group: 'target', subgroup: 'target-doanhthu' },
  // Bản 12.67 (theo yêu cầu người dùng) — gộp 1 entry sidebar với "Danh
  // sách B2B trong lẻ" (2 quyền ĐỘC LẬP qua menuCodes, OR — xem
  // hasAccess() ở Layout() bên dưới, và pages/MtdKeHoachChiTieuPage.jsx tự
  // ẩn đúng phần không được cấp quyền) — vì báo cáo "Doanh thu MTD theo kế
  // hoạch" đọc CẢ 2 nguồn cùng lúc, trước đây 2 trang khác menu khiến
  // người nhập liệu dễ quên mất 1 trong 2.
  { path: '/sales-targets-doanhthu-mtd', label: 'Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ', icon: '🎯', menuCodes: ['sales-targets-doanhthu-mtd', 'b2b-trongle-skus'], editOnly: true, group: 'target', subgroup: 'target-doanhthu' },
  // Nhóm con "target-nganhhang" (4 mục).
  // Bản 10.11 — đổi tên nhãn hiển thị thành "...(HCRC)" cho rõ đây là chỉ
  // tiêu phục vụ báo cáo "Doanh thu theo ngành hàng" bản HCRC (phân biệt với
  // mục "...(LDTD)" ngay bên dưới) — path/menuCode GIỮ NGUYÊN, không đổi gì
  // khác.
  { path: '/sales-targets-nganhhang-dt', label: 'Chỉ tiêu Doanh thu theo ngành hàng (HCRC)', icon: '🎯', menuCode: 'sales-targets-nganhhang-dt', editOnly: true, group: 'target', subgroup: 'target-nganhhang' },
  { path: '/sales-targets-nganhhang-nh', label: 'Chỉ tiêu Nhập hàng theo ngành hàng', icon: '🎯', menuCode: 'sales-targets-nganhhang-nh', editOnly: true, group: 'target', subgroup: 'target-nganhhang' },
  { path: '/sales-targets-nganhhang-dt-ldtd', label: 'Chỉ tiêu Doanh thu theo ngành hàng (LDTD)', icon: '🎯', menuCode: 'sales-targets-nganhhang-dt-ldtd', editOnly: true, group: 'target', subgroup: 'target-nganhhang' },
  { path: '/sales-targets-doanhthu-nganhhang-mtd', label: 'Chỉ tiêu Doanh thu ngành hàng theo MTD', icon: '🎯', menuCode: 'sales-targets-doanhthu-nganhhang-mtd', editOnly: true, group: 'target', subgroup: 'target-nganhhang' },
  // Nhóm con "target-nhaphang" (1 mục).
  { path: '/sales-targets-kehoach-nhap-hang', label: 'Kế hoạch nhập hàng', icon: '🎯', menuCode: 'sales-targets-kehoach-nhap-hang', editOnly: true, group: 'target', subgroup: 'target-nhaphang' },
  // Nhóm con "config-chiendich" (5 mục).
  { path: '/promo-campaigns', label: 'Chiến dịch khuyến mãi (BRG Weekly Post)', icon: '🎁', menuCode: 'promo-campaigns', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  { path: '/push-sale-campaigns', label: 'Chiến dịch Push Sale', icon: '📣', menuCode: 'push-sale-campaigns', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  { path: '/forecast-post-campaigns', label: 'Chiến dịch Forecast Post', icon: '📈', menuCode: 'forecast-post-campaigns', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  { path: '/truy-xuat-hang-hoa-targets', label: 'Truy xuất hàng hoá — Mã hàng theo dõi', icon: '🔍', menuCode: 'truy-xuat-hang-hoa-targets', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  { path: '/loyalty-programs', label: 'Chương trình tích điểm', icon: '💳', menuCode: 'loyalty-programs', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  { path: '/customer-tiers', label: 'Hạng khách hàng', icon: '🏷️', menuCode: 'customer-tiers', editOnly: true, group: 'config', subgroup: 'config-chiendich' },
  // Nhóm con "config-danhmuc" (5 mục — vốn nằm rải rác, "Ánh xạ Điểm - STK_ID"
  // trước đây đứng ĐẦU danh sách "Cấu hình khác", giờ gom lại cùng NSO/HUB/Core).
  { path: '/diem-stk-mapping', label: 'Ánh xạ Điểm - STK_ID', icon: '🧩', menuCode: 'diem-stk-mapping', editOnly: true, group: 'config', subgroup: 'config-danhmuc' },
  { path: '/nso-stores', label: 'Siêu thị NSO', icon: '🏬', menuCode: 'nso-stores', editOnly: true, group: 'config', subgroup: 'config-danhmuc' },
  { path: '/closed-stores', label: 'Cửa hàng đóng cửa', icon: '🚪', menuCode: 'closed-stores', editOnly: true, group: 'config', subgroup: 'config-danhmuc' },
  { path: '/hub-stores', label: 'Siêu thị HUB', icon: '🏭', menuCode: 'hub-stores', editOnly: true, group: 'config', subgroup: 'config-danhmuc' },
  { path: '/core-item-list', label: 'Danh sách hàng Core', icon: '📦', menuCode: 'core-item-list', editOnly: true, group: 'config', subgroup: 'config-danhmuc' },
  // Nhóm con "config-canhbao" (2 mục).
  { path: '/stock-alert-thresholds', label: 'Cảnh báo hàng tồn', icon: '⚠️', menuCode: 'stock-alert-thresholds', editOnly: true, group: 'config', subgroup: 'config-canhbao' },
  { path: '/asm-ton-min-targets', label: 'Tồn min ASM', icon: '🧮', menuCode: 'asm-ton-min-targets', editOnly: true, group: 'config', subgroup: 'config-canhbao' },
  // Nhóm con "config-hethong" (1 mục) — Xác thực HCRC Workspace (mirror
  // rp-user) KHÔNG editOnly như các mục "Cấu hình khác" khác ở trên: trang
  // tự gate form Lưu/Kiểm tra kết nối theo `isSystemRole` (không theo
  // canEdit(menuCode) — xem pages/HcrcWorkspaceSettingsPage.jsx), nên 1 tài
  // khoản chỉ có quyền XEM menu này vẫn thấy được trạng thái cấu hình hiện
  // tại (read-only), đúng mẫu 'users'/'roles' bên dưới.
  { path: '/system-hcrc-workspace', label: 'Xác thực HCRC Workspace', icon: '🔑', menuCode: 'system-hcrc-workspace', group: 'config', subgroup: 'config-hethong' },
  { path: '/users', label: 'Phân quyền', icon: '🔐', menuCode: 'users' },
  { path: '/roles', label: 'Vai trò', icon: '🛡️', menuCode: 'roles' },
  // Chứng chỉ TLS (bản 8.71) — KHÔNG đi qua hệ thống RoleMenuAccess thông
  // thường (systemOnly, không có menuCode) — thao tác nắm private key của
  // hệ thống, không thể giao cho 1 tài khoản "quản lý thông thường" nào,
  // CHỈ tài khoản vai trò hệ thống thật mới thấy mục này.
  { path: '/tls-certificate', label: 'Chứng chỉ TLS', icon: '🔒', systemOnly: true },
  { path: '/huong-dan-nghiep-vu', label: 'Hướng dẫn nghiệp vụ', icon: '📘', menuCode: 'huong-dan' }
];

// pushIntoGroup — gom 1 `item` (đã thuộc 1 `group`) vào đúng "children" của
// `groupEntry`: item có `subgroup` → gom vào cụm subgroup LIỀN KỀ cùng key
// (tạo cụm mới nếu khác/chưa có); item KHÔNG có `subgroup` → giữ là 1 "item"
// phẳng ngay trong group (phòng xa — mọi mục "target"/"config" hiện tại đều
// có subgroup, nhưng không bắt buộc cho nhóm sau này).
function pushIntoGroup(groupEntry, item) {
  if (item.subgroup) {
    const last = groupEntry.children[groupEntry.children.length - 1];
    if (last && last.type === 'subgroup' && last.subgroup === item.subgroup) {
      last.items.push(item);
    } else {
      groupEntry.children.push({ type: 'subgroup', subgroup: item.subgroup, items: [item] });
    }
  } else {
    groupEntry.children.push({ type: 'item', item });
  }
}

export default function Layout() {
  const { me, isSystemRole, can, canEdit, logout } = useAuth();
  // menuCodes (mảng, TUỲ CHỌN — bản 12.67) — mục gộp nhiều trang/quyền độc
  // lập vào 1 entry sidebar (vd "Chỉ tiêu MTD + B2B trong lẻ") hiện ra nếu
  // tài khoản có ÍT NHẤT 1 trong các quyền đó (OR) — trang thật bên trong
  // (xem pages/MtdKeHoachChiTieuPage.jsx) tự ẩn phần không được cấp quyền.
  const hasAccess = (item, checker) => (item.menuCodes ? item.menuCodes.some(checker) : checker(item.menuCode));
  const nav = NAV.filter(item => (item.systemOnly ? isSystemRole : hasAccess(item, item.editOnly ? canEdit : can)));
  // Bản 10.11 — gộp các mục liên tiếp cùng `group` thành 1 "entry" nhóm có
  // thể đóng/mở; bản MỚI (xem chú thích đầu file) — bên TRONG mỗi nhóm, gộp
  // tiếp các mục liên tiếp cùng `subgroup` thành 1 "entry" nhóm con — giữ
  // nguyên thứ tự + lọc quyền ở trên (nhóm/nhóm con bị lọc hết thì không
  // render gì, không có nhóm/nhóm con rỗng).
  const navEntries = [];
  for (const item of nav) {
    if (item.group) {
      const last = navEntries[navEntries.length - 1];
      if (last && last.type === 'group' && last.group === item.group) {
        pushIntoGroup(last, item);
      } else {
        const entry = { type: 'group', group: item.group, children: [] };
        pushIntoGroup(entry, item);
        navEntries.push(entry);
      }
    } else {
      navEntries.push({ type: 'item', item });
    }
  }
  const location = useLocation();
  // Mặc định đóng cả nhóm lớn LẪN nhóm con (menu gọn) — tự mở (cả 2 cấp)
  // nhóm chứa trang đang xem khi vào thẳng URL đó (vd vào link/bookmark),
  // không tự đóng lại khi điều hướng sang trang khác (người dùng tự bấm
  // đóng nếu muốn).
  const [openGroups, setOpenGroups] = useState(() => {
    const activeItem = NAV.find(item => item.path === location.pathname);
    return activeItem?.group ? new Set([activeItem.group]) : new Set();
  });
  const [openSubgroups, setOpenSubgroups] = useState(() => {
    const activeItem = NAV.find(item => item.path === location.pathname);
    return activeItem?.subgroup ? new Set([activeItem.subgroup]) : new Set();
  });
  useEffect(() => {
    const activeItem = NAV.find(item => item.path === location.pathname);
    if (activeItem?.group) {
      setOpenGroups(prev => (prev.has(activeItem.group) ? prev : new Set(prev).add(activeItem.group)));
    }
    if (activeItem?.subgroup) {
      setOpenSubgroups(prev => (prev.has(activeItem.subgroup) ? prev : new Set(prev).add(activeItem.subgroup)));
    }
  }, [location.pathname]);
  function toggleGroup(key) {
    setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  function toggleSubgroup(key) {
    setOpenSubgroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  // Dưới breakpoint di động (xem styles.css @media max-width:880px), sidebar
  // chuyển từ dải cố định 240px cạnh nội dung sang drawer ẩn/hiện qua nút ☰.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = () => setSidebarOpen(false);

  function renderItem(item) {
    return (
      <li key={item.path}>
        <NavLink to={item.path} onClick={closeSidebar} className={({ isActive }) => (isActive ? 'active' : '')}>
          <span className="nav-icon">{item.icon}</span>
          {item.label}
        </NavLink>
      </li>
    );
  }

  return (
    <div className="app-shell">
      <UpdateBanner />
      <div className="mobile-topbar">
        <button type="button" className="mobile-menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Mở menu">☰</button>
        <div className="h-logo">H</div>
        <span className="mobile-topbar-title">HCRC · ETL</span>
      </div>
      {sidebarOpen && <div className="sidebar-backdrop" onClick={closeSidebar} />}
      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="sidebar-brand">
          <div className="h-logo">H</div>
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">HCRC · ETL</span>
            <span className="sidebar-brand-sub">Quản trị đồng bộ</span>
          </div>
        </div>
        <ul className="menu">
          {navEntries.map(entry => {
            if (entry.type === 'item') return renderItem(entry.item);
            const meta = GROUPS[entry.group];
            const isOpen = openGroups.has(entry.group);
            return (
              <li key={`group-${entry.group}`} className={`menu-group${isOpen ? ' open' : ''}`}>
                <button type="button" className="menu-group-toggle" onClick={() => toggleGroup(entry.group)}>
                  <span className="menu-group-left"><span className="nav-icon">{meta.icon}</span>{meta.label}</span>
                  <span className="chev">▶</span>
                </button>
                <ul className="menu-group-items">
                  {entry.children.map(child => {
                    if (child.type === 'item') return renderItem(child.item);
                    const subMeta = SUBGROUPS[child.subgroup];
                    const isSubOpen = openSubgroups.has(child.subgroup);
                    return (
                      <li key={`subgroup-${child.subgroup}`} className={`menu-subgroup${isSubOpen ? ' open' : ''}`}>
                        <button type="button" className="menu-group-toggle menu-subgroup-toggle" onClick={() => toggleSubgroup(child.subgroup)}>
                          <span className="menu-group-left">
                            <span className="nav-icon">{subMeta.icon}</span>{subMeta.label}
                            <span className="count-badge">{child.items.length}</span>
                          </span>
                          <span className="chev">▶</span>
                        </button>
                        <ul className="menu-subgroup-items">
                          {child.items.map(item => renderItem(item))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
        <div className="sidebar-footer">
          <div className="user-name">{me?.username} {isSystemRole && <span className="role-badge">hệ thống</span>}</div>
          <NavLink to="/account" onClick={closeSidebar} className={({ isActive }) => `account-link${isActive ? ' active' : ''}`}>👤 Tài khoản của tôi</NavLink>
          <button type="button" className="logout-link" onClick={logout}>↩ Đăng xuất</button>
          <div className="app-version">v{__APP_VERSION__}</div>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
