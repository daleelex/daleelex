import { useUser } from '@clerk/react';
import { useQuery } from '@tanstack/react-query';
import type { SyncStatusResponse, SyncStepResult } from '@daleelex/shared';
import { api } from '../api';
import {
  ADVICE,
  formatInterval,
  overall,
  STEP_LABEL,
  STEP_STATUS,
  stepSummary,
  type Tone,
} from '../lib/syncStatus';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';
import { SyncIssues } from './SyncIssues';
import './SyncStatus.css';

const REFRESH_MS = 30_000;

const BADGE: Record<Tone, string> = {
  ok: 'badge-connected',
  warn: 'sync-badge-warn',
  bad: 'badge-error',
  none: 'badge-none',
};

export function SyncStatus() {
  const { user, isLoaded } = useUser();
  const isAdmin = user?.publicMetadata.role === 'admin';
  const withToken = useWithToken();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: () => withToken(api.syncStatus),
    enabled: isAdmin,
    refetchInterval: REFRESH_MS,
  });

  if (!isLoaded) return <div className="settings-loading">Loading sync status...</div>;

  const state = data && overall(data);

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <div>
          <h2>GitHub sync</h2>
          <p>Whether services, docs and scorecards are being kept up to date from GitHub.</p>
        </div>
        {state && (
          <div className="integration-badge">
            <span className={BADGE[state.tone]}>{state.label}</span>
          </div>
        )}
      </div>

      {!isAdmin ? (
        <div className="settings-loading">
          Only administrators can see sync status. Profile shows how to get access.
        </div>
      ) : data ? (
        <>
          <SyncReport status={data} />
          {data.lastRun && <SyncIssues finishedAt={data.lastRun.finishedAt} />}
        </>
      ) : isPending ? (
        <div className="settings-loading">Loading sync status...</div>
      ) : (
        <div className="test-result fail" role="alert">
          <strong>Could not load the sync status</strong>
          <span>{error?.message}</span>
          <button type="button" className="btn-secondary sync-retry" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      )}
    </section>
  );
}

function SyncReport({ status }: { status: SyncStatusResponse }) {
  const { health, unfinishedSince, intervalMinutes, lastRun } = status;

  if (health === 'never') {
    return (
      <p className="integration-note">
        No sync has been recorded. Set <code>GITHUB_TOKEN</code> and <code>GITHUB_ORG</code> for the
        ingestor, then start it. The README explains how, under &ldquo;Running ingestion&rdquo;.
      </p>
    );
  }

  return (
    <>
      {health === 'overdue' && lastRun && (
        <div className="test-result fail sync-alert" role="alert">
          <strong>The sync has stopped running</strong>
          <span>
            It should run every {formatInterval(intervalMinutes!)}, but last finished{' '}
            {timeAgo(lastRun.finishedAt)}. Check that the ingestor is running, then look in its log.
          </span>
        </div>
      )}
      {health === 'stalled' && unfinishedSince && (
        <div className="test-result fail sync-alert" role="alert">
          <strong>The last sync did not finish</strong>
          <span>
            It started {timeAgo(unfinishedSince)} and has not reported back. Restart the ingestor,
            then look in its log if this happens again.
          </span>
        </div>
      )}

      <p className="sync-when">
        {lastRun ? (
          <>
            Last finished{' '}
            <time
              dateTime={lastRun.finishedAt}
              title={new Date(lastRun.finishedAt).toLocaleString()}
            >
              {timeAgo(lastRun.finishedAt)}
            </time>
          </>
        ) : (
          'No sync has finished yet'
        )}
        {intervalMinutes !== null
          ? ` · runs every ${formatInterval(intervalMinutes)}`
          : ' · started by hand, not on a schedule'}
        {health === 'current' && unfinishedSince && ' · running now'}
      </p>

      {lastRun && (
        <ul className="sync-steps">
          {lastRun.steps.map((step, index) => (
            <SyncStep
              key={step.step}
              result={step}
              explained={lastRun.steps
                .slice(0, index)
                .some((earlier) => earlier.reason === step.reason)}
            />
          ))}
        </ul>
      )}
    </>
  );
}

/** One cause often stops several steps; only the first of them spells out the advice. */
function SyncStep({ result, explained }: { result: SyncStepResult; explained: boolean }) {
  const { label, tone } = STEP_STATUS[result.status];

  return (
    <li className="sync-step">
      <div className="sync-step-head">
        <strong>{STEP_LABEL[result.step]}</strong>
        <span className={BADGE[tone]}>{label}</span>
      </div>
      <p>{stepSummary(result)}</p>
      {result.reason && (
        <p className="sync-advice">{explained ? 'Same cause as above.' : ADVICE[result.reason]}</p>
      )}
      {result.detail && !explained && (
        <details>
          <summary>Technical detail</summary>
          <code>{result.detail}</code>
        </details>
      )}
    </li>
  );
}
