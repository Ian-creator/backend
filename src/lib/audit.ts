import { prisma } from './prisma';

interface AuditLogData {
  userId: string;
  action: string;
  targetTable: string;
  targetId: string;
  details: string;
}

export const createAuditLog = (data: AuditLogData) => prisma.auditLog.create({ data });
