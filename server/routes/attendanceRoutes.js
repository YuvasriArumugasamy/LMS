import express from 'express';
import crypto from 'crypto';
import {
  clockIn,
  clockOut,
  lunchOut,
  lunchIn,
  getTodayAttendance,
  getAttendanceLogs,
  updateAttendance,
  getLiveStatus,
  forceCheckOut
} from '../controllers/attendanceController.js';
import { protect, restrictTo } from '../middleware/authMiddleware.js';
import { attendanceLimiter } from '../middleware/rateLimiters.js';
import { runAutoCheckoutJob } from '../services/autoCheckoutService.js';

const router = express.Router();

// External scheduler endpoint; require a secret so anonymous callers cannot run jobs.
router.get('/auto-checkout-cron', async (req, res) => {
  const expectedSecret = process.env.CRON_SECRET;
  const suppliedSecret = req.get('x-cron-secret') || req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!expectedSecret) {
    return res.status(503).json({ status: 'error', message: 'Scheduled checkout is not configured.' });
  }
  const expectedBytes = Buffer.from(expectedSecret);
  const suppliedBytes = Buffer.from(suppliedSecret || '');
  if (expectedBytes.length !== suppliedBytes.length || !crypto.timingSafeEqual(expectedBytes, suppliedBytes)) {
    return res.status(401).json({ status: 'error', message: 'Unauthorized scheduler request.' });
  }

  try {
    await runAutoCheckoutJob();
    res.status(200).json({ status: 'success', message: 'Auto checkout executed.' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

router.use(protect);

router.post('/clock-in', attendanceLimiter, clockIn);
router.post('/clock-out', attendanceLimiter, clockOut);
router.post('/lunch-out', attendanceLimiter, lunchOut);
router.post('/lunch-in', attendanceLimiter, lunchIn);
router.get('/today', getTodayAttendance);
router.get('/logs', getAttendanceLogs);
router.get('/live-status', restrictTo('CEO', 'ADMIN', 'HR', 'TEAM_LEAD'), getLiveStatus);
router.post('/force-checkout/:userId', restrictTo('CEO', 'ADMIN', 'HR', 'TEAM_LEAD'), forceCheckOut);
router.patch('/:id', restrictTo('CEO', 'ADMIN', 'HR'), updateAttendance);
router.put('/:id', restrictTo('CEO', 'ADMIN', 'HR'), updateAttendance);

export default router;
