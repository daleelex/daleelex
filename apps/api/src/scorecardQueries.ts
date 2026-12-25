import { prisma } from './db.js';
import type { HistoryRow } from './scorecardHistory.js';
import type { ScorecardResultRow } from './teamStats.js';

interface LatestResultRow {
  serviceId: string;
  checkId: string;
  status: string;
  message: string | null;
  ranAt: Date;
  weight: number;
  enabled: boolean;
}

// Prisma's `distinct` dedupes in-memory after fetching every row, so the
// latest-result-per-check query has to be raw SQL to stay on the
// (service_id, check_id, ran_at DESC) index instead of streaming the whole
// results history into the API.
export async function fetchLatestScorecardResults(): Promise<ScorecardResultRow[]> {
  const rows = await prisma.$queryRaw<LatestResultRow[]>`
    SELECT DISTINCT ON (r.service_id, r.check_id)
      r.service_id AS "serviceId",
      r.check_id   AS "checkId",
      r.status,
      r.message,
      r.ran_at     AS "ranAt",
      c.weight,
      c.enabled
    FROM scorecard_results r
    JOIN scorecard_checks c ON c.id = r.check_id
    ORDER BY r.service_id, r.check_id, r.ran_at DESC
  `;

  return rows.map(({ weight, enabled, ...row }) => ({ ...row, check: { weight, enabled } }));
}

/**
 * Every outcome recorded after `since`, plus what each service's checks stood at
 * on that date: the latest row, and the latest one that was not a skip. Oldest first.
 */
export function fetchScorecardHistory(since: Date): Promise<HistoryRow[]> {
  // UNION, not UNION ALL: the two "stood at" rows are usually the same row.
  return prisma.$queryRaw<HistoryRow[]>`
    SELECT
      service_id AS "serviceId",
      check_id   AS "checkId",
      status,
      message,
      ran_at     AS "ranAt"
    FROM (
      (
        SELECT DISTINCT ON (service_id, check_id)
          id, service_id, check_id, status, message, ran_at
        FROM scorecard_results
        WHERE ran_at <= ${since}
        ORDER BY service_id, check_id, ran_at DESC
      )
      UNION
      (
        SELECT DISTINCT ON (service_id, check_id)
          id, service_id, check_id, status, message, ran_at
        FROM scorecard_results
        WHERE ran_at <= ${since} AND status <> 'skip'
        ORDER BY service_id, check_id, ran_at DESC
      )
      UNION
      (
        SELECT id, service_id, check_id, status, message, ran_at
        FROM scorecard_results
        WHERE ran_at > ${since}
      )
    ) history
    ORDER BY ran_at, id
  `;
}
