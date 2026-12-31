import type { SyncReason } from '@daleelex/shared';
import { GitHubError } from './github.js';

const MAX_DETAIL = 500;

export interface Problem {
  reason: SyncReason;
  detail: string | null;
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
