// routes/internal/voucherIssue.js — API NỘI BỘ cho trang "Phát voucher" và phần đối soát của hệ thống báo cáo (bản 17.0). Chỉ đọc. Không dành cho đối tác.
const express = require('express');
const { requireInternalSecret, internalAllowedIps } = require('../../lib/internalAuth');
const { lookupVoucher, lookupBills, listAppRedeemed } = require('../../lib/voucherIssueLookup');
const { ConfigError } = require('../../lib/voucherRedeemService');

const router = express.Router();
router.use(internalAllowedIps, requireInternalSecret);

const CODE_RE = /^[A-Za-z0-9]{4,30}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (res) => res.status(400).json({ error: 'Dữ liệu gửi sang không hợp lệ' });
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res, req.body || {}); } catch (err) { if (err instanceof ConfigError) res.status(503).json({ error: err.message }); else next(err); }
};

router.post('/voucher', handle(async (req, res, { code, exact }) => {
  if (!CODE_RE.test(code || '')) return bad(res);
  res.json(await lookupVoucher(code, exact === true));
}));

router.post('/bills', handle(async (req, res, { so, stkIds, from }) => {
  if (!CODE_RE.test(so || '') || !DAY_RE.test(from || '') || !Array.isArray(stkIds) || !stkIds.length || stkIds.length > 500 || !stkIds.every(s => typeof s === 'string')) return bad(res);
  res.json({ bills: await lookupBills({ so: so.toUpperCase(), stkIds, from }) });
}));

router.post('/app-redeemed', handle(async (req, res, { ranges, from }) => {
  if (!DAY_RE.test(from || '') || !Array.isArray(ranges) || ranges.length > 50 || !ranges.every(r => CODE_RE.test(r?.tu || '') && CODE_RE.test(r?.den || ''))) return bad(res);
  res.json({ vouchers: await listAppRedeemed({ ranges, from }) });
}));

module.exports = router;
