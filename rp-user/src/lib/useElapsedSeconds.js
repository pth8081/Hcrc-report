import { useEffect, useRef, useState } from 'react';

// useElapsedSeconds(isActive) — đếm số giây đã trôi qua kể từ lúc `isActive`
// chuyển sang true (vd lúc 1 request bắt đầu chạy), về lại 0 khi `isActive`
// chuyển về false — DÙNG CHUNG cho mọi nút gọi api.post lâu (Lọc/Xuất Excel/
// Xuất PDF...), theo yêu cầu người dùng (14/12/2026 — "cần có bộ đếm khi
// thời gian lâu để người dùng biết báo cáo đang đợi", phát sinh từ báo cáo
// Forecast Post chạy rất lâu không có dấu hiệu gì ngoài chữ "Đang lọc..."
// tĩnh). KHÔNG tự ý dừng/báo lỗi khi chạy lâu — chỉ hiển thị, để người dùng
// tự quyết định có chờ tiếp hay không.
export function useElapsedSeconds(isActive) {
  const [seconds, setSeconds] = useState(0);
  const startedAtRef = useRef(null);

  useEffect(() => {
    if (!isActive) {
      setSeconds(0);
      startedAtRef.current = null;
      return;
    }
    startedAtRef.current = Date.now();
    setSeconds(0);
    const timer = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isActive]);

  return seconds;
}

// formatElapsedSuffix — " 12s"/" 1p05s" (SỬA theo review độc lập — quá 60s
// hiện kèm phút, báo cáo nặng như Forecast Post/Top 200 Sale có thể chạy
// vài phút, chỉ hiện giây sẽ khó đọc). Rỗng khi `seconds` <= 0 (chưa bắt
// đầu đếm, hoặc không đang chạy) — ghép thẳng sau nhãn nút, vd
// `Đang lọc...${formatElapsedSuffix(seconds)}`.
export function formatElapsedSuffix(seconds) {
  if (!seconds || seconds <= 0) return '';
  if (seconds < 60) return ` ${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return ` ${m}p${String(s).padStart(2, '0')}s`;
}
