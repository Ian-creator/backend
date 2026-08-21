import { Response } from 'express';

export const handleControllerError = (res: Response, error: unknown, message: string) => {
  res.status(500).json({ error: message });
};
