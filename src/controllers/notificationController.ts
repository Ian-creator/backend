import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';

const prisma = new PrismaClient();

export const getNotifications = asyncHandler(async (req, res) => {
  const userId = (req as any).user.id;
  const notifications = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 20
  });
  res.json(notifications);
});

export const markAsRead = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // A missing id surfaces as Prisma P2025, which the error handler maps to 404.
  const notification = await prisma.notification.update({
    where: { id: id as string },
    data: { read: true }
  });
  res.json(notification);
});

export const clearNotifications = asyncHandler(async (req, res) => {
  const userId = (req as any).user.id;
  await prisma.notification.deleteMany({
    where: { userId }
  });
  res.status(204).send();
});
