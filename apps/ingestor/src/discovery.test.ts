import { describe, expect, it } from 'vitest';
import {
  ownerSlugs,
  planDiscovery,
  suggestId,
  suggestName,
  type DiscoveryInput,
} from './discovery.js';
import type { RepositoryListing } from './githubCatalog.js';

const PUSHED = new Date('2026-12-01T10:00:00Z');

const listing = (
  repository: string,
  overrides: Partial<RepositoryListing> = {},
): RepositoryListing => ({
  repository,
  description: null,
  language: null,
  topics: [],
  fork: false,
  private: false,
  pushedAt: PUSHED,
  ...overrides,
});

const plan = (overrides: Partial<DiscoveryInput>) =>
  planDiscovery({
    listings: [],
    catalogued: [],
    unreadable: new Set(),
    stored: new Map(),
    ...overrides,
  });

const offered = (result: ReturnType<typeof plan>) =>
  result.candidates.map(({ fields }) => fields.repository);

describe('planDiscovery', () => {
  it('offers only repositories the catalogue does not know, ignoring case', () => {
    const result = plan({
      listings: [listing('acme/Payments'), listing('acme/search')],
      catalogued: ['Acme/payments'],
    });

    expect(offered(result)).toEqual(['acme/search']);
  });

  it('drops a candidate once it is catalogued or no longer listed', () => {
    const result = plan({
      listings: [listing('acme/payments'), listing('acme/search')],
      catalogued: ['acme/payments'],
      stored: new Map([
        ['acme/payments', PUSHED],
        ['acme/deleted', PUSHED],
        ['acme/search', PUSHED],
      ]),
    });

    expect(result.removals).toEqual(['acme/payments', 'acme/deleted']);
  });

  it('neither offers nor drops a repository it could not read', () => {
    const result = plan({
      listings: [listing('acme/payments')],
      unreadable: new Set(['acme/payments']),
      stored: new Map([['acme/payments', PUSHED]]),
    });

    expect(offered(result)).toEqual([]);
    expect(result.removals).toEqual([]);
  });

  it('remembers an ignored repository that GitHub stops listing', () => {
    const result = plan({
      listings: [listing('acme/search')],
      stored: new Map([
        ['acme/ignored', PUSHED],
        ['acme/deleted', PUSHED],
      ]),
      ignored: new Set(['acme/ignored']),
    });

    expect(result.removals).toEqual(['acme/deleted']);
  });

  it('keeps every candidate when GitHub lists nothing at all', () => {
    const result = plan({ stored: new Map([['acme/payments', PUSHED]]) });

    expect(result.removals).toEqual([]);
    expect(result.removalsHeld).toContain('GITHUB_ORG');
  });

  it('reads CODEOWNERS only when it could have changed since the last read', () => {
    const before = new Date(PUSHED.getTime() - 1);
    const after = new Date(PUSHED.getTime() + 1);
    const result = plan({
      listings: ['new', 'failed', 'pushed', 'quiet'].map((name) => listing(`acme/${name}`)),
      stored: new Map([
        ['acme/failed', null],
        ['acme/pushed', before],
        ['acme/quiet', after],
      ]),
    });

    expect(result.candidates.filter((c) => c.readOwner).map((c) => c.fields.repository)).toEqual([
      'acme/new',
      'acme/failed',
      'acme/pushed',
    ]);
  });
});

describe('suggestions', () => {
  it.each([
    ['acme/payments-api', 'svc-payments-api', 'Payments API'],
    ['acme/Billing_Worker.v2', 'svc-billing-worker-v2', 'Billing Worker V2'],
    ['acme/svc-search', 'svc-search', 'Svc Search'],
    ['acme/opentelemetry-js', 'svc-opentelemetry-js', 'OpenTelemetry JS'],
    ['acme/.github', 'svc-github', 'GitHub'],
  ])('turns %s into %s and "%s"', (repository, id, name) => {
    expect(suggestId(repository)).toBe(id);
    expect(suggestName(repository)).toBe(name);
  });
});

describe('ownerSlugs', () => {
  const owners = (source: string) => ownerSlugs(source, 'acme/payments');

  it('takes the team on the catch-all line', () => {
    expect(owners('# owners\n* @acme/platform # everyone\n/docs/ @acme/writers\n')).toEqual([
      'platform',
    ]);
  });

  it('keeps every team on the line, in order and once each', () => {
    expect(owners('* @acme/b @someone @acme/a @acme/B')).toEqual(['b', 'a']);
  });

  it('lets the last catch-all line win, even when it names no team', () => {
    expect(owners('* @acme/old\n* @acme/new')).toEqual(['new']);
    expect(owners('* @acme/old\n* @someone')).toEqual([]);
    expect(owners('* @acme/old\n*')).toEqual([]);
  });

  it('skips individuals, e-mails and teams of other organisations', () => {
    expect(owners('* @someone a@example.com @other/team @Acme/Core_Team')).toEqual(['core-team']);
  });

  it('does not guess from lines for part of the repository', () => {
    expect(owners('/api/ @acme/platform\n*.ts @acme/web')).toEqual([]);
    expect(owners('')).toEqual([]);
  });
});
