import type { ScorecardSummaryCheck, ScorecardSummaryService } from '@daleelex/shared';

/** The `owner` filter value for services no team owns. No team id can contain a colon. */
export const UNOWNED = ':none';

/** Share of the services a check applies to that pass it. Null when it applies to none. */
export function passRate(check: Pick<ScorecardSummaryCheck, 'passCount' | 'failCount'>) {
  const applicable = check.passCount + check.failCount;
  return applicable === 0 ? null : Math.round((check.passCount / applicable) * 100);
}

export function filterScorecardServices(
  services: readonly ScorecardSummaryService[],
  filter: { tier: string | null; owner: string | null; checkId: string | null },
) {
  return services.filter(
    (service) =>
      (!filter.tier || String(service.tier) === filter.tier) &&
      (!filter.owner || (service.owner?.id ?? UNOWNED) === filter.owner) &&
      (!filter.checkId || service.failingCheckIds.includes(filter.checkId)),
  );
}

export const PERIODS = [30, 90] as const;

/** The period in the URL, or the default when it is missing or not one on offer. */
export function parsePeriod(value: string | null): number {
  return PERIODS.find((days) => String(days) === value) ?? PERIODS[0];
}
