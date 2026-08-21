import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { badRequest, forbidden, notFound } from '../utils/httpError';
import { parseDate, requireString } from '../utils/parse';

const prisma = new PrismaClient();

export const createLeaveRequest = asyncHandler(async (req, res) => {
    const userId = (req as any).user.id;
    const { type, reason, supervisorId } = req.body;
    const startDate = parseDate(req.body?.startDate, 'startDate');
    const endDate = parseDate(req.body?.endDate, 'endDate');

    if (endDate < startDate) {
        throw badRequest('endDate must not be before startDate');
    }

    const leaveRequest = await prisma.leaveRequest.create({
        data: {
            userId,
            supervisorId,
            type,
            startDate,
            endDate,
            reason,
            status: 'PENDING'
        },
        include: {
            user: { select: { fullName: true, username: true } },
            supervisor: { select: { fullName: true, username: true } }
        }
    });

    // Create notification for supervisor
    await prisma.notification.create({
        data: {
            userId: supervisorId,
            title: 'New Leave Request',
            content: `${(req as any).user.username} has submitted a ${type} leave request from ${startDate.toLocaleDateString()} to ${endDate.toLocaleDateString()}.`,
            type: 'info'
        }
    });

    // Create audit log
    await prisma.auditLog.create({
        data: {
            userId,
            action: 'CREATE_LEAVE_REQUEST',
            targetTable: 'LeaveRequest',
            targetId: leaveRequest.id,
            details: `Applied for ${type} leave from ${startDate.toISOString()} to ${endDate.toISOString()}`
        }
    });

    res.status(201).json(leaveRequest);
});

export const getMyLeaveRequests = asyncHandler(async (req, res) => {
    const userId = (req as any).user.id;
    const requests = await prisma.leaveRequest.findMany({
        where: { userId },
        include: {
            supervisor: { select: { fullName: true, username: true } }
        },
        orderBy: { createdAt: 'desc' }
    });
    res.json(requests);
});

export const getLeaveRequestsForManagement = asyncHandler(async (req, res) => {
    const { role, id: userId } = (req as any).user;
    const whereClause: any = {};

    // If supervisor, only show requests assigned to them
    // If HR or Admin, show all
    if (role === 'SUPERVISOR' || role === 'MANAGER' || role === 'OFFICER') {
        whereClause.supervisorId = userId;
    } else if (role !== 'HR_OFFICER' && role !== 'SYSTEM_ADMINISTRATOR') {
        throw forbidden('Access denied');
    }

    const requests = await prisma.leaveRequest.findMany({
        where: whereClause,
        include: {
            user: { select: { fullName: true, jobTitle: true, department: { select: { name: true } } } },
            supervisor: { select: { fullName: true } }
        },
        orderBy: { createdAt: 'desc' }
    });
    res.json(requests);
});

export const updateLeaveStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { supervisorComment } = req.body;
    const status = requireString(req.body?.status, 'status');
    const userId = (req as any).user.id;

    const existingRequest = await prisma.leaveRequest.findUnique({
        where: { id: id as string },
        include: { user: true }
    });

    if (!existingRequest) {
        throw notFound('Leave request not found');
    }

    const leaveRequest = await prisma.leaveRequest.update({
        where: { id: id as string },
        data: { status: status as any }
    });

    // Notify user
    await prisma.notification.create({
        data: {
            userId: existingRequest.userId,
            title: `Leave Request ${status}`,
            content: `Your leave request from ${existingRequest.startDate.toLocaleDateString()} to ${existingRequest.endDate.toLocaleDateString()} has been ${status.toLowerCase()}.`,
            type: status === 'APPROVED' ? 'success' : 'error'
        }
    });

    // Audit log
    await prisma.auditLog.create({
        data: {
            userId,
            action: 'UPDATE_LEAVE_STATUS',
            targetTable: 'LeaveRequest',
            targetId: id as string,
            details: `Updated leave status to ${status} for user ${existingRequest.user.username}`
        }
    });

    res.json(leaveRequest);
});

export const deleteLeaveRequest = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const userId = (req as any).user.id;

    const request = await prisma.leaveRequest.findUnique({ where: { id: id as string } });

    if (!request) throw notFound('Request not found');

    // Only owner can delete PENDING request, or HR/Admin can delete any?
    // Let's stick to owner for now
    if (request.userId !== userId && (req as any).user.role !== 'HR_OFFICER' && (req as any).user.role !== 'SYSTEM_ADMINISTRATOR') {
        throw forbidden('Access denied');
    }

    await prisma.leaveRequest.delete({ where: { id: id as string } });

    // Audit log
    await prisma.auditLog.create({
        data: {
            userId,
            action: 'DELETE_LEAVE_REQUEST',
            targetTable: 'LeaveRequest',
            targetId: id as string,
            details: `Deleted leave request ${id as string}`
        }
    });

    res.status(204).send();
});
