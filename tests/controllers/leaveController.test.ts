import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLeaveRequest,
  deleteLeaveRequest,
  getLeaveRequestsForManagement,
  getMyLeaveRequests,
  updateLeaveStatus,
} from '../../src/controllers/leaveController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (
  overrides: Record<string, unknown> = {},
  user: Record<string, unknown> = {}
) =>
  createMockReq({
    ...overrides,
    user: { id: 'u1', role: 'OFFICER', username: 'jane', ...user },
  });

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.notification.create.mockResolvedValue({});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('createLeaveRequest', () => {
  const body = {
    type: 'ANNUAL',
    startDate: '2024-03-01',
    endDate: '2024-03-05',
    reason: 'Holiday',
    supervisorId: 'sup1',
  };

  it('creates a PENDING request for the authenticated user', async () => {
    prismaMock.leaveRequest.create.mockResolvedValue({ id: 'l1' });
    const res = createMockRes();

    await createLeaveRequest(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(201);
    expect(prismaMock.leaveRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u1',
          supervisorId: 'sup1',
          type: 'ANNUAL',
          status: 'PENDING',
          startDate: new Date('2024-03-01'),
          endDate: new Date('2024-03-05'),
        }),
      })
    );
  });

  it('notifies the supervisor and writes an audit log', async () => {
    prismaMock.leaveRequest.create.mockResolvedValue({ id: 'l1' });

    await createLeaveRequest(authedReq({ body }) as never, createMockRes() as never);

    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'sup1',
        title: 'New Leave Request',
        type: 'info',
        content: expect.stringContaining('jane'),
      }),
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u1',
        action: 'CREATE_LEAVE_REQUEST',
        targetId: 'l1',
      }),
    });
  });

  it('returns 500 when creation fails', async () => {
    prismaMock.leaveRequest.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await createLeaveRequest(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to create leave request' });
  });
});

describe('getMyLeaveRequests', () => {
  it('returns only the requests belonging to the caller', async () => {
    prismaMock.leaveRequest.findMany.mockResolvedValue([{ id: 'l1' }]);
    const res = createMockRes();

    await getMyLeaveRequests(authedReq() as never, res as never);

    expect(prismaMock.leaveRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' } })
    );
    expect(res.body).toEqual([{ id: 'l1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.leaveRequest.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getMyLeaveRequests(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch leave requests' });
  });
});

describe('getLeaveRequestsForManagement', () => {
  it.each(['SUPERVISOR', 'MANAGER', 'OFFICER'])(
    'scopes results to the requests assigned to a %s',
    async (role) => {
      prismaMock.leaveRequest.findMany.mockResolvedValue([]);

      await getLeaveRequestsForManagement(
        authedReq({}, { role, id: 'sup1' }) as never,
        createMockRes() as never
      );

      expect(prismaMock.leaveRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { supervisorId: 'sup1' } })
      );
    }
  );

  it.each(['HR_OFFICER', 'SYSTEM_ADMINISTRATOR'])('returns every request for %s', async (role) => {
    prismaMock.leaveRequest.findMany.mockResolvedValue([]);

    await getLeaveRequestsForManagement(
      authedReq({}, { role }) as never,
      createMockRes() as never
    );

    expect(prismaMock.leaveRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} })
    );
  });

  it('denies access to unrelated roles', async () => {
    const res = createMockRes();

    await getLeaveRequestsForManagement(authedReq({}, { role: 'EMPLOYEE' }) as never, res as never);

    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({ error: 'Access denied' });
    expect(prismaMock.leaveRequest.findMany).not.toHaveBeenCalled();
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.leaveRequest.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getLeaveRequestsForManagement(
      authedReq({}, { role: 'HR_OFFICER' }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch management leave requests' });
  });
});

describe('updateLeaveStatus', () => {
  const existing = {
    id: 'l1',
    userId: 'u2',
    startDate: new Date('2024-03-01'),
    endDate: new Date('2024-03-05'),
    user: { username: 'john' },
  };

  it('returns 404 when the request does not exist', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue(null);
    const res = createMockRes();

    await updateLeaveStatus(
      authedReq({ params: { id: 'missing' }, body: { status: 'APPROVED' } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(404);
    expect(prismaMock.leaveRequest.update).not.toHaveBeenCalled();
  });

  it('notifies the requester with a success notification on approval', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue(existing);
    prismaMock.leaveRequest.update.mockResolvedValue({ id: 'l1', status: 'APPROVED' });
    const res = createMockRes();

    await updateLeaveStatus(
      authedReq({ params: { id: 'l1' }, body: { status: 'APPROVED' } }) as never,
      res as never
    );

    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u2',
        title: 'Leave Request APPROVED',
        type: 'success',
        content: expect.stringContaining('approved'),
      }),
    });
    expect(res.body).toEqual({ id: 'l1', status: 'APPROVED' });
  });

  it('uses an error notification when the request is rejected', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue(existing);
    prismaMock.leaveRequest.update.mockResolvedValue({ id: 'l1', status: 'REJECTED' });

    await updateLeaveStatus(
      authedReq({ params: { id: 'l1' }, body: { status: 'REJECTED' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'error' }),
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'UPDATE_LEAVE_STATUS',
        details: expect.stringContaining('john'),
      }),
    });
  });

  it('returns 500 when the update fails', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue(existing);
    prismaMock.leaveRequest.update.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await updateLeaveStatus(
      authedReq({ params: { id: 'l1' }, body: { status: 'APPROVED' } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to update leave status' });
  });
});

describe('deleteLeaveRequest', () => {
  it('returns 404 when the request is missing', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue(null);
    const res = createMockRes();

    await deleteLeaveRequest(authedReq({ params: { id: 'l1' } }) as never, res as never);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Request not found' });
  });

  it('lets the owner delete their own request', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue({ id: 'l1', userId: 'u1' });
    prismaMock.leaveRequest.delete.mockResolvedValue({});
    const res = createMockRes();

    await deleteLeaveRequest(authedReq({ params: { id: 'l1' } }) as never, res as never);

    expect(prismaMock.leaveRequest.delete).toHaveBeenCalledWith({ where: { id: 'l1' } });
    expect(res.statusCode).toBe(204);
  });

  it.each(['HR_OFFICER', 'SYSTEM_ADMINISTRATOR'])(
    'lets a %s delete someone else request',
    async (role) => {
      prismaMock.leaveRequest.findUnique.mockResolvedValue({ id: 'l1', userId: 'other' });
      prismaMock.leaveRequest.delete.mockResolvedValue({});
      const res = createMockRes();

      await deleteLeaveRequest(
        authedReq({ params: { id: 'l1' } }, { role }) as never,
        res as never
      );

      expect(res.statusCode).toBe(204);
    }
  );

  it('forbids deleting a request owned by another user', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue({ id: 'l1', userId: 'other' });
    const res = createMockRes();

    await deleteLeaveRequest(authedReq({ params: { id: 'l1' } }) as never, res as never);

    expect(res.statusCode).toBe(403);
    expect(prismaMock.leaveRequest.delete).not.toHaveBeenCalled();
  });

  it('returns 500 when the delete fails', async () => {
    prismaMock.leaveRequest.findUnique.mockResolvedValue({ id: 'l1', userId: 'u1' });
    prismaMock.leaveRequest.delete.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await deleteLeaveRequest(authedReq({ params: { id: 'l1' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to delete leave request' });
  });
});
