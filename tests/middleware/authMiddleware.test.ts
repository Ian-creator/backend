import { NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthRequest, authenticate, authorize } from '../../src/middleware/authMiddleware';
import { createMockRes } from '../helpers/express';

const SECRET = 'test-secret';

const makeReq = (authorizationHeader?: string): AuthRequest =>
  ({
    header: (name: string) =>
      name === 'Authorization' ? authorizationHeader : undefined,
  } as unknown as AuthRequest);

describe('authenticate', () => {
  let next: NextFunction;

  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
    next = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    vi.restoreAllMocks();
  });

  it('rejects a request without an Authorization header', () => {
    const res = createMockRes();
    authenticate(makeReq(), res as never, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'No token, authorization denied' });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects an empty bearer token', () => {
    const res = createMockRes();
    authenticate(makeReq('Bearer '), res as never, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a malformed token', () => {
    const res = createMockRes();
    authenticate(makeReq('Bearer not-a-jwt'), res as never, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Token is not valid' });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a token signed with the wrong secret', () => {
    const token = jwt.sign({ id: '1', role: 'OFFICER', username: 'jane' }, 'other-secret');
    const res = createMockRes();
    authenticate(makeReq(`Bearer ${token}`), res as never, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects an expired token', () => {
    const token = jwt.sign({ id: '1', role: 'OFFICER', username: 'jane' }, SECRET, {
      expiresIn: '-1s',
    });
    const res = createMockRes();
    authenticate(makeReq(`Bearer ${token}`), res as never, next);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Token is not valid' });
  });

  it('attaches the decoded user and calls next for a valid token', () => {
    const token = jwt.sign({ id: 'u1', role: 'OFFICER', username: 'jane' }, SECRET);
    const req = makeReq(`Bearer ${token}`);
    const res = createMockRes();

    authenticate(req, res as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.user).toMatchObject({ id: 'u1', role: 'OFFICER', username: 'jane' });
    expect(res.statusCode).toBeNull();
  });

  it('falls back to the default secret when JWT_SECRET is unset', () => {
    delete process.env.JWT_SECRET;
    const token = jwt.sign({ id: 'u1', role: 'OFFICER', username: 'jane' }, 'secret');
    const req = makeReq(`Bearer ${token}`);
    const res = createMockRes();

    authenticate(req, res as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.user?.id).toBe('u1');
  });
});

describe('authorize', () => {
  let next: NextFunction;

  beforeEach(() => {
    next = vi.fn();
  });

  it('denies access when no user is attached to the request', () => {
    const res = createMockRes();
    authorize(['HR_OFFICER'])({} as AuthRequest, res as never, next);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access denied: Insufficient permissions' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows a user whose role is listed', () => {
    const res = createMockRes();
    const req = { user: { id: '1', role: 'HR_OFFICER', username: 'hr' } } as AuthRequest;

    authorize(['HR_OFFICER', 'EXECUTIVE'])(req, res as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(res.statusCode).toBeNull();
  });

  it('always allows SYSTEM_ADMINISTRATOR even when not listed', () => {
    const res = createMockRes();
    const req = {
      user: { id: '1', role: 'SYSTEM_ADMINISTRATOR', username: 'root' },
    } as AuthRequest;

    authorize(['HR_OFFICER'])(req, res as never, next);

    expect(next).toHaveBeenCalledOnce();
  });

  it('denies a user whose role is not listed', () => {
    const res = createMockRes();
    const req = { user: { id: '1', role: 'OFFICER', username: 'jane' } } as AuthRequest;

    authorize(['HR_OFFICER'])(req, res as never, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('denies every non-admin role when the allow list is empty', () => {
    const res = createMockRes();
    const req = { user: { id: '1', role: 'OFFICER', username: 'jane' } } as AuthRequest;

    authorize([])(req, res as never, next);

    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });
});
