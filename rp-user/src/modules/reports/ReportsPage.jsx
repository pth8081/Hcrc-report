// modules/reports/ReportsPage.jsx — MỘT trang "Báo cáo" duy nhất, thay 3
// trang riêng (kinh doanh/vận hành/Mua hàng) trước đây — gộp điều hướng cho
// gọn nhưng KHÔNG đổi phân quyền: nhóm nghiệp vụ vẫn đọc từ đúng
// app.MenuItems, báo cáo trong từng nhóm vẫn lọc riêng theo
// app.RoleReportAccess (GET /api/reports — xem lib/permissions.js).
//
// Bản 13.3 (SỬA LỖI/THIẾT KẾ LẠI THEO YÊU CẦU NGƯỜI DÙNG — "chọn qua lại
// báo cáo đợi một lúc mới chọn được báo cáo bên trong, thiết kế kiểu này
// người dùng có thể tưởng bị mất/treo") — bỏ hẳn Tab (4 nhóm lớn) + ô
// dropdown "Chọn báo cáo" 2 bước, thay bằng CÂY menu 1 bước (sidebar bên
// trái trên desktop, menu kéo ra qua Modal trên di động) — Nhóm lớn → Nhóm
// con (nếu có, xem app.ReportCatalogSubGroups) → Báo cáo, bấm THẲNG tên báo
// cáo là mở luôn. Tải TOÀN BỘ danh mục báo cáo NGƯỜI DÙNG ĐƯỢC PHÉP XEM
// đúng 1 LẦN (GET /api/reports không kèm menuCode — server đã lọc quyền sẵn,
// xem routes/reports.js:loadCatalogRowsUncached) rồi tự dựng cây ở trình
// duyệt — khác hẳn kiến trúc CŨ (tải riêng từng tab + cache/prefetch phức
// tạp để che giấu độ trễ chuyển tab) nên bỏ luôn toàn bộ máy cache/prefetch
// cũ (reportsCacheRef/prefetchInFlightRef/activeCode) — không còn "chuyển
// tab" nào để mà chậm/giật nữa.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, downloadFile } from '../../lib/api';
import FilterForm from '../../components/FilterForm';
import ReportBody from '../../components/ReportBody';
import ReportSummaryCards from '../../components/ReportSummaryCards';
import SearchableSelect from '../../components/SearchableSelect';
import Modal from '../../components/Modal';
import { filterColumns, filterGroups } from '../../lib/reportGroupColors';
import { resolveQuickDatePreset } from '../../lib/dateRange';
import { useElapsedSeconds, formatElapsedSuffix } from '../../lib/useElapsedSeconds';

// Bản 10.87/10.90 — 2 báo cáo CÓ nút "Xuất Excel theo tháng (1 sheet/ngày)"
// riêng (xem routes/reports.js:POST /:reportId/export-month) — HCRC +
// LĐTĐ, cùng SourceType 'doanhThuTongHopHcrc', chỉ khác nguồn Chỉ tiêu.
const MONTHLY_EXPORT_REPORT_IDS = ['bc-doanh-thu-tong-hop-hcrc', 'bc-doanh-thu-tong-hop-ldtd'];

// Bản 11.26 (theo yêu cầu người dùng — "chức năng xuất file báo cáo gộp
// nhiều báo cáo thành nhiều sheet") — nút RIÊNG cho các báo cáo NHIỀU SHEET
// nội bộ (xem routes/reports.js:POST /:reportId/export-sheets,
// MULTI_SHEET_SOURCE_TYPES), gộp ĐỦ các "sheet" thành 1 file .xlsx, KHÁC
// "Xuất Excel" (chỉ 1 sheet đang xem theo bộ lọc "Chọn sheet" hiện tại).
// LƯU Ý bản 11.57-11.58 — báo cáo "PMH" từng dùng thử kiến trúc này (1
// báo cáo gộp nhiều sheet) rồi được người dùng yêu cầu ĐỔI LẠI thành
// NHIỀU báo cáo riêng (xem VERSION.md bản 11.58) — danh sách này KHÔNG
// tự động theo mọi SourceType nhiều sheet, phải khai TƯỜNG MINH từng
// ReportId ở đây mới hiện nút, đúng tinh thần "mặc định KHÔNG gộp".
//
// SỬA LỖI THẬT (bản 12.9, báo cáo người dùng — "Báo cáo Push Sale" ĐÃ hỗ
// trợ xuất gộp sẵn ở phía server (routes/reports.js) từ bản 12.4 nhưng
// KHÔNG ai thêm 'bc-push-sale' vào danh sách NÀY — nút không bao giờ hiện
// trên giao diện dù server đã sẵn sàng) — thêm đủ 'bc-push-sale' (bản
// 12.4) và 'bc-chan-dung-khach-hang' (bản 12.8, số sheet ĐỘNG theo số
// "Hạng" admin khai — xem chú thích nhãn nút bên dưới, KHÔNG còn hardcode
// số lượng sheet trong chữ hiển thị). Thêm 'bc-forecast-post' (bản 12.73,
// theo yêu cầu người dùng — backend ĐÃ hỗ trợ sẵn từ bản 12.65
// (`MULTI_SHEET_SOURCE_TYPES.forecastPost` ở rp-server/routes/reports.js)
// nhưng quên thêm reportId vào danh sách này nên nút chưa từng hiện).
// Thêm 'bc-top-200-sale' (SỬA LỖI THẬT, phát hiện trên production
// 15/12/2026 — ĐÚNG LẶP LẠI lỗi đã gặp với 'bc-forecast-post' ở trên:
// backend đã khai `MULTI_SHEET_SOURCE_TYPES.top200Sale` từ bản 12.80, chỉ
// quên thêm reportId vào mảng này nên nút "Xuất Excel/PDF gộp tất cả
// sheet" chưa từng hiện — người dùng chỉ thấy đúng 2 nút "Xuất Excel"/
// "Xuất PDF" đơn, xuất ĐÚNG 1 sheet đang chọn ở ô "Chọn sheet", không gộp
// được cả 2 sheet "Top 200 doanh thu cao nhất"/"Top 200 số lượng cao
// nhất" vào 1 file như mong đợi).
const MULTI_SHEET_EXPORT_REPORT_IDS = ['bc-brg-weekly-post', 'bc-push-sale', 'bc-chan-dung-khach-hang', 'bc-forecast-post', 'bc-top-200-sale'];

export default function ReportsPage() {
  // allReports — TOÀN BỘ danh mục báo cáo người dùng được phép xem (đã lọc
  // quyền ở server), tải 1 LẦN DUY NHẤT (xem effect ngay dưới) — thay cho
  // kiến trúc CŨ tải riêng từng nhóm + cache theo tab. Mỗi dòng mang kèm
  // MenuCode/MenuLabel/MenuSortOrder (nhóm lớn) và SubGroupId/SubGroupLabel/
  // SubGroupSortOrder (nhóm con, có thể rỗng) — xem routes/reports.js.
  const [allReports, setAllReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [definition, setDefinition] = useState(null);
  // definitionLoading (SỬA LỖI THẬT theo báo cáo người dùng — "chuyển báo
  // cáo chậm, bị lỗi flash") — TRƯỚC ĐÂY `definition` giữ nguyên báo cáo
  // CŨ cho tới khi `GET /reports/:id` của báo cáo MỚI trả về, trong khi
  // `filterValues`/`result` đã bị xoá NGAY LẬP TỨC — khoảng thời gian chờ
  // đó (rõ nhất khi mạng chậm) hiện tiêu đề/bộ lọc của báo cáo CŨ nhưng với
  // giá trị TRỐNG, trông như "giật/chớp" trước khi đổi hẳn sang báo cáo
  // mới. Cờ này xoá `definition` NGAY lúc đổi báo cáo, hiện 1 dòng "Đang
  // tải báo cáo..." rõ ràng thay vì màn hình lưng chừng giữa 2 báo cáo.
  const [definitionLoading, setDefinitionLoading] = useState(false);
  const [filterValues, setFilterValues] = useState({});
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Báo cáo có khai definition.visualization -> mặc định xem biểu đồ, vẫn
  // cho chuyển qua bảng số bất kỳ lúc nào (giống Power BI: 1 visual luôn
  // xem lại được dạng bảng). Báo cáo KHÔNG khai visualization thì luôn là
  // bảng, không có nút chuyển (không có gì để chuyển sang).
  const [showTable, setShowTable] = useState(false);
  // appliedSheet (bản 12.34, SỬA LỖI THẬT phát hiện qua review độc lập) —
  // giá trị `filterValues.sheet` ĐÚNG LÚC gọi "Lọc"/chạy báo cáo lần gần
  // nhất (KHÁC `filterValues.sheet` — giá trị đó đổi NGAY khi người dùng
  // chọn lại ô "Chọn sheet", TRƯỚC KHI bấm "Lọc"). `activeVisualization`
  // bên dưới PHẢI tra theo `appliedSheet` (biểu đồ nào ĐANG VẼ ĐÚNG VỚI
  // `result` đang hiện), không phải `filterValues.sheet` — nếu dùng
  // `filterValues.sheet`, đổi ô "Chọn sheet" (vd từ "So sánh Thẻ/App/Vãng
  // lai" sang "Chi tiết") NHƯNG CHƯA bấm "Lọc" sẽ khiến `activeVisualization`
  // đổi NGAY (sheet "Chi tiết" không khai biểu đồ), ReportBody chuyển qua
  // bảng — trong khi `result` vẫn còn dữ liệu TUẦN của sheet CŨ (có dòng
  // "Tổng" `__isSubtotal`), hiện SAI dữ liệu dưới dạng bảng của sheet khác.
  const [appliedSheet, setAppliedSheet] = useState('');
  const [exportingFormat, setExportingFormat] = useState(null);
  // exportingMonth (bản 10.87, theo yêu cầu người dùng) — nút RIÊNG "Xuất
  // Excel theo tháng (1 sheet/ngày)", CHỈ hiện cho đúng 1 báo cáo
  // bc-doanh-thu-tong-hop-hcrc (xem điều kiện render bên dưới) — biến
  // trạng thái TÁCH RIÊNG khỏi exportingFormat (nút khác, không khoá nhầm
  // nhau theo đúng quy ước khoá nút của dự án).
  const [exportingMonth, setExportingMonth] = useState(false);
  // exportingSheets (bản 11.26, nhãn tổng quát hoá ở bản 12.9) — nút
  // "Xuất Excel gộp tất cả sheet" (mọi báo cáo trong
  // MULTI_SHEET_EXPORT_REPORT_IDS — BRG Weekly Post/Push Sale/Chân dung
  // khách hàng), TÁCH RIÊNG khỏi exportingFormat/exportingMonth theo đúng
  // quy ước khoá nút của dự án (xem chú thích exportingMonth ở trên).
  const [exportingSheets, setExportingSheets] = useState(null);
  // Bộ đếm giây cho từng nhóm nút Xuất file (SỬA theo yêu cầu người dùng
  // 14/12/2026 — mirror ĐÚNG cách dùng ở FilterForm.jsx cho nút "Lọc") —
  // TÁCH RIÊNG theo đúng state khoá nút đã có (exportingFormat/
  // exportingMonth/exportingSheets), không gộp chung 1 bộ đếm cho cả 3 (2
  // nút có thể không cùng lúc chạy, nhưng vẫn cần đếm ĐÚNG lại từ 0 mỗi lần
  // bấm, không phải đếm cộng dồn từ nút trước).
  const exportFormatElapsed = useElapsedSeconds(!!exportingFormat);
  const exportMonthElapsed = useElapsedSeconds(exportingMonth);
  const exportSheetsElapsed = useElapsedSeconds(!!exportingSheets);
  // 3 bộ đếm MỚI (theo yêu cầu người dùng 16/12/2026 — "ấn vào menu mà báo
  // tải trang thì có bộ đếm luôn cho rõ ràng") — ÁP DỤNG ĐÚNG mẫu trên cho
  // MỌI chỗ "Đang tải..."/"Đang tải báo cáo..."/"Đang tải danh mục báo
  // cáo..." còn thiếu bộ đếm trong trang này: tải danh mục lúc mới vào
  // trang, tải định nghĩa bộ lọc lúc bấm 1 báo cáo khác trong menu cây, và
  // tải dữ liệu báo cáo lúc chạy (loading — nút "Lọc" ở FilterForm.jsx đã
  // có bộ đếm riêng, đây là dòng text HIỂN THỊ THÊM ở dưới, cũng cần đếm
  // cho khớp, tránh gây cảm giác "trang bị treo" khi đợi lâu không đổi gì).
  const catalogLoadingElapsed = useElapsedSeconds(reportsLoading && !allReports.length);
  const definitionLoadingElapsed = useElapsedSeconds(definitionLoading);
  const loadingElapsed = useElapsedSeconds(loading);
  // visibleColumnKeys (bản 8.97, theo yêu cầu người dùng: "cho phép mình
  // chọn các trường ẩn đi khi xem báo cáo trên web hoặc xuất excel/pdf") —
  // CHỈ áp dụng cho báo cáo có columnGroups (hiện 4 báo cáo "Doanh thu cuối
  // ngày", xem điều kiện hiện ô chọn bên dưới) — rỗng = hiện ĐỦ cột (mặc
  // định). Lọc NGAY TRÊN TRÌNH DUYỆT cho bảng xem (không gọi lại server —
  // result.rows đã có sẵn mọi field, DataTable chỉ vẽ theo đúng columns
  // truyền vào) — chỉ gửi lên server lúc xuất Excel/PDF (xem exportAs()).
  // Là lựa chọn THEO PHIÊN XEM hiện tại, không lưu lại — đổi báo cáo khác
  // (selectedId đổi) thì về lại mặc định "hiện đủ cột".
  const [visibleColumnKeys, setVisibleColumnKeys] = useState([]);

  // Drill-through (Giai đoạn D — xem VERSION.md): bấm 1 điểm trên biểu đồ
  // của báo cáo NÀY điều hướng sang MỘT báo cáo KHÁC đã lọc sẵn, qua URL
  // `?reportId=...&filters=...` (đọc bên dưới) — cùng trang /reports, không
  // dựng route/khung riêng. `[selectedId]` effect bên dưới đọc cờ này để
  // biết có cần TỰ CHẠY báo cáo ngay (không đợi bấm "Lọc") hay không.
  const [searchParams, setSearchParams] = useSearchParams();
  const pendingDrillFiltersRef = useRef(null);
  const autoRunRef = useRef(false);

  // Tải TOÀN BỘ danh mục báo cáo được phép xem — 1 LẦN lúc vào trang (xem
  // chú thích đầu file, bản 13.3). KHÔNG set lại selectedId/definition/result
  // ở đây — chọn báo cáo nào là việc của cây menu (onSelect gọi thẳng
  // setSelectedId), effect [selectedId] bên dưới (GIỮ NGUYÊN từ trước) tự lo
  // xoá sạch definition/result/filterValues cũ mỗi lần đổi báo cáo.
  useEffect(() => {
    let cancelled = false;
    setError('');
    setReportsLoading(true);
    api.get('/reports')
      .then(data => { if (!cancelled) setAllReports(data); })
      .catch(err => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setReportsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Dựng cây Nhóm lớn (MenuCode) → Nhóm con (SubGroupId, có thể không có) →
  // Báo cáo — từ danh sách phẳng allReports (đã ORDER BY Title sẵn ở server,
  // xem routes/reports.js nên không cần sắp lại thứ tự báo cáo trong mỗi
  // nhánh). Nhóm/nhóm con nào không còn báo cáo nào (hết quyền) tự biến mất
  // khỏi cây — không cần danh sách "4 nhóm cố định" riêng nữa.
  const tree = useMemo(() => {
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
  }, [allReports]);

  // openGroupCodes/openSubGroupIds — nhóm/nhóm con nào đang mở rộng trên cây
  // (độc lập nhau, mở nhiều nhóm cùng lúc được, không tự đóng nhóm khác).
  const [openGroupCodes, setOpenGroupCodes] = useState(() => new Set());
  const [openSubGroupIds, setOpenSubGroupIds] = useState(() => new Set());
  // Vào trang lần đầu (tree vừa có dữ liệu) -> tự mở nhóm ĐẦU TIÊN cho đỡ
  // trống trơn — CHỈ 1 lần (initializedRef), không ép mở lại nếu người dùng
  // đã tự đóng nhóm đó sau đó.
  const treeInitializedRef = useRef(false);
  useEffect(() => {
    if (treeInitializedRef.current || !tree.length) return;
    treeInitializedRef.current = true;
    setOpenGroupCodes(new Set([tree[0].code]));
  }, [tree]);

  function toggleGroup(code) {
    setOpenGroupCodes(prev => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code); else next.add(code);
      return next;
    });
  }
  function toggleSubGroup(id) {
    setOpenSubGroupIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // mobileTreeOpen — cây menu hiện qua Modal (Portal, xem CLAUDE.md quy ước
  // modal) trên di động thay vì sidebar cố định (không đủ chỗ ngang) — xem
  // nút "📂 Chọn báo cáo" và khối .reports-tree-sidebar trong JSX bên dưới.
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  function selectReport(reportId) {
    setSelectedId(reportId);
    setMobileTreeOpen(false);
  }
  // Mở sẵn đúng nhóm/nhóm con chứa báo cáo đang chọn (vd tới từ drill-through
  // hoặc link ngoài) — CỘNG THÊM vào openGroupCodes/openSubGroupIds hiện có,
  // không thay thế (không tự đóng các nhóm người dùng đã mở trước đó).
  useEffect(() => {
    if (!selectedId || !tree.length) return;
    for (const g of tree) {
      const inLoose = g.loose.some(r => r.ReportId === selectedId);
      const subGroup = g.subGroups.find(sg => sg.reports.some(r => r.ReportId === selectedId));
      if (inLoose || subGroup) {
        setOpenGroupCodes(prev => (prev.has(g.code) ? prev : new Set(prev).add(g.code)));
        if (subGroup) setOpenSubGroupIds(prev => (prev.has(subGroup.id) ? prev : new Set(prev).add(subGroup.id)));
        break;
      }
    }
  }, [selectedId, tree]);

  // Drill-through đến (URL có ?reportId=...) — CHỌN THẲNG báo cáo đích, dù
  // báo cáo đó thuộc nhóm/nhóm con nào (effect [selectedId, tree] ở trên tự
  // mở đúng nhánh cây chứa nó) — không còn phụ thuộc "tab đang mở" nữa.
  useEffect(() => {
    const drillReportId = searchParams.get('reportId');
    if (!drillReportId) return;
    let filters = {};
    try { filters = JSON.parse(searchParams.get('filters') || '{}'); } catch { /* bỏ qua, coi như không có bộ lọc */ }
    pendingDrillFiltersRef.current = filters;
    setSelectedId(drillReportId);
    setSearchParams({}, { replace: true }); // dọn query string sau khi đã áp dụng
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!selectedId) return;
    // cancelled (SỬA LỖI THẬT phát hiện qua review độc lập) — chọn NHANH báo
    // cáo A rồi B khi lượt gọi `/reports/:id` của A CHƯA VỀ kịp — nếu A về
    // SAU B, `setDefinition` của A ghi đè đúng ngay cả khi cây đang hiện B
    // đã chọn đúng.
    let cancelled = false;
    const drillFilters = pendingDrillFiltersRef.current;
    pendingDrillFiltersRef.current = null;
    // setError('') (bản 11.36, theo báo cáo người dùng — "Failed to fetch"
    // hiện ở ĐẦU trang dù báo cáo bên dưới vẫn chọn/chạy được bình thường) —
    // TRƯỚC ĐÂY lỗi của 1 lượt gọi API bị lỗi KHÔNG BAO GIỜ được xoá, dù các
    // lượt gọi SAU đó (chọn báo cáo khác) đã thành công.
    setError('');
    setFilterValues(drillFilters || {});
    setResult(null);
    setShowTable(false);
    setAppliedSheet('');
    setVisibleColumnKeys([]);
    setDefinition(null); // xem chú thích definitionLoading ở khai báo state — xoá NGAY, không giữ tiêu đề/bộ lọc của báo cáo CŨ trong lúc chờ.
    setDefinitionLoading(true);
    autoRunRef.current = !!drillFilters; // đến từ drill-through -> tự chạy ngay khi có definition, không đợi bấm "Lọc"
    api.get(`/reports/${selectedId}`)
      .then(data => { if (!cancelled) setDefinition(data); })
      .catch(err => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setDefinitionLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId]);

  useEffect(() => {
    if (definition && autoRunRef.current) {
      autoRunRef.current = false;
      runReport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [definition]);

  // defaultPreset (bản 11.30, theo yêu cầu người dùng — audit hiệu năng báo
  // cáo, mục B4 "giới hạn mặc định khoảng ngày khi mở báo cáo lần đầu") —
  // filter kiểu 'dateRange' khai `defaultPreset` (vd 'thisMonth', xem
  // lib/dateRange.js:resolveQuickDatePreset()) được TỰ ĐỘNG điền sẵn ngay
  // khi mở báo cáo, thay vì để trống/không giới hạn ngày như trước — CHỈ áp
  // dụng khi field ĐÓ CHƯA có giá trị (không ghi đè bộ lọc đến từ drill-through
  // hay giá trị người dùng đã tự chọn trước đó cho CÙNG lượt mở báo cáo này).
  // Báo cáo KHÔNG khai `defaultPreset` thì KHÔNG đổi gì (vẫn để trống như cũ).
  useEffect(() => {
    if (!definition) return;
    setFilterValues(prev => {
      let changed = false;
      const next = { ...prev };
      (definition.filters || []).forEach(f => {
        if (f.type === 'dateRange' && f.defaultPreset && !next[f.field]) {
          const preset = resolveQuickDatePreset(f.defaultPreset);
          if (preset) { next[f.field] = preset; changed = true; }
        }
      });
      return changed ? next : prev;
    });
  }, [definition]);

  // activeVisualization (bản 12.34, theo yêu cầu người dùng — "Báo cáo chân
  // dung khách hàng" gộp NHIỀU sheet khác hẳn nhau trong CÙNG 1 báo cáo,
  // nhưng chỉ 1 sheet hợp vẽ biểu đồ) — definition.visualizationBySheet
  // (nếu khai, xem routes/reports.js) tra theo filterValues.sheet ĐANG XEM,
  // rơi về definition.visualization (hành vi CŨ, toàn bộ báo cáo khác
  // không khai visualizationBySheet đều đi thẳng nhánh này, KHÔNG đổi gì).
  const activeVisualization = definition?.visualizationBySheet?.[appliedSheet] || definition?.visualization || null;

  // Đổi SHEET ĐÃ ÁP DỤNG (sau 1 lượt "Lọc" mới) -> về lại mặc định "xem
  // biểu đồ" cho sheet nào có khai (giống lúc mới mở báo cáo) — KHÔNG đổi
  // gì nếu chạy LẠI CÙNG 1 sheet (vd chỉ đổi khoảng ngày rồi bấm Lọc lại):
  // appliedSheet không đổi giá trị -> effect không chạy lại -> giữ nguyên
  // lựa chọn xem bảng/biểu đồ người dùng đang chọn, đúng tinh thần "Power
  // BI" đã ghi ở khai báo showTable phía trên.
  useEffect(() => {
    setShowTable(false);
  }, [appliedSheet]);

  // Bấm 1 điểm trên biểu đồ có khai visualization.drillThrough — điều hướng
  // sang báo cáo đích, đặt SẴN 1 bộ lọc {field: value}. `field` lấy từ cấu
  // hình drillThrough — có thể KHÁC field đang vẽ trục X của biểu đồ nguồn
  // (vd biểu đồ nguồn nhóm theo "tenCuaHang" cho đẹp, nhưng báo cáo đích lọc
  // theo "maCuaHang") — nên đọc `value` từ NGUYÊN dòng dữ liệu của điểm vừa
  // bấm (`row`, xem ReportChart.jsx), không phải chỉ mỗi giá trị trục X.
  function handleDrillThrough(row) {
    const { field, targetReportId } = activeVisualization.drillThrough;
    setSearchParams({ reportId: targetReportId, filters: JSON.stringify({ [field]: row[field] }) });
  }

  async function runReport() {
    setLoading(true);
    setError('');
    try {
      const data = await api.post(`/reports/${selectedId}/run`, { filters: filterValues, page: 1, pageSize: 200 });
      setResult(data);
      // appliedSheet (xem khai báo useState ở trên) — GHI NHẬN NGAY SAU KHI
      // có `result` mới, cùng 1 lượt cập nhật — activeVisualization chỉ đổi
      // ĐÚNG LÚC result (dữ liệu THẬT đang hiện) cũng đổi theo, không đổi
      // SỚM HƠN theo filterValues.sheet (giá trị có thể đã đổi tiếp ở ô
      // "Chọn sheet" trong lúc chờ API này trả về).
      setAppliedSheet(filterValues.sheet || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function exportAs(format) {
    setExportingFormat(format);
    try {
      // visibleColumnKeys (bản 8.97) — gửi kèm đúng cột đang chọn hiện trên
      // web, để file Excel/PDF xuất ra KHỚP những gì đang xem, không phải
      // luôn đủ cột — xem routes/reports.js:POST /:reportId/export.
      await downloadFile(
        `/reports/${selectedId}/export`,
        { filters: filterValues, format, visibleColumnKeys },
        `${displayResult?.displayTitle || definition?.title || 'bao-cao'}.${format === 'excel' ? 'xlsx' : 'pdf'}`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setExportingFormat(null);
    }
  }

  // exportMonth (bản 10.87, theo yêu cầu người dùng — "mỗi sheet 1 ngày
  // trong tháng... ngày 17/11 thì 17 sheet") — dùng ĐÚNG eventDate đang
  // chọn trên bộ lọc ("ngày neo") làm mốc tháng/số sheet, xem
  // routes/reports.js:POST /:reportId/export-month.
  async function exportMonth() {
    setExportingMonth(true);
    try {
      await downloadFile(
        `/reports/${selectedId}/export-month`,
        { eventDate: filterValues.eventDate },
        `${definition?.title || 'bao-cao'}-theo-thang.xlsx`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setExportingMonth(false);
    }
  }

  // exportSheets (bản 11.26, thêm format 'pdf' ở bản 12.10 theo yêu cầu
  // người dùng — "những cái báo cáo xuất ra nhiều file ấy, thêm cả xuất
  // ra nhiều file PDF") — gộp ĐỦ các "sheet" nội bộ của báo cáo thành 1
  // file .xlsx/.pdf (filterValues khác giữ nguyên, server tự chạy lại với
  // từng `sheet` rồi ghép, xem routes/reports.js:POST /:reportId/export-sheets).
  // Tên file THẬT lấy từ Content-Disposition server trả về (vd
  // "BRG-Weekly-Post.xlsx"/"Push-Sale.pdf") — fallback dưới CHỈ dùng khi
  // thiếu header đó (không xảy ra trong vận hành thường). Fallback KHÔNG
  // còn hardcode "5 sheet" (bản 12.9, cùng lý do sửa nhãn nút ở trên).
  // exportingSheets GIỜ GIỮ format đang xuất ('excel'/'pdf'/null) thay vì
  // boolean (bản 12.10) — mirror ĐÚNG mẫu exportingFormat ở exportAs() bên
  // trên (2 nút dùng CHUNG 1 state, khoá CẢ HAI trong lúc 1 nút đang chạy,
  // chỉ nút ĐANG BẤM hiện "Đang xuất...").
  async function exportSheets(format) {
    setExportingSheets(format);
    try {
      await downloadFile(
        `/reports/${selectedId}/export-sheets`,
        { filters: filterValues, format },
        `${displayResult?.displayTitle || definition?.title || 'bao-cao'}-gop-nhieu-sheet.${format === 'pdf' ? 'pdf' : 'xlsx'}`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setExportingSheets(null);
    }
  }

  // displayResult (bản 8.97) — result đã lọc theo visibleColumnKeys để vẽ
  // bảng trên web (xem chú thích state ở trên) — KHÔNG đụng result.rows
  // (DataTable chỉ vẽ theo đúng mảng columns truyền vào, field thừa trên
  // mỗi row tự bị bỏ qua, xem components/DataTable.jsx).
  const displayResult = useMemo(() => {
    if (!result || !visibleColumnKeys.length) return result;
    const columns = filterColumns(result.columns, visibleColumnKeys);
    const columnGroups = result.columnGroups ? filterGroups(result.columnGroups, columns) : result.columnGroups;
    return { ...result, columns, columnGroups };
  }, [result, visibleColumnKeys]);

  // SỬA LỖI THẬT (phát hiện qua review độc lập) — rỗng do LỖI tải danh mục
  // (mạng/server lỗi) KHÁC hẳn rỗng do THẬT SỰ không có quyền — trước đây 2
  // trường hợp hiện CHUNG 1 thông báo "chưa được cấp quyền", khiến người
  // dùng/hỗ trợ kỹ thuật hiểu NHẦM là lỗi phân quyền dù chỉ là lỗi tạm thời.
  // `error` (đặt ở effect tải allReports phía trên) ưu tiên hiện trước.
  if (!reportsLoading && !tree.length) {
    return (
      <div className="page page--wide">
        <h1>Báo cáo</h1>
        {error ? <p className="form-error">{error}</p> : <p className="empty-message">Bạn chưa được cấp quyền xem báo cáo nào.</p>}
      </div>
    );
  }

  // renderTree — DÙNG CHUNG cho sidebar cố định (desktop) VÀ Modal kéo ra
  // (di động, xem JSX bên dưới) — cùng 1 cây, chỉ khác NƠI render, tránh 2
  // bản sao JSX dễ lệch nhau khi sửa sau này.
  function renderTree() {
    return (
      <nav className="reports-tree" aria-label="Nhóm báo cáo">
        {tree.map(g => {
          const groupOpen = openGroupCodes.has(g.code);
          return (
            <div key={g.code} className={`reports-tree-group${groupOpen ? ' open' : ''}`}>
              <button type="button" className="reports-tree-group-head" onClick={() => toggleGroup(g.code)} aria-expanded={groupOpen}>
                <span className="reports-tree-chev">▶</span>
                <span className="reports-tree-label">{g.label}</span>
                <span className="reports-tree-count">{g.loose.length + g.subGroups.reduce((n, sg) => n + sg.reports.length, 0)}</span>
              </button>
              {groupOpen && (
                <div className="reports-tree-children">
                  {g.subGroups.map(sg => {
                    const subOpen = openSubGroupIds.has(sg.id);
                    return (
                      <div key={sg.id} className={`reports-tree-subgroup${subOpen ? ' open' : ''}`}>
                        <button type="button" className="reports-tree-subgroup-head" onClick={() => toggleSubGroup(sg.id)} aria-expanded={subOpen}>
                          <span className="reports-tree-chev">▶</span>
                          <span className="reports-tree-label">{sg.label}</span>
                          <span className="reports-tree-count">{sg.reports.length}</span>
                        </button>
                        {subOpen && (
                          <div className="reports-tree-subreports">
                            {sg.reports.map(r => (
                              <button
                                key={r.ReportId} type="button"
                                className={`reports-tree-report${r.ReportId === selectedId ? ' active' : ''}`}
                                onClick={() => selectReport(r.ReportId)}
                              >
                                {r.Title}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {g.loose.map(r => (
                    <button
                      key={r.ReportId} type="button"
                      className={`reports-tree-report reports-tree-report--loose${r.ReportId === selectedId ? ' active' : ''}`}
                      onClick={() => selectReport(r.ReportId)}
                    >
                      {r.Title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="page page--wide">
      <h1>Báo cáo</h1>
      {error && <p className="form-error">{error}</p>}

      {reportsLoading && !allReports.length ? (
        <p>{`Đang tải danh mục báo cáo...${formatElapsedSuffix(catalogLoadingElapsed)}`}</p>
      ) : (
        <div className="reports-layout">
          <aside className="reports-tree-sidebar">
            {renderTree()}
          </aside>

          {/* Nút kéo menu ra (bản 13.3) — CHỈ hiện trên di động (ẩn qua CSS
              ở màn hình rộng, xem styles.css) — .reports-tree-sidebar ở trên
              cũng tự ẩn trên di động, không hiện trùng 2 nơi cùng lúc. */}
          <button type="button" className="reports-tree-mobile-trigger" onClick={() => setMobileTreeOpen(true)}>
            📂 {definition ? (displayResult?.displayTitle || definition.title) : 'Chọn báo cáo'}
          </button>
          {mobileTreeOpen && (
            <Modal>
              <div className="modal-body reports-tree-modal-body">
                <h3>Chọn báo cáo</h3>
                {renderTree()}
                <div className="modal-actions">
                  <button type="button" onClick={() => setMobileTreeOpen(false)}>Đóng</button>
                </div>
              </div>
            </Modal>
          )}

          <div className="reports-content">
            {!selectedId && !definitionLoading && (
              <p className="hint">Chọn 1 báo cáo ở menu bên trái để bắt đầu.</p>
            )}
            {definitionLoading && <p>{`Đang tải báo cáo...${formatElapsedSuffix(definitionLoadingElapsed)}`}</p>}

            {definition && (
              <>
                {/* Tiêu đề + khoảng ngày đang xem (bản 11.35, theo yêu cầu người
              dùng — "MKT report cần tiêu đề rõ"/"Weekly post cần thể hiện
              thời gian ngày nào đến ngày nào..."). displayTitle (vd "BRG
              Weekly Post — <tên chiến dịch>") CHỈ có ở vài báo cáo (BRG
              Weekly Post) — báo cáo khác dùng luôn definition.title như cũ.
              periodLabel (khoảng ngày THẬT đang xem — W/W-1, MTD, kỳ chiến
              dịch...) CHỈ có SAU KHI chạy báo cáo (result), xem các hàm
              run...Report() tương ứng ở rp-server/lib/. */}
          <h2 className="report-title">{displayResult?.displayTitle || definition.title}</h2>
          {displayResult?.periodLabel && <p className="hint report-period-label">{displayResult.periodLabel}</p>}
          {/* definition.note (bản 11.74, theo yêu cầu người dùng — "có dòng
              note ở trên báo cáo") — text TĨNH khai sẵn trong DefinitionJson
              (KHÁC periodLabel — đó là runtime, chỉ có SAU KHI chạy báo cáo;
              note có NGAY khi mở báo cáo, không cần bấm "Lọc") — cơ chế
              CHUNG, báo cáo nào khác cũng dùng được, chỉ cần thêm field
              "note" vào DefinitionJson. */}
          {definition.note && <p className="hint report-note">{definition.note}</p>}
          <FilterForm reportId={selectedId} filters={definition.filters} values={filterValues} onChange={setFilterValues} onSubmit={runReport} loading={loading} />
          {/* .export-actions — ĐƯA RA NGOÀI điều kiện `result &&` (SỬA theo
              yêu cầu người dùng 14/12/2026 — "giao diện báo cáo hiện cả bộ
              lọc và xuất file cùng một lúc để có thể xuất file ngay mà
              không cần lọc trước") — TRƯỚC ĐÂY nút Xuất chỉ hiện SAU KHI đã
              bấm "Lọc" xong (có `result`), bắt người dùng đợi 2 LẦN cho
              CÙNG 1 lượt xem (1 lần "Lọc" để xem bảng + 1 lần "Xuất" chạy
              lại y hệt truy vấn) — nhất là báo cáo nặng (Forecast Post/Top
              200 Sale) mỗi lần đợi có thể cả phút. exportAs()/exportMonth()/
              exportSheets() ĐÃ gửi thẳng `filterValues` lên server (KHÔNG
              phụ thuộc gì vào `result` ở client — xem định nghĩa 3 hàm
              này), nên ngắt điều kiện này AN TOÀN, không đổi hành vi xuất
              file, chỉ đổi THỜI ĐIỂM nút hiện ra. CHỈ nút "Xem bảng/biểu
              đồ" ở cuối (bật/tắt xem `result` đã có) vẫn PHẢI giữ nguyên
              điều kiện `result &&` (không có gì để xem nếu chưa chạy). */}
          <div className="export-actions">
            <button type="button" onClick={() => exportAs('excel')} disabled={!!exportingFormat}>
              {exportingFormat === 'excel'
                ? (<><span className="btn-spinner" />{`Đang xuất...${formatElapsedSuffix(exportFormatElapsed)}`}</>)
                : 'Xuất Excel'}
            </button>
            <button type="button" onClick={() => exportAs('pdf')} disabled={!!exportingFormat}>
              {exportingFormat === 'pdf'
                ? (<><span className="btn-spinner" />{`Đang xuất...${formatElapsedSuffix(exportFormatElapsed)}`}</>)
                : 'Xuất PDF'}
            </button>
            {/* Bản 10.87 — nút RIÊNG chỉ cho 2 báo cáo "Báo cáo tổng hợp
                doanh thu siêu thị (HCRC)"/"(LĐTĐ)" (Phase 2, theo yêu
                cầu người dùng; bản 10.90 tách thêm biến thể LĐTĐ) —
                xuất 1 sheet/ngày cho cả tháng chứa ngày đang chọn ở bộ
                lọc, KHÁC hẳn "Xuất Excel" (1 sheet) ở trên. */}
            {MONTHLY_EXPORT_REPORT_IDS.includes(selectedId) && (
              <button type="button" onClick={exportMonth} disabled={exportingMonth}>
                {exportingMonth
                  ? (<><span className="btn-spinner" />{`Đang xuất...${formatElapsedSuffix(exportMonthElapsed)}`}</>)
                  : 'Xuất Excel theo tháng (1 sheet/ngày)'}
              </button>
            )}
            {/* Bản 11.26 — nút RIÊNG cho báo cáo nhiều sheet (gộp hết
                sheet nội bộ thành 1 file), KHÁC hẳn "Xuất Excel"/"Xuất
                PDF" (1 sheet đang xem theo bộ lọc "Chọn sheet" hiện
                tại). Nhãn nút KHÔNG hardcode số lượng sheet (bản 12.9,
                SỬA LỖI — "đủ 5 sheet" chỉ đúng với BRG Weekly Post;
                Push Sale có 2 sheet, "Chân dung khách hàng" có SỐ
                SHEET THAY ĐỔI tuỳ số "Hạng" admin đang khai, không
                phải hằng số). Thêm nút "Xuất PDF gộp tất cả sheet" ở
                bản 12.10 (theo yêu cầu người dùng) — CÙNG 1 state
                exportingSheets (giữ format đang chạy) khoá CẢ HAI nút
                trong lúc 1 trong 2 đang xuất, mirror ĐÚNG mẫu
                exportingFormat của "Xuất Excel"/"Xuất PDF" (1 sheet)
                ở trên. */}
            {MULTI_SHEET_EXPORT_REPORT_IDS.includes(selectedId) && (
              <>
                <button type="button" onClick={() => exportSheets('excel')} disabled={!!exportingSheets}>
                  {exportingSheets === 'excel'
                    ? (<><span className="btn-spinner" />{`Đang xuất...${formatElapsedSuffix(exportSheetsElapsed)}`}</>)
                    : 'Xuất Excel gộp tất cả sheet'}
                </button>
                <button type="button" onClick={() => exportSheets('pdf')} disabled={!!exportingSheets}>
                  {exportingSheets === 'pdf'
                    ? (<><span className="btn-spinner" />{`Đang xuất...${formatElapsedSuffix(exportSheetsElapsed)}`}</>)
                    : 'Xuất PDF gộp tất cả sheet'}
                </button>
              </>
            )}
            {/* Chỉ hiện nút chuyển đổi khi ĐÃ CÓ `result` (có bảng/biểu đồ
                thật để chuyển qua lại) VÀ sheet đang xem thật sự có biểu đồ
                khai (activeVisualization) — sheet không khai visualization
                luôn ở dạng bảng, không có gì để bấm. */}
            {result && activeVisualization && (
              <button type="button" onClick={() => setShowTable(v => !v)}>
                {showTable
                  ? (activeVisualization.type === 'pivot' ? '🔀 Xem Pivot' : '📊 Xem biểu đồ')
                  : '📋 Xem bảng chi tiết'}
              </button>
            )}
          </div>
          {/* Phần còn lại (cột hiển thị/warnings/summary cards/bảng-biểu
              đồ) VẪN cần `result` thật để vẽ — giữ nguyên điều kiện này,
              CHỈ `.export-actions` ở trên được tách ra khỏi điều kiện. */}
          {result && (
            <>
              {/* Ô chọn cột hiển thị (bản 8.97) — CHỈ hiện cho báo cáo có
                  columnGroups (hiện 4 báo cáo "Doanh thu cuối ngày", đã rà
                  soát `grep columnGroups` toàn repo — xem chú thích cùng chủ
                  đề ở rp-user/src/styles.css:.data-table--grouped) — báo cáo
                  phẳng khác KHÔNG hiện ô này, không đổi gì. Lọc NGAY lúc
                  tick (xem displayResult ở trên), đồng thời gửi kèm đúng cột
                  đang chọn lúc xuất Excel/PDF (xem exportAs()). */}
              {result.columnGroups?.length > 0 && (
                <div className="filter-config">
                  <strong>Cột hiển thị (không chọn = hiện đủ cột)</strong>
                  <SearchableSelect
                    multi
                    options={result.columns.map(c => ({ value: c.key, label: c.label }))}
                    value={visibleColumnKeys}
                    onChange={setVisibleColumnKeys}
                    placeholder="Tất cả cột"
                  />
                  <p className="hint">
                    Áp dụng NGAY cho bảng đang xem VÀ cho file xuất Excel/PDF — chỉ áp dụng cho
                    phiên xem hiện tại, đổi báo cáo khác sẽ về lại hiện đủ cột.
                  </p>
                </div>
              )}
              {/* warnings — CHỈ có ở báo cáo composite (xem
                  rp-server/lib/compositeReportRunner.js), khi 1 khối nguồn
                  trả nhiều hơn 1 dòng cho cùng thực thể — thực thể đó đã bị
                  LOẠI khỏi kết quả bên dưới (không hiện số liệu có thể sai),
                  báo ở đây để người dùng biết báo cáo đang THIẾU vài dòng,
                  không phải "hết dữ liệu". */}
              {result.warnings?.map((w, i) => <p key={i} className="form-warning">⚠️ {w}</p>)}
              {/* ReportSummaryCards (bản 10.21) — CHỈ hiện khi API trả
                  result.summaryCards (4 báo cáo "Doanh thu cuối ngày", xem
                  rp-server/lib/reportCellFormat.js:computeSummaryCards()) —
                  báo cáo khác summaryCards luôn undefined, không hiện gì. */}
              <ReportSummaryCards cards={displayResult?.summaryCards} />
              {/* result.columns đã là [{key,label}] — rp-server chuẩn hoá sẵn
                  (kể cả cột công thức), xem rp-server/lib/reportEngine.js:describeColumns(). */}
              <ReportBody
                visualization={activeVisualization}
                showTable={showTable}
                result={displayResult}
                onPointClick={activeVisualization?.drillThrough ? (row) => handleDrillThrough(row) : undefined}
              />
            </>
          )}
          {loading && <p>{`Đang tải...${formatElapsedSuffix(loadingElapsed)}`}</p>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
