import type { RepositoryCandidate } from '@daleelex/shared';

export interface CandidateFilters {
  search: string;
  showForks: boolean;
}

export function filterCandidates(
  candidates: readonly RepositoryCandidate[],
  { search, showForks }: CandidateFilters,
): RepositoryCandidate[] {
  const term = search.trim().toLowerCase();

  return candidates.filter((candidate) => {
    if (candidate.fork && !showForks) return false;
    if (!term) return true;
    return [
      candidate.repository,
      candidate.suggestedName,
      candidate.description,
      candidate.language,
      candidate.suggestedOwner?.teamName,
      candidate.suggestedOwner?.teamId,
      ...candidate.topics,
    ].some((value) => value?.toLowerCase().includes(term));
  });
}
