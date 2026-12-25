import type { AssistantCitation } from '@daleelex/shared';
import { ApiError } from '../api';

/** Mirrors the API's limit (apps/api/src/routes/assistant.ts); the API enforces it. */
export const ASSISTANT_MAX_QUESTION_LENGTH = 500;

/** Where a citation opens: the same deep links the command palette and pasted URLs use. */
export function citationHref(citation: AssistantCitation): string {
  switch (citation.kind) {
    case 'service':
      return `/services?${new URLSearchParams({ service: citation.serviceId })}`;
    case 'team':
      return `/teams?${new URLSearchParams({ team: citation.teamId })}`;
    case 'list':
      return `/${citation.list}`;
    case 'doc':
      return `/docs?${new URLSearchParams({
        service: citation.serviceId,
        doc: String(citation.docId),
      })}`;
  }
}

export function citationLabel(citation: AssistantCitation): string {
  switch (citation.kind) {
    case 'service':
      return citation.serviceName;
    case 'team':
      return citation.teamName;
    case 'list':
      return `All ${citation.list}`;
    case 'doc':
      return `${citation.serviceName} · ${citation.title}`;
  }
}

export const CITATION_KIND_LABEL: Record<AssistantCitation['kind'], string> = {
  service: 'Service',
  team: 'Team',
  list: 'Catalog',
  doc: 'TechDocs',
};

/**
 * What to tell the user when a question fails. The assistant's own error codes
 * get specific wording; anything else falls back to the API's message.
 */
export function assistantErrorMessage(error: unknown): string {
  const code = error instanceof ApiError ? error.code : null;
  switch (code) {
    case 'assistant_not_configured':
      return 'The assistant isn’t set up on this server yet. Ask an administrator to configure the model endpoint.';
    case 'assistant_unavailable':
      return 'The assistant’s model is offline right now. Try again later.';
    case 'assistant_timeout':
      return 'The assistant took too long to answer. Try a shorter or more specific question.';
    case 'assistant_overloaded':
      return 'The assistant is busy answering other questions. Try again in a few seconds.';
    case 'validation_failed':
      return error instanceof Error ? error.message : 'That question can’t be sent.';
    default:
      return error instanceof Error && error.message
        ? `The assistant couldn’t answer: ${error.message}`
        : 'The assistant couldn’t answer. Try again.';
  }
}
