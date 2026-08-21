import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { HttpError } from '../utils/httpError';

interface MappedError {
  status: number;
  message: string;
  details?: unknown;
}

const mapPrismaError = (error: Prisma.PrismaClientKnownRequestError): MappedError => {
  const target = (error.meta?.target as string[] | string | undefined) ?? [];
  const fields = Array.isArray(target) ? target.join(', ') : target;

  switch (error.code) {
    case 'P2002':
      return {
        status: 409,
        message: fields ? `A record with this ${fields} already exists.` : 'Record already exists.'
      };
    case 'P2003':
      return { status: 400, message: 'Referenced record does not exist.' };
    case 'P2025':
      return { status: 404, message: 'Record not found.' };
    default:
      return { status: 500, message: 'Database error.' };
  }
};

const isBodyParserError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { type?: string }).type === 'entity.parse.failed';

const mapError = (error: unknown): MappedError => {
  if (error instanceof HttpError) {
    return { status: error.status, message: error.expose ? error.message : 'Internal server error' };
  }

  if (error instanceof ZodError) {
    return {
      status: 400,
      message: 'Invalid request payload',
      details: error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message }))
    };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return mapPrismaError(error);
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return { status: 400, message: 'Invalid request data' };
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return { status: 503, message: 'Database unavailable' };
  }

  if (error instanceof Error && error.name === 'MulterError') {
    return { status: 400, message: `Upload rejected: ${error.message}` };
  }

  if (isBodyParserError(error)) {
    return { status: 400, message: 'Malformed JSON body' };
  }

  return { status: 500, message: 'Internal server error' };
};

export const notFoundHandler = (req: Request, res: Response) => {
  res.status(404).json({ error: `Cannot ${req.method} ${req.originalUrl}` });
};

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const { status, message, details } = mapError(err);

  // Every failure is logged with its cause chain, including client errors, so a
  // 4xx caused by a bug is still traceable.
  const log = status >= 500 ? console.error : console.warn;
  log(`[${req.method} ${req.originalUrl}] ${status} ${message}`, err);

  if (res.headersSent) {
    // Delegate to Express' default handler, which closes the connection instead
    // of throwing on a second write.
    next(err);
    return;
  }

  res.status(status).json(details ? { error: message, details } : { error: message });
};
