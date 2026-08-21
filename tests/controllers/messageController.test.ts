import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMessageDetails,
  getMessages,
  sendMessage,
} from '../../src/controllers/messageController';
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
  prismaMock.notification.create.mockResolvedValue({});
});

describe('getMessages', () => {
  it('returns messages where the caller is sender or receiver', async () => {
    prismaMock.message.findMany.mockResolvedValue([{ id: 'm1' }]);
    const res = createMockRes();

    await getMessages(authedReq() as never, res as never);

    expect(prismaMock.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ senderId: 'u1' }, { receiverId: 'u1' }] },
      })
    );
    expect(res.body).toEqual([{ id: 'm1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.message.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getMessages(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch messages' });
  });
});

describe('sendMessage', () => {
  const body = { receiverId: 'u2', subject: 'Report', body: 'Please review' };

  it('stores the message and notifies the receiver', async () => {
    prismaMock.message.create.mockResolvedValue({ id: 'm1' });
    const res = createMockRes();

    await sendMessage(authedReq({ body }) as never, res as never);

    expect(prismaMock.message.create).toHaveBeenCalledWith({
      data: { senderId: 'u1', receiverId: 'u2', subject: 'Report', body: 'Please review' },
    });
    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u2',
        title: 'New Message',
        type: 'info',
        content: 'You have received a new message from jane: Report',
      }),
    });
    expect(res.statusCode).toBe(201);
  });

  it('returns 500 when the message cannot be stored', async () => {
    prismaMock.message.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await sendMessage(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to send message' });
  });
});

describe('getMessageDetails', () => {
  it('returns 404 for an unknown message', async () => {
    prismaMock.message.findUnique.mockResolvedValue(null);
    const res = createMockRes();

    await getMessageDetails(authedReq({ params: { id: 'm1' } }) as never, res as never);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Message not found' });
  });

  it('marks an unread message as read when the receiver opens it', async () => {
    prismaMock.message.findUnique.mockResolvedValue({ id: 'm1', receiverId: 'u1', read: false });
    prismaMock.message.update.mockResolvedValue({});
    const res = createMockRes();

    await getMessageDetails(authedReq({ params: { id: 'm1' } }) as never, res as never);

    expect(prismaMock.message.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { read: true },
    });
    expect(res.body).toMatchObject({ id: 'm1' });
  });

  it('does not touch the read flag when it is already read', async () => {
    prismaMock.message.findUnique.mockResolvedValue({ id: 'm1', receiverId: 'u1', read: true });

    await getMessageDetails(
      authedReq({ params: { id: 'm1' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.message.update).not.toHaveBeenCalled();
  });

  it('does not mark the message read for the sender', async () => {
    prismaMock.message.findUnique.mockResolvedValue({ id: 'm1', receiverId: 'u2', read: false });

    await getMessageDetails(
      authedReq({ params: { id: 'm1' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.message.update).not.toHaveBeenCalled();
  });

  it('returns 500 when the lookup fails', async () => {
    prismaMock.message.findUnique.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getMessageDetails(authedReq({ params: { id: 'm1' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch message details' });
  });
});
