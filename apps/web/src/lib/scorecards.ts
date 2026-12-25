import type {
  ScorecardSummaryCheck,
  ScorecardSummaryService,
  ScorecardTrendPoint,
} from '@daleelex/shared';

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

export type ScoredPoint = ScorecardTrendPoint & { averageScore: number };

/** The days that have an average; those before the first result are left out, not drawn as zero. */
export function scoredPoints(points: readonly ScorecardTrendPoint[]) {
  return points.filter((point): point is ScoredPoint => point.averageScore !== null);
}

/** "Up 4 points since 25 Nov", dated from the first scored day of the period. */
export function describeTrend(points: readonly ScoredPoint[]) {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || first === last) return null;

  const change = last.averageScore - first.averageScore;
  const since = `since ${formatDay(first.at)}`;
  if (change === 0) return `No change ${since}`;
  const size = Math.abs(change);
  return `${change > 0 ? 'Up' : 'Down'} ${size} ${size === 1 ? 'point' : 'points'} ${since}`;
}

export function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
