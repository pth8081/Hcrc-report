// routes/admin/businessGuide.js — Trang "Hướng dẫn nghiệp vụ", xem lib/businessGuide.js.
// MenuCode giữ 'huong-dan' (của trang "Hướng dẫn" cũ) để vai trò đã được cấp quyền không phải cấp lại.
const express = require('express');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess } = require('../../lib/adminPermissions');
const { getGuideForContext, getGuideDoc } = require('../../lib/businessGuide');
const { MENU_CATALOG } = require('./roles');

const GUIDE_FILE = 'deploy/api/hướng_dẫn_nghiệp_vụ_api.md';
const router = express.Router();
router.use(requireAdminAuth, requireMenuAccess('huong-dan'));

router.get('/', async (req, res, next) => {
  try {
    res.json(await getGuideForContext(GUIDE_FILE, req.adminContext, MENU_CATALOG));
  } catch (err) { next(err); }
});

router.get('/doc', async (req, res, next) => {
  try {
    const doc = await getGuideDoc(GUIDE_FILE, req.adminContext, String(req.query.ref || ''));
    if (!doc) return res.status(404).json({ error: 'Không tìm thấy tài liệu này' });
    res.json(doc);
  } catch (err) { next(err); }
});

module.exports = router;
