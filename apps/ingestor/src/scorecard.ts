import type { SyncReason } from '@daleelex/shared';
import { blocksEverything } from './github.js';
import { describeProblem } from './problem.js';
import type { Check, CheckResult, CheckService, RepositoryProbe } from './checks/index.js';
import { isDemoRepository } from './checks/repository.js';

export interface FreshResult extends CheckResult {
  serviceId: string;
  checkId: string;
}

export interface CheckError {
  serviceId: string;
  checkId: string;
  message: string;
  reason: SyncReason;
}

export interface StoredResult {
  serviceId: string;
  checkId: string;
  status: string;
  message: string | null;
}

/**
 * Runs every check against every service.
 *
 * A check that throws produces no result at all: the cause is usually GitHub
 * being unreachable, and recording that as a failure would turn an outage on
 * our side into a wave of red scorecards. The previous result stands until the
 * check can be run again.
 *
 * Once GitHub has rejected the token or cut us off, the remaining checks that ask
 * it are reported as errors without asking.
 *
 * Demo services get no result from checks that ask GitHub, for the same reason:
 * whatever the demo seed recorded stands.
 */
export async function runChecks(
  checks: readonly Check[],
  services: readonly CheckService[],
  github: RepositoryProbe | null,
): Promise<{ results: FreshResult[]; errors: CheckError[] }> {
  const results: FreshResult[] = [];
  const errors: CheckError[] = [];
  let blocked: Pick<CheckError, 'message' | 'reason'> | null = null;

  for (const service of services) {
    const demo = isDemoRepository(service.repository);
    for (const check of checks) {
      if (demo && check.asksGitHub) continue;
      if (blocked && check.asksGitHub) {
        errors.push({ serviceId: service.id, checkId: check.id, ...blocked });
        continue;
      }
      try {
        const result = await check.run({ service, github });
        results.push({ serviceId: service.id, checkId: check.id, ...result });
      } catch (error) {
        const failure = {
          message: error instanceof Error ? error.message : String(error),
          reason: describeProblem(error).reason,
        };
        errors.push({ serviceId: service.id, checkId: check.id, ...failure });
        if (blocksEverything(error)) blocked = failure;
      }
    }
  }

  return { results, errors };
}

/**
 * The results worth writing: those whose outcome differs from the last one
 * stored. An hourly run over an unchanged catalogue then writes nothing, and
 * each row's timestamp says when the outcome last changed.
 */
export function changedResults(
  latest: readonly StoredResult[],
  fresh: readonly FreshResult[],
): FreshResult[] {
  const previous = new Map(latest.map((row) => [`${row.serviceId}:${row.checkId}`, row]));

  return fresh.filter((result) => {
    const before = previous.get(`${result.serviceId}:${result.checkId}`);
    return !before || before.status !== result.status || before.message !== result.message;
  });
}
