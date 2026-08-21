import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const getNotifications = async (req: Request, res: Response) => {
    const userId = (req as any).user.id;
    try {
        const notifications = await prisma.notification.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 20
        });
        res.json(notifications);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch notifications' });
    }
};

export const markAsRead = async (req: Request, res: Response) => {
    const { id } = req.params;
    const userId = (req as any).user.id;
    try {
        const result = await prisma.notification.updateMany({
            where: { id: id as string, userId },
            data: { read: true }
        });
        if (result.count === 0) {
            return res.status(404).json({ error: 'Notification not found' });
        }
        const notification = await prisma.notification.findUnique({ where: { id: id as string } });
        res.json(notification);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update notification' });
    }
};

export const clearNotifications = async (req: Request, res: Response) => {
    const userId = (req as any).user.id;
    try {
        await prisma.notification.deleteMany({
            where: { userId }
        });
        res.status(204).send();
    } catch (error) {
        res.status(500).json({ error: 'Failed to clear notifications' });
    }
};
