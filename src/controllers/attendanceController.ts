import { PrismaClient } from '@prisma/client';
import { isWithinOffice } from '../utils/geofence';
import { io } from '../server';
import { asyncHandler } from '../utils/asyncHandler';
import { parseNumber } from '../utils/parse';

const prisma = new PrismaClient();

export const signIn = asyncHandler(async (req, res) => {
  const { method } = req.body;
  const lat = parseNumber(req.body.lat, 'lat');
  const lon = parseNumber(req.body.lon, 'lon');
  const userId = (req as any).user.id;

  // Check geofence
  const withinOffice = isWithinOffice(lat, lon);

  // In a real scenario, method "auto-wifi" would be triggered by a presence detection service
  // Here we trust the client's reported method for simulation purposes

  const attendance = await prisma.attendance.create({
    data: {
      userId,
      type: 'sign-in',
      lat,
      long: lon,
      method: method || 'manual',
    }
  });

  // Notify via Socket.IO for real-time dashboard updates. A broadcast failure
  // must not fail the sign-in that was already persisted.
  try {
    io.emit('attendance_update', { userId, type: 'sign-in' });
  } catch (error) {
    console.error('Failed to emit attendance_update:', error);
  }

  // Log the action
  await prisma.auditLog.create({
    data: {
      userId,
      action: 'SIGN_IN',
      targetTable: 'Attendance',
      targetId: attendance.id,
      details: `Employee signed in via ${method || 'manual'}`
    }
  });

  res.status(201).json({
    attendance,
    verified: withinOffice,
    message: withinOffice ? 'Signed in successfully within office geofence.' : 'Signed in, but location outside office geofence.'
  });
});

export const logFieldVisit = asyncHandler(async (req, res) => {
  const { details } = req.body;
  const lat = parseNumber(req.body.lat, 'lat');
  const lon = parseNumber(req.body.lon, 'lon');
  const userId = (req as any).user.id;

  const fieldVisit = await prisma.fieldVisit.create({
    data: {
      userId,
      startTime: new Date(),
      lat,
      long: lon,
      details
    }
  });

  await prisma.auditLog.create({
    data: {
      userId,
      action: 'FIELD_VISIT_START',
      targetTable: 'FieldVisit',
      targetId: fieldVisit.id,
      details: `Started field visit: ${details}`
    }
  });

  res.status(201).json(fieldVisit);
});

export const returnFromField = asyncHandler(async (req, res) => {
  const lat = parseNumber(req.body.lat, 'lat');
  const lon = parseNumber(req.body.lon, 'lon');
  const userId = (req as any).user.id;

  // 1. Close open field visit
  const activeVisit = await prisma.fieldVisit.findFirst({
    where: { userId, endTime: null },
    orderBy: { startTime: 'desc' }
  });

  if (activeVisit) {
    await prisma.fieldVisit.update({
      where: { id: activeVisit.id },
      data: { endTime: new Date() }
    });
  }

  // 2. Record return event
  const attendance = await prisma.attendance.create({
    data: {
      userId,
      type: 'return-from-field',
      lat,
      long: lon,
      method: 'auto-wifi'
    }
  });

  await prisma.auditLog.create({
    data: {
      userId,
      action: 'FIELD_VISIT_RETURN',
      targetTable: 'Attendance',
      targetId: attendance.id,
      details: `Returned from field visit`
    }
  });

  res.json({ attendance, message: 'Returned from field successfully.' });
});

export const getAttendanceHistory = asyncHandler(async (req, res) => {
  const userId = (req as any).user.id;

  const [attendanceHistory, fieldVisits] = await Promise.all([
    prisma.attendance.findMany({
      where: { userId },
      orderBy: { timestamp: 'desc' },
      take: 30
    }),
    prisma.fieldVisit.findMany({
      where: { userId },
      orderBy: { startTime: 'desc' },
      take: 20
    })
  ]);

  // Normalize and combine
  const combinedHistory = [
    ...attendanceHistory,
    ...fieldVisits.map(fv => ({
      id: fv.id,
      type: 'field-visit',
      timestamp: fv.startTime,
      lat: fv.lat,
      long: fv.long,
      method: 'manual',
      details: fv.details,
      endTime: fv.endTime
    }))
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  res.json(combinedHistory.slice(0, 50));
});

export const getTeamAttendance = asyncHandler(async (req, res) => {
  const supervisorId = (req as any).user.id;
  const role = (req as any).user.role;

  const whereClause = (role === 'SYSTEM_ADMINISTRATOR' || role === 'EXECUTIVE' || role === 'HR_OFFICER')
    ? {}
    : { user: { supervisorId } };

  const teamHistory = await prisma.attendance.findMany({
    where: whereClause,
    include: {
      user: {
        select: { fullName: true, jobTitle: true, photoUrl: true }
      }
    },
    orderBy: { timestamp: 'desc' },
    take: 100
  });
  res.json(teamHistory);
});
