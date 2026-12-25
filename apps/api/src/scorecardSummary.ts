import type {
  ScorecardCategory,
  ScorecardSummaryResponse,
  ScorecardSummaryService,
  ServiceTier,
} from '@daleelex/shared';
import { averageScore, weightedScore } from './scorecard.js';

export interface ScorecardServiceRow {
  id: string;
  name: string;
  tier: number;
  owner: { id: string; name: string } | null;
}

export interface EnabledCheckRow {
  id: string;
  label: string;
  category: string;
  weight: number;
}

/**
 * The whole catalogue's current scores. `latest` holds one row per service and
 * check; rows for services or checks not passed in (deleted, disabled) are ignored.
 */
export function buildScorecardSummary(
  services: readonly ScorecardServiceRow[],
  checks: readonly EnabledCheckRow[],
  latest: readonly { serviceId: string; checkId: string; status: string }[],
): ScorecardSummaryResponse {
  const checkById = new Map(checks.map((check) => [check.id, check]));
  const resultsByService = new Map(
    services.map((service) => [service.id, [] as { checkId: string; status: string }[]]),
  );
  for (const row of latest) {
    if (checkById.has(row.checkId)) resultsByService.get(row.serviceId)?.push(row);
  }

  const counted = [...resultsByService.values()].flat();
  const count = (checkId: string, status: string) =>
    counted.filter((row) => row.checkId === checkId && row.status === status).length;

  const rows = services.map((service): ScorecardSummaryService => {
    const results = resultsByService.get(service.id)!;
    return {
      serviceId: service.id,
      serviceName: service.name,
      tier: service.tier as ServiceTier,
      owner: service.owner,
      score: weightedScore(
        results.map((row) => ({
          status: row.status,
          weight: checkById.get(row.checkId)!.weight,
        })),
      ),
      failingCheckIds: results.filter((row) => row.status === 'fail').map((row) => row.checkId),
    };
  });

  return {
    averageScore: averageScore(rows.map((row) => row.score)),
    serviceCount: rows.length,
    scoredServiceCount: rows.filter((row) => row.score !== null).length,
    checks: [...checks]
      .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
      .map((check) => ({
        checkId: check.id,
        label: check.label,
        category: check.category as ScorecardCategory,
        weight: check.weight,
        passCount: count(check.id, 'pass'),
        failCount: count(check.id, 'fail'),
        skipCount: count(check.id, 'skip'),
      })),
    services: rows.sort(
      (a, b) =>
        (a.score ?? 101) - (b.score ?? 101) ||
        a.tier - b.tier ||
        a.serviceName.localeCompare(b.serviceName),
    ),
  };
}
