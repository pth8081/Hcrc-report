// lib/reportGroupTree.js — Dựng cây Nhóm lớn (MenuCode) → Nhóm con
// (SubGroupId, có thể không có) → Báo cáo, từ danh sách phẳng trả về bởi
// GET /api/reports (đã lọc đúng quyền + ORDER BY Title sẵn ở server).
//
// TÁCH RA từ modules/reports/ReportsPage.jsx (21/12/2026) để dùng lại
// NGUYÊN VẸN cho modules/huong-dan-nghiep-vu/HuongDanNghiepVuPage.jsx — 2
// trang cùng cần đúng 1 cây phân nhóm y hệt (đúng quyền, đúng thứ tự),
// tránh viết lại/lệch logic nếu chỉ sửa 1 trong 2 nơi.
export function buildReportGroupTree(allReports) {
  const groupMap = new Map();
  for (const r of allReports) {
    let g = groupMap.get(r.MenuCode);
    if (!g) {
      g = { code: r.MenuCode, label: r.MenuLabel, sortOrder: r.MenuSortOrder, subGroupMap: new Map(), loose: [] };
      groupMap.set(r.MenuCode, g);
    }
    if (r.SubGroupId) {
      let sg = g.subGroupMap.get(r.SubGroupId);
      if (!sg) {
        sg = { id: r.SubGroupId, label: r.SubGroupLabel, sortOrder: r.SubGroupSortOrder, reports: [] };
        g.subGroupMap.set(r.SubGroupId, sg);
      }
      sg.reports.push(r);
    } else {
      g.loose.push(r);
    }
  }
  return [...groupMap.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(g => ({
      ...g,
      subGroups: [...g.subGroupMap.values()].sort((a, b) => a.sortOrder - b.sortOrder)
    }));
}
