import { vi } from 'vitest';

export interface MockResponse {
  statusCode: number | null;
  body: unknown;
  status: (code: number) => MockResponse;
  json: (payload: unknown) => MockResponse;
  send: (payload?: unknown) => MockResponse;
}

export const createMockRes = (): MockResponse => {
  const res: MockResponse = {
    statusCode: null,
    body: undefined,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: vi.fn((payload: unknown) => {
      res.body = payload;
      return res;
    }),
    send: vi.fn((payload?: unknown) => {
      res.body = payload;
      return res;
    }),
  };
  return res;
};

export const createMockReq = (overrides: Record<string, unknown> = {}) => ({
  body: {},
  params: {},
  query: {},
  ...overrides,
});
