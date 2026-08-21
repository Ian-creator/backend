import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDepartment,
  getDepartments,
} from '../../src/controllers/departmentController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (overrides: Record<string, unknown> = {}) =>
  createMockReq({ ...overrides, user: { id: 'admin1', role: 'SYSTEM_ADMINISTRATOR' } });

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('createDepartment', () => {
  it('creates the department and audits the action', async () => {
    prismaMock.department.create.mockResolvedValue({ id: 'd1', name: 'Finance' });
    const res = createMockRes();

    await createDepartment(authedReq({ body: { name: 'Finance' } }) as never, res as never);

    expect(prismaMock.department.create).toHaveBeenCalledWith({ data: { name: 'Finance' } });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'admin1',
        action: 'CREATE_DEPARTMENT',
        targetId: 'd1',
        details: 'Created department Finance',
      }),
    });
    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ id: 'd1', name: 'Finance' });
  });

  it('returns 500 when creation fails (e.g. duplicate name)', async () => {
    prismaMock.department.create.mockRejectedValue(new Error('unique constraint'));
    const res = createMockRes();

    await createDepartment(authedReq({ body: { name: 'Finance' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to create department' });
  });
});

describe('getDepartments', () => {
  it('includes the user count for each department', async () => {
    prismaMock.department.findMany.mockResolvedValue([{ id: 'd1', _count: { users: 4 } }]);
    const res = createMockRes();

    await getDepartments(authedReq() as never, res as never);

    expect(prismaMock.department.findMany).toHaveBeenCalledWith({
      include: { _count: { select: { users: true } } },
    });
    expect(res.body).toEqual([{ id: 'd1', _count: { users: 4 } }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.department.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getDepartments(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch departments' });
  });
});
