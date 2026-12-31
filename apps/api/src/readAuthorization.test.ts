import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyToken: vi.fn(),
  dbAccess: vi.fn(),
}));

vi.mock('@clerk/backend', () => ({
  verifyToken: mocks.verifyToken,
  createClerkClient: () => ({ users: { getUser: vi.fn() } }),
}));

vi.mock('./db.js', () => {
  const model = (methods: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(methods).map(([name, result]) => [
        name,
        async () => {
          mocks.dbAccess(name);
          return result;
        },
      ]),
    );
  return {
    prisma: {
      service: model({ findMany: [], findFirst: { id: 'svc-1' }, count: 1 }),
      team: model({ findMany: [], count: 1 }),
      serviceDoc: model({
        findMany: [{ id: 1, path: 'README.md', title: 'Readme' }],
        findFirst: {
          id: 1,
          serviceId: 'svc-1',
          path: 'README.md',
          title: 'Readme',
          content: '# Readme',
          fetchedAt: new Date('2026-01-01T00:00:00.000Z'),
        },
        count: 1,
      }),
      scorecardCheck: model({ findMany: [] }),
      syncIssue: model({ findMany: [] }),
      syncRun: model({ findFirst: null }),
      integrationConfig: model({ findUnique: null }),
      ...model({ $queryRaw: [] }),
    },
  };
});

import { registerApi } from './app.js';

const PUBLIC_ROUTES = ['/api/v1/health'];
const CATALOGUE_READS = [
  '/api/v1/stats',
  '/api/v1/services',
  '/api/v1/services/:id/scorecard',
  '/api/v1/scorecards/summary',
  '/api/v1/scorecards/changes',
  '/api/v1/scorecards/trend',
  '/api/v1/teams',
  '/api/v1/docs',
  '/api/v1/services/:id/docs',
  '/api/v1/services/:id/docs/:docId',
  '/api/v1/services/:id/sync-issues',
  '/api/v1/integrations/jenkins',
  '/api/v1/integrations/jenkins/health',
];

// Valid enough to pass each route's schema, which Fastify checks before the preHandler.
const LOGS_QUERY = 'start=2026-08-01T09%3A00%3A00.000Z&end=2026-08-01T10%3A00%3A00.000Z';
const toUrl = (route: string) =>
  route.replace(':id', 'svc-1').replace(':docId', '1') +
  (route.endsWith('/logs') ? `?${LOGS_QUERY}` : '');

async function buildApi() {
  const app = Fastify();
  const getRoutes: string[] = [];
  app.addHook('onRoute', (route) => {
    if ([route.method].flat().includes('GET')) getRoutes.push(route.url);
  });
  await registerApi(app);
  await app.ready();
  return { app, getRoutes };
}

describe('read authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    vi.stubEnv('JENKINS_BASE_URL', '');
    mocks.verifyToken.mockResolvedValue({ sub: 'user-1' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Walks the registered routes rather than a list, so a new GET route added without
  // auth fails here until it is protected or deliberately made public.
  it('answers 401 without a token on every GET route except the public ones', async () => {
    const { app, getRoutes } = await buildApi();
    expect(getRoutes).toEqual(expect.arrayContaining([...PUBLIC_ROUTES, ...CATALOGUE_READS]));

    const statuses: Record<string, number> = {};
    for (const route of getRoutes.filter((url) => !PUBLIC_ROUTES.includes(url))) {
      statuses[route] = (await app.inject({ method: 'GET', url: toUrl(route) })).statusCode;
    }

    expect(statuses).toEqual(Object.fromEntries(Object.keys(statuses).map((r) => [r, 401])));
    expect(mocks.dbAccess).not.toHaveBeenCalled();
  });

  it('keeps the health check public', async () => {
    const { app } = await buildApi();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
  });

  it.each(CATALOGUE_READS)('serves %s to any signed-in user', async (route) => {
    const { app } = await buildApi();
    const response = await app.inject({
      method: 'GET',
      url: toUrl(route),
      headers: { authorization: 'Bearer session-token' },
    });
    expect(response.statusCode).toBe(200);
  });

  it('rejects a token Clerk cannot verify', async () => {
    mocks.verifyToken.mockRejectedValue(new Error('expired'));
    const { app } = await buildApi();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/services',
      headers: { authorization: 'Bearer stale' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('invalid_session_token');
  });
});
