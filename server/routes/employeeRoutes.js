import express from 'express';
import {
  getEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  toggleEmployeeStatus,
  deleteEmployee,
  registerFaceLock,
  removeFaceLock
} from '../controllers/employeeController.js';
import { protect, restrictTo } from '../middleware/authMiddleware.js';
import { employeeCreationLimiter } from '../middleware/rateLimiters.js';

const router = express.Router();

router.use(protect);

router.get('/', restrictTo('CEO', 'ADMIN', 'HR', 'TEAM_LEAD'), getEmployees);
router.get('/:id', restrictTo('CEO', 'ADMIN', 'HR', 'TEAM_LEAD'), getEmployeeById);
router.post('/', restrictTo('CEO', 'ADMIN', 'HR'), employeeCreationLimiter, createEmployee);
router.put('/:id', restrictTo('CEO', 'ADMIN', 'HR'), updateEmployee);
router.patch('/:id/status', restrictTo('CEO'), toggleEmployeeStatus);
router.delete('/:id', restrictTo('CEO'), deleteEmployee);
router.post('/:id/face-lock', restrictTo('CEO', 'ADMIN', 'HR'), registerFaceLock);
router.delete('/:id/face-lock', restrictTo('CEO'), removeFaceLock);

export default router;
