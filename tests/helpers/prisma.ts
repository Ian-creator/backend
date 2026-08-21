import { Mock, vi } from 'vitest';

const MODEL_METHODS = [
  'findUnique',
  'findFirst',
  'findMany',
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
] as const;

type ModelMock = Record<(typeof MODEL_METHODS)[number], Mock>;

const models = new Map<string, ModelMock>();

const createModelMock = (): ModelMock =>
  MODEL_METHODS.reduce((acc, method) => {
    acc[method] = vi.fn();
    return acc;
  }, {} as ModelMock);

/**
 * A lazily built PrismaClient stand-in: every property access returns a model
 * whose query methods are vitest mocks, so tests only stub what they use.
 */
export const prismaMock: Record<string, ModelMock> = new Proxy(
  {} as Record<string, ModelMock>,
  {
    get: (_target, property: string) => {
      if (!models.has(property)) {
        models.set(property, createModelMock());
      }
      return models.get(property);
    },
  }
);

export const resetPrismaMock = () => {
  models.forEach((model) => {
    Object.values(model).forEach((method) => method.mockReset());
  });
};

/** Factory for `vi.mock('@prisma/client', prismaModuleMock)`. */
export const prismaModuleMock = () => ({
  PrismaClient: vi.fn(() => prismaMock),
  Role: {
    SYSTEM_ADMINISTRATOR: 'SYSTEM_ADMINISTRATOR',
    HR_OFFICER: 'HR_OFFICER',
    EXECUTIVE: 'EXECUTIVE',
    SUPERVISOR: 'SUPERVISOR',
    MANAGER: 'MANAGER',
    OFFICER: 'OFFICER',
    ASSISTANT: 'ASSISTANT',
    EMPLOYEE: 'EMPLOYEE',
  },
  Status: { ACTIVE: 'ACTIVE', SUSPENDED: 'SUSPENDED', TERMINATED: 'TERMINATED' },
  AssetCategory: {},
});
