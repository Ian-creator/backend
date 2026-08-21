import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAsset, getAssets, updateAsset } from '../../src/controllers/assetController';
import { createMockReq, createMockRes } from '../helpers/express';
import { prismaMock, resetPrismaMock } from '../helpers/prisma';

vi.mock('@prisma/client', async () => {
  const { prismaModuleMock } = await import('../helpers/prisma');
  return prismaModuleMock();
});

const authedReq = (overrides: Record<string, unknown> = {}) =>
  createMockReq({ ...overrides, user: { id: 'admin1', role: 'SYSTEM_ADMINISTRATOR' } });

beforeEach(() => {
  resetPrismaMock();
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('createAsset', () => {
  const body = {
    name: 'Laptop',
    category: 'IT_EQUIPMENT',
    serialNumber: 'SN-1',
    purchaseDate: '2024-01-15',
    value: '1500.50',
    status: 'AVAILABLE',
    assignedToId: null,
    assignedToLocation: 'HQ',
  };

  it('coerces the purchase date and value before persisting', async () => {
    prismaMock.asset.create.mockResolvedValue({ id: 'as1' });
    const res = createMockRes();

    await createAsset(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(201);
    expect(prismaMock.asset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Laptop',
        purchaseDate: new Date('2024-01-15'),
        value: 1500.5,
      }),
    });
  });

  it('records an audit log referencing the new asset', async () => {
    prismaMock.asset.create.mockResolvedValue({ id: 'as1' });

    await createAsset(authedReq({ body }) as never, createMockRes() as never);

    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'admin1',
        action: 'CREATE_ASSET',
        targetId: 'as1',
        details: 'Recorded asset Laptop (SN-1)',
      }),
    });
  });

  it('returns 500 when creation fails', async () => {
    prismaMock.asset.create.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await createAsset(authedReq({ body }) as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to record asset' });
  });
});

describe('getAssets', () => {
  it('returns assets with their assignee details', async () => {
    prismaMock.asset.findMany.mockResolvedValue([{ id: 'as1' }]);
    const res = createMockRes();

    await getAssets(authedReq() as never, res as never);

    expect(prismaMock.asset.findMany).toHaveBeenCalledWith({
      include: { assignedTo: { select: { id: true, fullName: true, jobTitle: true } } },
    });
    expect(res.body).toEqual([{ id: 'as1' }]);
  });

  it('returns 500 when the query fails', async () => {
    prismaMock.asset.findMany.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await getAssets(authedReq() as never, res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to fetch assets' });
  });
});

describe('updateAsset', () => {
  it('normalises purchaseDate and value when present', async () => {
    prismaMock.asset.update.mockResolvedValue({ id: 'as1', name: 'Laptop' });

    await updateAsset(
      authedReq({
        params: { id: 'as1' },
        body: { purchaseDate: '2024-02-01', value: '99.9' },
      }) as never,
      createMockRes() as never
    );

    expect(prismaMock.asset.update).toHaveBeenCalledWith({
      where: { id: 'as1' },
      data: { purchaseDate: new Date('2024-02-01'), value: 99.9 },
    });
  });

  it('passes through partial updates untouched', async () => {
    prismaMock.asset.update.mockResolvedValue({ id: 'as1', name: 'Laptop' });
    const res = createMockRes();

    await updateAsset(
      authedReq({ params: { id: 'as1' }, body: { status: 'ASSIGNED' } }) as never,
      res as never
    );

    expect(prismaMock.asset.update).toHaveBeenCalledWith({
      where: { id: 'as1' },
      data: { status: 'ASSIGNED' },
    });
    expect(res.body).toEqual({ id: 'as1', name: 'Laptop' });
  });

  it('returns 500 when the update fails', async () => {
    prismaMock.asset.update.mockRejectedValue(new Error('db down'));
    const res = createMockRes();

    await updateAsset(
      authedReq({ params: { id: 'as1' }, body: { status: 'ASSIGNED' } }) as never,
      res as never
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to update asset' });
  });
});
