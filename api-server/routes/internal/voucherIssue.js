// routes/internal/voucherIssue.js — API NỘI BỘ cho phần đối soát phát voucher của hệ thống báo cáo (bản 17.0). Chỉ đọc. Không dành cho đối tác.
const express = require('express');
const { requireInternalSecret, internalAllowedIps } = require('../../lib/internalAuth');
const { listAppRedeemed } = require('../../lib/voucherIssueLookup');

const router = express.Router();
router.use(internalAllowedIps, requireInternalSecret);

const CODE_RE = /^[A-Za-z0-9]{4,30}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (res) => res.status(400).json({ error: 'Dữ liệu gửi sang không hợp lệ' });
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res, req.body || {}); } catch (err) { next(err); }
};

router.post('/app-redeemed', handle(async (req, res, { ranges, from }) => {
  if (!DAY_RE.test(from || '') || !Array.isArray(ranges) || ranges.length > 50 || !ranges.every(r => CODE_RE.test(r?.tu || '') && CODE_RE.test(r?.den || ''))) return bad(res);
  res.json({ vouchers: await listAppRedeemed({ ranges, from }) });
}));

module.exports = router;
