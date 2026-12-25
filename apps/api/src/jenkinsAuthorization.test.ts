import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  verifyToken: vi.fn(),
  getUser: vi.fn(),
  saveJenkinsConfig: vi.fn(),
  testJenkinsConnection: vi.fn(),
}));

vi.mock('@clerk/backend', () => ({
  verifyToken: mocks.verifyToken,
  createClerkClient: () => ({ users: { getUser: mocks.getUser } }),
}));
vi.mock('./db.js', () => ({ prisma: {} }));
vi.mock('./integrations/jenkins.js', () => ({
  JenkinsConfigError: class extends Error {},
  checkJenkinsHealth: vi.fn(),
  getJenkinsConfig: vi.fn().mockResolvedValue({ source: 'db' }),
  saveJenkinsConfig: mocks.saveJenkinsConfig,
  testJenkinsConnection: mocks.testJenkinsConnection,
}));

import { integrationsRoute } from './routes/integrations.js';

const cases = [
  { method: 'PUT', url: '/api/v1/integrations/jenkins', action: mocks.saveJenkinsConfig },
  { method: 'POST', url: '/api/v1/integrations/jenkins/test', action: mocks.testJenkinsConnection },
] as const;

async function send(method: 'PUT' | 'POST', url: string, signedIn = true) {
  const app = Fastify();
  await app.register(integrationsRoute, { prefix: '/api/v1' });
  return app.inject({
    method,
    url,
    headers: signedIn ? { authorization: 'Bearer session-token' } : {},
    payload: { baseUrl: 'http://jenkins:8080', username: 'ci' },
  });
}

describe.each(cases)('$method $url authorization', ({ method, url, action }) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
    mocks.verifyToken.mockResolvedValue({ sub: 'user-1' });
    mocks.getUser.mockResolvedValue({ publicMetadata: {} });
    mocks.testJenkinsConnection.mockResolvedValue({ ok: true, message: 'ok', version: null });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('answers 401 without a token', async () => {
    expect((await send(method, url, false)).statusCode).toBe(401);
    expect(action).not.toHaveBeenCalled();
  });

  it('answers 403 to a signed-in non-admin', async () => {
    const response = await send(method, url);
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('admin_forbidden');
    expect(action).not.toHaveBeenCalled();
  });

  it('runs for an admin', async () => {
    mocks.getUser.mockResolvedValue({ publicMetadata: { role: 'admin' } });
    expect((await send(method, url)).statusCode).toBe(200);
    expect(action).toHaveBeenCalledOnce();
  });
});
