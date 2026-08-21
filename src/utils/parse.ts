import { badRequest } from './httpError';

export const parseDate = (value: unknown, field: string): Date => {
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) {
    throw badRequest(`${field} must be a valid date`);
  }
  return date;
};

export const parseOptionalDate = (value: unknown, field: string): Date | null => {
  if (value === undefined || value === null || value === '') return null;
  return parseDate(value, field);
};

export const parseNumber = (value: unknown, field: string): number => {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(parsed)) {
    throw badRequest(`${field} must be a valid number`);
  }
  return parsed;
};

export const requireString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw badRequest(`${field} is required`);
  }
  return value;
};
