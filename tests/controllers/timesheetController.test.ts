import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTimesheet,
  getTimesheets,
  updateTimesheetStatus,
} from '../../src/controllers/timesheetController';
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
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getTimesheets', () => {
  it.each(['EMPLOYEE', 'ASSISTANT', 'OFFICER', 'SUPERVISOR', 'MANAGER'])(
    'scopes the query to the caller for role %s',
    async (role) => {
      prismaMock.timesheet.findMany.mockResolvedValue([]);

      await getTimesheets(authedReq({}, { role }) as never, createMockRes() as never);

      expect(prismaMock.timesheet.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'u1' } })
      );
    }
  );

  it('does not filter for privileged roles', async () => {
    prismaMock.timesheet.findMany.mockResolvedValue([]);

    await getTimesheets(
      authedReq({}, { role: 'SYSTEM_ADMINISTRATOR' }) as never,
      createMockRes() as never
    );

    expect(prismaMock.timesheet.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} })
    );
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.timesheet.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getTimesheets(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch timesheets' });
  });
});

describe('createTimesheet', () => {
  const period = { periodStart: '2024-01-01', periodEnd: '2024-01-02' };

  it('builds one daily entry per day in the period', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });
    const res = createMockRes();

    await createTimesheet(authedReq({ body: period }) as never, res as never);

    const content = prismaMock.timesheet.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(res.statusCode).toBe(201);
    expect(content).toHaveLength(2);
    expect(content[0]).toMatchObject({
      date: '2024-01-01',
      day: 'Monday',
      officeHours: 0,
      fieldHours: 0,
      totalHours: 0,
      activities: '',
    });
  });

  it('computes office hours from the span between first and last attendance event', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([
      { id: 'a1', timestamp: new Date('2024-01-01T08:00:00Z') },
      { id: 'a2', timestamp: new Date('2024-01-01T16:00:00Z') },
    ]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });

    await createTimesheet(
      authedReq({ body: { periodStart: '2024-01-01', periodEnd: '2024-01-01' } }) as never,
      createMockRes() as never
    );

    const content = prismaMock.timesheet.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(content[0]).toMatchObject({ officeHours: 8, totalHours: 8, activities: 'Office Work' });
  });

  it('uses the actual duration for a closed field visit', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([
      {
        id: 'f1',
        startTime: new Date('2024-01-01T09:00:00Z'),
        endTime: new Date('2024-01-01T12:00:00Z'),
        details: 'Site visit',
      },
    ]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });

    await createTimesheet(
      authedReq({ body: { periodStart: '2024-01-01', periodEnd: '2024-01-01' } }) as never,
      createMockRes() as never
    );

    const content = prismaMock.timesheet.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(content[0]).toMatchObject({ fieldHours: 3, totalHours: 3, activities: 'Site visit' });
  });

  it('defaults an unfinished field visit to two hours', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([
      {
        id: 'f1',
        startTime: new Date('2024-01-01T09:00:00Z'),
        endTime: null,
        details: 'Ongoing',
      },
    ]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });

    await createTimesheet(
      authedReq({ body: { periodStart: '2024-01-01', periodEnd: '2024-01-01' } }) as never,
      createMockRes() as never
    );

    const content = prismaMock.timesheet.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(content[0]).toMatchObject({ fieldHours: 2 });
  });

  it('auto-generates a comment with the total hours when none is supplied', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });

    await createTimesheet(authedReq({ body: period }) as never, createMockRes() as never);

    expect(prismaMock.timesheet.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u1',
          status: 'submitted',
          comments: 'Auto-generated from logs. Total hours: 0',
        }),
      })
    );
  });

  it('keeps a user supplied comment', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    prismaMock.timesheet.create.mockResolvedValue({ id: 't1' });

    await createTimesheet(
      authedReq({ body: { ...period, comments: 'Please review' } }) as never,
      createMockRes() as never
    );

    expect(prismaMock.timesheet.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ comments: 'Please review' }),
      })
    );
  });

  it('returns 500 when the log queries fail', async () => {
    prismaMock.attendance.findMany.mockRejectedValue(new Error('db down'));
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    const res = createMockRes();

    await createTimesheet(authedReq({ body: period }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to create timesheet' });
  });
});

describe('updateTimesheetStatus', () => {
  it('updates the status and records an audit log', async () => {
    prismaMock.timesheet.update.mockResolvedValue({ id: 't1', status: 'approved' });
    const res = createMockRes();

    await updateTimesheetStatus(
      authedReq({
        params: { id: 't1' },
        body: { status: 'approved', supervisorComment: 'Looks good' },
      }) as never,
      res as never
    );

    expect(prismaMock.timesheet.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: {
        status: 'approved',
        supervisorComment: 'Looks good',
        updatedAt: expect.any(Date),
      },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'UPDATE_TIMESHEET_STATUS', targetId: 't1' }),
    });
    expect(res.body).toEqual({ id: 't1', status: 'approved' });
  });

  it('returns 500 when the update fails', async () => {
    prismaMock.timesheet.update.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await updateTimesheetStatus(
      authedReq({ params: { id: 't1' }, body: { status: 'approved' } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to update timesheet' });
  });
});
