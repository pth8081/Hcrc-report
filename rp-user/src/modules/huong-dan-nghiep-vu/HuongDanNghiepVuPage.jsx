// modules/huong-dan-nghiep-vu/HuongDanNghiepVuPage.jsx — "Hướng dẫn nghiệp
// vụ" (21/12/2026, theo yêu cầu người dùng — "tất cả những cái báo cáo
// được tổng hợp trong tài liệu báo cáo hệ thống... thì sẽ đẩy lên cái phần
// hướng dẫn nghiệp vụ... mô tả báo cáo làm cái gì, công thức tính như
// nào, các cái cột như nào").
//
// Cây Nhóm lớn → Nhóm con → Báo cáo DÙNG LẠI NGUYÊN GET /api/reports + cùng
// hàm dựng cây với trang "Báo cáo" (lib/reportGroupTree.js) — chỉ hiện
// ĐÚNG báo cáo người dùng ĐÃ ĐƯỢC CẤP QUYỀN xem (theo xác nhận người dùng
// 21/12/2026), không phải toàn bộ hệ thống.
//
// Nội dung bên phải đọc NGUYÊN VĂN file `bc-*.md` thật của báo cáo đó (qua
// GET /api/reports/:reportId/business-doc, tra theo mục 17 "Danh mục báo
// cáo" ở hướng_dẫn_báo_cáo.md — xem rp-server/lib/reportBusinessDocs.js)
// — KHÔNG chép lại nội dung ở bất kỳ đâu khác, 1 nguồn sự thật DUY NHẤT,
// cùng triết lý với "Hỏi đáp AI" (DOMAIN_DOCS, xem
// rp-server/lib/aiReportKnowledge.js) — xem thêm quy tắc mới trong
// CLAUDE.md: cập nhật ĐÚNG mục 17 là ĐỦ, trang này + "Hỏi đáp AI" tự động
// "biết" theo, không cần sửa thêm nơi nào khác.
import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api } from '../../lib/api';
import { buildReportGroupTree } from '../../lib/reportGroupTree';

export default function HuongDanNghiepVuPage() {
  const [allReports, setAllReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportsError, setReportsError] = useState('');
  const [selectedReportId, setSelectedReportId] = useState(null);

  const [docMarkdown, setDocMarkdown] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState('');
  const contentRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    api.get('/reports')
      .then(data => { if (!cancelled) setAllReports(data); })
      .catch(err => { if (!cancelled) setReportsError(err.message); })
      .finally(() => { if (!cancelled) setReportsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const tree = useMemo(() => buildReportGroupTree(allReports), [allReports]);

  const selectedReport = useMemo(
    () => allReports.find(r => r.ReportId === selectedReportId) || null,
    [allReports, selectedReportId]
  );

  useEffect(() => {
    if (!selectedReportId) return;
    let cancelled = false;
    setDocLoading(true);
    setDocError('');
    setDocMarkdown('');
    api.get(`/reports/${selectedReportId}/business-doc`)
      .then(data => { if (!cancelled) setDocMarkdown(data.markdown); })
      .catch(err => { if (!cancelled) setDocError(err.message); })
      .finally(() => { if (!cancelled) setDocLoading(false); });
    return () => { cancelled = true; };
  }, [selectedReportId]);

  // Nội dung bc-*.md do CHÍNH TEAM tự viết trong repo (không phải người
  // dùng cuối nhập). Route backend CHỈ đọc đúng file đã
  // khai trong mục 17 hướng_dẫn_báo_cáo.md (không nhận đường dẫn tuỳ ý từ
  // client). Dù vậy VẪN lọc qua DOMPurify trước khi render (SỬA theo
  // /code-review) — Markdown chuẩn cho 1 placeholder kiểu "<EndDate>" KHÔNG
  // bọc backtick parse thành literal HTML tag mở không khớp theo CommonMark,
  // có thể làm hỏng bố cục phần còn lại của trang nếu 1 lần sửa file sau
  // này quên bọc backtick — không phụ thuộc MỌI lần sửa file đều nhớ quy
  // ước đó.
  const docHtml = useMemo(
    () => (docMarkdown ? DOMPurify.sanitize(marked.parse(docMarkdown)) : ''),
    [docMarkdown]
  );

  // renderReportList(reports) — DÙNG CHUNG cho CẢ nhóm con (subGroups) lẫn
  // báo cáo không thuộc nhóm con nào (loose), tránh lặp lại 2 lần y hệt
  // nhau. Khoá nút ĐÚNG báo cáo đang tải tài liệu (docLoading + đúng
  // selectedReportId) — không khoá nhầm nút khác (xem CLAUDE.md mục khoá
  // nút gọi api.get khi là hành động người dùng chủ động bấm).
  function renderReportList(reports) {
    return (
      <ul>
        {reports.map(r => {
          const isSelected = r.ReportId === selectedReportId;
          const isLoadingThis = isSelected && docLoading;
          return (
            <li key={r.ReportId}>
              <button
                type="button"
                className={isSelected ? 'active' : ''}
                disabled={isLoadingThis}
                onClick={() => {
                  setSelectedReportId(r.ReportId);
                  contentRef.current?.scrollIntoView({ block: 'start' });
                }}
              >
                {isLoadingThis ? 'Đang tải...' : r.Title}
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="page">
      <h1>Hướng dẫn nghiệp vụ</h1>
      <p className="form-hint">
        Mô tả nghiệp vụ, công thức tính, ý nghĩa từng cột — ĐÚNG tài liệu đã dùng để xây từng báo cáo, chọn 1 báo cáo bên trái để xem.
      </p>
      {reportsError && <div className="form-error"><p>{reportsError}</p></div>}
      <div className="huong-dan-layout">
        <aside className="huong-dan-nav">
          {reportsLoading && <p className="form-hint">Đang tải danh sách báo cáo...</p>}
          {!reportsLoading && !tree.length && !reportsError && (
            <p className="form-hint">Bạn chưa được cấp quyền xem báo cáo nào.</p>
          )}
          {tree.map(group => (
            <div key={group.code} className="huong-dan-section">
              <div className="huong-dan-section-title">{group.label}</div>
              {group.subGroups.map(sg => (
                <div key={sg.id} style={{ marginBottom: 10 }}>
                  {sg.label && <div className="huong-dan-subgroup-title">{sg.label}</div>}
                  {renderReportList(sg.reports)}
                </div>
              ))}
              {group.loose.length > 0 && renderReportList(group.loose)}
            </div>
          ))}
        </aside>
        <div className="huong-dan-content" ref={contentRef}>
          {!selectedReportId && <p className="form-hint">Chọn 1 báo cáo bên trái để xem tài liệu nghiệp vụ.</p>}
          {selectedReportId && docLoading && <p className="form-hint">Đang tải tài liệu...</p>}
          {selectedReportId && !docLoading && docError && (
            <div className="form-error"><p>{docError}</p></div>
          )}
          {selectedReportId && !docLoading && !docError && docHtml && (
            <>
              <h2 style={{ marginTop: 0 }}>{selectedReport?.Title}</h2>
              <div dangerouslySetInnerHTML={{ __html: docHtml }} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
