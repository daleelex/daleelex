import type { SyncReason } from '@daleelex/shared';
import { describeProblem, type Problem } from './problem.js';

const MAX_MESSAGES = 20;
const MAX_MESSAGE = 300;

/** What a step works on: a repository for the catalogue, a service for the rest. */
export interface IssueSubject {
  subject: string;
  repository: string | null;
  serviceId: string | null;
}

export interface FoundIssue extends IssueSubject {
  reason: SyncReason;
  messages: string[];
}

/** These would hit every subject alike, so the step reports them once instead. */
const NOT_ABOUT_THE_SUBJECT: ReadonlySet<SyncReason> = new Set([
  'token_rejected',
  'rate_limited',
  'unreachable',
]);

/** Learned by reading the file, so only reading it again can clear them. */
const ABOUT_THE_FILE: ReadonlySet<string> = new Set<SyncReason>(['invalid_files', 'file_warnings']);

export function repositorySubject(repository: string): IssueSubject {
  return { subject: repository, repository, serviceId: null };
}

export function serviceSubject(service: { id: string; repository: string | null }): IssueSubject {
  return { subject: service.id, repository: service.repository, serviceId: service.id };
}

/** Collects what one step finds wrong with individual repositories or services. */
export class IssueLog {
  private readonly issues = new Map<string, FoundIssue>();
  /** Subjects this run could not check properly; not finding an issue proves nothing. */
  readonly undetermined = new Set<string>();

  get found(): FoundIssue[] {
    return [...this.issues.values()];
  }

  add(subject: IssueSubject, reason: SyncReason, messages: string[]) {
    const key = `${subject.subject} ${reason}`;
    const merged = [...(this.issues.get(key)?.messages ?? []), ...messages];
    this.issues.set(key, {
      ...subject,
      reason,
      messages: [...new Set(merged)].slice(0, MAX_MESSAGES).map((m) => m.slice(0, MAX_MESSAGE)),
    });
  }

  addProblem(subject: IssueSubject, { reason, detail }: Problem) {
    this.undetermined.add(subject.subject);
    if (!NOT_ABOUT_THE_SUBJECT.has(reason)) this.add(subject, reason, detail ? [detail] : []);
  }

  addError(subject: IssueSubject, error: unknown) {
    this.addProblem(subject, describeProblem(error));
  }
}

/** The stored issues of one step that this run showed to be over, by id. */
export function planIssues(
  stored: readonly { id: number; subject: string; reason: string }[],
  { found, undetermined }: Pick<IssueLog, 'found' | 'undetermined'>,
): number[] {
  const current = new Set(found.map(({ subject, reason }) => `${subject} ${reason}`));
  const subjects = new Set(found.map(({ subject }) => subject));

  return stored
    .filter(({ subject, reason }) => {
      if (current.has(`${subject} ${reason}`)) return false;
      if (!undetermined.has(subject)) return true;
      // Not checked, so it stands, unless this run met a newer cause in its place.
      return !ABOUT_THE_FILE.has(reason) && subjects.has(subject);
    })
    .map(({ id }) => id);
}
