import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';

export const getNotifications = async (req: AuthRequest, res: Response) => {
    const userId = getAuthenticatedUser(req).id;
    try {
        const notifications = await prisma.notification.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 20
        });
        res.json(notifications);
    } catch (error) {
        handleControllerError(res, error, 'Failed to fetch notifications');
    }
};

export const markAsRead = async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
        const notification = await prisma.notification.update({
            where: { id: id as string },
            data: { read: true }
        });
        res.json(notification);
    } catch (error) {
        handleControllerError(res, error, 'Failed to update notification');
    }
};

export const clearNotifications = async (req: AuthRequest, res: Response) => {
    const userId = getAuthenticatedUser(req).id;
    try {
        await prisma.notification.deleteMany({
            where: { userId }
        });
        res.status(204).send();
    } catch (error) {
        handleControllerError(res, error, 'Failed to clear notifications');
    }
};
