import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    role: string;
    username: string;
  };
}

export const authenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'No token, authorization denied' });
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as { id: string; role: string; username: string };
    req.user = decoded;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ error: 'Token has expired' });
    }
    if (error instanceof jwt.JsonWebTokenError) {
      console.warn('Rejected request with invalid token:', error.message);
      return res.status(401).json({ error: 'Token is not valid' });
    }
    // Anything else is a server-side fault (e.g. misconfigured secret) and must
    // not be reported to the client as an authentication failure.
    return next(error);
  }
};

export const authorize = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(403).json({ error: 'Access denied: Insufficient permissions' });
    }

    if (req.user.role === 'SYSTEM_ADMINISTRATOR' || roles.includes(req.user.role)) {
      return next();
    }

    return res.status(403).json({ error: 'Access denied: Insufficient permissions' });
  };
};
