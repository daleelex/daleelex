import { Prisma, type PrismaClient } from '@prisma/client';
import type { SyncReason, SyncStepId, SyncStepResult } from '@daleelex/shared';
import { GitHubError } from './github.js';

const KEEP_DAYS = 30;
const MAX_DETAIL = 500;

export interface Problem {
  reason: SyncReason;
  detail: string | null;
}

export interface StepOutcome {
  done: number;
  failed: number;
  invalid?: number;
  /** The first cause met. Null with failures counted is reported as unknown. */
  problem: Problem | null;
}

/** What went wrong, in the terms the portal explains to an administrator. */
export function describeProblem(error: unknown): Problem {
  if (error instanceof GitHubError) {
    return { reason: error.reason, detail: error.message.slice(0, MAX_DETAIL) };
  }
  // Prisma's messages quote source code and connection details; the log has them.
  if (!(error instanceof Error) || error.name.startsWith('Prisma')) {
    return { reason: 'unknown', detail: null };
  }
  return { reason: 'unknown', detail: error.message.slice(0, MAX_DETAIL) };
}

export function stepOff(step: SyncStepId, reason: SyncReason): SyncStepResult {
  return { step, status: 'off', reason, detail: null, done: 0, failed: 0, invalid: 0 };
}

/**
 * Runs one step and says how it went. A step that throws is reported, not
 * rethrown: scorecards that need only the catalogue should not go stale because
 * GitHub refused the repository list.
 */
export async function runStep(
  step: SyncStepId,
  work: () => Promise<StepOutcome>,
  onError: (error: unknown) => void,
): Promise<SyncStepResult> {
  try {
    const { done, failed, invalid = 0, problem } = await work();
    const troubled = failed > 0 || invalid > 0 || problem !== null;
    return {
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
  } catch (error) {
    onError(error);
    return { step, status: 'failed', ...describeProblem(error), done: 0, failed: 0, invalid: 0 };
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

export async function finishRun(client: PrismaClient, id: number, steps: SyncStepResult[]) {
  await client.syncRun.update({
    where: { id },
    data: { finishedAt: new Date(), steps: steps as unknown as Prisma.InputJsonValue },
  });
}
