import { describe, expect, it } from 'vitest';
import type { ScorecardSummaryService } from '@daleelex/shared';
import { filterScorecardServices, passRate, UNOWNED } from './scorecards';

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
