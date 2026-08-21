"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteLeaveRequest = exports.updateLeaveStatus = exports.getLeaveRequestsForManagement = exports.getMyLeaveRequests = exports.createLeaveRequest = void 0;
const client_1 = require("@prisma/client");
const zod_1 = require("zod");
const validation_1 = require("../utils/validation");
const prisma = new client_1.PrismaClient();
const createLeaveRequest = async (req, res) => {
    const userId = req.user.id;
    const result = zod_1.z.object({
        type: zod_1.z.enum(['ANNUAL', 'SICK', 'MATERNITY', 'PATERNITY', 'STUDY', 'UNPAID']),
        startDate: zod_1.z.coerce.date(),
        endDate: zod_1.z.coerce.date(),
        reason: zod_1.z.string().trim().optional(),
        supervisorId: zod_1.z.string().trim().min(1)
    }).refine(data => data.endDate >= data.startDate, {
        path: ['endDate'],
        message: 'must be on or after startDate'
    }).safeParse(req.body);
    if ((0, validation_1.sendValidationError)(result, res))
        return;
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
                content: `${req.user.username} has submitted a ${type} leave request from ${startDate.toLocaleDateString()} to ${endDate.toLocaleDateString()}.`,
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
    }
    catch (error) {
        console.error('Error creating leave request:', error);
        res.status(500).json({ error: 'Failed to create leave request' });
    }
};
exports.createLeaveRequest = createLeaveRequest;
const getMyLeaveRequests = async (req, res) => {
    const userId = req.user.id;
    try {
        const requests = await prisma.leaveRequest.findMany({
            where: { userId },
            include: {
                supervisor: { select: { fullName: true, username: true } }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(requests);
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to fetch leave requests' });
    }
};
exports.getMyLeaveRequests = getMyLeaveRequests;
const getLeaveRequestsForManagement = async (req, res) => {
    const { role, id: userId } = req.user;
    try {
        const whereClause = {};
        // If supervisor, only show requests assigned to them
        // If HR or Admin, show all
        if (role === 'SUPERVISOR' || role === 'MANAGER' || role === 'OFFICER') {
            whereClause.supervisorId = userId;
        }
        else if (role !== 'HR_OFFICER' && role !== 'SYSTEM_ADMINISTRATOR') {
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
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to fetch management leave requests' });
    }
};
exports.getLeaveRequestsForManagement = getLeaveRequestsForManagement;
const updateLeaveStatus = async (req, res) => {
    const { id } = req.params;
    const result = zod_1.z.object({
        status: zod_1.z.enum(['PENDING', 'APPROVED', 'REJECTED']),
        supervisorComment: zod_1.z.string().optional()
    }).safeParse(req.body);
    if ((0, validation_1.sendValidationError)(result, res))
        return;
    const { status, supervisorComment } = result.data;
    const caller = req.user;
    const userId = caller.id;
    try {
        const existingRequest = await prisma.leaveRequest.findUnique({
            where: { id: id },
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
            where: { id: id },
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
                targetId: id,
                details: `Updated leave status to ${status} for user ${existingRequest.user.username}`
            }
        });
        res.json(leaveRequest);
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to update leave status' });
    }
};
exports.updateLeaveStatus = updateLeaveStatus;
const deleteLeaveRequest = async (req, res) => {
    const { id } = req.params;
    const userId = req.user.id;
    try {
        const request = await prisma.leaveRequest.findUnique({ where: { id: id } });
        if (!request)
            return res.status(404).json({ error: 'Request not found' });
        // Only owner can delete PENDING request, or HR/Admin can delete any?
        // Let's stick to owner for now
        if (request.userId !== userId && req.user.role !== 'HR_OFFICER' && req.user.role !== 'SYSTEM_ADMINISTRATOR') {
            return res.status(403).json({ error: 'Access denied' });
        }
        await prisma.leaveRequest.delete({ where: { id: id } });
        // Audit log
        await prisma.auditLog.create({
            data: {
                userId,
                action: 'DELETE_LEAVE_REQUEST',
                targetTable: 'LeaveRequest',
                targetId: id,
                details: `Deleted leave request ${id}`
            }
        });
        res.status(204).send();
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to delete leave request' });
    }
};
exports.deleteLeaveRequest = deleteLeaveRequest;
