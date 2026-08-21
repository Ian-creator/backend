import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAttendanceHistory,
  getTeamAttendance,
  logFieldVisit,
  returnFromField,
  signIn,
} from '../../src/controllers/attendanceController';
import { OFFICE_LOCATION } from '../../src/utils/geofence';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const emit = vi.fn();
vi.mock('../../src/server', () => ({ io: { emit: (...args: unknown[]) => emit(...args) } }));

const authedReq = (body: Record<string, unknown>, user: Record<string, unknown> = {}) =>
  createMockReq({ body, user: { id: 'u1', role: 'OFFICER', username: 'jane', ...user } });

beforeEach(() => {
  resetPrismaMock();
  emit.mockReset();
  prismaMock.auditLog.create.mockResolvedValue({});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('signIn', () => {
  it('marks the sign-in verified when inside the office geofence', async () => {
    prismaMock.attendance.create.mockResolvedValue({ id: 'a1' });
    const res = createMockRes();

    await signIn(
      authedReq({ lat: OFFICE_LOCATION.lat, lon: OFFICE_LOCATION.lon }) as never,
      res as never
    );

    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({
      verified: true,
      message: 'Signed in successfully within office geofence.',
    });
  });

  it('still records the sign-in but flags it when outside the geofence', async () => {
    prismaMock.attendance.create.mockResolvedValue({ id: 'a1' });
    const res = createMockRes();

    await signIn(authedReq({ lat: 51.5074, lon: -0.1278 }) as never, res as never);

    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({
      verified: false,
      message: 'Signed in, but location outside office geofence.',
    });
  });

  it('defaults the method to manual and emits a realtime update', async () => {
    prismaMock.attendance.create.mockResolvedValue({ id: 'a1' });

    await signIn(authedReq({ lat: 0, lon: 0 }) as never, createMockRes() as never);

    expect(prismaMock.attendance.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'sign-in', lat: 0, long: 0, method: 'manual' },
    });
    expect(emit).toHaveBeenCalledWith('attendance_update', { userId: 'u1', type: 'sign-in' });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        action: 'SIGN_IN',
        targetTable: 'Attendance',
        targetId: 'a1',
        details: 'Employee signed in via manual',
      },
    });
  });

  it('keeps the client supplied method', async () => {
    prismaMock.attendance.create.mockResolvedValue({ id: 'a1' });

    await signIn(
      authedReq({ lat: 0, lon: 0, method: 'auto-wifi' }) as never,
      createMockRes() as never
    );

    expect(prismaMock.attendance.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'sign-in', lat: 0, long: 0, method: 'auto-wifi' },
    });
  });

  it('returns 500 when the attendance record cannot be created', async () => {
    prismaMock.attendance.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await signIn(authedReq({ lat: 0, lon: 0 }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to sign in' });
  });
});

describe('logFieldVisit', () => {
  it('creates a field visit for the authenticated user', async () => {
    prismaMock.fieldVisit.create.mockResolvedValue({ id: 'f1' });
    const res = createMockRes();

    await logFieldVisit(
      authedReq({ lat: 1, lon: 2, details: 'Site inspection' }) as never,
      res as never
    );

    expect(res.statusCode).toBe(201);
    expect(prismaMock.fieldVisit.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        startTime: expect.any(Date),
        lat: 1,
        long: 2,
        details: 'Site inspection',
      },
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'FIELD_VISIT_START', targetId: 'f1' }),
      })
    );
  });

  it('returns 500 when the field visit cannot be created', async () => {
    prismaMock.fieldVisit.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await logFieldVisit(authedReq({ lat: 1, lon: 2, details: 'x' }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to log field visit' });
  });
});

describe('returnFromField', () => {
  it('closes the open field visit and records the return event', async () => {
    prismaMock.fieldVisit.findFirst.mockResolvedValue({ id: 'f1' });
    prismaMock.fieldVisit.update.mockResolvedValue({ id: 'f1' });
    prismaMock.attendance.create.mockResolvedValue({ id: 'a2' });
    const res = createMockRes();

    await returnFromField(authedReq({ lat: 1, lon: 2 }) as never, res as never);

    expect(prismaMock.fieldVisit.update).toHaveBeenCalledWith({
      where: { id: 'f1' },
      data: { endTime: expect.any(Date) },
    });
    expect(prismaMock.attendance.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        type: 'return-from-field',
        lat: 1,
        long: 2,
        method: 'auto-wifi',
      },
    });
    expect(res.body).toMatchObject({ message: 'Returned from field successfully.' });
  });

  it('records the return even when there is no open field visit', async () => {
    prismaMock.fieldVisit.findFirst.mockResolvedValue(null);
    prismaMock.attendance.create.mockResolvedValue({ id: 'a2' });

    await returnFromField(authedReq({ lat: 1, lon: 2 }) as never, createMockRes() as never);

    expect(prismaMock.fieldVisit.update).not.toHaveBeenCalled();
    expect(prismaMock.attendance.create).toHaveBeenCalledOnce();
  });

  it('returns 500 when the lookup fails', async () => {
    prismaMock.fieldVisit.findFirst.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await returnFromField(authedReq({ lat: 1, lon: 2 }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to record return' });
  });
});

describe('getAttendanceHistory', () => {
  it('merges attendance and field visits sorted newest first', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([
      { id: 'a1', type: 'sign-in', timestamp: new Date('2024-01-02T08:00:00Z') },
    ]);
    prismaMock.fieldVisit.findMany.mockResolvedValue([
      {
        id: 'f1',
        startTime: new Date('2024-01-03T08:00:00Z'),
        endTime: new Date('2024-01-03T12:00:00Z'),
        lat: 1,
        long: 2,
        details: 'Visit',
      },
    ]);
    const res = createMockRes();

    await getAttendanceHistory(authedReq({}) as never, res as never);

    const body = res.body as Array<Record<string, unknown>>;
    expect(body).toHaveLength(2);
    expect(body[0]).toMatchObject({ id: 'f1', type: 'field-visit', details: 'Visit' });
    expect(body[1]).toMatchObject({ id: 'a1', type: 'sign-in' });
  });

  it('caps the combined history at 50 entries', async () => {
    prismaMock.attendance.findMany.mockResolvedValue(
      Array.from({ length: 30 }, (_, i) => ({
        id: `a${i}`,
        type: 'sign-in',
        timestamp: new Date(2024, 0, 1, i),
      }))
    );
    prismaMock.fieldVisit.findMany.mockResolvedValue(
      Array.from({ length: 30 }, (_, i) => ({
        id: `f${i}`,
        startTime: new Date(2024, 1, 1, i),
        endTime: null,
        lat: 0,
        long: 0,
        details: 'v',
      }))
    );
    const res = createMockRes();

    await getAttendanceHistory(authedReq({}) as never, res as never);

    expect(res.body as unknown[]).toHaveLength(50);
  });

  it('returns 500 when either query fails', async () => {
    prismaMock.attendance.findMany.mockRejectedValue(new Error('db down'));
    prismaMock.fieldVisit.findMany.mockResolvedValue([]);
    const res = createMockRes();

    await getAttendanceHistory(authedReq({}) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch history' });
  });
});

describe('getTeamAttendance', () => {
  it.each(['SYSTEM_ADMINISTRATOR', 'EXECUTIVE', 'HR_OFFICER'])(
    'queries all records for %s',
    async (role) => {
      prismaMock.attendance.findMany.mockResolvedValue([]);

      await getTeamAttendance(authedReq({}, { role }) as never, createMockRes() as never);

      expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} })
      );
    }
  );

  it('scopes records to direct reports for other roles', async () => {
    prismaMock.attendance.findMany.mockResolvedValue([]);

    await getTeamAttendance(
      authedReq({}, { role: 'SUPERVISOR', id: 'sup1' }) as never,
      createMockRes() as never
    );

    expect(prismaMock.attendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user: { supervisorId: 'sup1' } } })
    );
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.attendance.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getTeamAttendance(authedReq({}) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch team attendance' });
  });
});
