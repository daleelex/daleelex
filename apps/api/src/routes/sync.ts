import type { FastifyInstance } from 'fastify';
import type { SyncStatusResponse } from '@daleelex/shared';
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
}
