import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyToken: vi.fn(),
  getUser: vi.fn(),
  candidates: vi.fn(),
  teams: vi.fn(),
  services: vi.fn(),
  updateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock('@clerk/backend', () => ({
  verifyToken: mocks.verifyToken,
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({
  prisma: {
    repositoryCandidate: { findMany: mocks.candidates, updateMany: mocks.updateMany },
    team: { findMany: mocks.teams },
    service: { findMany: mocks.services },
    $transaction: mocks.transaction,
  },
}));

import { repositoryCandidatesRoute } from './routes/repositoryCandidates.js';

const row = (
  repository: string,
  suggestedOwnerSlug: string | null,
  otherOwnerSlugs: string[] = [],
) => ({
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
  otherOwnerSlugs,
  ignoredAt: null as Date | null,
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

  it('lists every suggested owner and whether the portal has that team', async () => {
    mocks.candidates.mockResolvedValue([
      row('acme/a', 'platform', ['unknown']),
      row('acme/b', 'unknown'),
      row('acme/c', null),
    ]);
    mocks.teams.mockResolvedValue([{ id: 'platform', name: 'Platform' }]);

    const body = (await get()).json();
    const platform = { teamId: 'platform', teamName: 'Platform' };
    const unknown = { teamId: 'unknown', teamName: null };
    expect(body.data.map((item: { suggestedOwners: unknown }) => item.suggestedOwners)).toEqual([
      [platform, unknown],
      [unknown],
      [],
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

async function post(path: string, payload: unknown, signedIn = true) {
  const app = Fastify();
  await app.register(repositoryCandidatesRoute, { prefix: '/api/v1' });
  return app.inject({
    method: 'POST',
    url: `/api/v1${path}`,
    headers: signedIn ? { authorization: 'Bearer session-token' } : {},
    payload: payload as object,
  });
}

const item = (repository: string, overrides: Record<string, unknown> = {}) => ({
  repository,
  id: `svc-${repository.split('/')[1]}`,
  name: 'A service',
  type: 'api',
  tier: 2,
  lifecycle: 'production',
  ownerTeamId: null,
  ...overrides,
});

describe('changing import candidates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.verifyToken.mockResolvedValue({ sub: 'user-1' });
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    mocks.transaction.mockResolvedValue(undefined);
    mocks.updateMany.mockResolvedValue({ count: 2 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['/import/repositories', { items: [item('acme/a')] }],
    ['/import/repositories/ignore', { repositories: ['acme/a'], ignored: true }],
  ])('POST %s writes nothing for anyone but an admin', async (path, payload) => {
    expect((await post(path, payload, false)).statusCode).toBe(401);
    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    expect((await post(path, payload)).statusCode).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('carries on past a repository that fails and reports both outcomes', async () => {
    mocks.transaction
      .mockRejectedValueOnce(Object.assign(new Error('fk'), { code: 'P2003' }))
      .mockRejectedValueOnce(new Error('secret connection string'))
      .mockResolvedValueOnce(undefined);

    const response = await post('/import/repositories', {
      items: [item('acme/a', { ownerTeamId: 'gone' }), item('acme/b'), item('acme/c')],
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      imported: [{ repository: 'acme/c', serviceId: 'svc-c' }],
      failed: [
        {
          repository: 'acme/a',
          code: 'team_not_found',
          message: 'Team "gone" does not exist.',
        },
        {
          repository: 'acme/b',
          code: 'import_failed',
          message: 'This repository could not be imported. Try again.',
        },
      ],
    });
  });

  it.each([
    ['an ID with spaces', { id: 'My Service' }],
    ['a blank name', { name: '  ' }],
    ['an unknown type', { type: 'library' }],
    ['a missing tier', { tier: undefined }],
  ])('refuses %s before importing anything', async (_, overrides) => {
    const response = await post('/import/repositories', {
      items: [item('acme/ok'), item('acme/a', overrides)],
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('validation_failed');
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('ignores repositories and puts them back', async () => {
    const repositories = ['acme/a', 'acme/b'];
    const response = await post('/import/repositories/ignore', { repositories, ignored: true });
    expect(response.json()).toEqual({ updated: 2 });
    await post('/import/repositories/ignore', { repositories, ignored: false });

    expect(mocks.updateMany.mock.calls.map(([args]) => args)).toEqual([
      { where: { repository: { in: repositories } }, data: { ignoredAt: expect.any(Date) } },
      { where: { repository: { in: repositories } }, data: { ignoredAt: null } },
    ]);
  });
});
