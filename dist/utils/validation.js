"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendValidationError = void 0;
const sendValidationError = (result, res) => {
    if (result.success)
        return false;
    const message = result.error?.issues
        .map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`)
        .join('; ');
    res.status(400).json({ error: message || 'Invalid request data' });
    return true;
};
exports.sendValidationError = sendValidationError;
