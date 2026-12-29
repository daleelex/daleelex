import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyToken: vi.fn(),
  getUser: vi.fn(),
  candidates: vi.fn(),
  teams: vi.fn(),
  services: vi.fn(),
}));

vi.mock('@clerk/backend', () => ({
  verifyToken: mocks.verifyToken,
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({
  prisma: {
    repositoryCandidate: { findMany: mocks.candidates },
    team: { findMany: mocks.teams },
    service: { findMany: mocks.services },
  },
}));

import { repositoryCandidatesRoute } from './routes/repositoryCandidates.js';

const row = (repository: string, suggestedOwnerSlug: string | null) => ({
  repository,
  description: null,
  language: 'Go',
  topics: [],
  fork: false,
  private: true,
  pushedAt: null,
  suggestedId: 'svc-x',
  suggestedName: 'X',
  suggestedOwnerSlug,
  ownerCheckedAt: null,
  firstSeenAt: new Date('2026-12-01T00:00:00.000Z'),
  lastSeenAt: new Date('2026-12-02T00:00:00.000Z'),
});

async function get(signedIn = true) {
  const app = Fastify();
  await app.register(repositoryCandidatesRoute, { prefix: '/api/v1' });
  return app.inject({
    method: 'GET',
    url: '/api/v1/import/repositories',
    headers: signedIn ? { authorization: 'Bearer session-token' } : {},
  });
}

describe('GET /import/repositories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.verifyToken.mockResolvedValue({ sub: 'user-1' });
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    mocks.candidates.mockResolvedValue([]);
    mocks.teams.mockResolvedValue([]);
    mocks.services.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers 401 without a token and 403 to a non-admin, reading nothing', async () => {
    expect((await get(false)).statusCode).toBe(401);

    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    const response = await get();
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('admin_forbidden');
    expect(mocks.candidates).not.toHaveBeenCalled();
  });

  it('says whether the suggested owner is a team the portal already has', async () => {
    mocks.candidates.mockResolvedValue([
      row('acme/a', 'platform'),
      row('acme/b', 'unknown'),
      row('acme/c', null),
    ]);
    mocks.teams.mockResolvedValue([{ id: 'platform', name: 'Platform' }]);

    const body = (await get()).json();
    expect(body.data.map((item: { suggestedOwner: unknown }) => item.suggestedOwner)).toEqual([
      { teamId: 'platform', teamName: 'Platform' },
      { teamId: 'unknown', teamName: null },
      null,
    ]);
    expect(body.scannedAt).toBe('2026-12-02T00:00:00.000Z');
  });

  it('leaves out a repository registered since the last scan', async () => {
    mocks.candidates.mockResolvedValue([row('acme/Payments', null), row('acme/search', null)]);
    mocks.services.mockResolvedValue([{ repository: 'acme/payments' }]);

    const body = (await get()).json();
    expect(body.total).toBe(1);
    expect(body.data[0].repository).toBe('acme/search');
  });
});
