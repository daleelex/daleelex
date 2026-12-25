import type { AssistantErrorCode } from '@daleelex/shared';

export interface AssistantMessage {
  role: 'system' | 'user';
  content: string;
}

/**
 * The model sees messages and returns text. Nothing else: no tools, no database
 * handle, no way to act on DaleelEx. Keeping the interface this narrow is what makes
 * the assistant read-only by construction rather than by prompt.
 */
export interface AssistantModel {
  complete(messages: AssistantMessage[]): Promise<string>;
}

export class AssistantModelError extends Error {
  constructor(
    readonly code: Exclude<AssistantErrorCode, 'assistant_not_configured'>,
    message: string,
  ) {
    super(message);
    this.name = 'AssistantModelError';
  }
}

export interface AssistantConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export const DEFAULT_ASSISTANT_TIMEOUT_MS = 60_000;

/**
 * Longest answer the model may generate, in tokens (roughly 200 words). Without a
 * cap, a rambling answer on a CPU-only host can use up the whole timeout.
 */
export const MAX_ANSWER_TOKENS = 300;

/**
 * Reads the model endpoint from the environment. Null when the assistant is not
 * configured, so the route can say so instead of failing on the first request.
 * An invalid URL counts as not configured: it can never succeed.
 */
export function getAssistantConfig(env: NodeJS.ProcessEnv = process.env): AssistantConfig | null {
  const rawUrl = env.ASSISTANT_BASE_URL?.trim();
  const model = env.ASSISTANT_MODEL?.trim();
  if (!rawUrl || !model) return null;

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const timeout = Number(env.ASSISTANT_TIMEOUT_MS);
  return {
    baseUrl: url.toString().replace(/\/+$/, ''),
    model,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_ASSISTANT_TIMEOUT_MS,
  };
}

/** A client for Ollama's chat API (`POST /api/chat`), non-streaming. */
export function createOllamaModel(
  config: AssistantConfig,
  fetchImpl: typeof fetch = fetch,
): AssistantModel {
  return {
    async complete(messages) {
      let res: Response;
      try {
        res = await fetchImpl(`${config.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.model,
            messages,
            stream: false,
            // Low temperature: the job is to restate the supplied context, not to be creative.
            options: { temperature: 0.1, num_predict: MAX_ANSWER_TOKENS },
            // Negative means never unload: reloading the model costs seconds per question.
            keep_alive: -1,
          }),
          signal: AbortSignal.timeout(config.timeoutMs),
        });
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw new AssistantModelError(
            'assistant_timeout',
            'The assistant model did not answer in time.',
          );
        }
        throw new AssistantModelError(
          'assistant_unavailable',
          'The assistant model could not be reached.',
        );
      }

      if (res.status === 429 || res.status === 503) {
        throw new AssistantModelError(
          'assistant_overloaded',
          'The assistant model is busy. Try again shortly.',
        );
      }
      if (!res.ok) {
        throw new AssistantModelError(
          'assistant_unavailable',
          `The assistant model returned HTTP ${res.status}.`,
        );
      }

      let body: unknown;
      try {
        body = await res.json();
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw new AssistantModelError(
            'assistant_timeout',
            'The assistant model did not answer in time.',
          );
        }
        throw new AssistantModelError(
          'assistant_unavailable',
          'The assistant model returned an unreadable response.',
        );
      }

      const result = body as { message?: { content?: unknown }; done_reason?: unknown } | null;
      const content = result?.message?.content;
      if (typeof content !== 'string') {
        throw new AssistantModelError(
          'assistant_unavailable',
          'The assistant model returned an unexpected response.',
        );
      }
      // Show that the answer hit the cap rather than letting it look complete.
      return result?.done_reason === 'length' ? `${content.trimEnd()}…` : content;
    },
  };
}
