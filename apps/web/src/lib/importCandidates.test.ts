import { describe, expect, it } from 'vitest';
import type { RepositoryCandidate } from '@daleelex/shared';
import { filterCandidates } from './importCandidates';

const candidate = (
  repository: string,
  overrides: Partial<RepositoryCandidate> = {},
): RepositoryCandidate => ({
  repository,
  description: null,
  language: null,
  topics: [],
  fork: false,
  private: false,
  pushedAt: null,
  suggestedId: 'svc-x',
  suggestedName: 'X',
  suggestedOwners: [],
  ignored: false,
  ...overrides,
});

const CANDIDATES = [
  candidate('acme/payments', {
    topics: ['billing'],
    suggestedOwners: [{ teamId: 'core', teamName: 'Core Platform' }],
  }),
  candidate('acme/search'),
  candidate('acme/react', { fork: true }),
  candidate('acme/talks', { ignored: true }),
];

const names = (search: string, showForks = false, ignored = false) =>
  filterCandidates(CANDIDATES, { search, showForks, ignored }).map((c) => c.repository);

describe('filterCandidates', () => {
  it('hides forks until they are asked for, even from a search', () => {
    expect(names('')).toEqual(['acme/payments', 'acme/search']);
    expect(names('react')).toEqual([]);
    expect(names('react', true)).toEqual(['acme/react']);
  });

  it('keeps ignored repositories on their own list', () => {
    expect(names('talks')).toEqual([]);
    expect(names('', false, true)).toEqual(['acme/talks']);
  });

  it('searches topics and the suggested owner as well as the name', () => {
    expect(names(' Billing ')).toEqual(['acme/payments']);
    expect(names('platform')).toEqual(['acme/payments']);
  });
});
