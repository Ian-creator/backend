import * as xlsx from 'xlsx';
import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { badRequest } from '../utils/httpError';

const prisma = new PrismaClient();

export const uploadWorkplan = asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) {
    throw badRequest('No file uploaded');
  }
  if (!file.buffer) {
    throw badRequest('Uploaded file is empty');
  }

  console.log(`Processing upload: ${file.originalname}, user: ${(req as any).user?.username}`);

  let workbook: xlsx.WorkBook;
  try {
    workbook = xlsx.read(file.buffer, { type: 'buffer' });
  } catch (error) {
    // A spreadsheet the parser cannot read is a client problem, not a server one,
    // but the parser error still belongs in the logs.
    throw badRequest('Uploaded file could not be parsed as a spreadsheet', error);
  }

  const sheetName = workbook.SheetNames[0];
  const worksheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!worksheet) {
    throw badRequest('Uploaded spreadsheet contains no sheets');
  }

  // Smarter Header Detection
  const rawRows = xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: "" }) as any[][];
  let headerRowIndex = 0;

  // Search for a row containing keywords like CODE, OBJECTIVE, or ACTIVITY
  for (let i = 0; i < Math.min(rawRows.length, 20); i++) {
    const row = rawRows[i];
    const hasKeywords = row.some(cell =>
      typeof cell === 'string' &&
      (cell.toLowerCase().includes('code') ||
        cell.toLowerCase().includes('objective') ||
        cell.toLowerCase().includes('activity'))
    );
    if (hasKeywords) {
      headerRowIndex = i;
      break;
    }
  }

  // Parse the sheet starting from the detected header row
  const sheetData = xlsx.utils.sheet_to_json(worksheet, {
    range: headerRowIndex,
    defval: ""
  });

  console.log(`Detected header at row ${headerRowIndex + 1}. Extracted ${sheetData.length} rows.`);

  const workplan = await prisma.workplan.create({
    data: {
      userId: (req as any).user.id,
      fileName: file.originalname,
      fileUrl: 'placeholder-url',
      content: sheetData as any,
      uploadedBy: (req as any).user.username
    }
  });

  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'UPLOAD_WORKPLAN',
      targetTable: 'Workplan',
      targetId: workplan.id,
      details: `Uploaded workplan: ${file.originalname}`
    }
  });

  res.status(201).json(workplan);
});

export const getWorkplans = asyncHandler(async (req, res) => {
  const userId = (req as any).user.id;
  const role = (req as any).user.role;

  let query: any = {};
  if (role === 'EMPLOYEE' || role === 'OFFICER' || role === 'ASSISTANT') query.userId = userId;
  // Supervisors and others can see more based on RBAC logic (simplified here)

  const workplans = await prisma.workplan.findMany({
    where: query,
    orderBy: { createdAt: 'desc' }
  });
  res.json(workplans);
});

// Timesheet generation moved to timesheetController.ts
