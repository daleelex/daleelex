import { describe, expect, it } from 'vitest';
import { buildScorecardSummary } from './scorecardSummary.js';

const service = (id: string, tier = 2) => ({ id, name: id, tier, owner: null });
const check = (id: string, weight: number) => ({ id, label: id, category: 'basics', weight });
const result = (serviceId: string, checkId: string, status: string) => ({
  serviceId,
  checkId,
  status,
});

const checks = [check('light', 2), check('heavy', 8)];

describe('buildScorecardSummary', () => {
  it('scores services, lowest first, and averages them', () => {
    const summary = buildScorecardSummary([service('good'), service('bad')], checks, [
      result('good', 'light', 'pass'),
      result('good', 'heavy', 'pass'),
      result('bad', 'light', 'pass'),
      result('bad', 'heavy', 'fail'),
    ]);

    expect(summary.services.map((row) => [row.serviceId, row.score, row.failingCheckIds])).toEqual([
      ['bad', 20, ['heavy']],
      ['good', 100, []],
    ]);
    expect(summary.averageScore).toBe(60);
  });

  it('counts outcomes per check, heaviest first', () => {
    const summary = buildScorecardSummary([service('a'), service('b')], checks, [
      result('a', 'heavy', 'pass'),
      result('b', 'heavy', 'skip'),
      result('b', 'light', 'fail'),
    ]);

    expect(
      summary.checks.map((row) => [row.checkId, row.passCount, row.failCount, row.skipCount]),
    ).toEqual([
      ['heavy', 1, 0, 1],
      ['light', 0, 1, 0],
    ]);
  });

  it('puts unscored services last and leaves them out of the average', () => {
    const summary = buildScorecardSummary([service('new', 1), service('old')], checks, [
      result('old', 'heavy', 'pass'),
      result('new', 'heavy', 'skip'),
    ]);

    expect(summary.services.map((row) => row.serviceId)).toEqual(['old', 'new']);
    expect(summary).toMatchObject({ averageScore: 100, serviceCount: 2, scoredServiceCount: 1 });
  });

  it('ignores results of deleted services and disabled checks', () => {
    const summary = buildScorecardSummary([service('a')], checks, [
      result('a', 'heavy', 'pass'),
      result('a', 'disabled', 'fail'),
      result('deleted', 'heavy', 'fail'),
    ]);

    expect(summary.averageScore).toBe(100);
    expect(summary.checks[0]).toMatchObject({ passCount: 1, failCount: 0 });
  });

  it('has no average for an empty catalogue', () => {
    expect(buildScorecardSummary([], checks, []).averageScore).toBeNull();
  });
});
