import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantSource } from './assistant/retrieval.js';
import { AssistantModelError, type AssistantModel } from './assistant/model.js';
import { ASSISTANT_NOT_ENOUGH_INFORMATION } from './assistant/prompt.js';

vi.mock('./db.js', () => ({ prisma: {} }));

vi.mock('./clerkAuth.js', () => ({
  requireClerkUser: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.headers.authorization) {
      return reply.code(401).send({
        error: { code: 'missing_session_token', message: 'Sign in.', details: {} },
        request_id: request.id,
      });
    }
    request.clerkUserId = 'user-1';
  },
}));

import { assistantRoute, type AssistantRouteOptions } from './routes/assistant.js';

const SOURCES: AssistantSource[] = [
  {
    label: 'S1',
    citation: {
      kind: 'service',
      serviceId: 'svc-auth-001',
      serviceName: 'Authentication Gateway',
      asOf: '2026-12-01T00:00:00.000Z',
    },
    text: 'Service: Authentication Gateway (id: svc-auth-001)\nOwner team: Platform Identity',
  },
  {
    label: 'S2',
    citation: {
      kind: 'doc',
      serviceId: 'svc-auth-001',
      serviceName: 'Authentication Gateway',
      docId: 7,
      title: 'Runbook',
      path: 'docs/runbook.md',
      asOf: '2026-12-02T00:00:00.000Z',
    },
    text: 'TechDocs page: "Runbook"\nExcerpt:\nRotate keys monthly.',
  },
];

const complete = vi.fn<Parameters<AssistantModel['complete']>, Promise<string>>();
const retrieve = vi.fn<[string], Promise<AssistantSource[]>>();

async function buildApp(overrides: AssistantRouteOptions = {}) {
  const app = Fastify();
  await app.register(assistantRoute, {
    prefix: '/api/v1',
    resolveModel: () => ({ complete }),
    retrieve,
    ...overrides,
  });
  return app;
}

function ask(app: Awaited<ReturnType<typeof buildApp>>, body: unknown, auth = true) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/assistant/query',
    headers: auth ? { authorization: 'Bearer test-token' } : {},
    payload: body as object,
  });
}

describe('assistant route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    retrieve.mockResolvedValue(SOURCES);
    complete.mockResolvedValue('Platform Identity owns the Authentication Gateway [S1].');
  });

  it('requires a signed-in user', async () => {
    const response = await ask(await buildApp(), { question: 'Who owns auth?' }, false);

    expect(response.statusCode).toBe(401);
    expect(retrieve).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing question', {}],
    ['an empty question', { question: '' }],
    ['a whitespace-only question', { question: '   ' }],
    ['an over-long question', { question: 'x'.repeat(501) }],
  ])('rejects %s with 422', async (_label, body) => {
    const response = await ask(await buildApp(), body);

    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe('validation_failed');
    expect(complete).not.toHaveBeenCalled();
  });

  it('answers from retrieved context and cites the sources the answer marks', async () => {
    const response = await ask(await buildApp(), { question: '  Who owns auth?  ' });

    expect(response.statusCode).toBe(200);
    expect(retrieve).toHaveBeenCalledWith('Who owns auth?');
    expect(response.json()).toEqual({
      answer: 'Platform Identity owns the Authentication Gateway [S1].',
      grounded: true,
      citations: [SOURCES[0].citation],
    });
  });

  it('sends the model only the system prompt and the retrieved context', async () => {
    await ask(await buildApp(), { question: 'Who owns auth?' });

    const [messages] = complete.mock.calls[0];
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('ONLY the DaleelEx context');
    expect(messages[0].content).toContain(ASSISTANT_NOT_ENOUGH_INFORMATION);
    expect(messages[1].content).toContain('[S1]\nService: Authentication Gateway');
    expect(messages[1].content).toContain('[S2]\nTechDocs page: "Runbook"');
    expect(messages[1].content).toMatch(/Question: Who owns auth\?$/);
  });

  it('declines without calling the model when nothing matches', async () => {
    retrieve.mockResolvedValue([]);

    const response = await ask(await buildApp(), { question: 'What is the weather?' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      answer: ASSISTANT_NOT_ENOUGH_INFORMATION,
      grounded: false,
      citations: [],
    });
    expect(complete).not.toHaveBeenCalled();
  });

  it('passes the model decline through with no citations', async () => {
    complete.mockResolvedValue("I couldn't find enough information in DaleelEx.");

    const response = await ask(await buildApp(), { question: 'Who owns billing?' });

    expect(response.json()).toEqual({
      answer: ASSISTANT_NOT_ENOUGH_INFORMATION,
      grounded: false,
      citations: [],
    });
  });

  it('reports an unconfigured model as 503 before touching the catalogue', async () => {
    const response = await ask(await buildApp({ resolveModel: () => null }), {
      question: 'Who owns auth?',
    });

    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe('assistant_not_configured');
    expect(retrieve).not.toHaveBeenCalled();
  });

  it.each([
    ['assistant_timeout', 504],
    ['assistant_unavailable', 502],
    ['assistant_overloaded', 503],
  ] as const)('maps %s from the model to %i', async (code, status) => {
    complete.mockRejectedValue(new AssistantModelError(code, 'model trouble'));

    const response = await ask(await buildApp(), { question: 'Who owns auth?' });

    expect(response.statusCode).toBe(status);
    expect(response.json().error).toMatchObject({ code, message: 'model trouble' });
    expect(response.json().request_id).toBeTruthy();
  });

  it('turns away requests beyond the concurrency cap and frees the slot afterwards', async () => {
    let release!: (value: string) => void;
    complete.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const app = await buildApp({ maxConcurrent: 1 });

    const first = ask(app, { question: 'Who owns auth?' });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));

    const second = await ask(app, { question: 'Who owns auth?' });
    expect(second.statusCode).toBe(503);
    expect(second.json().error.code).toBe('assistant_overloaded');
    expect(second.headers['retry-after']).toBe('10');

    release('Done [S1].');
    expect((await first).statusCode).toBe(200);
    expect((await ask(app, { question: 'Who owns auth?' })).statusCode).toBe(200);
  });

  it('exposes nothing but POST /assistant/query', async () => {
    const app = await buildApp();
    await app.ready();

    const routes = app
      .printRoutes({ commonPrefix: false })
      .split('\n')
      .filter((line) => line.includes('('));
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatch(/\/api\/v1\/assistant\/query \(POST\)/);
  });
});
