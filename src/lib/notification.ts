import { prisma } from './prisma';

interface NotificationData {
  userId: string;
  title: string;
  content: string;
  type: string;
}

export const createNotification = (data: NotificationData) => prisma.notification.create({ data });
