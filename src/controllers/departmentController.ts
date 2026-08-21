import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { createAuditLog } from '../lib/audit';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';

export const createDepartment = async (req: AuthRequest, res: Response) => {
  const { name } = req.body;

  try {
    const newDept = await prisma.department.create({
      data: { name }
    });

    await createAuditLog({
      userId: getAuthenticatedUser(req).id,
      action: 'CREATE_DEPARTMENT',
      targetTable: 'Department',
      targetId: newDept.id,
      details: `Created department ${name}`
    });

    res.status(201).json(newDept);
  } catch (error) {
    handleControllerError(res, error, 'Failed to create department');
  }
};

export const getDepartments = async (req: Request, res: Response) => {
  try {
    const departments = await prisma.department.findMany({
      include: {
        _count: {
          select: { users: true }
        }
      }
    });
    res.json(departments);
  } catch (error) {
    handleControllerError(res, error, 'Failed to fetch departments');
  }
};
