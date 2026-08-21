import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { parseOptionalDate } from '../utils/parse';

const prisma = new PrismaClient();

export const getDashboardStats = asyncHandler(async (req, res) => {
  const role = (req as any).user.role;
  const logLimit = role === 'SYSTEM_ADMINISTRATOR' ? 50 : 5;

  const [employeeCount, departmentCount, assetCount, attendanceToday, activeFieldVisits, recentLogs] = await Promise.all([
    prisma.user.count({ where: { role: { in: ['EMPLOYEE', 'OFFICER', 'ASSISTANT'] } } }),
    prisma.department.count(),
    prisma.asset.count(),
    prisma.attendance.count({
      where: {
        timestamp: {
          gte: new Date(new Date().setHours(0, 0, 0, 0))
        },
        type: 'sign-in'
      }
    }),
    prisma.fieldVisit.count({
      where: { endTime: null }
    }),
    prisma.auditLog.findMany({
      take: logLimit,
      orderBy: { timestamp: 'desc' },
      include: { user: { select: { fullName: true, username: true } } }
    })
  ]);

  const attendanceByDay = await prisma.attendance.groupBy({
    by: ['timestamp'],
    where: {
      timestamp: {
        gte: new Date(new Date().setDate(new Date().getDate() - 7))
      },
      type: 'sign-in'
    },
    _count: {
      id: true
    }
  });

  res.json({
    summary: {
      employees: employeeCount,
      departments: departmentCount,
      assets: assetCount,
      attendanceToday,
      activeFieldVisits
    },
    recentLogs,
    charts: {
      attendance: attendanceByDay
    }
  });
});

export const getEmployeeReport = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const start = parseOptionalDate(req.query.start, 'start');
  const end = parseOptionalDate(req.query.end, 'end');

  const attendance = await prisma.attendance.findMany({
    where: {
      userId: userId as string,
      timestamp: {
        gte: start ?? undefined,
        lte: end ?? undefined
      }
    },
    orderBy: { timestamp: 'asc' }
  });

  const fieldVisits = await prisma.fieldVisit.findMany({
    where: {
      userId: userId as string,
      startTime: {
        gte: start ?? undefined,
        lte: end ?? undefined
      }
    },
    orderBy: { startTime: 'asc' }
  });

  res.json({ attendance, fieldVisits });
});

export const getTeamStats = asyncHandler(async (req, res) => {
  const supervisorId = (req as any).user.id;
  const role = (req as any).user.role;

  const userWhereClause = (role === 'SYSTEM_ADMINISTRATOR' || role === 'EXECUTIVE' || role === 'HR_OFFICER')
    ? {}
    : { supervisorId };

  const [teamMembers, activeFieldVisits] = await Promise.all([
    prisma.user.findMany({
      where: userWhereClause,
      select: { id: true, fullName: true, status: true, jobTitle: true }
    }),
    prisma.fieldVisit.findMany({
      where: {
        user: userWhereClause,
        endTime: null
      },
      include: { user: { select: { fullName: true } } }
    })
  ]);

  const teamIds = teamMembers.map(m => m.id);

  const attendanceToday = await prisma.attendance.findMany({
    where: {
      userId: { in: teamIds as string[] },
      type: 'sign-in',
      timestamp: {
        gte: new Date(new Date().setHours(0, 0, 0, 0))
      }
    },
    select: { userId: true }
  });

  const presentIds = new Set(attendanceToday.map((a: any) => a.userId));

  res.json({
    members: teamMembers.map((m: any) => ({
      ...m,
      isPresent: presentIds.has(m.id),
      isInField: activeFieldVisits.some((v: any) => v.userId === m.id)
    })),
    activeFieldVisits,
    stats: {
      total: teamMembers.length,
      present: presentIds.size,
      inField: activeFieldVisits.length
    }
  });
});

export const getAuditLogs = asyncHandler(async (req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { timestamp: 'desc' },
    include: {
      user: {
        select: { fullName: true, username: true }
      }
    }
  });
  res.json(logs);
});
