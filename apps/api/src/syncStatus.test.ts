import { describe, expect, it } from 'vitest';
import { syncStatus, type StoredRun } from './syncStatus.js';

const now = new Date('2026-12-31T12:00:00.000Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const run = (started: number, finished: number | null, intervalMinutes: number | null = 60) =>
  ({
    startedAt: ago(started),
    finishedAt: finished === null ? null : ago(finished),
    intervalMinutes,
    steps: finished === null ? null : [],
  }) satisfies StoredRun;

const health = (newest: StoredRun) => syncStatus(newest, null, now).health;

describe('syncStatus', () => {
  it('says when nothing has ever run', () => {
    expect(syncStatus(null, null, now)).toMatchObject({ health: 'never', lastRun: null });
  });

  it('notices a scheduled run that never came', () => {
    expect(health(run(95, 90))).toBe('current');
    expect(health(run(130, 125))).toBe('overdue');
  });

  it('allows a short schedule some slack', () => {
    expect(health(run(26, 25, 5))).toBe('current');
    expect(health(run(36, 35, 5))).toBe('overdue');
  });

  it('never calls a run started by hand overdue', () => {
    expect(health(run(10_000, 9_999, null))).toBe('current');
  });

  it('tells a running run from one that died', () => {
    expect(health(run(10, null))).toBe('current');
    expect(health(run(125, null))).toBe('stalled');
    expect(health(run(125, null, null))).toBe('stalled');
  });

  it('keeps showing the last finished run while another is going', () => {
    const status = syncStatus(run(1, null), run(61, 60), now);
    expect(status.unfinishedSince).toBe(ago(1).toISOString());
    expect(status.lastRun?.finishedAt).toBe(ago(60).toISOString());
  });
});
