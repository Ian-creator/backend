import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendValidationError } from '../utils/validation';

const prisma = new PrismaClient();

export const createLeaveRequest = async (req: Request, res: Response) => {
    const userId = (req as any).user.id;
    const result = z.object({
        type: z.enum(['ANNUAL', 'SICK', 'MATERNITY', 'PATERNITY', 'STUDY', 'UNPAID']),
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        reason: z.string().trim().optional(),
        supervisorId: z.string().trim().min(1)
    }).refine(data => data.endDate >= data.startDate, {
        path: ['endDate'],
        message: 'must be on or after startDate'
    }).safeParse(req.body);
    if (sendValidationError(result, res)) return;
    const { type, startDate, endDate, reason, supervisorId } = result.data;

    try {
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
    } catch (error) {
        console.error('Error creating leave request:', error);
        res.status(500).json({ error: 'Failed to create leave request' });
    }
};

export const getMyLeaveRequests = async (req: Request, res: Response) => {
    const userId = (req as any).user.id;
    try {
        const requests = await prisma.leaveRequest.findMany({
            where: { userId },
            include: {
                supervisor: { select: { fullName: true, username: true } }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(requests);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch leave requests' });
    }
};

export const getLeaveRequestsForManagement = async (req: Request, res: Response) => {
    const { role, id: userId } = (req as any).user;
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
        res.status(500).json({ error: 'Failed to fetch management leave requests' });
    }
};

export const updateLeaveStatus = async (req: Request, res: Response) => {
    const { id } = req.params;
    const result = z.object({
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
        supervisorComment: z.string().optional()
    }).safeParse(req.body);
    if (sendValidationError(result, res)) return;
    const { status, supervisorComment } = result.data;
    const caller = (req as any).user;
    const userId = caller.id;

    try {
        const existingRequest = await prisma.leaveRequest.findUnique({
            where: { id: id as string },
            include: { user: { select: { username: true } } }

        });

        if (!existingRequest) {
            return res.status(404).json({ error: 'Leave request not found' });
        }

        const isHrOrAdmin = caller.role === 'HR_OFFICER' || caller.role === 'SYSTEM_ADMINISTRATOR';
        if ((!isHrOrAdmin && existingRequest.supervisorId !== userId)
            || (!isHrOrAdmin && existingRequest.userId === userId)) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const leaveRequest = await prisma.leaveRequest.update({
            where: { id: id as string },
            data: { status }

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
    } catch (error) {
        res.status(500).json({ error: 'Failed to update leave status' });
    }
};

export const deleteLeaveRequest = async (req: Request, res: Response) => {
    const { id } = req.params;
    const userId = (req as any).user.id;
    try {
        const request = await prisma.leaveRequest.findUnique({ where: { id: id as string } });

        if (!request) return res.status(404).json({ error: 'Request not found' });

        // Only owner can delete PENDING request, or HR/Admin can delete any?
        // Let's stick to owner for now
        if (request.userId !== userId && (req as any).user.role !== 'HR_OFFICER' && (req as any).user.role !== 'SYSTEM_ADMINISTRATOR') {
            return res.status(403).json({ error: 'Access denied' });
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
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete leave request' });
    }
};
