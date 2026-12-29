import type { FastifyInstance } from 'fastify';
import type {
  IgnoreRepositoriesRequest,
  IgnoreRepositoriesResponse,
  ImportFailureCode,
  ImportRepositoriesRequest,
  ImportRepositoriesResponse,
  ImportRepositoryItem,
  RepositoryCandidateListResponse,
} from '@daleelex/shared';
import { sendApiError } from '../apiError.js';
import { prisma } from '../db.js';
import { requireClerkAdmin } from '../clerkAuth.js';

// Well above what one organisation page selects, and low enough to bound a request.
const MAX_ITEMS = 500;
const SLUG = '^[a-z0-9]+(?:-[a-z0-9]+)*$';

const importBody = {
  type: 'object',
  required: ['items'],
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_ITEMS,
      items: {
        type: 'object',
        required: ['repository', 'id', 'name', 'type', 'tier', 'lifecycle', 'ownerTeamId'],
        additionalProperties: false,
        properties: {
          repository: { type: 'string', minLength: 1, maxLength: 200 },
          id: { type: 'string', maxLength: 120, pattern: SLUG },
          name: { type: 'string', maxLength: 200, pattern: '\\S' },
          type: { type: 'string', enum: ['api', 'db', 'web', 'ml', 'tool'] },
          tier: { type: 'number', enum: [1, 2, 3] },
          lifecycle: { type: 'string', enum: ['production', 'beta', 'deprecated'] },
          ownerTeamId: {
            anyOf: [{ type: 'string', maxLength: 100, pattern: SLUG }, { type: 'null' }],
          },
          newTeamName: { type: 'string', maxLength: 200, pattern: '\\S' },
        },
      },
    },
  },
};

const ignoreBody = {
  type: 'object',
  required: ['repositories', 'ignored'],
  additionalProperties: false,
  properties: {
    repositories: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_ITEMS,
      items: { type: 'string', minLength: 1, maxLength: 200 },
    },
    ignored: { type: 'boolean' },
  },
};

export async function repositoryCandidatesRoute(app: FastifyInstance) {
  // Admin-only although it is a read: it names private repositories, including
  // ones that are nobody's service.
  app.get(
    '/import/repositories',
    { preHandler: requireClerkAdmin },
    async (): Promise<RepositoryCandidateListResponse> => {
      const [candidates, teams, services] = await Promise.all([
        prisma.repositoryCandidate.findMany({
          orderBy: [{ pushedAt: { sort: 'desc', nulls: 'last' } }, { repository: 'asc' }],
        }),
        prisma.team.findMany({ select: { id: true, name: true } }),
        prisma.service.findMany({
          where: { deletedAt: null, repository: { not: null } },
          select: { repository: true },
        }),
      ]);

      const teamNames = new Map(teams.map((team) => [team.id, team.name]));
      // The table is as old as the last scan; a service registered since then
      // must not be offered again.
      const catalogued = new Set(services.map((service) => service.repository!.toLowerCase()));

      const data = candidates
        .filter((row) => !catalogued.has(row.repository.toLowerCase()))
        .map((row) => ({
          repository: row.repository,
          description: row.description,
          language: row.language,
          topics: row.topics,
          fork: row.fork,
          private: row.private,
          pushedAt: row.pushedAt?.toISOString() ?? null,
          suggestedId: row.suggestedId,
          suggestedName: row.suggestedName,
          suggestedOwners: (row.suggestedOwnerSlug
            ? [row.suggestedOwnerSlug, ...row.otherOwnerSlugs]
            : []
          ).map((teamId) => ({ teamId, teamName: teamNames.get(teamId) ?? null })),
          ignored: row.ignoredAt !== null,
        }));

      const scannedAt = candidates.reduce<Date | null>(
        (latest, row) => (!latest || row.lastSeenAt > latest ? row.lastSeenAt : latest),
        null,
      );
      return { data, total: data.length, scannedAt: scannedAt?.toISOString() ?? null };
    },
  );

  app.post<{ Body: ImportRepositoriesRequest }>(
    '/import/repositories',
    { preHandler: requireClerkAdmin, attachValidation: true, schema: { body: importBody } },
    async (req, reply): Promise<ImportRepositoriesResponse | void> => {
      if (req.validationError) {
        return sendApiError(req, reply, 422, 'validation_failed', 'The import is invalid.', {
          issues: req.validationError.validation ?? [],
        });
      }

      const result: ImportRepositoriesResponse = { imported: [], failed: [] };
      // One at a time, so that two items wanting the same ID get a clear winner.
      for (const item of req.body.items) {
        try {
          await importRepository(item);
          result.imported.push({ repository: item.repository, serviceId: item.id });
        } catch (err) {
          const failure = toFailure(err, item);
          if (failure.code === 'import_failed') {
            req.log.error({ err, repository: item.repository }, 'repository import failed');
          }
          result.failed.push({ repository: item.repository, ...failure });
        }
      }
      return result;
    },
  );

  app.post<{ Body: IgnoreRepositoriesRequest }>(
    '/import/repositories/ignore',
    { preHandler: requireClerkAdmin, attachValidation: true, schema: { body: ignoreBody } },
    async (req, reply): Promise<IgnoreRepositoriesResponse | void> => {
      if (req.validationError) {
        return sendApiError(req, reply, 422, 'validation_failed', 'The request is invalid.', {
          issues: req.validationError.validation ?? [],
        });
      }

      const { count } = await prisma.repositoryCandidate.updateMany({
        where: { repository: { in: req.body.repositories } },
        data: { ignoredAt: req.body.ignored ? new Date() : null },
      });
      return { updated: count };
    },
  );
}

class ImportError extends Error {
  constructor(
    readonly code: ImportFailureCode,
    message: string,
  ) {
    super(message);
  }
}

/** Creates the service, and its owner team if asked to, or neither. */
async function importRepository(item: ImportRepositoryItem) {
  await prisma.$transaction(async (tx) => {
    // Nothing in the schema stops two services naming one repository. The lock
    // makes a second admin importing it wait, and then see the first one's service.
    const locked = await tx.$queryRaw<unknown[]>`
      SELECT 1 FROM repository_candidates WHERE repository = ${item.repository} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new ImportError(
        'candidate_not_found',
        'This repository is no longer waiting to be imported.',
      );
    }

    const [candidate, registered, sameId] = await Promise.all([
      tx.repositoryCandidate.findUniqueOrThrow({ where: { repository: item.repository } }),
      tx.service.findFirst({
        where: { deletedAt: null, repository: { equals: item.repository, mode: 'insensitive' } },
        select: { id: true },
      }),
      tx.service.findUnique({ where: { id: item.id }, select: { deletedAt: true } }),
    ]);
    if (registered) {
      throw new ImportError(
        'repository_already_registered',
        `This repository is already in the catalog as "${registered.id}".`,
      );
    }
    if (sameId) {
      throw new ImportError(
        'service_id_conflict',
        sameId.deletedAt
          ? `"${item.id}" belonged to a service that was deleted. Choose another ID.`
          : `"${item.id}" is already used by another service. Choose another ID.`,
      );
    }

    if (item.ownerTeamId && item.newTeamName) {
      await tx.team.upsert({
        where: { id: item.ownerTeamId },
        create: {
          id: item.ownerTeamId,
          name: item.newTeamName.trim(),
          managementSource: 'portal',
        },
        // Often created moments ago, by another repository in the same import.
        update: {},
      });
    }

    await tx.service.create({
      data: {
        id: item.id,
        name: item.name.trim(),
        type: item.type,
        tier: item.tier,
        lifecycle: item.lifecycle,
        ownerTeamId: item.ownerTeamId,
        description: candidate.description,
        language: candidate.language,
        repository: candidate.repository,
        tags: candidate.topics,
        managementSource: 'portal',
        importedAt: new Date(),
      },
    });
  });
}

function toFailure(
  err: unknown,
  item: ImportRepositoryItem,
): { code: ImportFailureCode; message: string } {
  if (err instanceof ImportError) return { code: err.code, message: err.message };

  const prismaCode = (err as { code?: unknown } | null)?.code;
  if (prismaCode === 'P2003') {
    return { code: 'team_not_found', message: `Team "${item.ownerTeamId}" does not exist.` };
  }
  // Someone else took the ID between the check above and the insert.
  if (prismaCode === 'P2002') {
    return {
      code: 'service_id_conflict',
      message: `"${item.id}" was just taken. Choose another ID, or try again.`,
    };
  }
  return { code: 'import_failed', message: 'This repository could not be imported. Try again.' };
}
