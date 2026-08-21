import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { notFound } from '../utils/httpError';
import { parseOptionalDate, requireString } from '../utils/parse';

const prisma = new PrismaClient();

export const getProjects = asyncHandler(async (req, res) => {
    const projects = await prisma.project.findMany({
        include: {
            department: { select: { name: true } },
            assignments: {
                include: {
                    user: {
                        select: { fullName: true, username: true, role: true }
                    }
                }
            }
        },
        orderBy: { createdAt: 'desc' }
    });
    res.json(projects);
});

export const createProject = asyncHandler(async (req, res) => {
    const { description, status, departmentId } = req.body;
    const name = requireString(req.body?.name, 'name');
    const startDate = parseOptionalDate(req.body?.startDate, 'startDate');
    const endDate = parseOptionalDate(req.body?.endDate, 'endDate');
    const adminId = (req as any).user.id;

    const project = await prisma.project.create({
        data: {
            name,
            description,
            departmentId,
            startDate,
            endDate,
            status: status || 'PLANNING'
        }
    });

    // Audit log
    await prisma.auditLog.create({
        data: {
            userId: adminId,
            action: 'CREATE_PROJECT',
            targetTable: 'Project',
            targetId: project.id,
            details: `Created project: ${name}`
        }
    });

    res.status(201).json(project);
});

export const assignStaff = asyncHandler(async (req, res) => {
    const { role } = req.body;
    const projectId = requireString(req.body?.projectId, 'projectId');
    const userId = requireString(req.body?.userId, 'userId');
    const adminId = (req as any).user.id;

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw notFound('Project not found');

    const assignment = await prisma.projectAssignment.upsert({
        where: {
            projectId_userId: { projectId, userId }
        },
        update: { role },
        create: { projectId, userId, role }
    });

    // Notify user
    await prisma.notification.create({
        data: {
            userId,
            title: 'New Project Assignment',
            content: `You have been assigned to the project: ${project.name} as ${role || 'Member'}.`,
            type: 'info'
        }
    });

    // Audit log
    await prisma.auditLog.create({
        data: {
            userId: adminId,
            action: 'ASSIGN_PROJECT_STAFF',
            targetTable: 'ProjectAssignment',
            targetId: assignment.id,
            details: `Assigned user ${userId} to project ${projectId}`
        }
    });

    res.json(assignment);
});

export const removeStaff = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const adminId = (req as any).user.id;

    // A missing id surfaces as Prisma P2025, which the error handler maps to 404.
    await prisma.projectAssignment.delete({
        where: { id: id as string }
    });

    // Audit log
    await prisma.auditLog.create({
        data: {
            userId: adminId,
            action: 'REMOVE_PROJECT_STAFF',
            targetTable: 'ProjectAssignment',
            targetId: id as string,
            details: `Removed assignment ${id as string}`
        }
    });

    res.status(204).send();
});
