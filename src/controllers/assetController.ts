import { Request, Response } from 'express';
import { AssetCategory } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { createAuditLog } from '../lib/audit';
import { getAuthenticatedUser, AuthRequest } from '../lib/auth';
import { handleControllerError } from '../lib/errors';
import { USER_FULL_NAME_JOB_TITLE_SELECT } from '../lib/selects';

export const createAsset = async (req: AuthRequest, res: Response) => {
  const { 
    name, category, serialNumber, purchaseDate, value, 
    status, assignedToId, assignedToLocation 
  } = req.body;

  try {
    const asset = await prisma.asset.create({
      data: {
        name,
        category: category as AssetCategory,
        serialNumber,
        purchaseDate: new Date(purchaseDate),
        value: parseFloat(value),
        status,
        assignedToId,
        assignedToLocation
      }
    });

    await createAuditLog({
      userId: getAuthenticatedUser(req).id,
      action: 'CREATE_ASSET',
      targetTable: 'Asset',
      targetId: asset.id,
      details: `Recorded asset ${name} (${serialNumber})`
    });

    res.status(201).json(asset);
  } catch (error) {
    handleControllerError(res, error, 'Failed to record asset');
  }
};

export const getAssets = async (req: Request, res: Response) => {
  try {
    const assets = await prisma.asset.findMany({
      include: {
        assignedTo: {
          select: { id: true, ...USER_FULL_NAME_JOB_TITLE_SELECT }
        }
      }
    });
    res.json(assets);
  } catch (error) {
    handleControllerError(res, error, 'Failed to fetch assets');
  }
};

export const updateAsset = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const data = req.body;

  try {
    if (data.purchaseDate) data.purchaseDate = new Date(data.purchaseDate);
    if (data.value) data.value = parseFloat(data.value);

    const asset = await prisma.asset.update({
      where: { id: id as string }
,
      data
    });

    await createAuditLog({
      userId: getAuthenticatedUser(req).id,
      action: 'UPDATE_ASSET',
      targetTable: 'Asset',
      targetId: id as string,
      details: `Updated asset ${asset.name}`
    });

    res.json(asset);
  } catch (error) {
    handleControllerError(res, error, 'Failed to update asset');
  }
};
