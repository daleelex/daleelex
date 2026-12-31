import type { FastifyInstance } from 'fastify';
import type {
  SyncIssueListResponse,
  SyncReason,
  SyncStatusResponse,
  SyncStepId,
} from '@daleelex/shared';
import { requireClerkAdmin } from '../clerkAuth.js';
import { prisma } from '../db.js';
import { syncStatus } from '../syncStatus.js';

export async function syncRoute(app: FastifyInstance) {
  // Admin-only: the details can name private repositories.
  app.get(
    '/sync/status',
    { preHandler: requireClerkAdmin },
    async (): Promise<SyncStatusResponse> => {
      const [newest, finished] = await Promise.all([
        prisma.syncRun.findFirst({ orderBy: { startedAt: 'desc' } }),
        prisma.syncRun.findFirst({
          where: { finishedAt: { not: null } },
          orderBy: { startedAt: 'desc' },
        }),
      ]);
      return syncStatus(newest, finished, new Date());
    },
  );

  app.get(
    '/sync/issues',
    { preHandler: requireClerkAdmin },
    async (): Promise<SyncIssueListResponse> => {
      const rows = await prisma.syncIssue.findMany({
        orderBy: [{ firstSeenAt: 'asc' }, { subject: 'asc' }, { id: 'asc' }],
      });
      const services = await prisma.service.findMany({
        where: {
          id: { in: rows.flatMap((row) => row.serviceId ?? []) },
          deletedAt: null,
        },
        select: { id: true, name: true },
      });
      const names = new Map(services.map((service) => [service.id, service.name]));

      const data = rows
        // A service deleted since the last run has nothing left to fix.
        .filter((row) => !row.serviceId || names.has(row.serviceId))
        .map((row) => ({
          id: row.id,
          step: row.step as SyncStepId,
          reason: row.reason as SyncReason,
          repository: row.repository,
          service: row.serviceId ? { id: row.serviceId, name: names.get(row.serviceId)! } : null,
          messages: row.messages,
          firstSeenAt: row.firstSeenAt.toISOString(),
          lastSeenAt: row.lastSeenAt.toISOString(),
        }))
        .sort((a, b) => Number(isWarning(a.reason)) - Number(isWarning(b.reason)));
      return { data, total: data.length };
    },
  );
}

function isWarning(reason: SyncReason) {
  return reason === 'file_warnings';
}
