import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { login } from '../../src/controllers/authController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const activeUser = {
  id: 'u1',
  username: 'jane',
  passwordHash: 'hashed',
  role: 'OFFICER',
  fullName: 'Jane Doe',
  status: 'ACTIVE',
};

const loginReq = (body: Record<string, unknown> = {}) =>
  createMockReq({ body: { username: 'jane', password: 'pw', ...body }, ip: '10.0.0.1' });

describe('login', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    resetPrismaMock();
    prismaMock.loginLog.create.mockResolvedValue({});
    prismaMock.auditLog.create.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    vi.restoreAllMocks();
  });

  it('returns 401 without logging when the user does not exist', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const res = createMockRes();

    await login(loginReq() as never, res as never);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
    expect(prismaMock.loginLog.create).not.toHaveBeenCalled();
  });

  it.each(['SUSPENDED', 'TERMINATED'])('returns 403 for a %s account', async (status) => {
    prismaMock.user.findUnique.mockResolvedValue({ ...activeUser, status });
    const res = createMockRes();

    await login(loginReq() as never, res as never);

    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ error: expect.stringContaining('Access Denied') });
    expect(prismaMock.loginLog.create).toHaveBeenCalledWith({
      data: { username: 'jane', success: false, userId: 'u1', ipAddress: '10.0.0.1' },
    });
  });

  it('returns 401 and records a failed login when the password does not match', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser);
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => false as never);
    const res = createMockRes();

    await login(loginReq() as never, res as never);

    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
    expect(prismaMock.loginLog.create).toHaveBeenCalledWith({
      data: { username: 'jane', success: false, userId: 'u1', ipAddress: '10.0.0.1' },
    });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('returns a signed token and the user payload on success', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser);
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => true as never);
    const res = createMockRes();

    await login(loginReq() as never, res as never);

    const body = res.body as { token: string; user: Record<string, unknown> };
    expect(res.statusCode).toBeNull();
    expect(body.user).toEqual({
      id: 'u1',
      username: 'jane',
      role: 'OFFICER',
      fullName: 'Jane Doe',
      status: 'ACTIVE',
    });
    expect(jwt.verify(body.token, 'test-secret')).toMatchObject({
      id: 'u1',
      role: 'OFFICER',
      username: 'jane',
    });
  });

  it('records a successful login log and an audit entry on success', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser);
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => true as never);

    await login(loginReq() as never, createMockRes() as never);

    expect(prismaMock.loginLog.create).toHaveBeenCalledWith({
      data: { username: 'jane', success: true, userId: 'u1', ipAddress: '10.0.0.1' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        action: 'LOGIN',
        targetTable: 'User',
        targetId: 'u1',
        details: 'Logged in to the system',
      },
    });
  });

  it('returns 500 when the database lookup fails', async () => {
    prismaMock.user.findUnique.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await login(loginReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Server error' });
  });
});
