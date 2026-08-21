import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';
import { isOrgWideRole } from '../lib/roles';
import { USER_NAME_SELECT } from '../lib/selects';

export const getDashboardStats = async (req: AuthRequest, res: Response) => {
  try {
    const role = getAuthenticatedUser(req).role;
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
        include: { user: { select: USER_NAME_SELECT } }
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
  } catch (error) {
    console.error('Dashboard stats error:', error);
    handleControllerError(res, error, 'Failed to fetch dashboard stats');
  }
};

export const getEmployeeReport = async (req: Request, res: Response) => {
  const { userId } = req.params;
  const { start, end } = req.query;

  try {
    const attendance = await prisma.attendance.findMany({
      where: {
        userId: userId as string,
        timestamp: {
          gte: start ? new Date(start as string) : undefined,
          lte: end ? new Date(end as string) : undefined
        }
      },
      orderBy: { timestamp: 'asc' }
    });

    const fieldVisits = await prisma.fieldVisit.findMany({
      where: {
        userId: userId as string,
        startTime: {
          gte: start ? new Date(start as string) : undefined,
          lte: end ? new Date(end as string) : undefined
        }
      },
      orderBy: { startTime: 'asc' }
    });

    res.json({ attendance, fieldVisits });
  } catch (error) {
    handleControllerError(res, error, 'Failed to generate employee report');
  }
};

export const getTeamStats = async (req: AuthRequest, res: Response) => {
  const { id: supervisorId, role } = getAuthenticatedUser(req);

  try {
    const userWhereClause = isOrgWideRole(role)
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
  } catch (error) {
    console.error('Fetch team stats error:', error);
    handleControllerError(res, error, 'Failed to fetch team stats');
  }
};
export const getAuditLogs = async (req: Request, res: Response) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { timestamp: 'desc' },
      include: {
        user: {
          select: USER_NAME_SELECT
        }
      }
    });
    res.json(logs);
  } catch (error) {
    console.error('Fetch audit logs error:', error);
    handleControllerError(res, error, 'Failed to fetch audit logs');
  }
};
