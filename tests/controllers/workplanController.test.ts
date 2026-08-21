import * as xlsx from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getWorkplans, uploadWorkplan } from '../../src/controllers/workplanController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (
  overrides: Record<string, unknown> = {},
  user: Record<string, unknown> = {}
) =>
  createMockReq({
    ...overrides,
    user: { id: 'u1', role: 'OFFICER', username: 'jane', ...user },
  });

/** Builds an in-memory xlsx buffer from rows of cell values. */
const buildWorkbook = (rows: unknown[][]): Buffer => {
  const worksheet = xlsx.utils.aoa_to_sheet(rows);
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
  return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

const fileFor = (rows: unknown[][], originalname = 'plan.xlsx') => ({
  originalname,
  buffer: buildWorkbook(rows),
});

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('uploadWorkplan', () => {
  it('rejects a request without a file', async () => {
    const res = createMockRes();

    await uploadWorkplan(authedReq() as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'No file uploaded' });
    expect(prismaMock.workplan.create).not.toHaveBeenCalled();
  });

  it('parses rows using the first row as header when it contains keywords', async () => {
    prismaMock.workplan.create.mockResolvedValue({ id: 'w1' });
    const res = createMockRes();
    const file = fileFor([
      ['Code', 'Objective', 'Activity'],
      ['C1', 'Improve roads', 'Grading'],
    ]);

    await uploadWorkplan(authedReq({ file }) as never, res as never);

    const content = prismaMock.workplan.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(res.statusCode).toBe(201);
    expect(content).toEqual([{ Code: 'C1', Objective: 'Improve roads', Activity: 'Grading' }]);
  });

  it('skips preamble rows to find the real header row', async () => {
    prismaMock.workplan.create.mockResolvedValue({ id: 'w1' });
    const file = fileFor([
      ['Ministry of Works'],
      ['Annual plan 2024'],
      ['Code', 'Objective'],
      ['C1', 'Improve roads'],
    ]);

    await uploadWorkplan(authedReq({ file }) as never, createMockRes() as never);

    const content = prismaMock.workplan.create.mock.calls[0][0].data.content as Array<
      Record<string, unknown>
    >;
    expect(content).toEqual([{ Code: 'C1', Objective: 'Improve roads' }]);
  });

  it('stores the uploader metadata and writes an audit log', async () => {
    prismaMock.workplan.create.mockResolvedValue({ id: 'w1' });
    const file = fileFor([['Activity'], ['Grading']], 'q1.xlsx');

    await uploadWorkplan(authedReq({ file }) as never, createMockRes() as never);

    expect(prismaMock.workplan.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u1',
        fileName: 'q1.xlsx',
        fileUrl: 'placeholder-url',
        uploadedBy: 'jane',
      }),
    });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'UPLOAD_WORKPLAN',
        targetId: 'w1',
        details: 'Uploaded workplan: q1.xlsx',
      }),
    });
  });

  it('returns 500 with details when the file buffer is missing', async () => {
    const res = createMockRes();

    await uploadWorkplan(
      authedReq({ file: { originalname: 'plan.xlsx', buffer: undefined } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: 'Failed to process workplan',
      details: 'File buffer is missing',
    });
  });

  it('returns 500 when persisting the workplan fails', async () => {
    prismaMock.workplan.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await uploadWorkplan(
      authedReq({ file: fileFor([['Activity'], ['Grading']]) }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ error: 'Failed to process workplan', details: 'db down' });
  });
});

describe('getWorkplans', () => {
  it.each(['EMPLOYEE', 'OFFICER', 'ASSISTANT'])(
    'restricts results to the caller for role %s',
    async (role) => {
      prismaMock.workplan.findMany.mockResolvedValue([]);

      await getWorkplans(authedReq({}, { role }) as never, createMockRes() as never);

      expect(prismaMock.workplan.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'u1' } })
      );
    }
  );

  it('does not filter for supervisory roles', async () => {
    prismaMock.workplan.findMany.mockResolvedValue([{ id: 'w1' }]);
    const res = createMockRes();

    await getWorkplans(authedReq({}, { role: 'SUPERVISOR' }) as never, res as never);

    expect(prismaMock.workplan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} })
    );
    expect(res.body).toEqual([{ id: 'w1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.workplan.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getWorkplans(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch workplans' });
  });
});
