import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), findFirst: vi.fn() }));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => ({ sub: 'user-1' }),
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({ prisma: { syncRun: { findFirst: mocks.findFirst } } }));

import { syncRoute } from './routes/sync.js';

async function get() {
  const app = Fastify();
  await app.register(syncRoute, { prefix: '/api/v1' });
  return app.inject({
    method: 'GET',
    url: '/api/v1/sync/status',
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
