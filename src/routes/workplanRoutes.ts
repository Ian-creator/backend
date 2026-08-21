import { Router } from 'express';
import { uploadWorkplan, getWorkplans } from '../controllers/workplanController';
import { authenticate } from '../middleware/authMiddleware';
import multer from 'multer';
import path from 'path';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowedMimeTypes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel'
    ];
    if (['.xlsx', '.xls'].includes(extension) && allowedMimeTypes.includes(file.mimetype)) {
      return callback(null, true);
    }
    return callback(new Error('Only .xlsx and .xls files are allowed'));
  }
});

router.use(authenticate);

router.post('/upload', upload.single('file'), uploadWorkplan);
router.get('/', getWorkplans);

export default router;
