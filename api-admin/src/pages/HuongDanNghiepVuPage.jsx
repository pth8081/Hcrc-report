// pages/HuongDanNghiepVuPage.jsx — "Hướng dẫn nghiệp vụ": nội dung đọc thẳng từ
// file Markdown trong repo qua GET /admin/business-guide (xem lib/businessGuide.js
// phía server), nên thêm/sửa nghiệp vụ chỉ cần sửa file đó, không sửa trang này.
import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api } from '../lib/api';

function Markdown({ text }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text || '')), [text]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function HuongDanNghiepVuPage() {
  const [guide, setGuide] = useState(null);
  const [error, setError] = useState('');
  const [activeTitle, setActiveTitle] = useState('');
  const [doc, setDoc] = useState(null); // tài liệu chi tiết đang mở, null = đang xem nội dung của mục
  const [loadingRef, setLoadingRef] = useState('');
  const [docError, setDocError] = useState('');
  const contentRef = useRef(null);

  useEffect(() => {
    api.get('/business-guide').then(setGuide).catch(err => setError(err.message));
  }, []);

  const items = guide ? guide.groups.flatMap(g => g.items) : [];
  const active = items.find(i => i.title === activeTitle) || items[0];

  // Đang đọc giữa trang mà mở mục/tài liệu khác: về đầu nội dung mới.
  function showContentTop() {
    contentRef.current?.scrollIntoView({ block: 'start' });
  }

  function openItem(title) {
    setActiveTitle(title);
    setDoc(null);
    setDocError('');
    showContentTop();
  }

  async function openDoc(ref) {
    setLoadingRef(ref);
    setDocError('');
    try {
      const data = await api.get(`/business-guide/doc?ref=${encodeURIComponent(ref)}`);
      setDoc({ ...data, itemTitle: active.title });
      showContentTop();
    } catch (err) {
      setDocError(err.message);
    } finally {
      setLoadingRef('');
    }
  }

  // Bấm sang mục khác trong lúc tài liệu đang tải: không mở tài liệu của mục cũ.
  const shownDoc = doc && active && doc.itemTitle === active.title ? doc : null;

  return (
    <div className="page">
      <h1>Hướng dẫn nghiệp vụ</h1>
      <p className="form-hint">
        Từng trang dùng để làm gì, số liệu nhập ở đó đi vào báo cáo nào, cột nào bắt buộc. Chỉ hiện những trang bạn được cấp quyền.
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}
      {!guide && !error && <p className="form-hint">Đang tải hướng dẫn...</p>}
      {guide?.problems.length > 0 && (
        <div className="form-error">
          <p>Hướng dẫn còn thiếu (chỉ quản trị hệ thống thấy dòng này):</p>
          <ul>{guide.problems.map(p => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {active && (
        <div className="huong-dan-layout">
          <aside className="huong-dan-nav">
            {guide.groups.map(group => (
              <div key={group.title} className="huong-dan-section">
                <div className="huong-dan-section-title">{group.title}</div>
                <ul>
                  {group.items.map(item => (
                    <li key={item.title}>
                      <button type="button" className={item.title === active.title ? 'active' : ''} onClick={() => openItem(item.title)}>
                        {item.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </aside>
          <div className="huong-dan-content" ref={contentRef}>
            {docError && <div className="form-error"><p>{docError}</p></div>}
            {shownDoc ? (
              <>
                <button type="button" onClick={() => setDoc(null)}>← Quay lại "{active.title}"</button>
                <Markdown text={shownDoc.markdown} />
              </>
            ) : (
              <>
                <h2>{active.title}</h2>
                <Markdown text={active.markdown} />
                {active.docs.length > 0 && (
                  <div className="huong-dan-docs">
                    <span>Tài liệu chi tiết:</span>
                    {active.docs.map(d => (
                      <button key={d.ref} type="button" onClick={() => openDoc(d.ref)} disabled={loadingRef === d.ref}>
                        {loadingRef === d.ref ? 'Đang tải...' : d.title}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
