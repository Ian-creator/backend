import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assignStaff,
  createProject,
  getProjects,
  removeStaff,
} from '../../src/controllers/projectController';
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
  prismaMock.notification.create.mockResolvedValue({});
});

describe('getProjects', () => {
  it('returns projects with department and assignment details', async () => {
    prismaMock.project.findMany.mockResolvedValue([{ id: 'p1' }]);
    const res = createMockRes();

    await getProjects(authedReq() as never, res as never);

    expect(prismaMock.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' } })
    );
    expect(res.body).toEqual([{ id: 'p1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.project.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getProjects(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch projects' });
  });
});

describe('createProject', () => {
  it('defaults the status to PLANNING and nulls missing dates', async () => {
    prismaMock.project.create.mockResolvedValue({ id: 'p1' });
    const res = createMockRes();

    await createProject(
      authedReq({ body: { name: 'Roads', description: 'desc', departmentId: 'd1' } }) as never,
      res as never
    );

    expect(prismaMock.project.create).toHaveBeenCalledWith({
      data: {
        name: 'Roads',
        description: 'desc',
        departmentId: 'd1',
        startDate: null,
        endDate: null,
        status: 'PLANNING',
      },
    });
    expect(res.statusCode).toBe(201);
  });

  it('parses supplied dates and keeps an explicit status', async () => {
    prismaMock.project.create.mockResolvedValue({ id: 'p1' });

    await createProject(
      authedReq({
        body: {
          name: 'Roads',
          startDate: '2024-01-01',
          endDate: '2024-06-30',
          status: 'ACTIVE',
        },
      }) as never,
      createMockRes() as never
    );

    expect(prismaMock.project.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        startDate: new Date('2024-01-01'),
        endDate: new Date('2024-06-30'),
        status: 'ACTIVE',
      }),
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'CREATE_PROJECT', targetId: 'p1' }),
    });
  });

  it('returns 500 when creation fails', async () => {
    prismaMock.project.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await createProject(authedReq({ body: { name: 'Roads' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to create project' });
  });
});

describe('assignStaff', () => {
  const body = { projectId: 'p1', userId: 'u2', role: 'Lead' };

  it('upserts the assignment and notifies the assignee', async () => {
    prismaMock.projectAssignment.upsert.mockResolvedValue({ id: 'pa1' });
    prismaMock.project.findUnique.mockResolvedValue({ id: 'p1', name: 'Roads' });
    const res = createMockRes();

    await assignStaff(authedReq({ body }) as never, res as never);

    expect(prismaMock.projectAssignment.upsert).toHaveBeenCalledWith({
      where: { projectId_userId: { projectId: 'p1', userId: 'u2' } },
      update: { role: 'Lead' },
      create: { projectId: 'p1', userId: 'u2', role: 'Lead' },
    });
    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u2',
        title: 'New Project Assignment',
        content: 'You have been assigned to the project: Roads as Lead.',
      }),
    });
    expect(res.body).toEqual({ id: 'pa1' });
  });

  it('falls back to "Member" when no role is given', async () => {
    prismaMock.projectAssignment.upsert.mockResolvedValue({ id: 'pa1' });
    prismaMock.project.findUnique.mockResolvedValue({ id: 'p1', name: 'Roads' });

    await assignStaff(
      authedReq({ body: { projectId: 'p1', userId: 'u2' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        content: 'You have been assigned to the project: Roads as Member.',
      }),
    });
  });

  it('returns 500 when the upsert fails', async () => {
    prismaMock.projectAssignment.upsert.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await assignStaff(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to assign staff' });
  });
});

describe('removeStaff', () => {
  it('deletes the assignment and returns 204', async () => {
    prismaMock.projectAssignment.delete.mockResolvedValue({});
    const res = createMockRes();

    await removeStaff(authedReq({ params: { id: 'pa1' } }) as never, res as never);

    expect(prismaMock.projectAssignment.delete).toHaveBeenCalledWith({ where: { id: 'pa1' } });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'REMOVE_PROJECT_STAFF', targetId: 'pa1' }),
    });
    expect(res.statusCode).toBe(204);
  });

  it('returns 500 when the delete fails', async () => {
    prismaMock.projectAssignment.delete.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await removeStaff(authedReq({ params: { id: 'pa1' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to remove staff from project' });
  });
});
