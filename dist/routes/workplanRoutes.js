"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const workplanController_1 = require("../controllers/workplanController");
const authMiddleware_1 = require("../middleware/authMiddleware");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const router = (0, express_1.Router)();
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
        const extension = path_1.default.extname(file.originalname).toLowerCase();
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
router.use(authMiddleware_1.authenticate);
const uploadFile = upload.single('file');
router.post('/upload', (req, res, next) => {
    uploadFile(req, res, error => {
        if (!error)
            return next();
        if (error instanceof multer_1.default.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'File is too large; maximum size is 5 MB' });
        }
        if (error.message === 'Only .xlsx and .xls files are allowed') {
            return res.status(400).json({ error: 'Wrong file type; only .xlsx and .xls files are allowed' });
        }
        return next(error);
    });
}, workplanController_1.uploadWorkplan);
router.get('/', workplanController_1.getWorkplans);
exports.default = router;
