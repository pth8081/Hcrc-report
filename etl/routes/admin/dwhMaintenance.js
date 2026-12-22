// Trang "Bảo trì DWH": lịch sử job bảo trì index HCRC_DWH (jobs/dwhIndexMaintenance.js)
// + nút "Chạy ngay" (dùng ĐÚNG job ban đêm: chỉ REORGANIZE, không khoá bảng).
const express = require('express');
const { assertConfigured } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess, requireMenuEdit } = require('../../lib/adminPermissions');
const { loadRuns, loadSteps, describeDailySchedule, findMissedRun } = require('../../lib/dwhMaintenanceHistory');
const { startManualMaintenance, MAINTENANCE_CRON } = require('../../jobs/dwhIndexMaintenance');
const { logAction } = require('../../lib/auditLog');

const router = express.Router();
router.use(requireAdminAuth, requireMenuAccess('dwh-maintenance'));

function findConfigError() {
  try {
    assertConfigured('DWH_INDEX_MAINTAINER');
    return null;
  } catch (err) {
    return err.message;
  }
}

router.get('/', async (req, res, next) => {
  try {
    const runs = await loadRuns();
    const schedule = describeDailySchedule(MAINTENANCE_CRON);
    res.json({
      runs,
      cronExpression: MAINTENANCE_CRON,
      nextRunAt: schedule ? schedule.nextRunAt : null,
      missedRunAt: findMissedRun(runs, schedule),
      configError: findConfigError()
    });
  } catch (err) {
    if (err.number === 208) { // Invalid object name
      return res.status(500).json({ error: 'Chưa có bảng lịch sử bảo trì — chạy etl-db/schema.sql trên CSDL HCRC_ETL rồi tải lại trang.' });
    }
    next(err);
  }
});

router.get('/runs/:id/steps', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Mã lượt chạy không hợp lệ' });
    res.json(await loadSteps(id));
  } catch (err) { next(err); }
});

router.post('/run-now', requireMenuEdit('dwh-maintenance'), async (req, res) => {
  try {
    await startManualMaintenance(req.admin.username);
    await logAction(req, { module: 'Bảo trì DWH', actionType: 'CHAY_NGAY', description: 'Bấm chạy ngay bảo trì index HCRC_DWH' });
    res.json({ ok: true });
  } catch (err) {
    res.status(err.isAlreadyRunning ? 409 : 500).json({ error: err.message });
  }
});

module.exports = router;
