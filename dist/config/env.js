"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.corsOrigin = exports.CORS_ORIGINS = exports.JWT_SECRET = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters long');
}
exports.JWT_SECRET = jwtSecret;
exports.CORS_ORIGINS = (process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean)
    : ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173']);
const corsOrigin = (origin, callback) => {
    if (!origin || exports.CORS_ORIGINS.includes(origin)) {
        return callback(null, true);
    }
    return callback(new Error('Origin not allowed'));
};
exports.corsOrigin = corsOrigin;
