import { Request, Response } from 'express';
import { isWithinOffice } from '../utils/geofence';
import { io } from '../server';
import { prisma } from '../lib/prisma';
import { createAuditLog } from '../lib/audit';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';
import { isOrgWideRole } from '../lib/roles';

export const signIn = async (req: AuthRequest, res: Response) => {
  const { lat, lon, method } = req.body;
  const userId = getAuthenticatedUser(req).id;

  try {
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

    // Notify via Socket.IO for real-time dashboard updates
    io.emit('attendance_update', { userId, type: 'sign-in' });

    // Log the action
    await createAuditLog({
      userId,
      action: 'SIGN_IN',
      targetTable: 'Attendance',
      targetId: attendance.id,
      details: `Employee signed in via ${method || 'manual'}`
    });

    res.status(201).json({
      attendance,
      verified: withinOffice,
      message: withinOffice ? 'Signed in successfully within office geofence.' : 'Signed in, but location outside office geofence.'
    });
  } catch (error) {
    handleControllerError(res, error, 'Failed to sign in');
  }
};

export const logFieldVisit = async (req: AuthRequest, res: Response) => {
  const { lat, lon, details } = req.body;
  const userId = getAuthenticatedUser(req).id;

  try {
    const fieldVisit = await prisma.fieldVisit.create({
      data: {
        userId,
        startTime: new Date(),
        lat,
        long: lon,
        details
      }
    });

    await createAuditLog({
      userId,
      action: 'FIELD_VISIT_START',
      targetTable: 'FieldVisit',
      targetId: fieldVisit.id,
      details: `Started field visit: ${details}`
    });

    res.status(201).json(fieldVisit);
  } catch (error) {
    handleControllerError(res, error, 'Failed to log field visit');
  }
};

export const returnFromField = async (req: AuthRequest, res: Response) => {
  const { lat, lon } = req.body;
  const userId = getAuthenticatedUser(req).id;

  try {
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

    await createAuditLog({
      userId,
      action: 'FIELD_VISIT_RETURN',
      targetTable: 'Attendance',
      targetId: attendance.id,
      details: `Returned from field visit`
    });

    res.json({ attendance, message: 'Returned from field successfully.' });
  } catch (error) {
    handleControllerError(res, error, 'Failed to record return');
  }
};

export const getAttendanceHistory = async (req: AuthRequest, res: Response) => {
  const userId = getAuthenticatedUser(req).id;
  try {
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
  } catch (error) {
    console.error('Fetch history error:', error);
    handleControllerError(res, error, 'Failed to fetch history');
  }
};
export const getTeamAttendance = async (req: AuthRequest, res: Response) => {
  const { id: supervisorId, role } = getAuthenticatedUser(req);

  try {
    const whereClause = isOrgWideRole(role)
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
  } catch (error) {
    console.error('Fetch team attendance error:', error);
    handleControllerError(res, error, 'Failed to fetch team attendance');
  }
};
