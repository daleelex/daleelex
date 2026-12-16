import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AssistantCitation, AssistantQueryResponse } from '@daleelex/shared';
import {
  ASSISTANT_MAX_QUESTION_LENGTH,
  assistantErrorMessage,
  citationHref,
  citationLabel,
  CITATION_KIND_LABEL,
} from '../lib/assistant';
import { timeAgo } from '../lib/time';
// Shares the backdrop, close button and slide-in animation with the service drawer.
import './ServiceDrawer.css';
import './AssistantDrawer.css';

export type AskAssistant = (question: string) => Promise<AssistantQueryResponse>;

type Turn =
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'assistant'; response: AssistantQueryResponse }
  | { id: number; role: 'error'; text: string };

interface Props {
  open: boolean;
  onClose: () => void;
  ask: AskAssistant;
}

/**
 * The assistant chat. The conversation lives in this component's state only:
 * nothing is stored server-side, and it is gone when the page reloads. Each
 * question is answered on its own; earlier turns are not sent back.
 */
export function AssistantDrawer({ open, onClose, ask }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const nextId = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns, pending]);

  if (!open) return null;

  const question = draft.trim();
  const canSend = !pending && question.length > 0;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;

    setTurns((prev) => [...prev, { id: nextId.current++, role: 'user', text: question }]);
    setDraft('');
    setPending(true);
    try {
      const response = await ask(question);
      setTurns((prev) => [...prev, { id: nextId.current++, role: 'assistant', response }]);
    } catch (error) {
      setTurns((prev) => [
        ...prev,
        { id: nextId.current++, role: 'error', text: assistantErrorMessage(error) },
      ]);
    } finally {
      setPending(false);
      inputRef.current?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <>
      <div className="drawer-backdrop assistant-backdrop" onClick={onClose} />
      <aside
        className="assistant-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assistant-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
      >
        <header className="assistant-head">
          <div>
            <h2 id="assistant-title">Ask DaleelEx</h2>
            <p>Answers come only from the catalogue and TechDocs. Read-only.</p>
          </div>
          <button className="drawer-icon-btn" onClick={onClose} aria-label="Close assistant">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>

        <div className="assistant-log" ref={logRef} role="log" aria-live="polite">
          {turns.length === 0 && (
            <div className="assistant-empty">
              <p>Ask about services, owners, dependencies, scorecards or docs. For example:</p>
              <ul>
                <li>Who owns the authentication gateway?</li>
                <li>What depends on the primary database?</li>
                <li>Which checks is the billing service failing?</li>
              </ul>
            </div>
          )}

          {turns.map((turn) => {
            if (turn.role === 'user') {
              return (
                <div key={turn.id} className="assistant-turn user">
                  {turn.text}
                </div>
              );
            }
            if (turn.role === 'error') {
              return (
                <div key={turn.id} className="assistant-turn error" role="alert">
                  {turn.text}
                </div>
              );
            }
            return (
              <div
                key={turn.id}
                className={`assistant-turn assistant${turn.response.grounded ? '' : ' declined'}`}
              >
                {/* Plain text on purpose: model output is never rendered as HTML or Markdown links. */}
                <p className="assistant-answer">{turn.response.answer}</p>
                {turn.response.citations.length > 0 && (
                  <Citations citations={turn.response.citations} onOpen={onClose} />
                )}
              </div>
            );
          })}

          {pending && (
            <div className="assistant-turn assistant pending" aria-label="Assistant is answering">
              <span className="assistant-dot" />
              <span className="assistant-dot" />
              <span className="assistant-dot" />
            </div>
          )}
        </div>

        <form className="assistant-form" onSubmit={submit}>
          <label htmlFor="assistant-question" className="sr-only">
            Your question
          </label>
          <textarea
            id="assistant-question"
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={ASSISTANT_MAX_QUESTION_LENGTH}
            rows={2}
            placeholder="Ask a question…"
            disabled={pending}
          />
          <div className="assistant-form-foot">
            <span className="assistant-count">
              {draft.length}/{ASSISTANT_MAX_QUESTION_LENGTH}
            </span>
            <button type="submit" className="assistant-send" disabled={!canSend}>
              {pending ? 'Asking…' : 'Ask'}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}

function Citations({ citations, onOpen }: { citations: AssistantCitation[]; onOpen: () => void }) {
  return (
    <div className="assistant-citations">
      <span className="assistant-citations-title">Sources</span>
      <ul>
        {citations.map((citation) => (
          <li key={citationHref(citation)}>
            <Link to={citationHref(citation)} onClick={onOpen}>
              <span className="assistant-citation-kind">{CITATION_KIND_LABEL[citation.kind]}</span>
              {citationLabel(citation)}
            </Link>
            {citation.asOf && (
              <span className="assistant-citation-asof" title={citation.asOf}>
                updated {timeAgo(citation.asOf)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
