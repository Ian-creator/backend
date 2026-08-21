import { Request, Response } from 'express';
import { PrismaClient, Role, Status } from '@prisma/client';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { sendValidationError } from '../utils/validation';


const prisma = new PrismaClient();

export const createEmployee = async (req: Request, res: Response) => {
  const result = z.object({
    username: z.string().trim().min(1),
    password: z.string().min(8),
    fullName: z.string().trim().min(1),
    jobTitle: z.string().trim().min(1),
    nin: z.string().trim().min(1),
    role: z.nativeEnum(Role),
    departmentId: z.string().trim().min(1).optional(),
    supervisorId: z.string().trim().min(1).optional(),
    photoUrl: z.string().trim().optional()
  }).safeParse(req.body);
  if (sendValidationError(result, res)) return;
  const { username, password, fullName, jobTitle, nin, role, departmentId, supervisorId, photoUrl } = result.data;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const newUser = await prisma.user.create({
      data: {
        username,
        passwordHash: hashedPassword,
        fullName,
        jobTitle,
        nin,
        role,
        departmentId: departmentId || null,
        supervisorId: supervisorId || null,
        photoUrl,
        status: Status.ACTIVE
      },
      select: {
        id: true, username: true, role: true, status: true, fullName: true, jobTitle: true,
        nin: true, photoUrl: true, departmentId: true, supervisorId: true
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
  } catch (error: any) {
    console.error('Create employee error:', error);
    if (error.code === 'P2002') {
      const target = error.meta?.target || [];
      return res.status(400).json({ error: `An employee with this ${target.join(', ')} already exists.` });
    }
    res.status(500).json({ error: 'Failed to create employee' });
  }
};

export const updateEmployeeStatus = async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = z.object({
    status: z.nativeEnum(Status)
  }).safeParse(req.body);
  if (sendValidationError(result, res)) return;
  const { status } = result.data;

  try {
    const updatedUser = await prisma.user.update({
      where: { id: id as string },
      data: { status },
      select: { id: true, username: true, role: true, status: true, fullName: true, jobTitle: true }

    });

    await prisma.auditLog.create({
      data: {
        userId: (req as any).user.id,
        action: 'UPDATE_STATUS',
        targetTable: 'User',
        targetId: id as string,
        details: `Updated status of ${updatedUser.username} to ${status}`

      }
    });

    res.json(updatedUser);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update status' });
  }
};

export const getEmployees = async (req: Request, res: Response) => {
  try {
    const employees = await prisma.user.findMany({
      select: {
        id: true, username: true, role: true, status: true, fullName: true, jobTitle: true,
        nin: true, photoUrl: true, departmentId: true, supervisorId: true,
        department: true,
        supervisor: { select: { id: true, fullName: true } }
      },
      where: {
        NOT: { role: 'SYSTEM_ADMINISTRATOR' } // Hide admin records from HR
      }
    });
    res.json(employees);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch employees' });
  }
};
