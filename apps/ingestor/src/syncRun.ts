import { Prisma, type PrismaClient } from '@prisma/client';
import type { SyncReason, SyncStepId, SyncStepResult } from '@daleelex/shared';
import { describeProblem, type Problem } from './problem.js';
import { IssueLog, planIssues } from './syncIssues.js';

const KEEP_DAYS = 30;

export interface StepOutcome {
  done: number;
  failed: number;
  invalid?: number;
  /** The first cause met. Null with failures counted is reported as unknown. */
  problem: Problem | null;
}

export interface StepReport {
  result: SyncStepResult;
  /** Null when the step learned nothing reliable, so earlier issues must stand. */
  issues: IssueLog | null;
}

/** A step that is not configured has no issues: nothing is being synced to have any. */
export function stepOff(step: SyncStepId, reason: SyncReason): StepReport {
  return {
    result: { step, status: 'off', reason, detail: null, done: 0, failed: 0, invalid: 0 },
    issues: new IssueLog(),
  };
}

/**
 * Runs one step and says how it went. A step that throws is reported, not
 * rethrown: scorecards that need only the catalogue should not go stale because
 * GitHub refused the repository list.
 */
export async function runStep(
  step: SyncStepId,
  work: (issues: IssueLog) => Promise<StepOutcome>,
  onError: (error: unknown) => void,
): Promise<StepReport> {
  const issues = new IssueLog();
  try {
    const { done, failed, invalid = 0, problem } = await work(issues);
    const troubled = failed > 0 || invalid > 0 || problem !== null;
    const result: SyncStepResult = {
      step,
      status: !troubled ? 'ok' : done === 0 && failed > 0 ? 'failed' : 'problems',
      reason: troubled
        ? (problem?.reason ?? (failed === 0 && invalid > 0 ? 'invalid_files' : 'unknown'))
        : null,
      detail: problem?.detail ?? null,
      done,
      failed,
      invalid,
    };
    // An empty organisation says more about the token than about the repositories.
    return { result, issues: problem?.reason === 'nothing_found' ? null : issues };
  } catch (error) {
    onError(error);
    return {
      result: {
        step,
        status: 'failed',
        ...describeProblem(error),
        done: 0,
        failed: 0,
        invalid: 0,
      },
      issues: null,
    };
  }
}

export async function startRun(
  client: PrismaClient,
  startedAt: Date,
  intervalMinutes: number | null,
): Promise<number> {
  const { id } = await client.syncRun.create({
    data: { startedAt, intervalMinutes },
    select: { id: true },
  });
  await client.syncRun.deleteMany({
    where: { startedAt: { lt: new Date(startedAt.getTime() - KEEP_DAYS * 24 * 60 * 60_000) } },
  });
  return id;
}

/** Closes the run and brings the list of current issues up to date, together or not at all. */
export async function finishRun(client: PrismaClient, id: number, reports: StepReport[]) {
  const now = new Date();
  const existing = await client.syncIssue.findMany({
    select: { id: true, step: true, subject: true, reason: true },
  });

  const resolved: number[] = [];
  const upserts = [];
  for (const { result, issues } of reports) {
    if (!issues) continue;
    const { step } = result;
    const stored = existing.filter((row) => row.step === step);
    resolved.push(...planIssues(stored, issues));

    for (const { subject, reason, ...fields } of issues.found) {
      upserts.push(
        client.syncIssue.upsert({
          where: { step_subject_reason: { step, subject, reason } },
          create: { step, subject, reason, ...fields, firstSeenAt: now, lastSeenAt: now },
          update: { ...fields, lastSeenAt: now },
        }),
      );
    }
  }

  await client.$transaction([
    client.syncIssue.deleteMany({ where: { id: { in: resolved } } }),
    ...upserts,
    client.syncRun.update({
      where: { id },
      data: {
        finishedAt: now,
        steps: reports.map(({ result }) => result) as unknown as Prisma.InputJsonValue,
      },
    }),
  ]);
}
