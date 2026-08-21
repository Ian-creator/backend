import { PrismaClient, AssetCategory } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { parseDate, parseNumber } from '../utils/parse';

const prisma = new PrismaClient();

export const createAsset = asyncHandler(async (req, res) => {
  const {
    name, category, serialNumber, purchaseDate, value,
    status, assignedToId, assignedToLocation
  } = req.body;

  const asset = await prisma.asset.create({
    data: {
      name,
      category: category as AssetCategory,
      serialNumber,
      purchaseDate: parseDate(purchaseDate, 'purchaseDate'),
      value: parseNumber(value, 'value'),
      status,
      assignedToId,
      assignedToLocation
    }
  });

  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'CREATE_ASSET',
      targetTable: 'Asset',
      targetId: asset.id,
      details: `Recorded asset ${name} (${serialNumber})`
    }
  });

  res.status(201).json(asset);
});

export const getAssets = asyncHandler(async (req, res) => {
  const assets = await prisma.asset.findMany({
    include: {
      assignedTo: {
        select: { id: true, fullName: true, jobTitle: true }
      }
    }
  });
  res.json(assets);
});

export const updateAsset = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const data = req.body;

  if (data.purchaseDate) data.purchaseDate = parseDate(data.purchaseDate, 'purchaseDate');
  if (data.value !== undefined) data.value = parseNumber(data.value, 'value');

  const asset = await prisma.asset.update({
    where: { id: id as string },
    data
  });

  await prisma.auditLog.create({
    data: {
      userId: (req as any).user.id,
      action: 'UPDATE_ASSET',
      targetTable: 'Asset',
      targetId: id as string,
      details: `Updated asset ${asset.name}`
    }
  });

  res.json(asset);
});
