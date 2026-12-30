import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportRepositoriesResponse, RepositoryCandidate } from '@daleelex/shared';
import { api, ApiError } from '../api';
import { ImportActions } from '../components/ImportActions';
import { ImportRow } from '../components/ImportRow';
import { filterCandidates } from '../lib/importCandidates';
import {
  draftFor,
  draftProblems,
  settleOwner,
  toImportItem,
  type Drafts,
  type ImportDraft,
} from '../lib/importDrafts';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';
import './ImportPage.css';

const NO_ERRORS: ReadonlyMap<string, string> = new Map();

export function ImportPage() {
  const withToken = useWithToken();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const showForks = params.get('forks') === '1';
  const ignored = params.get('view') === 'ignored';

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [drafts, setDrafts] = useState<Drafts>({});
  // Problems are held back until the first attempt, or every row would open with one.
  const [attempted, setAttempted] = useState(false);
  const [refused, setRefused] = useState(NO_ERRORS);
  const [notice, setNotice] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['import', 'repositories'],
    queryFn: () => withToken(api.repositoryCandidates),
    // Being refused is an answer; asking again only delays saying so.
    retry: (count, err) => !(err instanceof ApiError && err.status === 403) && count < 3,
  });
  const { data: teamsData } = useQuery({
    queryKey: ['teams'],
    queryFn: () => withToken(api.teams),
  });
  const teams = teamsData?.data ?? [];
  const teamIds = new Set(teams.map((team) => team.id));

  const rows = useMemo(
    () => filterCandidates(data?.data ?? [], { search, showForks, ignored }),
    [data, search, showForks, ignored],
  );
  // Only what is on screen: an action must never reach a repository that a
  // search or the fork filter is hiding.
  const chosen = rows.filter((row) => selected.has(row.repository));
  const draftOf = (candidate: RepositoryCandidate) =>
    settleOwner(drafts[candidate.repository] ?? draftFor(candidate), teamIds);
  const problems = attempted && !ignored ? draftProblems(chosen, draftOf) : NO_ERRORS;

  const forkCount =
    data?.data.filter((candidate) => candidate.fork && candidate.ignored === ignored).length ?? 0;
  const ignoredCount = data?.data.filter((candidate) => candidate.ignored).length ?? 0;
  const waitingCount = (data?.total ?? 0) - ignoredCount;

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

  function select(repositories: string[], on: boolean) {
    setNotice(null);
    setSelected((prev) => {
      const next = new Set(prev);
      for (const repository of repositories) {
        if (on) next.add(repository);
        else next.delete(repository);
      }
      return next;
    });
  }

  function edit(
    candidates: RepositoryCandidate[],
    change: (candidate: RepositoryCandidate) => Partial<ImportDraft>,
  ) {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const candidate of candidates) {
        next[candidate.repository] = {
          ...(prev[candidate.repository] ?? draftFor(candidate)),
          ...change(candidate),
        };
      }
      return next;
    });
    setRefused((prev) => {
      const next = new Map(prev);
      for (const { repository } of candidates) next.delete(repository);
      return next;
    });
  }

  const importing = useMutation({
    mutationFn: (candidates: RepositoryCandidate[]) => {
      const items = candidates.map((c) => toImportItem(c.repository, draftOf(c)));
      return withToken((token) => api.importRepositories({ items }, token));
    },
    onSuccess: ({ imported, failed }: ImportRepositoriesResponse) => {
      select(
        imported.map((item) => item.repository),
        false,
      );
      setRefused(new Map(failed.map((item) => [item.repository, item.message])));
      setAttempted(false);
      setNotice(
        [
          imported.length > 0 && `${count(imported.length)} added to the catalog.`,
          failed.length > 0 &&
            `${count(failed.length)} could not be imported; the reason is shown on each row.`,
        ]
          .filter(Boolean)
          .join(' '),
      );
    },
    // Also after a failure: a lost response may still have imported something.
    onSettled: () =>
      Promise.all(
        ['import', 'services', 'teams', 'stats', 'scorecards'].map((key) =>
          qc.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });

  const ignoring = useMutation({
    mutationFn: (repositories: string[]) =>
      withToken((token) => api.ignoreRepositories({ repositories, ignored: !ignored }, token)),
    onSuccess: (_, repositories) => {
      select(repositories, false);
      setNotice(
        ignored
          ? `${count(repositories.length)} back on the waiting list.`
          : `${count(repositories.length)} ignored. Find them again under Ignored.`,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['import'] }),
  });
  const pending = importing.isPending || ignoring.isPending;
  const failure = importing.error ?? ignoring.error;

  function startImport() {
    setNotice(null);
    ignoring.reset();
    setAttempted(true);
    if (draftProblems(chosen, draftOf).size === 0) importing.mutate(chosen);
  }

  function startIgnore() {
    setNotice(null);
    importing.reset();
    ignoring.mutate(chosen.map((candidate) => candidate.repository));
  }

  function show(view: 'ignored' | null) {
    setSelected(new Set());
    setNotice(null);
    setParam('view', view);
  }

  return (
    <div className="import-body">
      <header>
        <h1 className="import-title">Import from GitHub</h1>
        <p className="import-sub">
          Repositories that are not in the catalog yet, with details suggested from GitHub and
          CODEOWNERS. Select the ones that are services, check their details and import them. Ignore
          the rest.
        </p>
      </header>

      {isLoading && <p className="import-empty">Loading repositories…</p>}
      {error && (
        <p className="import-empty" role="alert">
          {error instanceof ApiError && error.status === 403 ? (
            <>
              Only administrators can see the repositories waiting to be imported.{' '}
              <Link to="/settings">How to get access</Link>
            </>
          ) : (
            'The repositories could not be loaded. Try again in a moment.'
          )}
        </p>
      )}
      <p className="import-notice" role="status">
        {notice}
        {importing.data && importing.data.imported.length > 0 && notice && (
          <>
            {' '}
            <Link to="/services">View the catalog</Link>
          </>
        )}
      </p>
      {failure && (
        <p className="import-error" role="alert">
          Nothing was confirmed: {failure.message} Check the list below before trying again.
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
            <div className="import-views" role="group" aria-label="List">
              <button
                type="button"
                aria-pressed={!ignored}
                disabled={pending}
                onClick={() => show(null)}
              >
                Waiting {waitingCount}
              </button>
              <button
                type="button"
                aria-pressed={ignored}
                disabled={pending}
                onClick={() => show('ignored')}
              >
                Ignored {ignoredCount}
              </button>
            </div>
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
            <span className="import-count">
              {rows.length} shown
              {data.scannedAt && ` · scanned ${timeAgo(data.scannedAt)}`}
            </span>
          </div>

          {chosen.length > 0 && (
            <ImportActions
              chosen={chosen}
              draftOf={draftOf}
              teams={teams}
              ignored={ignored}
              problemCount={problems.size}
              busy={importing.isPending ? 'importing' : ignoring.isPending ? 'ignoring' : null}
              onEdit={(change) => edit(chosen, change)}
              onImport={startImport}
              onIgnore={startIgnore}
            />
          )}

          {rows.length === 0 ? (
            <p className="import-empty import-none">
              {search || forkCount > 0
                ? 'No repositories match.'
                : ignored
                  ? 'Nothing is ignored.'
                  : 'Nothing is waiting. Every repository found is in the catalog or ignored.'}
            </p>
          ) : (
            <div className="import-table-wrap">
              <table className="import-table">
                <thead>
                  <tr>
                    <th scope="col" className="import-check">
                      <input
                        type="checkbox"
                        aria-label="Select all shown"
                        disabled={pending}
                        checked={chosen.length === rows.length}
                        ref={(box) => {
                          if (box)
                            box.indeterminate = chosen.length > 0 && chosen.length < rows.length;
                        }}
                        onChange={(event) =>
                          select(
                            rows.map((row) => row.repository),
                            event.target.checked,
                          )
                        }
                      />
                    </th>
                    <th scope="col">Repository</th>
                    <th scope="col">Service</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Type, tier, lifecycle</th>
                    <th scope="col">Last push</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((candidate) => (
                    <ImportRow
                      key={candidate.repository}
                      candidate={candidate}
                      draft={draftOf(candidate)}
                      teams={teams}
                      selected={selected.has(candidate.repository)}
                      editable={!ignored}
                      disabled={pending}
                      problem={
                        problems.get(candidate.repository) ??
                        refused.get(candidate.repository) ??
                        null
                      }
                      onSelect={(on) => select([candidate.repository], on)}
                      onEdit={(change) => edit([candidate], () => change)}
                    />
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

function count(n: number) {
  return `${n} ${n === 1 ? 'repository' : 'repositories'}`;
}
