import type {
  ImportRepositoryItem,
  RepositoryCandidate,
  ServiceLifecycle,
  ServiceTier,
  ServiceType,
} from '@daleelex/shared';

/**
 * What the admin is about to import a repository as. Type, tier and lifecycle
 * start blank: GitHub says nothing about them, and a default nobody looked at
 * would be a false fact in the catalogue.
 */
export interface ImportDraft {
  id: string;
  name: string;
  owner: OwnerChoice;
  type: ServiceType | '';
  tier: ServiceTier | '';
  lifecycle: ServiceLifecycle | '';
}

/** A select value: no owner, a team the portal has, or one to create. */
export type OwnerChoice = '' | `team:${string}` | `new:${string}`;

export type Drafts = Readonly<Record<string, ImportDraft>>;

/** Bulk-only: gives each repository its own likeliest team, creating missing ones. */
export const EACH_SUGGESTED = 'suggested';

export function draftFor(candidate: RepositoryCandidate): ImportDraft {
  // A missing team is never preselected: accepting the suggestions of a large
  // organisation unread would create a team for every review group it has.
  const known = candidate.suggestedOwners.find((owner) => owner.teamName !== null);
  return {
    id: candidate.suggestedId,
    name: candidate.suggestedName,
    owner: known ? `team:${known.teamId}` : '',
    type: '',
    tier: '',
    lifecycle: '',
  };
}

export function suggestedOwnerChoice(candidate: RepositoryCandidate): OwnerChoice {
  const [first] = candidate.suggestedOwners;
  if (!first) return '';
  return first.teamName === null ? `new:${first.teamId}` : `team:${first.teamId}`;
}

/** A team chosen to be created may exist by now, thanks to an earlier import. */
export function settleOwner(draft: ImportDraft, teamIds: ReadonlySet<string>): ImportDraft {
  const teamId = draft.owner.startsWith('new:') ? draft.owner.slice('new:'.length) : null;
  return teamId && teamIds.has(teamId) ? { ...draft, owner: `team:${teamId}` } : draft;
}

/** "collector-approvers" as a team name; it can be changed on the Teams page. */
export function teamNameFrom(slug: string): string {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Suggested teams the portal does not have, once each, in order of appearance. */
export function missingTeams(candidates: readonly RepositoryCandidate[]): string[] {
  const slugs = candidates.flatMap((candidate) =>
    candidate.suggestedOwners.filter((o) => o.teamName === null).map((o) => o.teamId),
  );
  return [...new Set(slugs)];
}

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Why each draft cannot be imported yet, by repository; empty when all can. */
export function draftProblems(
  candidates: readonly RepositoryCandidate[],
  draftOf: (candidate: RepositoryCandidate) => ImportDraft,
): Map<string, string> {
  const uses = new Map<string, number>();
  for (const candidate of candidates) {
    const { id } = draftOf(candidate);
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }

  const problems = new Map<string, string>();
  for (const candidate of candidates) {
    const draft = draftOf(candidate);
    const missing = [
      !draft.type && 'type',
      !draft.tier && 'tier',
      !draft.lifecycle && 'lifecycle',
    ].filter(Boolean);

    if (!draft.name.trim()) problems.set(candidate.repository, 'Enter a name.');
    else if (!ID_PATTERN.test(draft.id))
      problems.set(
        candidate.repository,
        'Use lowercase letters, numbers and single hyphens in the ID.',
      );
    else if (uses.get(draft.id)! > 1)
      problems.set(candidate.repository, 'Another selected repository has the same ID.');
    else if (missing.length > 0)
      problems.set(candidate.repository, `Choose a ${missing.join(', ')}.`);
  }
  return problems;
}

/** Only for a draft that `draftProblems` has nothing against. */
export function toImportItem(repository: string, draft: ImportDraft): ImportRepositoryItem {
  const [kind, teamId] = draft.owner ? draft.owner.split(':') : [null, null];
  return {
    repository,
    id: draft.id,
    name: draft.name.trim(),
    type: draft.type as ServiceType,
    tier: draft.tier as ServiceTier,
    lifecycle: draft.lifecycle as ServiceLifecycle,
    ownerTeamId: teamId,
    ...(kind === 'new' && teamId ? { newTeamName: teamNameFrom(teamId) } : {}),
  };
}
