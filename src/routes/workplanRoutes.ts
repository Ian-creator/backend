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

const uploadFile = upload.single('file');
router.post('/upload', (req, res, next) => {
  uploadFile(req, res, error => {
    if (!error) return next();

    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File is too large; maximum size is 5 MB' });
    }

    if (error.message === 'Only .xlsx and .xls files are allowed') {
      return res.status(400).json({ error: 'Wrong file type; only .xlsx and .xls files are allowed' });
    }

    return next(error);
  });
}, uploadWorkplan);
router.get('/', getWorkplans);

export default router;
