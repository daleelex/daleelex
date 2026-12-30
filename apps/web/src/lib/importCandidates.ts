import type { RepositoryCandidate } from '@daleelex/shared';

export interface CandidateFilters {
  search: string;
  showForks: boolean;
  /** The ignored list instead of the waiting one. */
  ignored: boolean;
}

export function filterCandidates(
  candidates: readonly RepositoryCandidate[],
  { search, showForks, ignored }: CandidateFilters,
): RepositoryCandidate[] {
  const term = search.trim().toLowerCase();

  return candidates.filter((candidate) => {
    if (candidate.ignored !== ignored) return false;
    if (candidate.fork && !showForks) return false;
    if (!term) return true;
    return [
      candidate.repository,
      candidate.suggestedName,
      candidate.description,
      candidate.language,
      ...candidate.suggestedOwners.flatMap((owner) => [owner.teamName, owner.teamId]),
      ...candidate.topics,
    ].some((value) => value?.toLowerCase().includes(term));
  });
}
