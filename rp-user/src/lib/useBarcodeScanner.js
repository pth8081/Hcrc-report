// lib/useBarcodeScanner.js — Nhận máy quét mã vạch ở bất kỳ đâu trên trang (bản 17.2). Máy quét gõ như bàn phím nhưng rất nhanh, nên phân biệt với người gõ bằng tốc độ.
import { useEffect, useRef } from 'react';

const MAX_GAP_MS = 100; // 2 phím cách nhau lâu hơn mức này thì là 2 lần gõ khác nhau
const AVG_GAP_MS = 50; // máy quét trung bình 5 đến 40 ms 1 phím, người gõ nhanh cũng trên 80 ms
const MIN_LENGTH = 6;
const SWALLOW_ENTER_MS = 400; // phím Enter tới trễ sau khi đã nhận mã thì bỏ, không để nó bấm nhầm nút lưu

/**
 * onStart(): chuỗi phím mới bắt đầu, trang ghi lại nội dung các ô để trả lại nếu hoá ra là máy quét.
 * onScan(code, { broken, target }): đã quét xong. broken = bộ gõ tiếng Việt làm hỏng mã. target = ô đang có con trỏ lúc quét.
 */
export function useBarcodeScanner({ enabled, onStart, onScan }) {
  const handlers = useRef({});
  handlers.current = { onStart, onScan };

  useEffect(() => {
    if (!enabled) return undefined;
    let burst = null;
    let timer = null;
    let handledAt = 0;

    const finish = () => {
      clearTimeout(timer);
      const b = burst;
      burst = null;
      if (!b || b.text.length < MIN_LENGTH || (b.last - b.first) / (b.count - 1) > AVG_GAP_MS) return false;
      handledAt = performance.now();
      handlers.current.onScan(b.text, { broken: b.broken, target: b.target });
      return true;
    };

    const onKeyDown = (e) => {
      const now = e.timeStamp; // giờ bấm phím thật, không lệch khi trang đang bận
      if (e.key === 'Enter' || e.key === 'Tab') {
        const scanned = burst ? finish() : now - handledAt < SWALLOW_ENTER_MS;
        if (scanned) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) { burst = null; clearTimeout(timer); return; }
      const erased = e.key === 'Backspace'; // Unikey xoá chữ vừa gõ rồi gõ lại chữ có dấu
      if (e.key.length !== 1 && !erased) return; // Shift...
      if (!burst || now - burst.last > MAX_GAP_MS) {
        if (erased) { burst = null; return; }
        burst = { text: '', first: now, count: 0, broken: false, target: document.activeElement };
        handlers.current.onStart();
      }
      burst.last = now;
      burst.count += 1;
      if (erased || e.key > '~') burst.broken = true;
      if (!erased) burst.text += e.key;
      clearTimeout(timer);
      timer = setTimeout(finish, MAX_GAP_MS); // máy quét không gửi Enter
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => { window.removeEventListener('keydown', onKeyDown, true); clearTimeout(timer); };
  }, [enabled]);
}
