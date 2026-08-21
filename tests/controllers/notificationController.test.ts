import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearNotifications,
  getNotifications,
  markAsRead,
} from '../../src/controllers/notificationController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (overrides: Record<string, unknown> = {}) =>
  createMockReq({ ...overrides, user: { id: 'u1', role: 'OFFICER', username: 'jane' } });

beforeEach(() => {
  resetPrismaMock();
});

describe('getNotifications', () => {
  it('returns the 20 most recent notifications for the caller', async () => {
    prismaMock.notification.findMany.mockResolvedValue([{ id: 'n1' }]);
    const res = createMockRes();

    await getNotifications(authedReq() as never, res as never);

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    expect(res.body).toEqual([{ id: 'n1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.notification.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getNotifications(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch notifications' });
  });
});

describe('markAsRead', () => {
  it('flags the notification as read', async () => {
    prismaMock.notification.update.mockResolvedValue({ id: 'n1', read: true });
    const res = createMockRes();

    await markAsRead(authedReq({ params: { id: 'n1' } }) as never, res as never);

    expect(prismaMock.notification.update).toHaveBeenCalledWith({
      where: { id: 'n1' },
      data: { read: true },
    });
    expect(res.body).toEqual({ id: 'n1', read: true });
  });

  it('returns 500 when the update fails', async () => {
    prismaMock.notification.update.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await markAsRead(authedReq({ params: { id: 'n1' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to update notification' });
  });
});

describe('clearNotifications', () => {
  it('deletes every notification for the caller and returns 204', async () => {
    prismaMock.notification.deleteMany.mockResolvedValue({ count: 3 });
    const res = createMockRes();

    await clearNotifications(authedReq() as never, res as never);

    expect(prismaMock.notification.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(res.statusCode).toBe(204);
  });

  it('returns 500 when the delete fails', async () => {
    prismaMock.notification.deleteMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await clearNotifications(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to clear notifications' });
  });
});
