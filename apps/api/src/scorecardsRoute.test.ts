import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  serviceFindMany: vi.fn(),
  checkFindMany: vi.fn(),
  queryRaw: vi.fn(),
}));

vi.mock('./db.js', () => ({
  prisma: {
    service: { findMany: mocks.serviceFindMany },
    scorecardCheck: { findMany: mocks.checkFindMany },
    $queryRaw: mocks.queryRaw,
  },
}));

vi.mock('./clerkAuth.js', () => ({ requireClerkUser: async () => {} }));

import { scorecardsRoute } from './routes/scorecards.js';

async function get(path: string) {
  const app = Fastify();
  await app.register(scorecardsRoute, { prefix: '/api/v1' });
  return app.inject({ method: 'GET', url: `/api/v1${path}` });
}

describe('scorecard period routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.serviceFindMany.mockResolvedValue([{ id: 'svc', name: 'Service', tier: 1, owner: null }]);
    mocks.checkFindMany.mockResolvedValue([
      { id: 'chk', label: 'Check', category: 'basics', weight: 5, enabled: true },
    ]);
    mocks.queryRaw.mockResolvedValue([]);
  });

  describe.each(['/scorecards/changes', '/scorecards/trend'])('%s', (path) => {
    it.each(['0', '366', '1.5', 'week', ''])('rejects days=%s', async (days) => {
      const response = await get(`${path}?days=${days}`);

      expect(response.statusCode).toBe(422);
      expect(response.json().error.code).toBe('validation_failed');
      expect(mocks.queryRaw).not.toHaveBeenCalled();
    });

    it('defaults to 30 days', async () => {
      const response = await get(path);

      expect(response.statusCode).toBe(200);
      const since = mocks.queryRaw.mock.calls[0]![1] as Date;
      expect(Math.round((Date.now() - since.getTime()) / 86_400_000)).toBe(30);
    });
  });

  it('returns one trend point a day, including both ends', async () => {
    const response = await get('/scorecards/trend?days=90');

    expect(response.json().points).toHaveLength(91);
  });
});
