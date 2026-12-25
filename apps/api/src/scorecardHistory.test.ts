import { describe, expect, it } from 'vitest';
import { buildScorecardChanges, type HistoryRow } from './scorecardHistory.js';

const SINCE = new Date('2026-12-01T00:00:00.000Z');
const services = [{ id: 'svc', name: 'Service', tier: 1, owner: null }];
const checks = [{ id: 'chk', label: 'Check', category: 'basics', weight: 5 }];

function row(date: string, status: string, overrides: Partial<HistoryRow> = {}): HistoryRow {
  return {
    serviceId: 'svc',
    checkId: 'chk',
    status,
    message: null,
    ranAt: new Date(`${date}T00:00:00.000Z`),
    ...overrides,
  };
}

function changes(...history: HistoryRow[]) {
  const { worse, better } = buildScorecardChanges(services, checks, history, SINCE);
  const dates = (list: typeof worse) => list.map((change) => change.changedAt.slice(0, 10));
  return { worse: dates(worse), better: dates(better) };
}

const NONE = { worse: [], better: [] };

describe('buildScorecardChanges', () => {
  it('reports a pass that became a fail as worse, and the reverse as better', () => {
    expect(changes(row('2026-11-01', 'pass'), row('2026-12-10', 'fail'))).toEqual({
      worse: ['2026-12-10'],
      better: [],
    });
    expect(changes(row('2026-11-01', 'fail'), row('2026-12-10', 'pass'))).toEqual({
      worse: [],
      better: ['2026-12-10'],
    });
  });

  it('ignores a row that only changed the message', () => {
    expect(
      changes(
        row('2026-11-01', 'fail', { message: '3 alerts' }),
        row('2026-12-10', 'fail', { message: '5 alerts' }),
      ),
    ).toEqual(NONE);
  });

  it('dates a change from when it started, with the current message', () => {
    const { worse } = buildScorecardChanges(
      services,
      checks,
      [
        row('2026-11-01', 'pass'),
        row('2026-12-05', 'fail', { message: '3 alerts' }),
        row('2026-12-10', 'fail', { message: '5 alerts' }),
      ],
      SINCE,
    );
    expect(worse).toMatchObject([
      { changedAt: '2026-12-05T00:00:00.000Z', message: '5 alerts', checkLabel: 'Check' },
    ]);
  });

  it('leaves out a check that failed and recovered within the period', () => {
    expect(
      changes(row('2026-11-01', 'pass'), row('2026-12-05', 'fail'), row('2026-12-10', 'pass')),
    ).toEqual(NONE);
  });

  it('leaves out changes that finished before the period', () => {
    expect(changes(row('2026-10-01', 'pass'), row('2026-11-01', 'fail'))).toEqual(NONE);
  });

  it('counts an outcome recorded exactly at the start as where the period began', () => {
    expect(changes(row('2026-11-01', 'pass'), row('2026-12-01', 'fail'))).toEqual(NONE);
  });

  it('does not count a first result, but does count a change after it', () => {
    expect(changes(row('2026-12-05', 'fail'))).toEqual(NONE);
    expect(changes(row('2026-12-05', 'pass'), row('2026-12-10', 'fail')).worse).toEqual([
      '2026-12-10',
    ]);
  });

  it('does not count moving to or from "not applicable"', () => {
    expect(changes(row('2026-11-01', 'fail'), row('2026-12-10', 'skip'))).toEqual(NONE);
    expect(changes(row('2026-11-01', 'skip'), row('2026-12-10', 'fail'))).toEqual(NONE);
    expect(changes(row('2026-12-10', 'skip'))).toEqual(NONE);
  });

  it('looks past a skip to the outcome before it', () => {
    expect(
      changes(row('2026-10-01', 'pass'), row('2026-11-01', 'skip'), row('2026-12-10', 'fail'))
        .worse,
    ).toEqual(['2026-12-10']);
  });

  it('ignores deleted services and disabled checks', () => {
    const gone = { serviceId: 'deleted' };
    const off = { checkId: 'disabled' };
    expect(
      changes(
        row('2026-11-01', 'pass', gone),
        row('2026-11-01', 'pass', off),
        row('2026-12-10', 'fail', gone),
        row('2026-12-10', 'fail', off),
      ),
    ).toEqual(NONE);
  });
});
