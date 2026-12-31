import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  findFirst: vi.fn(),
  issues: vi.fn(),
  services: vi.fn(),
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => ({ sub: 'user-1' }),
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({
  prisma: {
    syncRun: { findFirst: mocks.findFirst },
    syncIssue: { findMany: mocks.issues },
    service: { findMany: mocks.services },
  },
}));

import { syncRoute } from './routes/sync.js';

async function get(path = 'status') {
  const app = Fastify();
  await app.register(syncRoute, { prefix: '/api/v1' });
  return app.inject({
    method: 'GET',
    url: `/api/v1/sync/${path}`,
    headers: { authorization: 'Bearer session-token' },
  });
}

describe('GET /sync/status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.findFirst.mockResolvedValue(null);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is for administrators, since details can name private repositories', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    expect((await get()).statusCode).toBe(403);
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it('answers an administrator before anything has run', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    const response = await get();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ health: 'never', lastRun: null });
  });
});

describe('GET /sync/issues', () => {
  const row = (id: number, reason: string, serviceId: string | null) => ({
    id,
    step: serviceId ? 'docs' : 'catalog',
    subject: serviceId ?? 'acme/pay',
    reason,
    repository: 'acme/pay',
    serviceId,
    messages: ['m'],
    firstSeenAt: new Date('2026-12-01T00:00:00.000Z'),
    lastSeenAt: new Date('2026-12-02T00:00:00.000Z'),
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.issues.mockResolvedValue([
      row(1, 'file_warnings', null),
      row(2, 'not_found', 'svc-pay'),
      row(3, 'not_found', 'svc-deleted'),
    ]);
    mocks.services.mockResolvedValue([{ id: 'svc-pay', name: 'Payments' }]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is for administrators', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    expect((await get('issues')).statusCode).toBe(403);
    expect(mocks.issues).not.toHaveBeenCalled();
  });

  it('puts warnings last and leaves out deleted services', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    const body = (await get('issues')).json();
    expect(body.data.map((issue: { id: number }) => issue.id)).toEqual([2, 1]);
    expect(body.data[0].service).toEqual({ id: 'svc-pay', name: 'Payments' });
    expect(body.total).toBe(2);
  });
});
