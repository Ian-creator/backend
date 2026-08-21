"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getEmployees = exports.updateEmployeeStatus = exports.createEmployee = void 0;
const client_1 = require("@prisma/client");
const bcrypt_1 = __importDefault(require("bcrypt"));
const zod_1 = require("zod");
const validation_1 = require("../utils/validation");
const prisma = new client_1.PrismaClient();
const createEmployee = async (req, res) => {
    const result = zod_1.z.object({
        username: zod_1.z.string().trim().min(1),
        password: zod_1.z.string().min(8),
        fullName: zod_1.z.string().trim().min(1),
        jobTitle: zod_1.z.string().trim().min(1),
        nin: zod_1.z.string().trim().min(1),
        role: zod_1.z.enum(['SYSTEM_ADMINISTRATOR', 'IT_MANAGER', 'EXECUTIVE', 'MANAGER', 'HR_OFFICER', 'OFFICER', 'SUPERVISOR', 'EMPLOYEE', 'ASSISTANT']),
        departmentId: zod_1.z.string().trim().min(1).optional(),
        supervisorId: zod_1.z.string().trim().min(1).optional(),
        photoUrl: zod_1.z.string().trim().optional()
    }).safeParse(req.body);
    if ((0, validation_1.sendValidationError)(result, res))
        return;
    const { username, password, fullName, jobTitle, nin, role, departmentId, supervisorId, photoUrl } = result.data;
    try {
        const hashedPassword = await bcrypt_1.default.hash(password, 10);
        const newUser = await prisma.user.create({
            data: {
                username,
                passwordHash: hashedPassword,
                fullName,
                jobTitle,
                nin,
                role: role,
                departmentId: departmentId || null,
                supervisorId: supervisorId || null,
                photoUrl,
                status: client_1.Status.ACTIVE
            }
        });
        // Log the action
        await prisma.auditLog.create({
            data: {
                userId: req.user.id,
                action: 'CREATE_EMPLOYEE',
                targetTable: 'User',
                targetId: newUser.id,
                details: `Created employee ${username}`
            }
        });
        const safeUser = await prisma.user.findUnique({
            where: { id: newUser.id },
            select: {
                id: true, username: true, role: true, status: true, fullName: true, jobTitle: true,
                nin: true, photoUrl: true, departmentId: true, supervisorId: true
            }
        });
        res.status(201).json(safeUser);
    }
    catch (error) {
        console.error('Create employee error:', error);
        if (error.code === 'P2002') {
            const target = error.meta?.target || [];
            return res.status(400).json({ error: `An employee with this ${target.join(', ')} already exists.` });
        }
        res.status(500).json({ error: 'Failed to create employee' });
    }
};
exports.createEmployee = createEmployee;
const updateEmployeeStatus = async (req, res) => {
    const { id } = req.params;
    const result = zod_1.z.object({
        status: zod_1.z.enum(['ACTIVE', 'PROBATION', 'SUSPENDED', 'TERMINATED'])
    }).safeParse(req.body);
    if ((0, validation_1.sendValidationError)(result, res))
        return;
    const { status } = result.data;
    try {
        const updatedUser = await prisma.user.update({
            where: { id: id },
            data: { status: status },
            select: { id: true, username: true, role: true, status: true, fullName: true, jobTitle: true }
        });
        await prisma.auditLog.create({
            data: {
                userId: req.user.id,
                action: 'UPDATE_STATUS',
                targetTable: 'User',
                targetId: id,
                details: `Updated status of ${updatedUser.username} to ${status}`
            }
        });
        res.json(updatedUser);
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to update status' });
    }
};
exports.updateEmployeeStatus = updateEmployeeStatus;
const getEmployees = async (req, res) => {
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
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to fetch employees' });
    }
};
exports.getEmployees = getEmployees;
