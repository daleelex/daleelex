import type { ScorecardChange, ServiceTier } from '@daleelex/shared';
import type { EnabledCheckRow, ScorecardServiceRow } from './scorecardSummary.js';

/** One stored outcome. The ingestor writes a row only when an outcome changes. */
export interface HistoryRow {
  serviceId: string;
  checkId: string;
  status: string;
  message: string | null;
  ranAt: Date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Checks whose outcome now differs from the start of the period.
 *
 * Skips say nothing either way, so they are looked past: the comparison is
 * between the last real outcome at `since` and the current one. A pair first
 * checked during the period is compared with its first real outcome instead, so
 * a first result is never itself a change. `history` must be oldest first, and
 * reach back to the last real outcome before `since`.
 */
export function buildScorecardChanges(
  services: readonly ScorecardServiceRow[],
  checks: readonly EnabledCheckRow[],
  history: readonly HistoryRow[],
  since: Date,
): { worse: ScorecardChange[]; better: ScorecardChange[] } {
  const serviceById = new Map(services.map((service) => [service.id, service]));
  const checkById = new Map(checks.map((check) => [check.id, check]));
  const worse: ScorecardChange[] = [];
  const better: ScorecardChange[] = [];

  for (const rows of groupByPair(history).values()) {
    const current = rows[rows.length - 1]!;
    const service = serviceById.get(current.serviceId);
    const check = checkById.get(current.checkId);
    if (!service || !check || current.status === 'skip') continue;

    const real = rows.filter((row) => row.status !== 'skip');
    const baseline = real.filter((row) => row.ranAt <= since).pop() ?? real[0]!;
    if (baseline.status === current.status) continue;

    // A later row can repeat the status with a new message (3 alerts, then 5),
    // so the change happened at the first row of the current run, not the last.
    const lastDifferent = real.map((row) => row.status !== current.status).lastIndexOf(true);
    const change: ScorecardChange = {
      serviceId: service.id,
      serviceName: service.name,
      tier: service.tier as ServiceTier,
      owner: service.owner,
      checkId: check.id,
      checkLabel: check.label,
      message: current.message,
      changedAt: real[lastDifferent + 1]!.ranAt.toISOString(),
    };
    (current.status === 'fail' ? worse : better).push(change);
  }

  const newestFirst = (a: ScorecardChange, b: ScorecardChange) =>
    b.changedAt.localeCompare(a.changedAt) ||
    a.tier - b.tier ||
    a.serviceName.localeCompare(b.serviceName);
  return { worse: worse.sort(newestFirst), better: better.sort(newestFirst) };
}

function groupByPair(history: readonly HistoryRow[]) {
  const pairs = new Map<string, HistoryRow[]>();
  for (const row of history) {
    const key = JSON.stringify([row.serviceId, row.checkId]);
    const rows = pairs.get(key);
    if (rows) rows.push(row);
    else pairs.set(key, [row]);
  }
  return pairs;
}
