import { describe, expect, it } from 'vitest';
import type { ScorecardSummaryService } from '@daleelex/shared';
import {
  describeTrend,
  filterScorecardServices,
  parsePeriod,
  passRate,
  scoredPoints,
  UNOWNED,
} from './scorecards';

const service = (
  serviceId: string,
  overrides: Partial<ScorecardSummaryService> = {},
): ScorecardSummaryService => ({
  serviceId,
  serviceName: serviceId,
  tier: 2,
  owner: { id: 'core', name: 'Core' },
  score: 50,
  failingCheckIds: [],
  ...overrides,
});

describe('passRate', () => {
  it('is the share of applicable services passing', () => {
    expect(passRate({ passCount: 3, failCount: 1 })).toBe(75);
  });

  it('is null when the check applies to nothing', () => {
    expect(passRate({ passCount: 0, failCount: 0 })).toBeNull();
  });
});

describe('filterScorecardServices', () => {
  const services = [
    service('a', { tier: 1, failingCheckIds: ['slo-defined'] }),
    service('b', { owner: null }),
    service('c', { failingCheckIds: ['slo-defined'] }),
  ];
  const ids = (filter: Partial<Parameters<typeof filterScorecardServices>[1]>) =>
    filterScorecardServices(services, { tier: null, owner: null, checkId: null, ...filter }).map(
      (s) => s.serviceId,
    );

  it('combines filters', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(ids({ checkId: 'slo-defined' })).toEqual(['a', 'c']);
    expect(ids({ checkId: 'slo-defined', tier: '1', owner: 'core' })).toEqual(['a']);
  });

  it('finds services without an owner', () => {
    expect(ids({ owner: UNOWNED })).toEqual(['b']);
  });
});

describe('parsePeriod', () => {
  it('accepts the periods on offer and falls back to 30 days', () => {
    expect(parsePeriod('90')).toBe(90);
    expect(parsePeriod(null)).toBe(30);
    expect(parsePeriod('9999')).toBe(30);
  });
});

describe('describeTrend', () => {
  const trend = (...scores: (number | null)[]) =>
    describeTrend(
      scoredPoints(
        scores.map((averageScore, index) => ({
          at: `2026-12-0${index + 1}T12:00:00.000Z`,
          averageScore,
          scoredServiceCount: 1,
        })),
      ),
    );

  it('states direction, size and start', () => {
    expect(trend(80, 70, 84)).toBe('Up 4 points since 1 Dec');
    expect(trend(80, 79)).toBe('Down 1 point since 1 Dec');
    expect(trend(80, 80)).toBe('No change since 1 Dec');
  });

  it('starts from the first scored day', () => {
    expect(trend(null, 60, 65)).toBe('Up 5 points since 2 Dec');
  });

  it('says nothing without two scored days', () => {
    expect(trend(null, 80)).toBeNull();
    expect(trend(null, null)).toBeNull();
  });
});
