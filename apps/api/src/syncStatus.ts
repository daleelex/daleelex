import type {
  ServiceSyncIssuesResponse,
  SyncStatusResponse,
  SyncStepResult,
} from '@daleelex/shared';

const MINUTE = 60_000;
// A one-off run has no schedule to judge it by; no real one takes this long.
const LONGEST_RUN = 120 * MINUTE;
// Room for a run on a short schedule to take longer than its own interval.
const LEAST_GRACE = 30 * MINUTE;

export interface StoredRun {
  startedAt: Date;
  finishedAt: Date | null;
  intervalMinutes: number | null;
  steps: unknown;
}

/** `newest` may still be running; `finished` is the newest that is not. */
export function syncStatus(
  newest: StoredRun | null,
  finished: StoredRun | null,
  now: Date,
): SyncStatusResponse {
  if (!newest) {
    return { health: 'never', unfinishedSince: null, intervalMinutes: null, lastRun: null };
  }

  // Two intervals, so that one slow run is not reported as a dead worker.
  const allowed =
    newest.intervalMinutes === null
      ? null
      : Math.max(2 * newest.intervalMinutes * MINUTE, LEAST_GRACE);
  const age = now.getTime() - (newest.finishedAt ?? newest.startedAt).getTime();

  let health: SyncStatusResponse['health'] = 'current';
  if (!newest.finishedAt) {
    if (age > (allowed ?? LONGEST_RUN)) health = 'stalled';
  } else if (allowed !== null && age > allowed) {
    health = 'overdue';
  }

  return {
    health,
    unfinishedSince: newest.finishedAt ? null : newest.startedAt.toISOString(),
    intervalMinutes: newest.intervalMinutes,
    lastRun: finished?.finishedAt
      ? {
          startedAt: finished.startedAt.toISOString(),
          finishedAt: finished.finishedAt.toISOString(),
          steps: (finished.steps ?? []) as SyncStepResult[],
        }
      : null,
  };
}

/**
 * The steps that failed for reasons no single service is to blame for. A lost
 * connection counts only when it stopped a whole step: one that dropped a
 * single request says nothing about the other services.
 */
export function interruptedSteps(
  steps: SyncStepResult[],
): ServiceSyncIssuesResponse['interrupted'] {
  const offline = steps.some((s) => s.status === 'failed' && s.reason === 'unreachable');
  return (['docs', 'scorecards'] as const).filter((id) =>
    steps.some(
      ({ step, status, reason }) =>
        step === id &&
        (status === 'failed' ||
          reason === 'token_rejected' ||
          reason === 'rate_limited' ||
          (offline && reason === 'unreachable')),
    ),
  );
}
