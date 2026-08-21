import { z } from 'zod';
import { Response } from 'express';

export const sendValidationError = <T>(
  result: z.SafeParseReturnType<unknown, T>,
  res: Response
): result is z.SafeParseError<unknown> => {
  if (result.success) return false;

  const message = result.error?.issues
    .map(issue => `${issue.path.join('.') || 'request'}: ${issue.message}`)
    .join('; ');
  res.status(400).json({ error: message || 'Invalid request data' });
  return true;
};
