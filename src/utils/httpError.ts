export class HttpError extends Error {
  readonly status: number;
  readonly expose: boolean;

  constructor(status: number, message: string, options?: { cause?: unknown; expose?: boolean }) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.expose = options?.expose ?? status < 500;
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
    Error.captureStackTrace?.(this, HttpError);
  }
}

export const badRequest = (message: string, cause?: unknown) => new HttpError(400, message, { cause });
export const forbidden = (message: string, cause?: unknown) => new HttpError(403, message, { cause });
export const notFound = (message: string, cause?: unknown) => new HttpError(404, message, { cause });
export const conflict = (message: string, cause?: unknown) => new HttpError(409, message, { cause });
