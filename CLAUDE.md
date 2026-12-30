# Quy ước bắt buộc cho dự án HCRC-report

## ĐỐI CHIẾU `quy_tắc_hệ_thống.md` ở MỌI việc

**Theo yêu cầu người dùng (22/12/2026)** — nguyên văn: *"Bạn lập một file quy tắc
đi để ghi các quy tắc và gửi tôi xem bạn đã ghi đúng chưa và sau này làm gì cũng
cần đối chiếu file này nhé."*

1. **Trước khi làm**: đọc `quy_tắc_hệ_thống.md`, xác định các quy tắc liên quan.
2. **Trước khi báo xong**: đối chiếu lại từng quy tắc liên quan; người review độc
   lập cũng phải được yêu cầu đối chiếu file này.
3. Người dùng nêu quy tắc mới hoặc đổi quy tắc cũ (kể cả chỉ nói trong chat): sửa
   file đó NGAY trong cùng lần commit, giữ số quy tắc cũ, và báo lại đã ghi gì.
4. Yêu cầu mới trái với 1 quy tắc: hỏi lại, nêu số quy tắc.

File đó là bản tóm tắt người dùng duyệt; chi tiết cách làm nằm ở các mục dưới đây.
Hai nơi lệch nhau thì hỏi người dùng, không tự chọn.

## Mọi báo cáo PHẢI có 1 file hướng dẫn triển khai RIÊNG + cập nhật file tổng hợp

**Theo yêu cầu người dùng (bản 9.64, áp dụng cho TOÀN BỘ báo cáo đã có VÀ
MỌI báo cáo làm thêm SAU NÀY — lý do: người dùng cần tự triển khai lại
được nếu CHUYỂN SERVER, không muốn phải lục lại hội thoại cũ).**

Bất kỳ báo cáo mới nào được tạo (1 `ReportId` mới trong `app.ReportCatalog`,
qua `rp-server/scripts/seed*.js`) PHẢI có 1 file `.md` RIÊNG ở gốc repo (vd
`bc-<reportId>.md`, hoặc tên tiếng Việt như các file hiện có —
`báo cáo doanh thu cuối ngày.md`, `bc-don-dat-hang.md`), gồm tối thiểu:
1. Báo cáo này làm gì (nghiệp vụ) — **GHI ĐẦY ĐỦ CHI TIẾT mọi công thức
   tính toán + mọi điều kiện áp dụng** (bản mới, theo yêu cầu người dùng
   17/12/2026 — SIẾT LẠI, KHÔNG còn chỉ ghi "nếu có điểm dễ hiểu nhầm" như
   trước: VIẾT RÕ công thức CHO MỌI cột tính toán, kể cả cột tưởng đơn
   giản, VÀ mọi điều kiện rẽ nhánh/ngưỡng/trường hợp đặc biệt (vd "nếu X
   thì công thức A, nếu Y thì công thức B", các mốc ngưỡng cụ thể như
   "<15"/"≥15") — ĐỦ để người dùng tự đối chiếu lại ĐÚNG công thức đã yêu
   cầu ban đầu MÀ KHÔNG CẦN lục lại hội thoại cũ. Lý do: thực tế đã xảy ra
   — người dùng phải tự tìm lại nguyên văn yêu cầu công thức gốc (2 trường
   hợp <15/>15 của Forecast Post) để đối chiếu vì tài liệu không ghi đủ
   chi tiết công thức, đúng NGUY CƠ mà mục tiêu ban đầu của quy định này
   (bản 9.64) muốn tránh.
2. Nguồn dữ liệu — VIEW/bảng cần tạo trên CSDL nguồn (SQL đầy đủ nếu có
   VIEW mới; nếu DÙNG CHUNG domain/VIEW với báo cáo khác đã có file riêng
   thì TRỎ THẲNG sang file đó, không chép lại).
3. Các bước triển khai theo ĐÚNG THỨ TỰ (job đồng bộ ETL, script tạo báo
   cáo, gán quyền xem) — đủ chi tiết để 1 người CHƯA biết gì về báo cáo này
   làm theo được, kể cả khi dựng lại trên server hoàn toàn mới.
4. Cách kiểm tra sau khi triển khai xong (báo cáo có đúng số liệu không).

**Đồng thời cập nhật file tổng hợp `hướng_dẫn_báo_cáo.md`** — KHÔNG phải
chép nội dung báo cáo mới vào đó (file đó là tài liệu KIẾN TRÚC/mẫu dùng
chung, không phải danh mục từng báo cáo) — mà cập nhật mục **"Danh mục báo
cáo"** ở cuối file đó (bảng ReportId/Tiêu đề/File hướng dẫn riêng), thêm 1
dòng cho báo cáo mới, trỏ đúng sang file riêng vừa tạo ở trên.

Nếu báo cáo mới KHÔNG có gì đặc thù (dùng lại NGUYÊN domain/VIEW của 1 báo
cáo khác đã có file riêng, chỉ khác cách hiển thị/bộ lọc) — vẫn PHẢI có file
riêng, nhưng được phép NGẮN GỌN, chỉ nêu điểm khác + trỏ sang file gốc cho
phần dùng chung (không bắt buộc viết lại toàn bộ Bước 1/Bước 2 từ đầu).

## Mọi nút bấm gửi dữ liệu lên server PHẢI tự khoá + đổi màu lúc đang xử lý

**Theo yêu cầu người dùng (bản 8.60, áp dụng cho TOÀN BỘ hệ thống — rp-user
("report"), etl-admin, api-admin — và MỌI tính năng làm thêm SAU NÀY, không
chỉ các nút đã sửa ở bản 8.60).**

Bất kỳ nút bấm nào gọi `api.post`/`api.put`/`api.del` (hoặc `api.get` khi
đó là hành động người dùng chủ động bấm, vd "Lọc"/"Chạy"/"Kiểm tra" — khác
`useEffect` tải dữ liệu nền) đều PHẢI:

1. Có 1 biến trạng thái `useState` (boolean cho nút đơn, hoặc theo ID dòng
   nếu là nút lặp lại trong bảng — xem bên dưới) đặt `true` NGAY TRƯỚC khi
   gọi `await api....` và đặt lại `false` trong khối `finally` (LUÔN chạy,
   kể cả khi lỗi — thiếu `finally` sẽ khoá nút VĨNH VIỄN nếu request lỗi).
2. Gắn `disabled={biến_trạng_thái}` vào đúng nút đó (gộp thêm `||` với điều
   kiện `disabled` đã có sẵn, không xoá điều kiện cũ).
3. Đổi CHỮ hiển thị trên nút sang dạng "Đang ..." đúng động từ của hành
   động đó trong lúc `biến_trạng_thái === true` (Lưu→"Đang lưu...",
   Xoá→"Đang xoá...", Tạo→"Đang tạo...", Nhập→"Đang nhập...",
   Chạy/Chạy thử→"Đang chạy...", Kiểm tra→"Đang kiểm tra...").

Mẫu chuẩn (nút đơn — xem thật ở `etl-admin/src/pages/ConnectionStatusPage.jsx`,
`rp-user/src/modules/system/report-catalog/ReportCatalogPanel.jsx`):

```jsx
const [saving, setSaving] = useState(false);
async function handleSave() {
  setSaving(true);
  try {
    await api.post('/something', payload);
  } catch (err) {
    setError(err.message);
  } finally {
    setSaving(false);
  }
}
...
<button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
```

Mẫu cho bảng (1 nút/dòng, vd "Xoá"/"Chạy thử" mỗi dòng) — dùng ID dòng
đang xử lý, KHÔNG dùng 1 boolean chung (sẽ khoá nhầm MỌI dòng khác trong
khi chỉ 1 dòng đang xử lý):

```jsx
const [runningId, setRunningId] = useState(null);
async function runNow(item) {
  setRunningId(item.Id);
  try {
    await api.post(`/things/${item.Id}/run-now`);
  } finally {
    setRunningId(null);
  }
}
...
<button onClick={() => runNow(it)} disabled={runningId === it.Id}>
  {runningId === it.Id ? 'Đang chạy...' : 'Chạy thử'}
</button>
```
Nếu 1 dòng có NHIỀU nút hành động khác nhau (vd "Chạy thử" + "Kiểm tra
schema" + "Xoá" trên cùng 1 dòng), mỗi hành động dùng 1 biến ID riêng
(`runningId`/`checkingId`/`deletingId`) — bấm "Chạy thử" ở dòng A không
được khoá nhầm nút "Xoá" ở CHÍNH dòng A hay bất kỳ nút nào ở dòng khác.

CSS đã có sẵn rule `button:disabled` (nền xám, chữ xám, con trỏ
`not-allowed`) ở cả 3 file `styles.css` (etl-admin/api-admin/rp-user) —
chỉ cần gắn đúng `disabled={...}`, KHÔNG cần thêm CSS riêng cho từng nút.

**Lý do**: tránh người dùng bấm lại nhiều lần liên tiếp khi chưa thấy phản
hồi rõ ràng, gây gửi trùng nhiều yêu cầu lên server cùng lúc (vd tạo trùng
nhiều job đồng bộ, chạy trùng nhiều lượt xuất Excel/PDF).

## Mọi bảng có nút "Xoá" từng dòng PHẢI có checkbox chọn nhiều + nút xoá hàng loạt

**Theo yêu cầu người dùng (bản 8.62, áp dụng cho TOÀN BỘ hệ thống — rp-user,
etl-admin, api-admin — và MỌI bảng làm thêm SAU NÀY có nút "Xoá" từng dòng,
không chỉ các bảng đã sửa ở bản 8.62).**

Hạ tầng dùng chung đã có sẵn, KHÔNG viết lại logic chọn dòng từ đầu:
- `src/lib/useRowSelection.js` (có ở cả 3 app) — hook quản lý tập ID đang
  chọn (`selectedIds`, `toggle`, `toggleAll`, `isSelected`, `clear`).
- `src/components/DataTable.jsx` (có ở cả 3 app) — nhận thêm prop tuỳ chọn
  `selection` (= kết quả `useRowSelection()`), tự vẽ cột checkbox đầu bảng
  (gồm checkbox "chọn tất cả" ở header) khi được truyền; không truyền thì
  bảng vẽ như cũ, không ảnh hưởng bảng khác.

Mẫu chuẩn — xem thật ở `etl-admin/src/pages/SyncJobsPage.jsx` (có cả
trường hợp khó: view nhóm theo siêu thị với NHIỀU `<DataTable>` cùng chia
sẻ 1 `selection`):

```jsx
import { useRowSelection } from '../lib/useRowSelection';
...
const selection = useRowSelection(); // mặc định lấy row.Id — truyền getId riêng nếu khoá khác (vd row.ReportId, row.Endpoint)
const [bulkDeleting, setBulkDeleting] = useState(false);

async function deleteSelected() {
  if (selection.selectedIds.size === 0) return;
  if (!confirm(`Xoá ${selection.selectedIds.size} mục đã chọn?`)) return;
  setBulkDeleting(true);
  try {
    for (const id of selection.selectedIds) {
      await api.del(`/things/${id}`); // gọi LẶP LẠI đúng API xoá 1 dòng đã có — không viết API "xoá theo danh sách" riêng
    }
    selection.clear();
    reload();
  } catch (err) { setError(err.message); } finally { setBulkDeleting(false); }
}
...
<DataTable columns={columns} rows={rows} selection={isAdmin ? selection : null} />

{isAdmin && selection.selectedIds.size > 0 && (
  <div className="inline-actions">
    <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
      {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
    </button>
  </div>
)}
```

**Từ bản 16.9 (người dùng yêu cầu 30/12/2026: *"khi mà chọn all ấy thì nút xóa ngay trên đầu nhé. Thì tôi không thể kéo tận dưới khi có hàng trăm nghìn
dòng được"*)**: trang nhập file ở etl-admin KHÔNG viết `deleteSelected()` như mẫu trên mà đặt `<BulkDeleteBar ...>`
(`etl-admin/src/components/BulkDeleteBar.jsx`) ngay TRƯỚC `<DataTable>`, và thêm route `POST /bulk-delete` bằng `etl/lib/bulkDelete.js:bulkDeleteRoute()`.
Gọi lặp API xoá 1 dòng chỉ xoá được khoảng 300 dòng rồi bị `rateLimit` ở `etl/server.js` chặn. Mẫu trên chỉ còn dùng cho bảng quản trị ít dòng.

Lưu ý:
- Nút "Xoá N mục đã chọn" PHẢI theo đúng quy ước khoá nút ở mục trên
  (`bulkDeleting` + `disabled` + đổi chữ "Đang xoá...").
- Chỉ hiện checkbox/nút xoá hàng loạt cho người có quyền sửa/xoá (gộp cùng
  điều kiện `isAdmin`/`canEdit(...)` đã dùng cho nút "Xoá" từng dòng của
  đúng trang đó — không hiện cho người chỉ xem).
- `getId` truyền vào `useRowSelection` phải khớp ĐÚNG field dùng trong URL
  xoá 1 dòng hiện có của trang đó (phần lớn là `Id`, nhưng có trang dùng
  `ReportId`/`DashboardId`/`Endpoint`...).
- Bảng báo cáo có `columnGroups` (tiêu đề 2 dòng, xem rp-user DataTable) —
  KHÔNG áp dụng chọn nhiều/xoá hàng loạt (không có khái niệm "xoá 1 dòng
  báo cáo"), chỉ áp dụng cho bảng quản trị CRUD phẳng.

**Lý do**: trước đây muốn xoá nhiều dòng phải bấm "Xoá" + xác nhận từng
dòng một — chậm và dễ bỏ sót khi cần dọn nhiều (vd nhiều siêu thị/job
đồng bộ cùng lúc).

## Trang quản lý "kết nối" (nguồn dữ liệu/đối tác API) PHẢI có nút "Nhân bản" bên cạnh "Sửa"

**Theo yêu cầu người dùng (bản 9.22, áp dụng cho các trang quản lý kết nối
đã có ở bản 9.22 — Nguồn dữ liệu ETL/API/Biểu mẫu, Job đồng bộ, Kết nối
API/đối tác bên ngoài — và MỌI trang "kết nối" tương tự làm thêm SAU NÀY:
username/password/API key có thể giống nhau giữa nhiều bản ghi, chỉ khác
tên).**

Nút "Nhân bản" tạo 1 bản ghi MỚI copy NGUYÊN VẸN mọi cột (kể cả cột bí mật
ĐÃ MÃ HOÁ) từ bản ghi gốc, CHỈ đổi `Name`/`Title` — không giải mã, không
gửi mật khẩu/API key qua request body hay hiện ra trình duyệt lúc nhân
bản (an toàn hơn gõ lại thủ công).

Backend — route riêng `POST /:id/duplicate` (KHÔNG tái dùng `POST /` hay
`PUT /:id`, vì 2 route đó yêu cầu/validate mật khẩu dạng chữ thường qua
body — nhân bản không có và không cần mật khẩu thật):
```js
router.post('/:id/duplicate', async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Thiếu name (tên bản sao mới)' });
    const pool = await getPool('...');
    const existing = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT <mọi cột, kể cả *Encrypted/*Hash> FROM ... WHERE Id = @id');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy' });
    const src = existing.recordset[0];
    const result = await pool.request()
      .input('name', sql.NVarChar(200), name)
      /* .input(...src...) từng cột còn lại, giữ NGUYÊN giá trị src.* */
      .query('INSERT INTO ... (Name, ...) OUTPUT INSERTED.Id VALUES (@name, ...)');
    res.status(201).json({ id: result.recordset[0].Id });
  } catch (err) { next(err); }
});
```

Frontend — mẫu chuẩn (xem thật ở `etl-admin/src/pages/DataSourcesPage.jsx`):
```jsx
const [duplicating, setDuplicating] = useState(null); // { source, newName } đang nhân bản, hoặc null
const [savingDuplicate, setSavingDuplicate] = useState(false);

function openDuplicate(source) {
  setDuplicating({ source, newName: `${source.Name} (bản sao)` });
}
async function saveDuplicate(e) {
  e.preventDefault();
  setSavingDuplicate(true);
  try {
    await api.post(`/data-sources/${duplicating.source.Id}/duplicate`, { name: duplicating.newName });
    setDuplicating(null);
    reload();
  } catch (err) { setError(err.message); } finally { setSavingDuplicate(false); }
}
...
<button type="button" onClick={() => openEdit(s)}>Sửa</button>{' '}
<button type="button" onClick={() => openDuplicate(s)}>Nhân bản</button>{' '}
...
{duplicating && (
  <div className="modal">
    <div className="modal-body">
      <h3>Nhân bản "{duplicating.source.Name}"</h3>
      <form className="stacked-form" onSubmit={saveDuplicate}>
        <input value={duplicating.newName} onChange={(e) => setDuplicating({ ...duplicating, newName: e.target.value })} required autoFocus />
        <div className="inline-actions">
          <button type="submit" disabled={savingDuplicate}>{savingDuplicate ? 'Đang nhân bản...' : 'Tạo bản sao'}</button>
          <button type="button" onClick={() => setDuplicating(null)}>Huỷ</button>
        </div>
      </form>
    </div>
  </div>
)}
```

Lưu ý quan trọng:
- Nút "Tạo bản sao" PHẢI theo đúng quy ước khoá nút ở mục đầu (`savingDuplicate` + `disabled` + "Đang nhân bản...").
- Chỉ hiện nút "Nhân bản" cho người có quyền sửa (gộp cùng điều kiện
  `isAdmin`/`canEdit(...)` đã dùng cho nút "Sửa" của đúng trang đó).
- Nếu bản ghi là 1 JOB/TÁC VỤ CÓ THỂ TỰ CHẠY (vd Sync Job, cron) — job mới
  tạo PHẢI ở trạng thái TẮT (hardcode `IsActive = 0` trong INSERT, không
  copy từ src) để tránh 2 job giống nhau chạy trùng ngay sau khi nhân bản;
  admin tự bật lại sau khi kiểm tra/chỉnh đúng ý (xem
  `etl/routes/admin/syncJobs.js`).
- **NGOẠI LỆ — "Nguồn dữ liệu" của API (`api.DataSources`, bản 14.97)**: KHÔNG copy
  `StoreCode`. 2 nguồn cùng mã siêu thị thì API ghi giá bán buôn chọn nhầm nơi; bản
  sao để trống mã siêu thị, admin tự điền.
- **NGOẠI LỆ BẮT BUỘC — bản ghi là ĐỐI TÁC/CONSUMER CÓ BÍ MẬT DÙNG XÁC THỰC
  LẪN NHAU** (vd `api.ApiConsumers` — "Đối tác API"): KHÔNG BAO GIỜ copy
  `ApiKeyHash`/`ClientSecretHash`/`HmacSecretEncrypted` — 2 đối tác dùng
  chung 1 bí mật là lỗ hổng bảo mật (đối tác A có thể giả danh đối tác B).
  Route `/duplicate` cho loại này PHẢI luân chuyển bí mật — chạy lại ĐÚNG
  logic sinh bí mật mới của route tạo (`POST /`)/luân chuyển (`POST
  /:id/rotate`), rồi trả về bí mật mới MỘT LẦN trong response (giống cơ chế
  "hiện bí mật 1 lần" đã có) để frontend hiện banner `RevealedCredentials`
  — xem `api-server/routes/admin/consumers.js` và
  `api-admin/src/pages/ConsumersPage.jsx`.

**Lý do**: nhiều kết nối/đối tác có cấu hình giống nhau gần như hoàn toàn
(cùng server/database/username/password, hoặc cùng cách xác thực) — gõ lại
thủ công vừa chậm vừa dễ gõ sai mật khẩu, mà hiện mật khẩu ra để copy thì
lộ bí mật qua màn hình/trình duyệt không cần thiết.

## Mọi modal (hộp thoại nổi) PHẢI render qua Portal — không viết `<div className="modal">` trực tiếp trong cây trang

**Theo yêu cầu người dùng (bản 10.8, phát hiện lỗi thật trên mobile — mở
etl-admin qua trình duyệt trong app (Zalo...)/WebView di động, modal "Gán
vai trò" hiện lệch/kẹt theo từng dòng bảng thay vì phủ toàn màn hình, không
thao tác được gì).**

**Nguyên nhân**: `.modal { position: fixed; inset: 0; }` (CSS dùng chung cả
3 app) đúng về mặt CSS, nhưng một số trình duyệt trong app (Zalo,
Facebook...)/WebView Android tính sai lại vị trí phần tử `position: fixed`
khi nó nằm LỒNG bên trong 1 khối có cuộn ngang (vd bảng dữ liệu
`.table-scroll` của `DataTable.jsx`) — dù về DOM, modal vốn chỉ là
SIBLING chứ không phải con của bảng. Cách sửa triệt để, không phụ thuộc
hành vi từng trình duyệt: đưa hẳn modal ra khỏi cây DOM của trang bằng
React Portal (`ReactDOM.createPortal` thẳng vào `document.body`).

Hạ tầng dùng chung đã có sẵn ở cả 3 app — `src/components/Modal.jsx`:

```jsx
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

export default function Modal({ children }) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // khoá cuộn nền lúc mở modal
    return () => { document.body.style.overflow = prevOverflow; };
  }, []);
  return createPortal(<div className="modal">{children}</div>, document.body);
}
```

Mọi modal MỚI (và mọi modal cũ đã sửa ở bản 10.8) PHẢI viết theo mẫu:

```jsx
import Modal from '../components/Modal'; // sửa path tương đối đúng theo vị trí file
...
{editingUser && (
  <Modal>
    <div className="modal-body">
      <h3>Sửa tài khoản — {editingUser.Username}</h3>
      ...
    </div>
  </Modal>
)}
```

Lưu ý:
- KHÔNG còn viết `<div className="modal">...</div>` trực tiếp trong JSX của
  trang — luôn thay bằng `<Modal>...</Modal>` (chỉ đổi thẻ bọc NGOÀI CÙNG,
  `<div className="modal-body">` bên trong giữ nguyên y hệt).
- CSS `.modal`/`.modal-body` trong `styles.css` GIỮ NGUYÊN không đổi — chỉ
  đổi NƠI RENDER (Portal), không đổi giao diện/kích thước. **NGOẠI LỆ duy
  nhất**: `.modal` PHẢI có `z-index: 100` (thêm ở bản 10.19 — xem lưu ý
  ngay dưới đây) — nếu copy mẫu `.modal`/`.modal-body` từ bản SAU 10.19,
  giữ nguyên dòng `z-index: 100` đó, KHÔNG xoá.
- `.modal` PHẢI có `z-index: 100` (bản 10.19, phát hiện lỗi thật khác trên
  mobile — modal "Gán quyền" ở trang "Vai trò" bị CHÍNH bảng dữ liệu phía
  sau xuyên thủng lên trên, dù đã render qua Portal đúng theo mục trên).
  Nguyên nhân KHÁC HẲN lỗi bản 10.8 (không phải do Portal) — Portal đã làm
  đúng, modal nằm đúng ở cuối `document.body`. Lỗi THẬT SỰ: `.modal` không
  khai `z-index` (= `auto`), trong khi 2 cột ghim cố định của `DataTable`
  khi cuộn ngang trên mobile (`.data-table__actions-cell`/
  `.data-table__sticky-start-cell`, xem mục "Cột ... ghim cố định bên
  phải" ở `DataTable.jsx`/`styles.css`) có `z-index: 1` RIÊNG. Theo ĐÚNG
  quy tắc CSS: phần tử có `z-index` CỤ THỂ (dù chỉ là số nhỏ như 1) LUÔN
  vẽ ĐÈ LÊN phần tử `z-index: auto`, BẤT KỂ thứ tự DOM/thời điểm render —
  nên 2 cột ghim của bảng DỮ LIỆU PHÍA SAU (vẫn đang hiển thị dưới lớp
  nền mờ của modal) xuyên thủng lên TRÊN modal, dù modal portal đúng vào
  cuối `<body>`. Sửa bằng cách thêm `z-index: 100` vào `.modal` (cao hơn
  MỌI z-index khác đã dùng trong cả 3 app — cao nhất trước đó là 60, xem
  `.toast`/`.sidebar`) — đảm bảo modal LUÔN vẽ trên cùng bất kể phần tử
  nào khác trên trang có khai z-index riêng.
- `document.body.style.overflow = 'hidden'` khi mở — nếu trang có NHIỀU
  modal lồng nhau mở cùng lúc (hiếm, nhưng có thể xảy ra), mỗi `Modal` tự
  lưu/khôi phục đúng giá trị `overflow` TRƯỚC KHI nó mở (không ghi đè nhau
  sai khi đóng theo đúng thứ tự ngược lại khi mở).

**Lý do**: tránh lặp lại đúng lỗi thật đã gặp (modal không thao tác được
trên mobile) ở bất kỳ modal MỚI nào làm thêm sau này — xây 1 lần, dùng lại
cho mọi modal của cả 3 app, không cần nhớ lại từng CSS quirk theo từng
trình duyệt/WebView.

## Tên hiển thị (siêu thị/mã hàng/ngành hàng/NCC...) PHẢI lấy từ đúng bảng danh mục nguồn — KHÔNG để NULL/mã trần

**Theo yêu cầu người dùng (bản 10.37, phát hiện lỗi thật — VIEW
`vw_DonDatHangChiNhanh` đã JOIN SẴN `dbo.SKU_DEF` từ bản 9.95 để lấy
`SKU_CODE`, nhưng cột `TenHang` vẫn để cứng `NULL` thay vì chọn luôn
`SKU_DEF.FULL_NAME_U` — ĐÃ CÓ SẴN trong bảng vừa JOIN, chỉ thiếu 1 dòng
SELECT. "Tên hiện mã trần" KHÔNG phải do tầng báo cáo đọc sai nguồn —
luôn do VIEW nguồn chưa JOIN/CHƯA CHỌN đúng cột tên từ bảng danh mục
thật, dù bảng đó NHIỀU KHI ĐÃ JOIN SẴN cho mục đích khác).

Khi viết/sửa VIEW nguồn (trên DSmart16) cho BẤT KỲ domain báo cáo mới
nào có cột hiển thị TÊN đi kèm MÃ (siêu thị, mã hàng, ngành hàng, nhà
cung cấp, kho...), PHẢI JOIN đúng bảng danh mục THẬT của DSMART và CHỌN
đúng cột tên Unicode (hậu tố `_U`, vd `FULL_NAME_U`/`DEPT_NAME_U`/
`SUPP_NAME_U` — cột KHÔNG `_U` thường lỗi font, xem các VIEW đã có) —
KHÔNG để NULL hay "tính sau ở tầng ứng dụng", theo đúng bảng tương ứng
đã xác nhận trong dự án:
- Siêu thị → bảng `etl.DiemStkMapping` ("Ánh xạ Điểm - STK_ID", quản lý
  qua etl-admin) — KHÔNG đọc tên thẳng từ VIEW/STOCK (mỗi mã kho có thể
  đổi qua các kỳ, chỉ bảng ánh xạ này biết tên CHUẨN hiện tại — xem
  `rp-server/lib/diemStkMapping.js`). Thiếu tên ở ĐÚNG 1 dòng ánh xạ
  (admin để trống "Tên siêu thị") → hiện rõ `"<mã> (chưa khai tên)"`
  (bản 10.36), KHÔNG hiện mã trần gây hiểu nhầm là lỗi đọc sai nguồn.
- Mã hàng → `dbo.SKU_DEF.FULL_NAME_U` (JOIN theo `SKU_ID`).
- Ngành hàng → `dbo.DEPTLIST.DEPT_NAME_U` (JOIN theo `DEPT_ID`, thường
  qua `SKU_DEF.DEPT_ID` vì `DEPT_ID` không có sẵn trực tiếp ở bảng giao
  dịch).
- Nhà cung cấp → `dbo.SUPPLIER.SUPP_NAME_U` (JOIN theo `SUPP_ID`).

Trước khi thêm 1 cột "Mã X"/"Tên X" mới vào VIEW, kiểm tra xem bảng danh
mục tương ứng ĐÃ JOIN SẴN trong VIEW đó chưa (rất có thể đã JOIN cho 1
cột KHÁC, như trường hợp `SKU_DEF` ở trên) — nếu đã JOIN, chỉ cần CHỌN
THÊM đúng cột tên, không JOIN lại/không cần bảng mới. Sau khi sửa VIEW,
LUÔN cần chạy lại script resync đầy đủ (đổi `UpdatedAtColumn`/watermark
về EPOCH cho đúng domain, vd `resyncDonDatHangWatermark.js --confirm`)
để dữ liệu LỊCH SỬ đã đồng bộ trước đó cũng được backfill tên mới — sửa
VIEW không tự cập nhật lại dữ liệu CŨ đã nằm trong `dwh.ReportFacts`.

**Lý do**: tránh lặp lại đúng lỗi thật đã gặp (tưởng là lỗi code đọc sai
nguồn, nhưng thực ra là VIEW nguồn bỏ sót 1 cột tên dù bảng danh mục đã
JOIN sẵn) ở bất kỳ domain/báo cáo MỚI nào làm thêm sau này.

## Mọi tài liệu API (cho đối tác ngoài hoặc triển khai nội bộ liên quan API) PHẢI lưu ở `deploy/api/`

**Theo yêu cầu người dùng (bản 11.14, áp dụng cho TOÀN BỘ tài liệu API đã
có VÀ MỌI tài liệu API làm thêm SAU NÀY)**.

Mọi tài liệu `.md`/`.docx` mô tả 1 API cho đối tác ngoài (hợp đồng
request/response, mã lỗi, xác thực...) hoặc tài liệu triển khai nội bộ
liên quan trực tiếp tới 1 API cụ thể (các bước DBA/IT cần làm để API đó
chạy được) PHẢI lưu trong thư mục `deploy/api/` — KHÔNG tạo mới ở gốc
repo. Đồng thời thêm 1 dòng vào bảng trong
`deploy/api/Mục lục tài liệu API.md` (File / Dùng cho / Gửi cho ai), ghi
rõ tài liệu đó dùng cho phần nào và gửi cho đối tác nào — tránh gửi
nhầm tài liệu (vd gửi bản có chi tiết nội bộ cho đối tác ngoài, hoặc gửi
tài liệu của API khác không liên quan).

Mọi chỗ trong code/tài liệu khác TRỎ SANG 1 tài liệu API (comment trong
`api-server`/`rp-server`/`etl`, các file `bc-*.md`, `hướng_dẫn_báo_cáo.md`...)
PHẢI ghi ĐÚNG đường dẫn đầy đủ `deploy/api/<tên file>.md`, không ghi tên
file trần (dễ nhầm là ở gốc repo).

**KHÔNG áp dụng hồi tố** cho các tham chiếu đã có SẴN trong `VERSION.md`
và các file nhật ký/hướng dẫn triển khai LỊCH SỬ trong `deploy/` (vd
`Nhật ký triển khai (từ bản 8.31).md`, `Cập nhật bản X.Y — ....md`,
`Hướng dẫn triển khai gộp — bản X đến Y.md`) — đây là bản ghi ĐÓNG BĂNG
tại đúng thời điểm đã triển khai (lúc đó tài liệu thật sự nằm ở gốc
repo), KHÔNG sửa lại lịch sử. Chỉ áp dụng cho code/tài liệu ĐANG SỐNG
(vẫn được đọc/dùng để hiểu hệ thống HIỆN TẠI).

**Lý do**: tài liệu API dùng để gửi đối tác ngoài cần tách biệt rõ khỏi
hàng trăm file `.md` khác ở gốc repo (vd file hướng dẫn từng báo cáo nội
bộ) — gom 1 chỗ + có mục lục ghi rõ mục đích từng file giúp dễ tìm đúng
tài liệu cần gửi, tránh lẫn lộn/gửi nhầm đối tác.

## Mọi lần triển khai code PHẢI qua 1 agent ĐỘC LẬP review trước khi báo "sẵn sàng merge"

**Theo yêu cầu người dùng (28/11/2026, sau khi phát hiện 1 bug rò rỉ ra
production ở bản 11.52 — lỗi logic đơn giản lẽ ra phải bắt được trước khi
merge, nhưng Claude tự viết tự kiểm, không ai review lại) — áp dụng cho
TOÀN BỘ lần triển khai code từ nay về sau, không chỉ các bản đã gây lỗi.**

Trước khi báo người dùng "xong, sẵn sàng merge" cho BẤT KỲ thay đổi code
nào (sửa bug, tính năng mới, refactor...), PHẢI:
1. Chạy review bằng 1 agent ĐỘC LẬP (không phải chính phiên Claude vừa
   viết code đó tự đọc lại — dùng skill `/code-review`, agent review
   không mang theo bối cảnh/thiên kiến của phiên vừa viết) trên đúng diff
   vừa tạo ra.
2. Nếu review phát hiện lỗi THẬT (không phải nit/style) — SỬA NGAY, KHÔNG
   chỉ báo cáo rồi dừng chờ người dùng quyết định có sửa hay không.
3. Chạy lại review sau khi sửa, lặp lại cho tới khi KHÔNG còn lỗi thật
   nào — CHỈ SAU ĐÓ mới báo người dùng là sẵn sàng merge.

**Lý do**: người dùng xác nhận việc đang làm có đặc điểm giống "vibe
code" ở điểm người dùng không đọc lại code, chỉ kiểm tra qua hành vi chạy
thật trên production — rủi ro thật đã xảy ra (bug bản 11.52 lọt ra tới
khi người dùng tự phát hiện). Thêm 1 lớp review độc lập trước khi merge
giúp bắt lỗi SỚM HƠN, ngay trong phiên làm việc, thay vì đợi người dùng
phát hiện ở production.

## Bất kỳ thao tác nào ảnh hưởng dữ liệu LỊCH SỬ của domain `doanhthu_chinhanh`/`giaodich_chinhanh` (4 báo cáo "Doanh thu cuối ngày") PHẢI CẢNH BÁO RÕ RÀNG trước, KHÔNG được để người dùng tự chạy như 1 bước deploy thường

**Theo yêu cầu người dùng (01/12/2026, sau sự cố thật trên production) —
nguyên văn: "sau này bạn đụng đến doanh thu, giao dịch lịch sử của 4 bc
doanh thu cuối ngày bạn phải gửi cảnh báo cho mình nhé và ko nên đụng đến
nhé, bạn làm như này là không đúng khi chạy prod rồi".**

**Sự cố xảy ra**: hướng dẫn triển khai bản 11.68 liệt kê
`node etl/scripts/resyncDoanhThuChinhanh.js --confirm`/
`resyncGiaodichChinhanh.js --confirm` ở mục "Nếu cần số liệu chiến dịch
CŨ hơn 40 ngày ngay lập tức" — dù đã ghi chú "NẶNG, có thể mất vài giờ,
tạm trống số liệu nhiều báo cáo khác trong lúc chạy", cách trình bày vẫn
đọc như 1 BƯỚC TUỲ CHỌN bình thường trong quy trình deploy — người dùng
chạy luôn trên production, 2 script này XOÁ TOÀN BỘ dữ liệu domain rồi
đặt lại watermark về EPOCH để quét lại từ đầu (~93 tháng dữ liệu lịch
sử), khiến "Cùng kỳ năm trước"/"Tỷ lệ % LFL" của CẢ 4 báo cáo "Doanh thu
cuối ngày" (đọc TRỰC TIẾP domain này qua `dateOffsetYears: -1`) TRỐNG
HOÀN TOÀN trên production trong lúc job "Lịch sử (DSMART16_EOM)" quét lại
— ảnh hưởng thật, không phải giả định.

**BẮT BUỘC từ nay về sau**, với MỌI thao tác (script/SQL/hướng dẫn triển
khai) có khả năng:
- XOÁ hoặc reset watermark dữ liệu đã đồng bộ của domain
  `doanhthu_chinhanh`/`giaodich_chinhanh`/`doanhthu_chinhanh_thanhvien`/
  `giaodich_chinhanh_thanhvien` (nguồn của 4 báo cáo "Doanh thu cuối
  ngày" — HCRC/LĐTĐ × gốc/Thành viên), HOẶC
- Bất kỳ domain/VIEW/job nào khác người dùng xác nhận là "lịch sử" quan
  trọng tương tự:

1. **KHÔNG liệt kê lệnh đó như 1 bước deploy bình thường trong hướng dẫn
   triển khai** (dù có ghi "tuỳ chọn"/"nếu cần") — PHẢI tách riêng thành
   1 CẢNH BÁO RÕ RÀNG, nổi bật, giải thích ĐÚNG hậu quả thật (báo cáo nào
   sẽ trống, trống bao lâu, ảnh hưởng gì) — KHÔNG để người dùng tự đọc
   lướt qua rồi chạy như bước thường.
2. **PHẢI hỏi xác nhận TRỰC TIẾP** (không chỉ ghi trong tài liệu) trước
   khi đề xuất/hướng dẫn chạy — nêu rõ thời điểm NÀO nên chạy (vd ngoài
   giờ cao điểm, báo trước cho người xem báo cáo) để giảm thiểu ảnh hưởng
   production.
3. **ƯU TIÊN KHÔNG đề xuất chạy lại toàn bộ lịch sử** nếu có cách khác ít
   rủi ro hơn đạt được mục đích (vd chỉ cần measure MỚI cho dữ liệu GẦN
   ĐÂY thì dùng `RescanLookbackDays`/resync phạm vi hẹp — xem các script
   `resync*Live.js` — thay vì resync toàn bộ lịch sử).

**Lý do**: dữ liệu lịch sử của 4 báo cáo "Doanh thu cuối ngày" là dữ liệu
NHẠY CẢM, đội Lãnh đạo Tập đoàn xem trực tiếp — mất dữ liệu dù chỉ TẠM
THỜI (vài giờ trong lúc resync) vẫn là sự cố thật trên production, không
được coi nhẹ như 1 bước deploy tuỳ chọn thông thường.

## Merge xong 1 bản PHẢI CHỦ ĐỘNG gửi NGAY hướng dẫn triển khai trong chat — không chỉ ghi vào VERSION.md/nhật ký rồi chờ hỏi

**Theo yêu cầu người dùng (05/12/2026, sau sự cố thật trên production) —
nguyên văn: "Sau bản nào up lên chạy cái gì bạn phải gửi hướng dẫn luôn
nhé."**

**Sự cố xảy ra**: bản 12.25 đổi schema (`app.Users` thêm cột
`StoreScopeManuallySet`). Hướng dẫn triển khai ĐÃ được viết đầy đủ, đúng
thứ tự trong `VERSION.md`/`deploy/Nhật ký triển khai (từ bản 8.31).md`
(bước 1: chạy `rp-db/schema.sql`, RỒI MỚI `git pull` + restart) — nhưng
Claude CHỈ báo "đã merge xong" trong chat mà KHÔNG chủ động dán kèm NGAY
các bước phải làm. Người dùng/IT đã `git pull` + `pm2 restart` TRƯỚC khi
chạy schema.sql (không mở file tài liệu để xem thứ tự) → code mới SELECT
cột `StoreScopeManuallySet` ngay lúc đăng nhập trong khi cột đó CHƯA tồn
tại trên CSDL → lỗi `Invalid column name` → **KHÔNG AI đăng nhập được**
trên production.

**BẮT BUỘC từ nay về sau**: NGAY SAU KHI merge xong 1 bản vào `main` (ở
CHÍNH câu trả lời báo "đã merge"), PHẢI dán kèm LUÔN trong chat — KHÔNG
chỉ nói "xem VERSION.md"/"xem nhật ký triển khai":
1. Bản này có cần đổi schema CSDL không — nếu có, ghi RÕ chạy file nào,
   trên CSDL nào, và **PHẢI làm TRƯỚC khi** `git pull`/restart (thứ tự
   sai là nguyên nhân sự cố 12.25 — SAI THỨ TỰ gây lỗi KHÔNG ĐĂNG NHẬP
   ĐƯỢC, nghiêm trọng hơn nhiều so với 1 tính năng lỗi).
2. Danh sách ĐẦY ĐỦ, THEO ĐÚNG THỨ TỰ các lệnh cần chạy (`git pull`, build
   frontend nếu có, `pm2 restart <tên service>` — ghi rõ RESTART SERVICE
   NÀO, không ghi chung chung "restart server").
3. Cách kiểm tra nhanh sau khi deploy xong (1-2 dòng, không cần đầy đủ
   như mục "Cách kiểm tra" trong file `bc-*.md`).
4. Có bước chạy VIEW/SQL thì ghi rõ ngay trong bước đó: tên VIEW/bảng, máy chủ (IP),
   CSDL, tên file và đường dẫn file, đồng thời gửi kèm file đó trong chat. Không ghi
   "chạy VIEW ở tin trước" (người dùng dặn 24/12/2026: *"nói rõ bước 1 chạy view nào
   nhé, tên là gì nhé, ở đâu"*).

Áp dụng cho MỌI lần merge từ nay về sau, kể cả bản "chỉ sửa code, không
đổi schema" (vẫn phải nói RÕ "không cần đổi schema, chỉ cần git pull +
restart <tên service>" — để người dùng KHÔNG phải tự đoán/tự mở file
nhật ký mới biết).

**Lý do**: tài liệu đầy đủ trong repo không có tác dụng nếu người triển
khai không mở ra đọc ĐÚNG LÚC — đặc biệt với thao tác CÓ THỨ TỰ BẮT BUỘC
(schema TRƯỚC code), sai thứ tự gây lỗi NGAY LẬP TỨC trên toàn bộ hệ
thống (không đăng nhập được = không ai dùng được gì), không phải lỗi cục
bộ 1 tính năng. Gửi hướng dẫn NGAY trong chat, không chờ được hỏi, là
cách duy nhất đảm bảo người triển khai thấy đúng thứ tự TRƯỚC khi bắt tay
vào làm.

## Báo cáo nào dùng dữ liệu "Chỉ tiêu" (target/KPI nhập tay) PHẢI diễn giải RÕ ở CẢ trang etl-admin lẫn file `bc-*.md`

**Theo yêu cầu người dùng (10/12/2026, sau khi xem demo bản 12.52 — trang
etl-admin tự hiện đúng báo cáo/cột theo từng `menuCode`)** — nguyên văn:
*"Quy định sau báo cáo nào cần chỉ tiêu thì diễn giải như thế này nhé và
trong report cũng cập nhật vào hướng dẫn chi tiết dễ hiểu nhé. Để người
xem báo cáo hiểu được bc ntn."*

Bất kỳ báo cáo MỚI nào đọc dữ liệu "Chỉ tiêu" (nhập tay qua 1 trang
`SalesTargetsPage.jsx` ở etl-admin, ghi vào `dwh.SalesTargets`, hoặc cơ
chế nhập tay tương tự làm sau này) PHẢI có ĐỦ CẢ 2 chỗ sau — thiếu 1
trong 2 coi như CHƯA xong việc "làm báo cáo mới":

1. **Trang etl-admin** — thêm 1 entry vào `PAGE_INFO` (xem
   `etl-admin/src/pages/SalesTargetsPage.jsx`, mẫu chuẩn bản 12.52) ghi
   rõ: (a) tên (các) báo cáo dùng số liệu nhập ở trang đó, (b) ĐÚNG định
   dạng/tên cột của file Excel áp dụng cho CHÍNH trang đó (không chép
   lại mọi định dạng của các trang khác) — người ĐANG NHẬP số liệu biết
   ngay đang làm cho báo cáo nào, cột nào bắt buộc/tuỳ chọn.
2. **File `bc-<reportId>.md` của báo cáo đó** — PHẢI có 1 đoạn ở gần mục
   "1. Báo cáo này làm gì" (không chỉ chôn trong mục "2. Nguồn dữ liệu"
   kỹ thuật) viết bằng NGÔN NGỮ DỄ HIỂU cho NGƯỜI XEM BÁO CÁO (không
   phải người viết code) — nêu RÕ: tên menu etl-admin cần vào để nhập
   Chỉ tiêu, và CÂU TRẢ LỜI cho câu hỏi "vì sao 1 dòng/kỳ hiện '—' hoặc
   số không như mong đợi ở cột Chỉ tiêu/% hoàn thành" (thường là "CHƯA ai
   nhập Chỉ tiêu cho đúng siêu thị/tháng đó" — không phải lỗi báo cáo).

Áp dụng từ nay về sau cho MỌI báo cáo mới có "Chỉ tiêu" — không bắt buộc
viết lại toàn bộ các báo cáo CŨ (đã có phần giải thích kỹ thuật riêng,
chỉ cần bổ sung thêm đoạn dễ hiểu ở mục 1 nếu CHƯA có khi có dịp sửa file
đó).

**Lý do**: 2 chỗ phục vụ 2 đối tượng KHÁC NHAU — trang etl-admin giúp
NGƯỜI NHẬP số liệu không gõ sai cột; đoạn dễ hiểu trong `bc-*.md` giúp
NGƯỜI XEM báo cáo (thường không biết etl-admin/code) tự hiểu được TẠI
SAO 1 ô trống/sai mà KHÔNG CẦN hỏi lại IT/Dev mỗi lần — thiếu 1 trong 2
vẫn để lại đúng khoảng trống đã phát hiện ở bản 12.52 (3 trang etl-admin
từng hoàn toàn không giải thích gì, và nhiều file `bc-*.md` chỉ giải
thích kỹ thuật cho dev, không có đoạn dễ hiểu cho người xem báo cáo).

## Mọi domain/báo cáo mới hoặc phát hiện nghiệp vụ mới ĐỀU PHẢI "training" cho "Hỏi đáp AI"

**Theo yêu cầu người dùng (bản 12.58, sau khi "Hỏi đáp AI" — lúc đó còn
tên "Báo cáo AI", đổi tên hiển thị ở bản 12.60 — được xây khung đầu
tiên)** — nguyên văn: *"Bạn nhớ training cho con AI này tất cả những
điều bạn đã làm nhé. Và tất cả những update sau này đều phải training cho
nó."*

"Hỏi đáp AI" (`rp-server/lib/aiReportAgent.js`) đọc kiến thức nghiệp vụ
qua `rp-server/lib/aiReportKnowledge.js:DOMAIN_DOCS` — bảng ánh xạ
domain → (các) file `bc-*.md`/tài liệu báo cáo đã có sẵn (đọc THẲNG nội
dung file đó lúc trả lời, KHÔNG chép lại nội dung vào nơi khác — tránh 2
nguồn sự thật lệch nhau). Vì vậy:

1. **Mọi domain MỚI có file `bc-*.md`/tài liệu riêng** (đã bắt buộc tạo
   theo đúng mục đầu file CLAUDE.md này) — PHẢI thêm NGAY 1 dòng vào
   `DOMAIN_DOCS` (`rp-server/lib/aiReportKnowledge.js`) trỏ domain đó sang
   đúng file vừa tạo — coi là CHƯA xong việc "làm báo cáo mới" nếu thiếu
   bước này, y hệt tinh thần các mục bắt buộc khác ở file này.
2. **Mọi domain MỚI có dữ liệu KHÁCH HÀNG CÁ NHÂN** (tên/SĐT/mã thẻ/mã
   khách hàng cụ thể — xem danh sách field đã xác nhận ở chú thích
   `PII_EXCLUDED_DOMAINS`) — PHẢI thêm NGAY vào `PII_EXCLUDED_DOMAINS`
   (CÙNG file) — "Hỏi đáp AI" chặn domain này ở TẦNG THỰC THI tool
   (`assertDomainAllowed()`), KHÔNG BAO GIỜ gửi dữ liệu khách hàng cá nhân
   ra Claude API, DÙ admin lỡ cấp quyền "Báo cáo tự do" cho domain đó vì
   mục đích khác.
3. **Mọi phát hiện nghiệp vụ mới** (quy tắc tính, giới hạn dữ liệu, lưu ý
   dễ hiểu nhầm — đúng loại nội dung đã ghi trong các file `bc-*.md`) —
   cập nhật đúng vào file `bc-*.md` tương ứng NHƯ BÌNH THƯỜNG (quy định đã
   có từ đầu file này) — "Hỏi đáp AI" tự động "biết" theo vì đọc thẳng
   file đó, KHÔNG cần sửa thêm ở đâu khác.

**Lý do**: tránh "Hỏi đáp AI" trả lời SAI/THIẾU bối cảnh nghiệp vụ dù số
liệu kỹ thuật đúng (vd không biết "B2B trong lẻ" cần ngưỡng riêng từng mã
hàng, không biết 1 cột đang cố ý để trống vì chờ điều kiện xác nhận...) —
và tránh rò rỉ dữ liệu khách hàng cá nhân ra dịch vụ AI bên ngoài một cách
âm thầm qua 1 domain KHÁC MỤC ĐÍCH đã được cấp quyền từ trước.

## Mọi báo cáo PHẢI hiện đúng trong "Hướng dẫn nghiệp vụ" trên rp-user — CHỈ cần đúng mục 17 `hướng_dẫn_báo_cáo.md`, KHÔNG sửa thêm nơi nào khác

**Theo yêu cầu người dùng (21/12/2026)** — nguyên văn: *"tất cả những cái
báo cáo được tổng hợp trong tài liệu báo cáo hệ thống này thì sẽ đẩy lên
cái phần hướng dẫn nghiệp vụ, chia từng cái loại báo cáo và có giải thích
chi tiết... quy tắc sau này tất cả những báo cáo mà có... công thức tính
như nào, rồi thông tin những cái cột mô tả như nào thì đều phải cập nhật
vào cái báo cáo tổng hợp này, và đồng thời cập nhật vào trên phần hướng
dẫn nghiệp vụ trên trang báo cáo."*

Trang "Hướng dẫn nghiệp vụ" (rp-user, menu `huong-dan-nghiep-vu`, dành
cho NGƯỜI XEM báo cáo, giải thích NGHIỆP VỤ; trang "Hướng dẫn" cũ đã bỏ ở
bản 14.66) liệt kê theo cây Nhóm lớn → Nhóm con → Báo cáo (ĐÚNG những báo cáo người
dùng ĐANG được cấp quyền xem, cùng dữ liệu/cách dựng cây với trang "Báo
cáo" — xem `rp-user/src/lib/reportGroupTree.js`) — bấm vào 1 báo cáo hiện
NGUYÊN VĂN nội dung file `bc-*.md` tương ứng, đọc TRỰC TIẾP từ đĩa qua
route `GET /api/reports/:reportId/business-doc`
(`rp-server/lib/reportBusinessDocs.js`), tra file cần đọc qua ĐÚNG bảng
"Danh mục báo cáo" ở **mục 17 của `hướng_dẫn_báo_cáo.md`** — KHÔNG chép
lại nội dung bc-*.md vào bất kỳ đâu khác, 1 NGUỒN SỰ THẬT DUY NHẤT (cùng
triết lý `DOMAIN_DOCS` của "Hỏi đáp AI" ở mục ngay trên, nhưng tra theo
ĐÚNG 1 ReportId thay vì theo domain).

**Vì vậy**: quy tắc "mọi báo cáo mới PHẢI có file `bc-*.md` riêng + thêm 1
dòng vào mục 17 `hướng_dẫn_báo_cáo.md`" (đã bắt buộc từ đầu file này, với
ĐẦY ĐỦ công thức/điều kiện/mô tả cột theo đúng mức chi tiết đã siết) nay
có thêm 1 LÝ DO NỮA để KHÔNG được bỏ sót, và là NƠI DUY NHẤT cần cập
nhật — thiếu dòng ở mục 17, hoặc file `bc-*.md` thiếu công thức/mô tả
cột, khiến báo cáo đó KHÔNG CHỈ thiếu tài liệu triển khai (tác dụng gốc
của quy định), mà còn khiến "Hướng dẫn nghiệp vụ" báo lỗi "Chưa có tài
liệu nghiệp vụ cho báo cáo này" (nếu thiếu dòng ở mục 17) hoặc hiện tài
liệu THIẾU chi tiết NGAY TRÊN GIAO DIỆN người dùng cuối — rủi ro bị NGƯỜI
XEM BÁO CÁO phát hiện ngay, không còn chỉ là rủi ro lúc dựng lại server
mới. **KHÔNG cần sửa thêm bất kỳ nơi nào khác** (không có mapping JS thứ
2 nào cần cập nhật cho tính năng này) — mục 17 đúng là file `bc-*.md`
đúng, "Hướng dẫn nghiệp vụ" tự đọc đúng ngay.

**Lý do**: tránh lặp lại đúng khoảng trống từng có với "Hỏi đáp AI"
(DOMAIN_DOCS) — 1 nơi cập nhật (mục 17 + file `bc-*.md` của nó), NHIỀU
nơi tự động hưởng lợi ("Hỏi đáp AI" + "Hướng dẫn nghiệp vụ" + tài liệu
triển khai gốc), không phải nhớ sửa N chỗ riêng biệt mỗi khi có báo cáo
mới hoặc đổi công thức báo cáo cũ.

## Mọi trang/nghiệp vụ mới ở etl-admin và api-admin PHẢI cập nhật "Hướng dẫn nghiệp vụ" của trang đó (bản 14.66)

**Theo yêu cầu người dùng (22/12/2026)** — nguyên văn: *"Tôi muốn bỏ mục hướng
dẫn này ở cả report, api và etl. Thêm api và etl giống như report mục Hướng dẫn
nghiệp vụ và luôn cập nhật khi có nghiệp vụ mới vào đây."*

Trang "Hướng dẫn nghiệp vụ" đọc thẳng file Markdown, sửa file là đủ, không sửa code:

| Trang | File phải cập nhật |
|---|---|
| etl-admin | `hướng_dẫn_nghiệp_vụ_etl.md` |
| api-admin | `deploy/api/hướng_dẫn_nghiệp_vụ_api.md` |
| rp-user | mục 17 `hướng_dẫn_báo_cáo.md` + file `bc-*.md` (mục ngay trên) |

Coi là CHƯA xong việc nếu thiếu bước này, trong CÙNG lần commit, khi:
1. Thêm trang mới (thêm mã vào `MENU_CATALOG`): thêm 1 mục `###` có dòng `Quyền xem:`.
2. Thêm API mới cho đối tác: thêm 1 mục ở nhóm "API cung cấp cho đối tác" và trỏ
   `Tài liệu:` sang file ở `deploy/api/`.
3. Đổi nghiệp vụ của trang đã có: cột file Excel, ý nghĩa cột, điều kiện, báo cáo
   nào dùng số liệu, giới hạn của API.

Viết cho NGƯỜI DÙNG trang đó, câu ngắn, không nói chuyện code. Chi tiết đã có ở
`bc-*.md` hoặc `deploy/api/` thì trỏ `Tài liệu:` sang, không chép lại. Khuôn của
file: đầu `etl/lib/businessGuide.js` (`api-server/lib/businessGuide.js` là bản
giống hệt, sửa thì sửa cả 2). Vai trò hệ thống mở trang sẽ thấy khung đỏ liệt kê
trang chưa có hướng dẫn và tài liệu trỏ sai — phải trống trước khi báo xong.

## Mọi báo cáo PHẢI có TIÊU ĐỀ hiện ngay trong sheet + ĐÚNG khoảng thời gian dữ liệu — không chỉ nằm ở tên menu/tên file

**Theo yêu cầu người dùng (12/12/2026, lúc giao việc báo cáo "Forecast
Post")** — nguyên văn: *"tất cả các báo cáo sau này đều phải có lấy trong
cái nội dung báo cáo đều phải có lấy thời gian như nào, có điền hết lên
nhé. Và tiêu đề báo cáo nào thì trong sheet báo cáo phải có tiêu đề đấy
nhé, làm thành quy tắc để không bị nhầm."*

Hạ tầng dùng chung đã có sẵn (xem `rp-server/lib/reportTitleDate.js`,
làm từ trước cho 1 số báo cáo — nay bắt buộc áp dụng cho MỌI báo cáo MỚI,
không chỉ các báo cáo đã áp dụng):

1. Khi khai báo báo cáo (`scripts/seed*Report*.js`), PHẢI đặt
   `exportTitle` có token `{ngayBaoCao}` — token này tự thay bằng ĐÚNG
   khoảng ngày người dùng đã chọn ở bộ lọc (hoặc mặc định hôm nay nếu
   không chọn gì), dùng CHUNG `resolveRequestedRange()` nên luôn khớp
   đúng số liệu thật đang hiển thị, không hardcode ngày:
   ```js
   exportTitle: `${TITLE} ({ngayBaoCao})`,
   ```
2. KHÔNG cần tự vẽ dòng tiêu đề — `rp-server/lib/exportExcel.js` TỰ ĐỘNG
   chèn `exportTitle` (đã thay `{ngayBaoCao}`) thành 1 dòng gộp ô (merge)
   ở ĐẦU mỗi sheet xuất Excel/PDF — chỉ cần khai đúng `exportTitle` là đủ,
   không phải sửa `exportExcel.js`.
3. Báo cáo có NHIỀU sheet (vd Recap + Chi tiết, hoặc nhiều nhóm siêu thị)
   — MỖI sheet đều phải có dòng tiêu đề này (không chỉ sheet đầu), nêu RÕ
   sheet đó là phần nào của báo cáo nếu tên khác với tiêu đề chung (vd
   `${TITLE} — Theo mã hàng ({ngayBaoCao})`).
4. Trang xem báo cáo trên web (rp-user) PHẢI hiện cùng thông tin khoảng
   ngày đang xem (đã có sẵn ở khung bộ lọc — không được ẩn/bỏ khi làm báo
   cáo mới).

**Từ bản 14.58 — code TỰ bảo đảm quy tắc này** (người dùng nhắc lại
22/12/2026 vì ASM và nhiều báo cáo vẫn thiếu): MỌI nơi hiện/xuất báo cáo
(web, Excel, PDF, xuất gộp, email, dashboard) PHẢI lấy tiêu đề + thời gian
qua `rp-server/lib/reportTitleDate.js:resolveReportHeading()`, KHÔNG tự
ghép tiêu đề. Hàm này luôn trả thời gian: khoảng ngày đang lọc (hoặc "Không
giới hạn ngày" nếu bỏ trống bộ lọc), rồi tới **"Số liệu cập nhật đến HH:mm
dd/mm/yyyy"** (người dùng yêu cầu 30/12/2026, bản 16.7: *"Tất cả báo cáo đều có
phần thông tin ngày lấy và thời gian cập nhật báo cáo đến"*). Giờ này do ETL ghi
theo từng job; nơi nào tự gọi `resolveReportHeading()` PHẢI truyền đủ
`updatedLabel` của kết quả. **Báo cáo mới có SourceType riêng PHẢI thêm 1 dòng
vào `rp-server/lib/reportDataSources.js`**, thiếu thì chỉ ghi được giờ lấy báo
cáo. Runner nhớ số liệu qua nhiều lần xem thì phải nhớ kèm giờ. **Tên file
xuất ra LUÔN kèm ngày dạng `dd.mm.yyyy`** (người dùng yêu cầu 22/12/2026):
khoảng ngày số liệu, hoặc ngày xuất nếu báo cáo không lọc ngày — dùng
`heading.fileTitle`, không tự ghép tên file. Runner lấy ngày KHÁC bộ lọc ngày
(theo chiến dịch, tuần, MTD...) PHẢI trả thêm `dataRange: {from, to}`. Báo cáo mới
có cách hiểu ngày riêng (theo tuần, theo chiến dịch, sheet khác nhau dùng
ngày khác nhau) thì runner tự trả `periodLabel` nói rõ. SourceType mới coi
"bỏ trống ngày" là hôm nay/toàn bộ PHẢI thêm vào đúng danh sách ở đầu file
đó. **Mọi nơi gửi file/email PHẢI lấy ĐỦ dòng** (người dùng yêu cầu 22/12/2026):
dùng `lib/reportRunner.js:runDefinitionForExport()`, KHÔNG gọi `runDefinition()`
kèm `pageSize` (sẽ cắt dòng); dựng file qua `lib/exportFile.js`. Runner tự tải
dữ liệu dùng trần chung `REPORT_ROW_SAFETY_CAP` (500.000 dòng từ bản 16.4), bị cắt thì PHẢI trả `rowLimit` (Chân dung khách hàng dùng trần riêng `BILL_EXPORT_CAP`, MTD theo siêu thị dùng `ROW_CAP`: 1.000.000 dòng).
PDF quá `exportFile.js:PDF_ROW_LIMIT` (50.000 dòng) thì báo người dùng xuất Excel, email thì tự gửi Excel (bản 14.95). (Mục 1 ở trên nói "mặc định hôm nay nếu không chọn gì" CHỈ đúng cho nhóm
báo cáo coi bỏ trống = hôm nay.) Ô dashboard có chọn ngày riêng vẫn tự ghi
ngày của ô đó.

**Lý do**: tránh người xem báo cáo (đặc biệt khi tải file Excel ra ngoài,
không còn mở trên web để thấy bộ lọc) hiểu NHẦM số liệu đang xem là của
khoảng thời gian khác — nhất là báo cáo tải về rồi chuyển tiếp qua
email/nhóm chat, người nhận không có cách nào biết số liệu ứng với ngày
nào nếu thiếu dòng tiêu đề này ngay trong file.

## Mọi báo cáo (TRỪ "Báo cáo tổng hợp doanh thu siêu thị" HCRC/LĐTĐ) PHẢI LOẠI TRỪ Kho — chỉ tính Mart/Minimart

**Theo yêu cầu người dùng (16/12/2026, lúc đang làm báo cáo Forecast
Post)** — nguyên văn: *"Báo cáo forecast post chỉ lấy số liệu của mart
và mini mart, không lấy kho nên bạn dựa vào dữ liệu ánh xạ stk để loại
trừ các kho đi nhé (chỉ có duy nhất báo cáo tổng hợp doanh thu siêu thị
(HCRC và LDTD) là lấy cả doanh thu kho. bạn lưu ý các báo cáo khác không
cho kho vào nhé, loại trừ kho đã được định nghĩa ở chỉ tiêu ánh xạ mã
STK rồi"*.

`etl.DiemStkMapping.LoaiChuoi` (quản lý qua etl-admin, trang "Ánh xạ
Điểm - STK_ID") đã khai RÕ loại hình từng Mã Điểm: `MART`/`MINIMART`/
`KHO` — Kho KHÔNG phải điểm bán lẻ, KHÔNG được tính vào BẤT KỲ báo cáo
nào xếp hạng/tổng hợp theo siêu thị, TRỪ ĐÚNG 1 NGOẠI LỆ đã xác nhận:
"Báo cáo tổng hợp doanh thu siêu thị (HCRC và LĐTĐ)" (báo cáo DUY NHẤT
được phép cộng cả doanh thu Kho — không áp dụng mục này cho báo cáo đó).

Áp dụng cho MỌI báo cáo MỚI làm từ nay về sau (và khi có dịp sửa báo cáo
CŨ): lọc theo `LoaiChuoi` của `etl.DiemStkMapping` ở ĐÚNG bước gắn STK_ID
→ Mã Điểm (KHÔNG lọc rải rác nhiều chỗ) — vd `lib/top200SaleRunner.js:
buildActiveStores()` (`if ((info.loaiChuoi || '').toUpperCase() ===
'KHO') continue;`) hoặc `lib/forecastPostCore.js:matchesChainTypeScope()`
(loại Kho VÔ ĐIỀU KIỆN, độc lập với mọi lớp lọc khác của báo cáo đó).

**Bản 14.67 đã rà hết báo cáo** (người dùng chốt 22/12/2026: *"Đặt hàng thì bạn giữ nguyên vì có nhập kho"*). Báo cáo
được tính Kho chỉ còn: 2 báo cáo tổng hợp doanh thu siêu thị và các báo cáo ĐẶT HÀNG/NHẬP HÀNG; "Báo cáo trạng thái mã hàng theo kho" vẫn liệt kê Kho. Cách loại Kho, dùng lại
hàm có sẵn ở `rp-server/lib/diemStkMapping.js`:
- Báo cáo `directDb` đọc thẳng domain: thêm domain vào `KHO_FIELD_BY_DOMAIN`, không cần sửa DefinitionJson.
- Runner riêng: `buildKhoStkIdSet()`/`loadKhoStkIds()` (gồm cả mã kho cũ và Kho đã khoá), hoặc `khoExclusionSql()` nếu
  lọc trong SQL. Dòng khai theo Mã Điểm (chỉ tiêu) thì dùng `buildKhoMaDiemSet()`.
- Ô chọn siêu thị: MỌI SourceType tự ẩn Kho. Chỉ báo cáo được tính Kho mới thêm vào `KHO_ALLOWED_SOURCE_TYPES`.
- "Báo cáo tự do" và "Hỏi đáp AI" cũng loại Kho, trừ dữ liệu đặt hàng/nhập hàng (`adhocReportEngine.js:khoConditions`).

**Lý do**: Kho (vd "Kho Trung tâm BRG"/"BRG Retail Center") không phải
điểm bán lẻ thật — lẫn doanh thu/tồn kho Kho vào các báo cáo xếp hạng/so
sánh SIÊU THỊ (Top 200 sale, Forecast Post...) làm sai lệch số liệu thật
của kênh bán lẻ, trong khi người xem báo cáo hiểu đó là số của siêu thị.

## Mọi báo cáo DOANH THU PHẢI xử lý cửa hàng đã đóng cửa qua `loadRevenueStores()` (bản 14.71)

**Theo yêu cầu người dùng (23/12/2026)**: khai nhóm "Cửa hàng đóng cửa" ở etl-admin theo **mã kho** (mã điểm bị dùng lại),
*"cộng doanh thu ở đấy cho tất cả báo cáo doanh thu. Còn nếu không chọn thì mặc định nó sẽ loại trừ"*, *"Chỉ áp dụng với siêu
thị đóng cửa thôi nhé"*.

Báo cáo doanh thu mới: lấy siêu thị qua `rp-server/lib/closedStores.js:loadRevenueStores()`, thêm SourceType/domain vào danh
sách ở đầu file đó. Đếm bill theo siêu thị thì phải qua `revenueDaysOf()` cùng file: ngày không có doanh thu theo mã kho mới thì không tính bill
(bản 14.87). Cách làm: `hướng_dẫn_báo_cáo.md` mục 16.2. Quy tắc nghiệp vụ: `bc-doanh-thu-tong-hop-hcrc.md` mục 1.

## Mọi báo cáo có NHIỀU SHEET nội bộ PHẢI có nút "Xuất gộp" (Excel + PDF) — khai ĐỦ CẢ 2 nơi, không chỉ backend

**Theo yêu cầu người dùng (19/12/2026, sau khi phát hiện báo cáo "ASM"
thiếu nút này trên production) — nguyên văn: "những cái báo cáo là
nhiều sheet đấy thì phải có phần xuất file nhiều sheet... ghi nhớ và
noted nhé." NHẮC LẠI, SIẾT RÕ hơn ngay sau đó: "tất cả những cái báo
cáo nó có nhiều sheet BẮT BUỘC phải có cái phần xuất ra nhiều sheet
nhé, CẢ PDF VÀ FILE EXCEL nhé." Áp dụng cho TOÀN BỘ báo cáo nhiều sheet
đã có VÀ MỌI báo cáo nhiều sheet làm thêm SAU NÀY — KHÔNG CÒN là tuỳ
chọn (xem đính chính ngay dưới, mục 2).

**Lỗi ĐÃ LẶP LẠI 4 LẦN** (Forecast Post bản 12.73, Top 200 Sale
15/12/2026, Truy xuất hàng hoá 18/12/2026, ASM 19/12/2026) — CÙNG 1
NGUYÊN NHÂN mỗi lần: cơ chế "Xuất gộp" cần khai Ở ĐỦ CẢ 2 NƠI ĐỘC LẬP
NHAU, và lần nào cũng chỉ khai 1 trong 2 rồi quên nơi còn lại:

1. **Backend** — `rp-server/routes/reports.js:MULTI_SHEET_SOURCE_TYPES`
   (map `SourceType` → `{getSheetOptions}`) — cho route
   `POST /:reportId/export-sheets` BIẾT cách chạy đủ các "sheet" nội bộ
   của ĐÚNG SourceType đó rồi gộp thành 1 file.
2. **Frontend** — `rp-user/src/modules/reports/ReportsPage.jsx:
   MULTI_SHEET_EXPORT_REPORT_IDS` (mảng `ReportId`) — QUYẾT ĐỊNH nút
   "Xuất Excel gộp tất cả sheet" VÀ "Xuất PDF gộp tất cả sheet" (CẢ 2
   nút cùng lúc, route `/export-sheets` nhận `format: 'excel'|'pdf'`) có
   HIỆN RA trên giao diện hay không. KHÔNG tự động suy ra từ SourceType
   — phải khai tường minh ĐÚNG `ReportId` ở đây.
   **ĐÍNH CHÍNH (19/12/2026, theo yêu cầu người dùng SIẾT LẠI — xem
   nguyên văn ở trên)**: TRƯỚC ĐÂY ghi "không phải báo cáo nào cũng BẮT
   BUỘC gộp" (dẫn chứng "PMH" tách lại thành nhiều báo cáo riêng ở bản
   11.58) — ĐÍNH CHÍNH LẠI: "PMH" tách thành NHIỀU BÁO CÁO RIÊNG (mỗi
   SourceType 1 `ReportId`, không còn khái niệm "nhiều sheet nội bộ"
   nữa — xem VERSION.md bản 11.58), KHÔNG PHẢI ví dụ "1 báo cáo nhiều
   sheet nhưng CỐ Ý không cho xuất gộp". Từ nay: **BẤT KỲ báo cáo nào
   CÒN giữ kiến trúc nhiều sheet nội bộ (chọn qua bộ lọc `sheet`, như
   Forecast Post/Top 200 Sale/ASM/BRG Weekly Post/Push Sale/Chân dung
   khách hàng/Doanh thu MTD kế hoạch/Truy xuất hàng hoá) ĐỀU BẮT BUỘC
   PHẢI có nút "Xuất gộp" — KHÔNG CÒN trường hợp cố ý bỏ qua nữa.**

Khai Backend mà QUÊN Frontend (đúng lỗi đã lặp lại 4 lần) → route
`/export-sheets` CHẠY ĐƯỢC THẬT qua API, nhưng người dùng KHÔNG BAO GIỜ
THẤY nút để bấm — lỗi ÂM THẦM, không có thông báo lỗi nào, chỉ phát
hiện khi người dùng tự để ý thiếu nút trên giao diện.

**BẮT BUỘC từ nay về sau**: bất kỳ báo cáo mới nào có NHIỀU SHEET nội bộ
chọn qua bộ lọc `sheet` (kiểu Forecast Post/Top 200 Sale/ASM...) **ĐỀU
PHẢI** (không còn "nếu muốn") khai ĐỦ CẢ 2 NƠI trên TRONG CÙNG 1 LẦN
COMMIT, không tách làm 2 lượt dễ quên — kể cả khi báo cáo đó CHỈ CÓ
ĐÚNG 2 sheet (như ASM). Trước khi báo "xong" bất kỳ báo cáo nhiều sheet
nào, tự kiểm tra: mở `grep -n "<SourceType>"
rp-server/routes/reports.js` VÀ `grep -n "<ReportId>"
rp-user/src/modules/reports/ReportsPage.jsx` — PHẢI thấy CẢ 2, thiếu 1
trong 2 là CHƯA xong. Đồng thời rà lại các báo cáo nhiều sheet ĐÃ CÓ
(nếu phát hiện báo cáo nào thiếu khi có dịp đụng tới) — SỬA NGAY, không
chờ người dùng phát hiện lần nữa.

**Lý do**: tránh lặp lại đúng lỗi đã xảy ra 4 lần — backend sẵn sàng
nhưng người dùng không thấy nút, tưởng tính năng chưa làm trong khi
thực ra chỉ thiếu đúng 1 dòng khai ở phía kia.

## Mọi báo cáo PHẲNG PHẢI giới hạn hiển thị 200 dòng trên web (1 HẰNG SỐ DUY NHẤT, không "tham chiếu" rải rác)

**Theo yêu cầu người dùng (19/12/2026, sau khi phát hiện báo cáo ASM hiện
tới 300+ dòng trên web không bị cắt dù đã có bộ lọc < 200)** — nguyên
văn: *"Quy tắc tất cả báo cáo mà lớn hơn 200 dòng thì chỉ hiện 200 dòng
thôi... Bạn đưa vào một cái hệ thống quy tắc đi, cái gì là quy tắc thì
không đổi, sao phải tham chiếu theo cái đấy mà xử lý."*

**Cơ chế** (đã có từ bản 11.30, SIẾT LẠI bản mới 19/12/2026) —
`rp-server/lib/reportCellFormat.js`:
- `REPORT_WEB_DISPLAY_CAP = 200` — HẰNG SỐ DUY NHẤT, đúng 1 nơi, quyết
  định số dòng tối đa hiện trên web cho MỌI báo cáo.
- `applyDisplayCap(rows, pagination, {entityLabel})` — hàm DÙNG CHUNG,
  LUÔN cắt đúng `REPORT_WEB_DISPLAY_CAP` dòng khi
  `pagination.capForDisplay === true` (cờ này CHỈ route `/run` gắn —
  KHÔNG áp dụng cho `/export`/email/dashboard/cảnh báo, các nơi đó luôn
  cần ĐỦ dữ liệu). **TỪ BẢN NÀY hàm KHÔNG còn đọc `pagination.pageSize`
  của nơi gọi nữa** — trước đây mỗi nơi gọi (`routes/reports.js` +
  4 file frontend `ReportsPage.jsx`/`DashboardTile.jsx`/
  `RealtimeReportTile.jsx`/`Top5ChartTile.jsx`) đều tự gửi
  `pageSize: 200` — ĐÚNG SỐ nhưng KHÔNG CÓ GÌ ép buộc, 1 nơi lỡ gửi/đổi
  số khác là sai ngay. Giờ các nơi gọi CHỈ cần truyền
  `capForDisplay: true`, KHÔNG cần (và không còn tác dụng) truyền đúng
  số 200 nữa.
- Xuất Excel/PDF LUÔN đầy đủ — cơ chế này KHÔNG áp dụng cho `/export`.

**BẮT BUỘC từ nay về sau**: bất kỳ báo cáo PHẲNG MỚI nào (không có dòng
`__isSectionHeader`/`__isSubtotal`/`__isGrandTotal`) PHẢI gọi
`applyDisplayCap()` ở bước CUỐI CÙNG trước khi trả `rows` về cho
`runDefinition()` — xem mẫu ở `lib/stockThresholdRunner.js`/
`lib/theKhachHangRunner.js`/`lib/topSellingZeroStockRunner.js`/
`lib/voucherThuHoiRunner.js` (gọi hàm dùng chung) hoặc
`lib/purchaseOrderRunner.js` (cắt trực tiếp bằng
`REPORT_WEB_DISPLAY_CAP`, dùng khi cần cộng dòng "Tổng cộng" DỰA TRÊN
dữ liệu ĐẦY ĐỦ trước khi cắt — xem `appendGrandTotal()`). **LỖI THẬT đã
xảy ra với ASM** (`lib/asmRunner.js:runAsmDetailSheet()`) — hàm runner
NHẬN đúng `pagination` từ `runAsmReport()` nhưng KHÔNG khai tham số thứ
3 nên ÂM THẦM bỏ qua, không cắt gì cả — khi thêm báo cáo mới, kiểm tra
kỹ hàm runner của ĐÚNG sheet phẳng đó có nhận và dùng đúng `pagination`
hay không, không chỉ kiểm tra route cha có truyền xuống hay chưa.

**Bản 16.4 (người dùng yêu cầu 30/12/2026: *"đảm bảo các bc đều hiển thị trên web giới hạn 200 và hiện tại có bao nhiêu dòng và cần xuất ra excel để lấy
đủ. Tôi muốn người dùng cần phải biết thông tin này"*)** — route `/run` đưa MỌI kết quả qua `rp-server/lib/webRows.js:limitForWeb()`:
- Trên bảng luôn có câu nhắc `rowNotice`: đang hiện bao nhiêu dòng, tổng bao nhiêu, bấm "Xuất Excel" để lấy đủ. Hiện đủ thì ghi "Có N dòng, đã hiện đủ".
- Báo cáo có dòng nhóm cũng cắt 200 dòng, vẫn giữ dòng Tổng cộng cuối. Không cắt báo cáo có biểu đồ và 4 báo cáo "Doanh thu cuối ngày" (`summaryCards`).
- Runner tự cắt dòng thì câu nhắc PHẢI dùng `reportCellFormat.js:rowCapWarning()`, không tự viết chữ.
- Báo cáo `directDb` xuất Excel từ 50.000 dòng thì vừa đọc vừa ghi file (`lib/largeExport.js`), lấy đủ, cứ 1.000.000 dòng sang sheet "Phần 2, 3...". Quá
  5.000.000 dòng thì báo người dùng chọn ít ngày hơn, không cắt bớt dòng.

**Lý do**: tránh lặp lại đúng lỗi đã xảy ra với ASM (báo cáo hiện hàng
trăm dòng trên web, chậm/nặng điện thoại) — và đảm bảo "quy tắc 200
dòng" là 1 GIÁ TRỊ CỐ ĐỊNH thật sự (đổi 1 nơi, áp dụng mọi báo cáo),
không phải 1 con số phải gõ đúng lặp lại ở nhiều nơi độc lập.

## Mọi trang nhập file PHẢI dùng chung quy tắc cập nhật/"Thay toàn bộ" (bản 14.62)

**Theo yêu cầu người dùng (22/12/2026)** — nguyên văn: *"Tất cả các báo cáo sẽ
có tùy chọn thay thế toàn bộ file mới, cập nhật các dòng có thông tin trùy lặp
(mặc định không thay thế không phải chọn)... Cột thiếu giữ nguyên giá trí
không làm gì khác."*

Trang nhập file Excel mới (hoặc sửa trang cũ) ở etl-admin PHẢI:
1. Dùng `etl-admin/src/components/ImportFileForm.jsx`, không tự viết form nhập
   file riêng. Mặc định KHÔNG chọn "Thay toàn bộ".
2. Route dùng `etl/lib/importPlan.js`: mặc định cập nhật dòng trùng + thêm dòng
   mới, giữ dòng không có trong file; file thiếu cột nào thì giữ giá trị cũ của
   cột đó (`missing`); "Thay toàn bộ" LUÔN hỏi lại qua `askReplaceConfirm()` và
   chặn khi file còn dòng lỗi (`replaceBlockedByErrors()`).
3. "Thay toàn bộ" thì danh sách đúng bằng file, kể cả file 1 dòng (quy tắc C2, bản 16.9). Chỉ giới hạn theo: tháng có trong file (chỉ tiêu tháng), chiến dịch
   đang mở, sheet có dòng, và siêu thị được giao của người nhập (`storeScope`).
4. Thêm trang vào bảng ở mục 16.1 của `hướng_dẫn_báo_cáo.md`.
5. **Dòng trùng khoá trong file (quy tắc C4, bản 14.81)**: giống hệt 100% thì bỏ bớt 1 dòng và báo lại; khác nội dung thì HỎI người nhập, không tự bỏ, không
   chặn cả file. Parser không tự bỏ dòng trùng, chỉ trả `rowNumber`. Trang mà mỗi khoá chỉ có 1 số: dùng `importPlan.js:duplicateChecker(req.body)`,
   gọi `question()` sau khi kiểm tra xong các lỗi khác. Chỉ "Ánh xạ Điểm - STK_ID" chặn cả file (`dropDuplicateRows()`).
6. Trang lưu được nhiều dòng cho 1 mã (Forecast Post, Weekly Post, Push Sale): hộp hỏi có thêm "nhập hết" (`duplicateQuestion(..., { canImportAll: true })`).
   Nhập hết thì ghép dòng file với dòng đang lưu theo Id (`forecastPostRows.js`, `promoSkuRows.js`), không theo mã + phạm vi; báo cáo tính hàng bán và tồn
   kho 1 lần cho mỗi mã. Khác đơn vị, hoặc mã tạm khác tên, là mặt hàng khác: nhập đủ, không hỏi.

**Lý do**: người dùng cần sửa 1 cột của file hàng nghìn dòng mà không sợ mất dữ
liệu đã nhập, và cần 1 cách nhập giống nhau ở mọi trang.
