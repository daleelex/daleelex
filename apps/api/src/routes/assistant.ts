import type { FastifyInstance } from 'fastify';
import type {
  AssistantErrorCode,
  AssistantQueryRequest,
  AssistantQueryResponse,
} from '@daleelex/shared';
import { sendApiError } from '../apiError.js';
import { requireClerkUser } from '../clerkAuth.js';
import {
  AssistantModelError,
  createOllamaModel,
  getAssistantConfig,
  type AssistantModel,
} from '../assistant/model.js';
import { buildMessages, declined, finalizeAnswer } from '../assistant/prompt.js';
import { retrieveAssistantContext, type AssistantSource } from '../assistant/retrieval.js';

export interface AssistantRouteOptions {
  /** Called per request; null means the assistant is not configured. */
  resolveModel?: () => AssistantModel | null;
  retrieve?: (question: string) => Promise<AssistantSource[]>;
  /** Generations allowed at once; a small VM serves one or two before everyone waits. */
  maxConcurrent?: number;
}

/** Longest question accepted, in characters. The web app's input mirrors it. */
export const ASSISTANT_MAX_QUESTION_LENGTH = 500;

const STATUS_BY_CODE: Record<AssistantErrorCode, number> = {
  assistant_not_configured: 503,
  assistant_unavailable: 502,
  assistant_timeout: 504,
  assistant_overloaded: 503,
};

function defaultResolveModel(): AssistantModel | null {
  const config = getAssistantConfig();
  return config ? createOllamaModel(config) : null;
}

function defaultMaxConcurrent() {
  const value = Number(process.env.ASSISTANT_MAX_CONCURRENCY);
  return Number.isInteger(value) && value > 0 ? value : 2;
}

/**
 * `POST /assistant/query` — answers a question from retrieved catalogue and
 * TechDocs data. Read-only: retrieval only selects, and the model gets text, not
 * tools. Neither the question nor the answer is stored.
 */
export async function assistantRoute(app: FastifyInstance, options: AssistantRouteOptions = {}) {
  const resolveModel = options.resolveModel ?? defaultResolveModel;
  const retrieve = options.retrieve ?? retrieveAssistantContext;
  const maxConcurrent = options.maxConcurrent ?? defaultMaxConcurrent();
  let inFlight = 0;

  app.post<{ Body: AssistantQueryRequest }>(
    '/assistant/query',
    {
      preHandler: requireClerkUser,
      attachValidation: true,
      bodyLimit: 8 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['question'],
          additionalProperties: false,
          properties: {
            question: { type: 'string', minLength: 1, maxLength: ASSISTANT_MAX_QUESTION_LENGTH },
          },
        },
      },
    },
    async (req, reply): Promise<AssistantQueryResponse | void> => {
      if (req.validationError) {
        return sendApiError(req, reply, 422, 'validation_failed', 'The question is invalid.', {
          issues: req.validationError.validation ?? [],
          maxLength: ASSISTANT_MAX_QUESTION_LENGTH,
        });
      }

      const question = req.body.question.trim();
      if (!question) {
        return sendApiError(req, reply, 422, 'validation_failed', 'Ask a question first.', {
          maxLength: ASSISTANT_MAX_QUESTION_LENGTH,
        });
      }

      const model = resolveModel();
      if (!model) {
        return sendApiError(
          req,
          reply,
          STATUS_BY_CODE.assistant_not_configured,
          'assistant_not_configured',
          'The assistant is not configured on this server.',
        );
      }

      if (inFlight >= maxConcurrent) {
        reply.header('retry-after', '10');
        return sendApiError(
          req,
          reply,
          STATUS_BY_CODE.assistant_overloaded,
          'assistant_overloaded',
          'The assistant is busy answering other questions. Try again shortly.',
        );
      }

      inFlight++;
      try {
        const sources = await retrieve(question);
        // Nothing matched: decline without spending a generation on an empty context.
        if (sources.length === 0) return declined();

        const raw = await model.complete(buildMessages(question, sources));
        return finalizeAnswer(raw, sources);
      } catch (err) {
        if (err instanceof AssistantModelError) {
          req.log.warn({ code: err.code }, err.message);
          if (err.code === 'assistant_overloaded') reply.header('retry-after', '10');
          return sendApiError(req, reply, STATUS_BY_CODE[err.code], err.code, err.message);
        }
        throw err;
      } finally {
        inFlight--;
      }
    },
  );
}
