import { PrismaClient, Role, Status } from '@prisma/client';
import bcrypt from 'bcrypt';
import { asyncHandler } from '../utils/asyncHandler';
import { requireString } from '../utils/parse';

const prisma = new PrismaClient();

export const createEmployee = asyncHandler(async (req, res) => {
  const {
    fullName, jobTitle, nin, role,
    departmentId, supervisorId, photoUrl
  } = req.body;
  const username = requireString(req.body?.username, 'username');
  const password = requireString(req.body?.password, 'password');

  const hashedPassword = await bcrypt.hash(password, 10);

  const newUser = await prisma.user.create({
    data: {
      username,
      passwordHash: hashedPassword,
      fullName,
      jobTitle,
      nin,
      role: role as Role,
      departmentId: departmentId || null,
      supervisorId: supervisorId || null,
      photoUrl,
      status: Status.ACTIVE
    }
  });

  // Log the action
  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'CREATE_EMPLOYEE',
      targetTable: 'User',
      targetId: newUser.id,
      details: `Created employee ${username}`
    }
  });

  res.status(201).json(newUser);
});

export const updateEmployeeStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const updatedUser = await prisma.user.update({
    where: { id: id as string },
    data: { status: status as Status }
  });

  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'UPDATE_STATUS',
      targetTable: 'User',
      targetId: id as string,
      details: `Updated status of ${updatedUser.username} to ${status as string}`
    }
  });

  res.json(updatedUser);
});

export const getEmployees = asyncHandler(async (req, res) => {
  const employees = await prisma.user.findMany({
    include: {
      department: true,
      supervisor: {
        select: { id: true, fullName: true }
      }
    },
    where: {
      NOT: { role: 'SYSTEM_ADMINISTRATOR' } // Hide admin records from HR
    }
  });
  res.json(employees);
});
