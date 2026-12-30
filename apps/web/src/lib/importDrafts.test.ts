import { describe, expect, it } from 'vitest';
import type { RepositoryCandidate } from '@daleelex/shared';
import {
  draftFor,
  draftProblems,
  missingTeams,
  settleOwner,
  suggestedOwnerChoice,
  toImportItem,
  type ImportDraft,
} from './importDrafts';

const candidate = (
  name: string,
  owners: RepositoryCandidate['suggestedOwners'] = [],
): RepositoryCandidate => ({
  repository: `acme/${name}`,
  description: null,
  language: null,
  topics: [],
  fork: false,
  private: false,
  pushedAt: null,
  suggestedId: `svc-${name}`,
  suggestedName: name,
  suggestedOwners: owners,
  ignored: false,
});

const missing = (teamId: string) => ({ teamId, teamName: null });
const known = (teamId: string) => ({ teamId, teamName: teamId.toUpperCase() });
const complete = { type: 'api', tier: 1, lifecycle: 'beta' } as const;

describe('import drafts', () => {
  it('preselects a team the portal has, but never one it would have to create', () => {
    expect(draftFor(candidate('a', [missing('reviewers'), known('core')])).owner).toBe('team:core');
    expect(draftFor(candidate('b', [missing('reviewers')])).owner).toBe('');
  });

  it('offers the likeliest team first when asked for the suggestion', () => {
    expect(suggestedOwnerChoice(candidate('a', [missing('x'), known('core')]))).toBe('new:x');
    expect(suggestedOwnerChoice(candidate('b'))).toBe('');
    expect(missingTeams([candidate('a', [missing('x')]), candidate('b', [missing('x')])])).toEqual([
      'x',
    ]);
  });

  it('uses a team that has been created since it was chosen', () => {
    const draft: ImportDraft = { ...draftFor(candidate('a')), owner: 'new:core' };
    expect(settleOwner(draft, new Set(['core'])).owner).toBe('team:core');
    expect(settleOwner(draft, new Set(['other'])).owner).toBe('new:core');
  });

  it('holds back a draft until type, tier and lifecycle have been chosen', () => {
    const a = candidate('a');
    expect(draftProblems([a], draftFor).get('acme/a')).toBe('Choose a type, tier, lifecycle.');
    expect(draftProblems([a], (c) => ({ ...draftFor(c), ...complete })).size).toBe(0);
  });

  it('catches two selected repositories with the same ID', () => {
    const drafts = (c: RepositoryCandidate): ImportDraft => ({
      ...draftFor(c),
      ...complete,
      id: 'svc-same',
    });
    expect([...draftProblems([candidate('a'), candidate('b')], drafts).keys()]).toEqual([
      'acme/a',
      'acme/b',
    ]);
  });

  it('asks for a team to be created only when one was chosen', () => {
    const draft = { ...draftFor(candidate('a')), ...complete };
    expect(toImportItem('acme/a', draft)).toMatchObject({ ownerTeamId: null });
    expect(toImportItem('acme/a', { ...draft, owner: 'team:core' })).not.toHaveProperty(
      'newTeamName',
    );
    expect(toImportItem('acme/a', { ...draft, owner: 'new:core-api' })).toMatchObject({
      ownerTeamId: 'core-api',
      newTeamName: 'Core Api',
    });
  });
});
