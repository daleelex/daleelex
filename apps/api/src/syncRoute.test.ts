import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  findFirst: vi.fn(),
  issues: vi.fn(),
  services: vi.fn(),
  service: vi.fn(),
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => ({ sub: 'user-1' }),
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({
  prisma: {
    syncRun: { findFirst: mocks.findFirst },
    syncIssue: { findMany: mocks.issues },
    service: { findMany: mocks.services, findFirst: mocks.service },
  },
}));

import { syncRoute } from './routes/sync.js';

async function get(path = 'sync/status') {
  const app = Fastify();
  await app.register(syncRoute, { prefix: '/api/v1' });
  return app.inject({
    method: 'GET',
    url: `/api/v1/${path}`,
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
    expect((await get('sync/issues')).statusCode).toBe(403);
    expect(mocks.issues).not.toHaveBeenCalled();
  });

  it('puts warnings last and leaves out deleted services', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    const body = (await get('sync/issues')).json();
    expect(body.data.map((issue: { id: number }) => issue.id)).toEqual([2, 1]);
    expect(body.data[0].service).toEqual({ id: 'svc-pay', name: 'Payments' });
    expect(body.total).toBe(2);
  });
});

describe('GET /services/:id/sync-issues', () => {
  const issue = (id: number, step: string, reason: string) => ({
    id,
    step,
    reason,
    repository: 'acme/pay',
    messages: ['the detail'],
    firstSeenAt: new Date('2026-12-01T00:00:00.000Z'),
  });
  const down = { steps: [{ step: 'docs', status: 'failed', reason: 'token_rejected' }] };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    mocks.service.mockResolvedValue({ id: 'svc-pay', repository: 'acme/pay' });
    mocks.issues.mockResolvedValue([
      issue(1, 'catalog', 'invalid_files'),
      issue(2, 'docs', 'not_found'),
    ]);
    mocks.findFirst.mockResolvedValue(down);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('tells anyone signed in, but keeps raw errors for administrators', async () => {
    const response = await get('services/svc-pay/sync-issues');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.map((row: { messages: string[] }) => row.messages)).toEqual([
      ['the detail'],
      [],
    ]);
    expect(body.interrupted).toEqual(['docs']);
  });

  it('does not say a demo or repository-less service is out of date', async () => {
    for (const repository of [null, 'daleelex-demo/pay']) {
      mocks.service.mockResolvedValue({ id: 'svc-pay', repository });
      expect((await get('services/svc-pay/sync-issues')).json().interrupted).toEqual([]);
    }
  });

  it('answers 404 for a service that is not there', async () => {
    mocks.service.mockResolvedValue(null);
    expect((await get('services/svc-x/sync-issues')).statusCode).toBe(404);
  });
});
