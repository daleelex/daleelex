import type { SyncStatusResponse, SyncStepResult } from '@daleelex/shared';
import { describe, expect, it } from 'vitest';
import { formatInterval, overall, stepSummary } from './syncStatus';

const step = (fields: Partial<SyncStepResult> = {}): SyncStepResult => ({
  step: 'catalog',
  status: 'ok',
  reason: null,
  detail: null,
  done: 0,
  failed: 0,
  invalid: 0,
  ...fields,
});

const status = (
  steps: SyncStepResult[],
  health: SyncStatusResponse['health'] = 'current',
): SyncStatusResponse => ({
  health,
  unfinishedSince: null,
  intervalMinutes: 60,
  lastRun: { startedAt: '', finishedAt: '', steps },
});

describe('overall', () => {
  it('reports the worst step', () => {
    expect(overall(status([step(), step({ status: 'problems' })])).label).toBe('Some problems');
    expect(overall(status([step({ status: 'problems' }), step({ status: 'failed' })])).label).toBe(
      'Failed',
    );
    expect(overall(status([step({ status: 'off' }), step()])).label).toBe('Not set up');
    expect(overall(status([step()])).label).toBe('Working');
  });

  it('does not call a stopped sync working because its last run went well', () => {
    expect(overall(status([step()], 'overdue')).tone).toBe('bad');
    expect(overall(status([step()], 'stalled')).tone).toBe('bad');
  });
});

describe('stepSummary', () => {
  it('counts what worked and what did not', () => {
    expect(stepSummary(step({ status: 'problems', done: 12, failed: 1, invalid: 2 }))).toBe(
      '12 services synced from catalog-info.yaml. 1 repository could not be read. 2 files could not be used.',
    );
    expect(stepSummary(step({ step: 'docs', done: 1 }))).toBe('Docs synced for 1 service.');
  });
});

it('writes intervals the way people say them', () => {
  expect([1, 15, 60, 120].map(formatInterval)).toEqual(['minute', '15 minutes', 'hour', '2 hours']);
});
