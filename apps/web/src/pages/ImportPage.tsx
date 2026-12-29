import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { RepositoryCandidate } from '@daleelex/shared';
import { api, ApiError } from '../api';
import { filterCandidates } from '../lib/importCandidates';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';
import './ImportPage.css';

export function ImportPage() {
  const withToken = useWithToken();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const showForks = params.get('forks') === '1';

  const { data, isLoading, error } = useQuery({
    queryKey: ['import', 'repositories'],
    queryFn: () => withToken(api.repositoryCandidates),
    // Being refused is an answer; asking again only delays saying so.
    retry: (count, err) => !(err instanceof ApiError && err.status === 403) && count < 3,
  });

  const rows = useMemo(
    () => filterCandidates(data?.data ?? [], { search, showForks }),
    [data, search, showForks],
  );
  const forkCount = data?.data.filter((candidate) => candidate.fork).length ?? 0;

  function setParam(key: string, value: string | null) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  return (
    <div className="import-body">
      <header>
        <h1 className="import-title">Import from GitHub</h1>
        <p className="import-sub">
          Repositories that are not in the catalog yet, with details suggested from GitHub and
          CODEOWNERS. This is a preview: nothing here has been added to the catalog.
        </p>
      </header>

      {isLoading && <p className="import-empty">Loading repositories…</p>}
      {error && (
        <p className="import-empty" role="alert">
          {error instanceof ApiError && error.status === 403
            ? 'Only administrators can see the repositories waiting to be imported.'
            : 'The repositories could not be loaded. Try again in a moment.'}
        </p>
      )}
      {data && data.total === 0 && (
        <p className="import-empty">
          No repositories are waiting to be imported. Either every repository found is already in
          the catalog, or the ingestor has not scanned GitHub yet. If you expected some here, check
          that it has <code>GITHUB_TOKEN</code> and <code>GITHUB_ORG</code> set and has run since.
        </p>
      )}

      {data && data.total > 0 && (
        <section className="import-panel" aria-label="Repositories">
          <div className="import-toolbar">
            <input
              type="search"
              aria-label="Search repositories"
              placeholder="Search by name, topic, owner…"
              value={search}
              onChange={(event) => setParam('q', event.target.value)}
            />
            {forkCount > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={showForks}
                  onChange={(event) => setParam('forks', event.target.checked ? '1' : null)}
                />
                Show {forkCount} {forkCount === 1 ? 'fork' : 'forks'}
              </label>
            )}
            <span className="import-count" role="status">
              {rows.length} {rows.length === 1 ? 'repository' : 'repositories'}
              {data.scannedAt && ` · scanned ${timeAgo(data.scannedAt)}`}
            </span>
          </div>

          {rows.length === 0 ? (
            <p className="import-empty import-none">No repositories match.</p>
          ) : (
            <div className="import-table-wrap">
              <table className="import-table">
                <thead>
                  <tr>
                    <th scope="col">Repository</th>
                    <th scope="col">Suggested service</th>
                    <th scope="col">Suggested owner</th>
                    <th scope="col">Language</th>
                    <th scope="col">Last push</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((candidate) => (
                    <CandidateRow key={candidate.repository} candidate={candidate} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function CandidateRow({ candidate }: { candidate: RepositoryCandidate }) {
  const { suggestedOwner: owner, topics } = candidate;

  return (
    <tr>
      <th scope="row">
        <span className="import-repo">{candidate.repository}</span>
        {candidate.private && <span className="import-flag">Private</span>}
        {candidate.fork && <span className="import-flag">Fork</span>}
        {candidate.description && <span className="import-note">{candidate.description}</span>}
        {topics.length > 0 && <span className="import-note">Topics: {topics.join(', ')}</span>}
      </th>
      <td>
        <span className="import-name">{candidate.suggestedName}</span>
        <span className="import-id">{candidate.suggestedId}</span>
      </td>
      <td>
        {owner ? (
          <>
            <span className="import-name">{owner.teamName ?? owner.teamId}</span>
            {owner.teamName === null && <span className="import-note">Not a team here yet</span>}
          </>
        ) : (
          'No suggestion'
        )}
      </td>
      <td>{candidate.language ?? '—'}</td>
      <td className="import-when">{candidate.pushedAt ? timeAgo(candidate.pushedAt) : 'Never'}</td>
    </tr>
  );
}
