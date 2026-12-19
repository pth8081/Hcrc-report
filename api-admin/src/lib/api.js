// lib/api.js — Gọi api-server dưới /admin/* (cookie phiên riêng, KHÔNG phải
// API key — xem api-server/lib/adminAuth.js).
async function request(path, { method = 'GET', body, isFormData = false } = {}) {
  const res = await fetch(`/admin${path}`, {
    method,
    credentials: 'include',
    headers: isFormData ? undefined : { 'Content-Type': 'application/json' },
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    // Phản hồi không phải JSON dù HTTP status có thể vẫn 200 OK (vd rơi vào
    // SPA fallback của serve-static.js do thiếu PROXY_PREFIX/PROXY_TARGET_PORT)
    // — TRƯỚC ĐÂY âm thầm trả về null coi như thành công, lỗi thật không ai
    // biết (vd CaptchaField không hiện ảnh, không log gì cả 2 phía).
    const err = new Error(`Phản hồi không phải JSON (Content-Type: ${contentType || '(trống)'}) — kiểm tra cấu hình proxy /admin`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();

  if (!res.ok) {
    const err = new Error(data?.error || `Lỗi ${res.status}`);
    err.status = res.status;
    // sessionConflict/overrideToken (bản 10.68) — POST /auth/login (và
    // 2fa/verify, webauthn/*/verify) có thể trả 409 kèm 2 field này khi
    // tài khoản vừa đăng nhập nơi khác trong 8h gần đây — lib/AuthContext.jsx
    // đọc đúng 2 field này để hỏi xác nhận thay vì hiện lỗi đỏ.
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
  post: (path, body, isFormData = false) => request(path, { method: 'POST', body, isFormData }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' })
};

// Xuất file (Excel) — trả về Blob thay vì JSON, cần header khác đôi chút nên
// tách riêng thay vì dùng chung request() (mirror rp-user/src/lib/api.js).
export async function downloadFile(path, filenameFallback) {
  const res = await fetch(`/admin${path}`, { method: 'POST', credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="(.+)"/);
  const filename = match ? match[1] : filenameFallback;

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
// string (vd /log/export?level=...&from=...), vì downloadFile() ở trên POST
// không mang theo query string đúng cách cho các route lọc kiểu này. Mirror
// đúng etl-admin/src/lib/api.js:downloadFile().
export async function downloadFileGet(path, filenameFallback) {
  const res = await fetch(`/admin${path}`, { credentials: 'include' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="(.+)"/);
  const filename = match ? match[1] : filenameFallback;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
