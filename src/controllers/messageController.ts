import { PrismaClient } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { notFound } from '../utils/httpError';

const prisma = new PrismaClient();

export const getMessages = asyncHandler(async (req, res) => {
    const userId = (req as any).user.id;
    const messages = await prisma.message.findMany({
        where: {
            OR: [
                { senderId: userId },
                { receiverId: userId }
            ]
        },
        include: {
            sender: { select: { fullName: true, username: true } },
            receiver: { select: { fullName: true, username: true } }
        },
        orderBy: { createdAt: 'desc' }
    });
    res.json(messages);
});

export const sendMessage = asyncHandler(async (req, res) => {
    const senderId = (req as any).user.id;
    const { receiverId, subject, body } = req.body;

    const message = await prisma.message.create({
        data: {
            senderId,
            receiverId,
            subject,
            body
        }
    });

    // Also create a notification for the receiver
    await prisma.notification.create({
        data: {
            userId: receiverId,
            title: 'New Message',
            content: `You have received a new message from ${(req as any).user.username}: ${subject}`,
            type: 'info'
        }
    });

    res.status(201).json(message);
});

export const getMessageDetails = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const message = await prisma.message.findUnique({
        where: { id: id as string },
        include: {
            sender: { select: { fullName: true, username: true } },
            receiver: { select: { fullName: true, username: true } }
        }
    });

    if (!message) throw notFound('Message not found');

    // Mark as read if receiver is viewing. Failing to flip the flag must not hide
    // the message itself, but it does need to be visible in the logs.
    if (message.receiverId === (req as any).user.id && !message.read) {
        try {
            await prisma.message.update({
                where: { id: id as string },
                data: { read: true }
            });
        } catch (error) {
            console.error(`Failed to mark message ${id} as read:`, error);
        }
    }

    res.json(message);
});
