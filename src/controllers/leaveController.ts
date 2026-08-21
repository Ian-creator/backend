import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { createAuditLog } from '../lib/audit';
import { createNotification } from '../lib/notification';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';
import { USER_NAME_SELECT } from '../lib/selects';

export const createLeaveRequest = async (req: AuthRequest, res: Response) => {
    const { id: userId, username } = getAuthenticatedUser(req);
    const { type, startDate, endDate, reason, supervisorId } = req.body;

    try {
        const leaveRequest = await prisma.leaveRequest.create({
            data: {
                userId,
                supervisorId,
                type,
                startDate: new Date(startDate),
                endDate: new Date(endDate),
                reason,
                status: 'PENDING'
            },
            include: {
                user: { select: USER_NAME_SELECT },
                supervisor: { select: USER_NAME_SELECT }
            }
        });

        // Create notification for supervisor
        await createNotification({
            userId: supervisorId,
            title: 'New Leave Request',
            content: `${username} has submitted a ${type} leave request from ${new Date(startDate).toLocaleDateString()} to ${new Date(endDate).toLocaleDateString()}.`,
            type: 'info'
        });

        // Create audit log
        await createAuditLog({
            userId,
            action: 'CREATE_LEAVE_REQUEST',
            targetTable: 'LeaveRequest',
            targetId: leaveRequest.id,
            details: `Applied for ${type} leave from ${startDate} to ${endDate}`
        });

        res.status(201).json(leaveRequest);
    } catch (error) {
        console.error('Error creating leave request:', error);
        handleControllerError(res, error, 'Failed to create leave request');
    }
};

export const getMyLeaveRequests = async (req: AuthRequest, res: Response) => {
    const userId = getAuthenticatedUser(req).id;
    try {
        const requests = await prisma.leaveRequest.findMany({
            where: { userId },
            include: {
                supervisor: { select: USER_NAME_SELECT }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(requests);
    } catch (error) {
        handleControllerError(res, error, 'Failed to fetch leave requests');
    }
};

export const getLeaveRequestsForManagement = async (req: AuthRequest, res: Response) => {
    const { role, id: userId } = getAuthenticatedUser(req);
    try {
        const whereClause: any = {};

        // If supervisor, only show requests assigned to them
        // If HR or Admin, show all
        if (role === 'SUPERVISOR' || role === 'MANAGER' || role === 'OFFICER') {
            whereClause.supervisorId = userId;
        } else if (role !== 'HR_OFFICER' && role !== 'SYSTEM_ADMINISTRATOR') {
            return res.status(403).json({ error: 'Access denied' });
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
    } catch (error) {
        handleControllerError(res, error, 'Failed to fetch management leave requests');
    }
};

export const updateLeaveStatus = async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { status, supervisorComment } = req.body;
    const userId = getAuthenticatedUser(req).id;

    try {
        const existingRequest = await prisma.leaveRequest.findUnique({
            where: { id: id as string },
            include: { user: true }

        });

        if (!existingRequest) {
            return res.status(404).json({ error: 'Leave request not found' });
        }

        const leaveRequest = await prisma.leaveRequest.update({
            where: { id: id as string },
            data: { status: status as any }

        });

        // Notify user
        await createNotification({
            userId: existingRequest.userId,
            title: `Leave Request ${status}`,
            content: `Your leave request from ${existingRequest.startDate.toLocaleDateString()} to ${existingRequest.endDate.toLocaleDateString()} has been ${status.toLowerCase()}.`,
            type: status === 'APPROVED' ? 'success' : 'error'
        });

        // Audit log
        await createAuditLog({
            userId,
            action: 'UPDATE_LEAVE_STATUS',
            targetTable: 'LeaveRequest',
            targetId: id as string,
            details: `Updated leave status to ${status as string} for user ${(existingRequest.user as any).username}`
        });

        res.json(leaveRequest);
    } catch (error) {
        handleControllerError(res, error, 'Failed to update leave status');
    }
};

export const deleteLeaveRequest = async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const { id: userId, role } = getAuthenticatedUser(req);
    try {
        const request = await prisma.leaveRequest.findUnique({ where: { id: id as string } });

        if (!request) return res.status(404).json({ error: 'Request not found' });

        // Only owner can delete PENDING request, or HR/Admin can delete any?
        // Let's stick to owner for now
        if (request.userId !== userId && role !== 'HR_OFFICER' && role !== 'SYSTEM_ADMINISTRATOR') {
            return res.status(403).json({ error: 'Access denied' });
        }

        await prisma.leaveRequest.delete({ where: { id: id as string } });


        // Audit log
        await createAuditLog({
            userId,
            action: 'DELETE_LEAVE_REQUEST',
            targetTable: 'LeaveRequest',
            targetId: id as string,
            details: `Deleted leave request ${id as string}`
        });

        res.status(204).send();
    } catch (error) {
        handleControllerError(res, error, 'Failed to delete leave request');
    }
};
