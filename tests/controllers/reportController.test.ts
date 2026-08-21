import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAuditLogs,
  getDashboardStats,
  getEmployeeReport,
  getTeamStats,
} from '../../src/controllers/reportController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (
  overrides: Record<string, unknown> = {},
  user: Record<string, unknown> = {}
) => createMockReq({ ...overrides, user: { id: 'u1', role: 'SUPERVISOR', ...user } });

beforeEach(() => {
  resetPrismaMock();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getDashboardStats', () => {
  const stubCounts = () => {
    prismaMock.user.count.mockResolvedValue(12);
    prismaMock.department.count.mockResolvedValue(3);
    prismaMock.asset.count.mockResolvedValue(7);
    prismaMock.attendance.count.mockResolvedValue(5);
    prismaMock.fieldVisit.count.mockResolvedValue(2);
    prismaMock.auditLog.findMany.mockResolvedValue([{ id: 'log1' }]);
    prismaMock.attendance.groupBy.mockResolvedValue([{ timestamp: new Date(), _count: { id: 1 } }]);
  };

  it('aggregates the summary counters, recent logs and chart data', async () => {
    stubCounts();
    const res = createMockRes();

    await getDashboardStats(authedReq() as never, res as never);

    expect(res.body).toMatchObject({
      summary: {
        employees: 12,
        departments: 3,
        assets: 7,
        attendanceToday: 5,
        activeFieldVisits: 2,
      },
      recentLogs: [{ id: 'log1' }],
    });
  });

  it('returns only 5 recent logs for non-admin roles', async () => {
    stubCounts();

    await getDashboardStats(authedReq() as never, createMockRes() as never);

    expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5 }));
  });

  it('returns 50 recent logs for system administrators', async () => {
    stubCounts();

    await getDashboardStats(
      authedReq({}, { role: 'SYSTEM_ADMINISTRATOR' }) as never,
      createMockRes() as never
    );

    expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 50 }));
  });

  it('returns 500 when an aggregate query fails', async () => {
    stubCounts();
    prismaMock.department.count.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getDashboardStats(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch dashboard stats' });
  });
});

describe('getEmployeeReport', () => {
  it('applies the requested date range to both queries', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);

    await getEmployeeReport(
      authedReq({
        params: { userId: 'u2' },
        query: { start: '2024-01-01', end: '2024-01-31' },
      }) as never,
      createMockRes() as never
    );

    expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u2',
          timestamp: { gte: new Date('2024-01-01'), lte: new Date('2024-01-31') },
        },
      })
    );
    expect(prismaMock.fieldVisit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u2',
          startTime: { gte: new Date('2024-01-01'), lte: new Date('2024-01-31') },
        },
      })
    );
  });

  it('leaves the range open when no dates are supplied', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([{ id: 'a1' }]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([{ id: 'f1' }]);
    const res = createMockRes();

    await getEmployeeReport(authedReq({ params: { userId: 'u2' } }) as never, res as never);

    expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u2', timestamp: { gte: undefined, lte: undefined } },
      })
    );
    expect(res.body).toEqual({ attendance: [{ id: 'a1' }], fieldVisits: [{ id: 'f1' }] });
  });

  it('returns 500 when a query fails', async () => {
    prismaMock.attendance.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getEmployeeReport(authedReq({ params: { userId: 'u2' } }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to generate employee report' });
  });
});

describe('getTeamStats', () => {
  it('flags who is present and who is in the field', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'm1', fullName: 'A' },
      { id: 'm2', fullName: 'B' },
    ]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([{ userId: 'm2', user: { fullName: 'B' } }]);
    prismaMock.attendance.findMany.mockResolvedValue([{ userId: 'm1' }]);
    const res = createMockRes();

    await getTeamStats(authedReq() as never, res as never);

    const body = res.body as {
      members: Array<Record<string, unknown>>;
      stats: Record<string, number>;
    };
    expect(body.members[0]).toMatchObject({ id: 'm1', isPresent: true, isInField: false });
    expect(body.members[1]).toMatchObject({ id: 'm2', isPresent: false, isInField: true });
    expect(body.stats).toEqual({ total: 2, present: 1, inField: 1 });
  });

  it('scopes the team to direct reports for a supervisor', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    prismaMock.attendance.findMany.mockResolvedValue([]);

    await getTeamStats(authedReq() as never, createMockRes() as never);

    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { supervisorId: 'u1' } })
    );
  });

  it.each(['SYSTEM_ADMINISTRATOR', 'EXECUTIVE', 'HR_OFFICER'])(
    'covers the whole organisation for %s',
    async (role) => {
      prismaMock.user.findMany.mockResolvedValue([]);
      prismaMock.fieldVisit.findMany.mockResolvedValue([]);
      prismaMock.attendance.findMany.mockResolvedValue([]);

      await getTeamStats(authedReq({}, { role }) as never, createMockRes() as never);

      expect(prismaMock.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} })
      );
    }
  );

  it('returns 500 when a query fails', async () => {
    prismaMock.user.findMany.mockRejectedValue(new Error('db down'));
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    const res = createMockRes();

    await getTeamStats(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch team stats' });
  });
});

describe('getAuditLogs', () => {
  it('returns audit logs newest first', async () => {
    prismaMock.auditLog.findMany.mockResolvedValue([{ id: 'log1' }]);
    const res = createMockRes();

    await getAuditLogs(authedReq() as never, res as never);

    expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { timestamp: 'desc' } })
    );
    expect(res.body).toEqual([{ id: 'log1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.auditLog.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getAuditLogs(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch audit logs' });
  });
});
