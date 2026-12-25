import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const queryResults: unknown[][] = [];
const findManyResults: Record<string, unknown[]> = {};

/**
 * A Prisma stand-in that records every method the retrieval touches and fails on
 * anything that could write, so a future edit that mutates fails this test.
 */
function delegate(model: string) {
  return new Proxy(
    {},
    {
      get(_target, method: string) {
        return async () => {
          calls.push(`${model}.${method}`);
          if (method !== 'findMany') throw new Error(`write-capable call: ${model}.${method}`);
          return findManyResults[model] ?? [];
        };
      },
    },
  );
}

vi.mock('./db.js', () => ({
  prisma: new Proxy(
    {},
    {
      get(_target, key: string) {
        if (key === '$queryRaw') {
          return async () => {
            calls.push('$queryRaw');
            return queryResults.shift() ?? [];
          };
        }
        if (key.startsWith('$')) {
          return () => {
            throw new Error(`unexpected prisma call: ${key}`);
          };
        }
        return delegate(key);
      },
    },
  ),
}));

import {
  assembleSources,
  docExcerpt,
  formatList,
  formatService,
  maxContextChars,
  retrieveAssistantContext,
  searchTerms,
  toTsQuery,
  type ServiceFacts,
} from './assistant/retrieval.js';
import { ASSISTANT_NOT_ENOUGH_INFORMATION, finalizeAnswer } from './assistant/prompt.js';
import { createOllamaModel, getAssistantConfig } from './assistant/model.js';

const ranAt = new Date('2026-12-10T08:00:00.000Z');
const updatedAt = new Date('2026-12-01T12:00:00.000Z');

const authService: ServiceFacts = {
  id: 'svc-auth-001',
  name: 'Authentication Gateway',
  description: 'OAuth2 gateway.',
  type: 'api',
  tier: 1,
  lifecycle: 'production',
  language: 'Go',
  repository: 'platform/auth-gateway',
  sloTarget: '99.95%',
  sloWindow: '30d',
  tags: ['critical'],
  updatedAt,
  owner: {
    id: 'platform-identity',
    name: 'Platform Identity',
    slackChannel: '#identity',
    onCallSchedule: null,
  },
  dependsOn: [{ id: 'svc-gw-005', name: 'Edge Gateway' }],
  dependedOnBy: [{ id: 'svc-web-002', name: 'Customer Portal' }],
  links: [{ title: 'Runbook', type: 'runbook', url: 'https://runbook.internal/auth' }],
  scorecard: [
    { label: 'README present', status: 'pass', message: null, ranAt, weight: 5 },
    { label: 'Runbook linked', status: 'fail', message: 'No runbook link', ranAt, weight: 5 },
  ],
};

describe('assistant retrieval', () => {
  beforeEach(() => {
    calls.length = 0;
    queryResults.length = 0;
    for (const key of Object.keys(findManyResults)) delete findManyResults[key];
  });

  it('extracts search terms without filler and builds an OR prefix tsquery', () => {
    const terms = searchTerms('Who owns the svc-auth-001 service? Who OWNS it!');
    expect(terms).toEqual(['owns', 'svc', 'auth', '001']);
    expect(toTsQuery(terms)).toBe('owns:* | svc:* | auth:* | 001:*');
    expect(searchTerms('Who is it?')).toEqual([]);
  });

  it('describes ownership, dependencies, scorecard and freshness for a service', () => {
    const text = formatService(authService);

    expect(text).toContain(
      'Owner team: Platform Identity (id: platform-identity); Slack: #identity',
    );
    expect(text).toContain('Depends on: Edge Gateway (id: svc-gw-005)');
    expect(text).toContain('Depended on by: Customer Portal (id: svc-web-002)');
    expect(text).toContain('Scorecard: 50/100');
    expect(text).toContain('- Runbook linked: fail (No runbook link)');
    expect(text).toContain('Scorecard results as of: 2026-12-10T08:00:00.000Z');
    expect(text).toContain('Catalogue record last updated: 2026-12-01T12:00:00.000Z');
  });

  it('says so when a service has no owner', () => {
    expect(formatService({ ...authService, owner: null })).toContain('Owner team: none assigned');
  });

  it('picks the doc paragraphs that mention the search terms, in document order', () => {
    const md =
      '# Intro\n\nGeneral words.\n\n## Rotation\n\nRotate the signing keys monthly.\n\nKeys live in vault.';
    expect(docExcerpt(md, ['keys', 'rotate'])).toBe(
      'Rotate the signing keys monthly.\n\nKeys live in vault.',
    );
    expect(docExcerpt(md, ['nothing'], 20)).toBe('# Intro\n\nGeneral wo…');
  });

  it('reads the context budget from the environment, ignoring unusable values', () => {
    expect(maxContextChars({ ASSISTANT_MAX_CONTEXT_CHARS: '3000' })).toBe(3000);
    for (const value of [undefined, '', 'lots', '-1', '0', '10', '3000.5']) {
      expect(maxContextChars({ ASSISTANT_MAX_CONTEXT_CHARS: value })).toBe(12_000);
    }
  });

  it('keeps the context within budget and labels sources in order', () => {
    const citation = { kind: 'team' as const, teamId: 't', teamName: 'T', asOf: null };
    const sources = assembleSources(
      [
        { citation, text: 'a'.repeat(600) },
        { citation, text: 'b'.repeat(600) },
        { citation, text: 'c'.repeat(600) },
      ],
      1000,
    );

    expect(sources.map((s) => s.label)).toEqual(['S1', 'S2']);
    expect(sources[1].text).toHaveLength(400);
    expect(sources.reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(1000);
  });

  it('returns nothing and queries nothing for a question with no searchable terms', async () => {
    expect(await retrieveAssistantContext('Who is it?')).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('answers "what teams are there?" from the team list, without searching docs', async () => {
    findManyResults.team = [
      { id: 'devops-01', name: 'DevOps' },
      { id: 'core', name: 'Core' },
    ];

    expect(await retrieveAssistantContext('what teams are there?')).toEqual([
      {
        label: 'S1',
        citation: { kind: 'list', list: 'teams', asOf: null },
        text: 'Complete count of teams in DaleelEx: 2\n- DevOps (id: devops-01)\n- Core (id: core)',
      },
    ]);
    expect(calls).toEqual(['team.findMany']);
  });

  it('lists services with their tier and owner', async () => {
    findManyResults.service = [
      { id: 'svc-1', name: 'One', tier: 1, owner: { name: 'DevOps' } },
      { id: 'svc-2', name: 'Two', tier: 2, owner: null },
    ];

    const [source] = await retrieveAssistantContext('How many services are there?');
    expect(source.citation).toEqual({ kind: 'list', list: 'services', asOf: null });
    expect(source.text).toBe(
      'Complete count of services in DaleelEx: 2\n' +
        '- One (id: svc-1), tier 1, owner: DevOps\n' +
        '- Two (id: svc-2), tier 2, owner: none',
    );
  });

  it('does not add a list to a question about one team or service', async () => {
    const sources = await retrieveAssistantContext('Which team owns the auth service?');
    expect(sources).toEqual([]);
    expect(new Set(calls)).toEqual(new Set(['$queryRaw']));
  });

  it('caps a long list but keeps the true total', () => {
    const entries = Array.from({ length: 500 }, (_, i) => `Team ${i}`);
    const text = formatList('teams', entries, 200);
    expect(text.length).toBeLessThan(250);
    expect(text).toContain('Complete count of teams in DaleelEx: 500');
    const shown = text.match(/^- /gm)!.length;
    expect(text).toContain(`(${500 - shown} more not shown)`);
  });

  it('assembles services, teams and TechDocs using only read queries', async () => {
    queryResults.push(
      [{ id: 'svc-auth-001' }], // services
      [{ id: 'platform-identity' }], // teams
      [{ id: 7 }], // docs
      [
        {
          serviceId: 'svc-auth-001',
          label: 'README present',
          weight: 5,
          status: 'pass',
          message: null,
          ranAt,
        },
      ], // latest scorecard
    );
    findManyResults.service = [
      {
        ...authService,
        owner: authService.owner,
        links: authService.links,
        dependencies: [{ dependsOn: { id: 'svc-gw-005', name: 'Edge Gateway' } }],
        dependents: [],
      },
    ];
    findManyResults.team = [
      {
        id: 'platform-identity',
        name: 'Platform Identity',
        slackChannel: '#identity',
        onCallSchedule: 'PD-1',
        updatedAt,
        services: [{ id: 'svc-auth-001', name: 'Authentication Gateway', tier: 1 }],
      },
    ];
    findManyResults.serviceDoc = [
      {
        id: 7,
        title: 'Auth runbook',
        path: 'docs/runbook.md',
        contentMd: 'Rotate auth keys monthly.',
        fetchedAt: ranAt,
        service: { id: 'svc-auth-001', name: 'Authentication Gateway' },
      },
    ];

    const sources = await retrieveAssistantContext('Who owns auth and how do I rotate keys?');

    expect(sources.map((s) => [s.label, s.citation.kind])).toEqual([
      ['S1', 'team'],
      ['S2', 'service'],
      ['S3', 'doc'],
    ]);
    expect(sources[0].text).toContain('Owns: Authentication Gateway (id: svc-auth-001, tier 1)');
    expect(sources[1].text).toContain('Owner team: Platform Identity');
    expect(sources[1].text).toContain('Depends on: Edge Gateway (id: svc-gw-005)');
    expect(sources[1].text).toContain('- README present: pass');
    expect(sources[2].text).toContain('Rotate auth keys monthly.');
    expect(sources[2].citation).toEqual({
      kind: 'doc',
      serviceId: 'svc-auth-001',
      serviceName: 'Authentication Gateway',
      docId: 7,
      title: 'Auth runbook',
      path: 'docs/runbook.md',
      asOf: ranAt.toISOString(),
    });
    expect(new Set(calls)).toEqual(
      new Set(['$queryRaw', 'service.findMany', 'team.findMany', 'serviceDoc.findMany']),
    );
  });
});

describe('assistant context budget', () => {
  it('limits what retrieval returns to the configured size', async () => {
    vi.stubEnv('ASSISTANT_MAX_CONTEXT_CHARS', '1000');
    try {
      queryResults.push([], [{ id: 'team-a' }], []);
      findManyResults.team = [
        {
          id: 'team-a',
          name: 'A'.repeat(5000),
          slackChannel: null,
          onCallSchedule: null,
          updatedAt,
          services: [],
        },
      ];
      const sources = await retrieveAssistantContext('What does platform own?');
      expect(sources).toHaveLength(1);
      expect(sources[0].text).toHaveLength(1000);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('assistant answers', () => {
  const sources = [
    {
      label: 'S1',
      citation: { kind: 'team' as const, teamId: 'a', teamName: 'A', asOf: null },
      text: '',
    },
    {
      label: 'S2',
      citation: { kind: 'team' as const, teamId: 'b', teamName: 'B', asOf: null },
      text: '',
    },
  ];

  it('cites only the sources the answer marks, once each, ignoring unknown markers', () => {
    expect(finalizeAnswer('B [S2], again [s2], and [S9].', sources).citations).toEqual([
      sources[1].citation,
    ]);
  });

  it('cites every supplied source when the answer marks none', () => {
    expect(finalizeAnswer('Team A and B.', sources).citations).toHaveLength(2);
  });

  it.each(['', '   ', 'Sorry, I couldn’t find enough information in DaleelEx about that.'])(
    'turns %j into the fixed decline',
    (raw) => {
      expect(finalizeAnswer(raw, sources)).toEqual({
        answer: ASSISTANT_NOT_ENOUGH_INFORMATION,
        grounded: false,
        citations: [],
      });
    },
  );
});

describe('assistant model client', () => {
  it('is not configured without both a valid http(s) URL and a model', () => {
    expect(getAssistantConfig({})).toBeNull();
    expect(getAssistantConfig({ ASSISTANT_BASE_URL: 'http://x:11434' })).toBeNull();
    expect(getAssistantConfig({ ASSISTANT_BASE_URL: 'ftp://x', ASSISTANT_MODEL: 'm' })).toBeNull();
    expect(
      getAssistantConfig({ ASSISTANT_BASE_URL: 'not a url', ASSISTANT_MODEL: 'm' }),
    ).toBeNull();
    expect(
      getAssistantConfig({
        ASSISTANT_BASE_URL: 'http://10.0.0.5:11434/',
        ASSISTANT_MODEL: ' qwen2.5:3b ',
        ASSISTANT_TIMEOUT_MS: 'soon',
      }),
    ).toEqual({ baseUrl: 'http://10.0.0.5:11434', model: 'qwen2.5:3b', timeoutMs: 60_000 });
  });

  const config = { baseUrl: 'http://model:11434', model: 'm', timeoutMs: 1000 };
  const messages = [{ role: 'user' as const, content: 'hi' }];

  it('posts a non-streaming chat request and returns the message content', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: { role: 'assistant', content: 'hello' } })),
      );

    await expect(createOllamaModel(config, fetchImpl).complete(messages)).resolves.toBe('hello');
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://model:11434/api/chat');
    expect(JSON.parse(init.body)).toMatchObject({
      model: 'm',
      messages,
      stream: false,
      options: { num_predict: 300 },
      keep_alive: -1,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('marks an answer that was cut off at the length cap', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: { content: 'It owns ' }, done_reason: 'length' })),
      );
    await expect(createOllamaModel(config, fetchImpl).complete(messages)).resolves.toBe('It owns…');
  });

  it.each([
    ['a timeout', () => Promise.reject(new DOMException('t', 'TimeoutError')), 'assistant_timeout'],
    [
      'a refused connection',
      () => Promise.reject(new TypeError('fetch failed')),
      'assistant_unavailable',
    ],
    ['HTTP 503', () => Promise.resolve(new Response('', { status: 503 })), 'assistant_overloaded'],
    ['HTTP 429', () => Promise.resolve(new Response('', { status: 429 })), 'assistant_overloaded'],
    ['HTTP 404', () => Promise.resolve(new Response('', { status: 404 })), 'assistant_unavailable'],
    [
      'a malformed body',
      () => Promise.resolve(new Response('{"oops":1}')),
      'assistant_unavailable',
    ],
  ])('reports %s as %s', async (_label, impl, code) => {
    const model = createOllamaModel(config, vi.fn().mockImplementation(impl));
    await expect(model.complete(messages)).rejects.toMatchObject({ code });
  });
});
