// lib/api.js — Gọi rp-server. Luôn gửi cookie (credentials: 'include') vì
// xác thực là JWT trong cookie httpOnly, không phải Bearer token — xem
// rp-server/lib/auth.js.
async function request(path, { method = 'GET', body, isFormData = false } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: isFormData ? undefined : { 'Content-Type': 'application/json' },
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    // Phản hồi không phải JSON dù HTTP status có thể vẫn 200 OK (vd rơi vào
    // SPA fallback của serve-static.js do thiếu PROXY_PREFIX/PROXY_TARGET_PORT,
    // hoặc Nginx trả trang lỗi HTML) — TRƯỚC ĐÂY âm thầm trả về Blob coi như
    // thành công, khiến nơi gọi (vd CaptchaField) nhận dữ liệu rỗng/undefined
    // mà KHÔNG log lỗi gì ở cả 2 phía — lỗi thật đã gặp (captcha không hiện
    // ảnh, không dòng log nào bên server lẫn console trình duyệt).
    const err = new Error(`Phản hồi không phải JSON (Content-Type: ${contentType || '(trống)'}) — kiểm tra cấu hình proxy /api`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();

  if (!res.ok) {
    const message = data?.error ? data.error : `Lỗi ${res.status}`;
    const err = new Error(message);
    err.status = res.status;
    // sessionConflict/overrideToken (bản 10.68) — POST /auth/login (và
    // 2fa/verify, webauthn/*/verify) có thể trả 409 kèm 2 field này (xem
    // rp-server/server.js) khi tài khoản vừa đăng nhập nơi khác trong 8h
    // gần đây — lib/AuthContext.jsx đọc đúng 2 field này để hỏi xác nhận
    // thay vì hiện lỗi đỏ như lỗi thường.
    if (data?.sessionConflict) {
      err.sessionConflict = true;
      err.overrideToken = data.overrideToken;
    }
    throw err;
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', body: formData, isFormData: true })
};

// filename* (RFC 5987) giữ đúng chữ tiếng Việt; filename="..." chỉ là bản rút
// gọn, chữ có dấu bị thay bằng "?".
function filenameFromHeader(disposition) {
  const encoded = (disposition || '').match(/filename\*=UTF-8''([^;]+)/i);
  if (encoded) return decodeURIComponent(encoded[1]);
  const plain = (disposition || '').match(/filename="([^"]+)"/);
  return plain ? plain[1] : null;
}

// Xuất file (Excel/PDF) — trả về Blob thay vì JSON, cần header khác đôi chút
// nên tách riêng thay vì dùng chung request().
export async function downloadFile(path, body, filenameFallback) {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const filename = filenameFromHeader(res.headers.get('content-disposition')) || filenameFallback;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// downloadFileGet — y hệt downloadFile() ở trên nhưng gọi GET thay vì POST
// (bản mới, 19/12/2026) — dùng cho route xuất file có BỘ LỌC truyền qua query
// string (vd /system/log/export?level=...&from=...), vì downloadFile() ở
// trên luôn POST kèm body JSON, không hợp với route GET nhận filter qua
// query. Mirror đúng etl-admin/src/lib/api.js:downloadFile().
export async function downloadFileGet(path, filenameFallback) {
  const res = await fetch(`/api${path}`, { credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const filename = filenameFromHeader(res.headers.get('content-disposition')) || filenameFallback;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
