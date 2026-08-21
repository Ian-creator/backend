import { Router } from 'express';
import { getDashboardStats, getEmployeeReport, getTeamStats, getAuditLogs } from '../controllers/reportController';
import { authenticate, authorize } from '../middleware/authMiddleware';

const router = Router();

router.use(authenticate);

router.get('/dashboard', authorize(['HR_OFFICER', 'EXECUTIVE', 'MANAGER', 'IT_MANAGER']), getDashboardStats);
router.get('/employee/:userId', getEmployeeReport);
router.get('/team-stats', getTeamStats);
router.get('/logs', authorize(['HR_OFFICER']), getAuditLogs);

export default router;
