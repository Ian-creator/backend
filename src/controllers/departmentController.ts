import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { requireString } from '../utils/parse';

const prisma = new PrismaClient();

export const createDepartment = asyncHandler(async (req, res) => {
  const name = requireString(req.body?.name, 'name');

  const newDept = await prisma.department.create({
    data: { name }
  });

  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'CREATE_DEPARTMENT',
      targetTable: 'Department',
      targetId: newDept.id,
      details: `Created department ${name}`
    }
  });

  res.status(201).json(newDept);
});

export const getDepartments = asyncHandler(async (req, res) => {
  const departments = await prisma.department.findMany({
    include: {
      _count: {
        select: { users: true }
      }
    }
  });
  res.json(departments);
});
