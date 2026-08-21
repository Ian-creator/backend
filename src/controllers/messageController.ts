import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { createNotification } from '../lib/notification';
import { AuthRequest, getAuthenticatedUser } from '../lib/auth';
import { handleControllerError } from '../lib/errors';
import { USER_NAME_SELECT } from '../lib/selects';

export const getMessages = async (req: AuthRequest, res: Response) => {
    const userId = getAuthenticatedUser(req).id;
    try {
        const messages = await prisma.message.findMany({
            where: {
                OR: [
                    { senderId: userId },
                    { receiverId: userId }
                ]
            },
            include: {
                sender: { select: USER_NAME_SELECT },
                receiver: { select: USER_NAME_SELECT }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(messages);
    } catch (error) {
        handleControllerError(res, error, 'Failed to fetch messages');
    }
};

export const sendMessage = async (req: AuthRequest, res: Response) => {
    const { id: senderId, username } = getAuthenticatedUser(req);
    const { receiverId, subject, body } = req.body;

    try {
        const message = await prisma.message.create({
            data: {
                senderId,
                receiverId,
                subject,
                body
            }
        });

        // Also create a notification for the receiver
        await createNotification({
            userId: receiverId,
            title: 'New Message',
            content: `You have received a new message from ${username}: ${subject}`,
            type: 'info'
        });

        res.status(201).json(message);
    } catch (error) {
        handleControllerError(res, error, 'Failed to send message');
    }
};

export const getMessageDetails = async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    try {
        const message = await prisma.message.findUnique({
            where: { id: id as string },
            include: {
                sender: { select: USER_NAME_SELECT },
                receiver: { select: USER_NAME_SELECT }
            }
        });

        if (!message) return res.status(404).json({ error: 'Message not found' });

        // Mark as read if receiver is viewing
        if (message.receiverId === getAuthenticatedUser(req).id && !message.read) {
            await prisma.message.update({
                where: { id: id as string },
                data: { read: true }
            });

        }

        res.json(message);
    } catch (error) {
        handleControllerError(res, error, 'Failed to fetch message details');
    }
};
