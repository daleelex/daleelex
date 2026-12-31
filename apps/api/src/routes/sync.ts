import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import type {
  ServiceSyncIssuesResponse,
  SyncIssueListResponse,
  SyncReason,
  SyncStatusResponse,
  SyncStepId,
  SyncStepResult,
} from '@daleelex/shared';
import { sendApiError } from '../apiError.js';
import { requireClerkAdmin, requireClerkUser } from '../clerkAuth.js';
import { prisma } from '../db.js';
import { interruptedSteps, syncStatus } from '../syncStatus.js';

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

  // For everyone signed in, so that a service nobody owns still gets noticed.
  app.get<{ Params: { id: string } }>(
    '/services/:id/sync-issues',
    {
      preHandler: requireClerkUser,
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          additionalProperties: false,
          properties: { id: { type: 'string', minLength: 1, maxLength: 200 } },
        },
      },
    },
    async (req, reply): Promise<ServiceSyncIssuesResponse | void> => {
      const service = await prisma.service.findFirst({
        where: { id: req.params.id, deletedAt: null },
        select: { id: true, repository: true },
      });
      if (!service) {
        return sendApiError(
          req,
          reply,
          404,
          'service_not_found',
          `Service "${req.params.id}" not found.`,
        );
      }

      const { id, repository } = service;
      const about: Prisma.SyncIssueWhereInput[] = [{ serviceId: id }];
      if (repository) {
        about.push({
          step: 'catalog',
          repository: { equals: repository, mode: 'insensitive' },
        });
      }
      const [rows, lastRun] = await Promise.all([
        prisma.syncIssue.findMany({
          where: { OR: about },
          orderBy: [{ firstSeenAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.syncRun.findFirst({
          where: { finishedAt: { not: null } },
          orderBy: { startedAt: 'desc' },
          select: { steps: true },
        }),
      ]);

      // The seeded demo repositories do not exist, so the ingestor never asks for them.
      const syncs = repository && !repository.startsWith('daleelex-demo/');
      return {
        data: rows.map((row) => {
          const reason = row.reason as SyncReason;
          return {
            id: row.id,
            step: row.step as SyncStepId,
            reason,
            repository: row.repository,
            firstSeenAt: row.firstSeenAt.toISOString(),
            messages: reason === 'invalid_files' || isWarning(reason) ? row.messages : [],
          };
        }),
        interrupted: syncs
          ? interruptedSteps((lastRun?.steps ?? []) as unknown as SyncStepResult[])
          : [],
      };
    },
  );
}

function isWarning(reason: SyncReason) {
  return reason === 'file_warnings';
}
