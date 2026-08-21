import bcrypt from 'bcrypt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createEmployee,
  getEmployees,
  updateEmployeeStatus,
} from '../../src/controllers/hrController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (overrides: Record<string, unknown> = {}) =>
  createMockReq({ ...overrides, user: { id: 'hr1', role: 'HR_OFFICER' } });

const employeeBody = {
  username: 'john',
  password: 'pw',
  fullName: 'John Doe',
  jobTitle: 'Officer',
  nin: 'NIN-1',
  role: 'OFFICER',
  photoUrl: null,
};

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(bcrypt, 'hash').mockImplementation(async () => 'hashed' as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createEmployee', () => {
  it('hashes the password and defaults missing relations to null', async () => {
    prismaMock.user.create.mockResolvedValue({ id: 'u9' });
    const res = createMockRes();

    await createEmployee(authedReq({ body: employeeBody }) as never, res as never);

    expect(bcrypt.hash).toHaveBeenCalledWith('pw', 10);
    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        username: 'john',
        passwordHash: 'hashed',
        departmentId: null,
        supervisorId: null,
        status: 'ACTIVE',
      }),
    });
    expect(res.statusCode).toBe(201);
  });

  it('keeps supplied department and supervisor ids and audits creation', async () => {
    prismaMock.user.create.mockResolvedValue({ id: 'u9' });

    await createEmployee(
      authedReq({
        body: { ...employeeBody, departmentId: 'd1', supervisorId: 'sup1' },
      }) as never,
      createMockRes() as never
    );

    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ departmentId: 'd1', supervisorId: 'sup1' }),
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'hr1',
        action: 'CREATE_EMPLOYEE',
        targetId: 'u9',
        details: 'Created employee john',
      }),
    });
  });

  it('maps a unique constraint violation to a 400 naming the field', async () => {
    prismaMock.user.create.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['username'] } })
    );
    const res = createMockRes();

    await createEmployee(authedReq({ body: employeeBody }) as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'An employee with this username already exists.' });
  });

  it('handles a unique constraint violation without target metadata', async () => {
    prismaMock.user.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    const res = createMockRes();

    await createEmployee(authedReq({ body: employeeBody }) as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'An employee with this  already exists.' });
  });

  it('surfaces the error message on unexpected failures', async () => {
    prismaMock.user.create.mockRejectedValue(new Error('connection reset'));
    const res = createMockRes();

    await createEmployee(authedReq({ body: employeeBody }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'connection reset' });
  });
});

describe('updateEmployeeStatus', () => {
  it('updates the status and audits the change', async () => {
    prismaMock.user.update.mockResolvedValue({ id: 'u9', username: 'john' });
    const res = createMockRes();

    await updateEmployeeStatus(
      authedReq({ params: { id: 'u9' }, body: { status: 'SUSPENDED' } }) as never,
      res as never
    );

    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'u9' },
      data: { status: 'SUSPENDED' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'UPDATE_STATUS',
        details: 'Updated status of john to SUSPENDED',
      }),
    });
    expect(res.body).toEqual({ id: 'u9', username: 'john' });
  });

  it('returns 500 when the update fails', async () => {
    prismaMock.user.update.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await updateEmployeeStatus(
      authedReq({ params: { id: 'u9' }, body: { status: 'ACTIVE' } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to update status' });
  });
});

describe('getEmployees', () => {
  it('excludes system administrator records', async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: 'u9' }]);
    const res = createMockRes();

    await getEmployees(authedReq() as never, res as never);

    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { NOT: { role: 'SYSTEM_ADMINISTRATOR' } } })
    );
    expect(res.body).toEqual([{ id: 'u9' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.user.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getEmployees(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch employees' });
  });
});
