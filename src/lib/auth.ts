import { Request } from 'express';

export interface AuthUser {
  id: string;
  role: string;
  username: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export const getAuthenticatedUser = (req: AuthRequest): AuthUser => req.user!;
