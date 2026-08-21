import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addHoliday,
  autoUpdateHolidays,
  deleteHoliday,
  getHolidays,
} from '../../src/controllers/holidayController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (overrides: Record<string, unknown> = {}) =>
  createMockReq({ ...overrides, user: { id: 'hr1', role: 'HR_OFFICER' } });

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('getHolidays', () => {
  it('returns holidays ordered by date', async () => {
    prismaMock.holiday.findMany.mockResolvedValue([{ id: 'h1' }]);
    const res = createMockRes();

    await getHolidays(authedReq() as never, res as never);

    expect(prismaMock.holiday.findMany).toHaveBeenCalledWith({ orderBy: { date: 'asc' } });
    expect(res.body).toEqual([{ id: 'h1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.holiday.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getHolidays(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch holidays' });
  });
});

describe('addHoliday', () => {
  it('defaults the type to PUBLIC', async () => {
    prismaMock.holiday.create.mockResolvedValue({ id: 'h1' });
    const res = createMockRes();

    await addHoliday(
      authedReq({ body: { name: 'Eid', date: '2024-04-10' } }) as never,
      res as never
    );

    expect(prismaMock.holiday.create).toHaveBeenCalledWith({
      data: { name: 'Eid', date: new Date('2024-04-10'), type: 'PUBLIC' },
    });
    expect(res.statusCode).toBe(201);
  });

  it('keeps an explicit type and audits the addition', async () => {
    prismaMock.holiday.create.mockResolvedValue({ id: 'h1' });

    await addHoliday(
      authedReq({ body: { name: 'Company Day', date: '2024-06-01', type: 'COMPANY' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.holiday.create).toHaveBeenCalledWith({
      data: { name: 'Company Day', date: new Date('2024-06-01'), type: 'COMPANY' },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'ADD_HOLIDAY', targetId: 'h1' }),
    });
  });

  it('returns 500 when creation fails', async () => {
    prismaMock.holiday.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await addHoliday(authedReq({ body: { name: 'Eid', date: 'bad' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to add holiday' });
  });
});

describe('deleteHoliday', () => {
  it('deletes the holiday and returns 204', async () => {
    prismaMock.holiday.delete.mockResolvedValue({});
    const res = createMockRes();

    await deleteHoliday(authedReq({ params: { id: 'h1' } }) as never, res as never);

    expect(prismaMock.holiday.delete).toHaveBeenCalledWith({ where: { id: 'h1' } });
    expect(res.statusCode).toBe(204);
  });

  it('returns 500 when the delete fails', async () => {
    prismaMock.holiday.delete.mockRejectedValue(new Error('not found'));
    const res = createMockRes();

    await deleteHoliday(authedReq({ params: { id: 'h1' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to delete holiday' });
  });
});

describe('autoUpdateHolidays', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds every default holiday when none exist', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-07-01T00:00:00Z'));
    prismaMock.holiday.findFirst.mockResolvedValue(null);
    prismaMock.holiday.create.mockResolvedValue({ id: 'h' });
    const res = createMockRes();

    await autoUpdateHolidays(authedReq() as never, res as never);

    expect(prismaMock.holiday.create).toHaveBeenCalledTimes(5);
    expect(prismaMock.holiday.create).toHaveBeenCalledWith({
      data: { name: "New Year's Day", date: new Date('2024-01-01'), type: 'PUBLIC' },
    });
    expect(res.body).toEqual({
      message: 'Successfully updated holidays. Added 5 new holidays.',
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledOnce();
  });

  it('skips holidays that already exist and writes no audit log', async () => {
    prismaMock.holiday.findFirst.mockResolvedValue({ id: 'existing' });
    const res = createMockRes();

    await autoUpdateHolidays(authedReq() as never, res as never);

    expect(prismaMock.holiday.create).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      message: 'Successfully updated holidays. Added 0 new holidays.',
    });
  });

  it('returns 500 when the existence check fails', async () => {
    prismaMock.holiday.findFirst.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await autoUpdateHolidays(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to auto-update holidays' });
  });
});
