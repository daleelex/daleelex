import type { SyncIssue, SyncReason, SyncStatusResponse, SyncStepResult } from '@daleelex/shared';

export type Tone = 'ok' | 'warn' | 'bad' | 'none';

/** What to do about each cause. Settings live with the ingestor, which reads them at start-up. */
export const ADVICE: Record<SyncReason, string> = {
  no_token:
    'Set GITHUB_TOKEN for the ingestor to a token that can read your repositories, then restart it.',
  no_org: 'Set GITHUB_ORG for the ingestor to your GitHub organisation, then restart it.',
  token_rejected:
    'GitHub rejected the token. It has probably expired or been revoked. Create a new one, set it as GITHUB_TOKEN for the ingestor, then restart it.',
  access_denied:
    'The token is not allowed to read this. Give it read access to the repositories, and approve it for the organisation if GitHub asks for that.',
  rate_limited:
    'GitHub is limiting how often the ingestor may ask. This usually clears within an hour. If it keeps happening, run the sync less often.',
  not_found:
    'GitHub could not find something, or the token cannot see it. Check that GITHUB_ORG and the repository names are right, and that the token has access to them.',
  github_error:
    'GitHub answered with an error. The next run may work; if not, check githubstatus.com.',
  unreachable:
    'The ingestor could not connect to GitHub. Check its network access, and GITHUB_API_URL if you set one.',
  nothing_found:
    'GitHub showed the ingestor nothing where there used to be something, so nothing was removed. Check GITHUB_ORG and what the token can access.',
  invalid_files:
    'Some catalog-info.yaml files could not be used, so those services were not updated. Each one is listed below.',
  file_warnings: 'Some catalog-info.yaml files synced with warnings.',
  unknown: "Look in the ingestor's log for the full error.",
};

/** The same causes, worded for one repository or service. The rest read well as they are. */
const ISSUE_ADVICE: Partial<Record<SyncReason, string>> = {
  invalid_files: 'The file was not used. Fix this in the repository; the next run picks it up.',
  file_warnings: 'The service synced, but these parts of its file were ignored or need a fix.',
  access_denied: 'The token is not allowed to read this repository. Give it read access.',
  not_found:
    'GitHub could not find this repository, or the token cannot see it. Check whether it was renamed or deleted, and what the token can access.',
};

export function issueAdvice(reason: SyncReason): string {
  return ISSUE_ADVICE[reason] ?? ADVICE[reason];
}

/** For someone looking at the service, who may not be able to change the ingestor. */
export function serviceAdvice(reason: SyncReason): string {
  if (reason === 'invalid_files' || reason === 'file_warnings') return issueAdvice(reason);
  if (reason === 'not_found') {
    return 'DaleelEx could not find the repository on GitHub. Check that the repository set for this service is right. If it is, ask an administrator to check what DaleelEx can access.';
  }
  if (reason === 'access_denied') {
    return 'DaleelEx is not allowed to read the repository. Ask an administrator to give it access.';
  }
  return 'The next sync may fix this. If it stays, ask an administrator to look in Settings, under GitHub sync.';
}

export function serviceIssueTitle({ step, reason }: Pick<SyncIssue, 'step' | 'reason'>): string {
  if (reason === 'invalid_files') return 'catalog-info.yaml could not be used';
  if (reason === 'file_warnings') return 'catalog-info.yaml has warnings';
  return {
    catalog: 'The repository could not be read',
    docs: 'Docs could not be synced',
    scorecards: 'Some checks could not run',
  }[step];
}

/** Where to fix it, when that is a file we can link to. */
export function fixUrl({
  step,
  reason,
  repository,
}: Pick<SyncIssue, 'step' | 'reason' | 'repository'>): string | null {
  const inFile = reason === 'invalid_files' || reason === 'file_warnings';
  return step === 'catalog' && inFile && repository
    ? `https://github.com/${repository}/edit/HEAD/catalog-info.yaml`
    : null;
}

export const STEP_LABEL: Record<SyncStepResult['step'], string> = {
  catalog: 'Repositories',
  docs: 'Docs',
  scorecards: 'Scorecards',
};

export const STEP_STATUS: Record<SyncStepResult['status'], { label: string; tone: Tone }> = {
  ok: { label: 'Working', tone: 'ok' },
  problems: { label: 'Some problems', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
  off: { label: 'Not set up', tone: 'none' },
};

function count(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function stepSummary({ step, status, done, failed, invalid }: SyncStepResult): string {
  if (status === 'off') return 'This step did not run.';
  if (status === 'failed') return 'This step did not complete.';

  const parts = {
    catalog: [
      `${count(done, 'service')} synced from catalog-info.yaml`,
      failed > 0 && `${count(failed, 'repository', 'repositories')} could not be read`,
      invalid > 0 && `${count(invalid, 'file')} could not be used`,
    ],
    docs: [
      `Docs synced for ${count(done, 'service')}`,
      failed > 0 && `${count(failed, 'service')} could not be synced`,
    ],
    scorecards: [
      `${count(done, 'service')} checked`,
      failed > 0 && `${count(failed, 'check')} could not run`,
    ],
  }[step];
  return `${parts.filter(Boolean).join('. ')}.`;
}

/** The one-word answer to "is sync working?". A dead worker outranks what its last run said. */
export function overall({ health, lastRun }: SyncStatusResponse): { label: string; tone: Tone } {
  if (health === 'never') return { label: 'Not run yet', tone: 'none' };
  if (health === 'stalled') return { label: 'Did not finish', tone: 'bad' };
  if (health === 'overdue') return { label: 'Overdue', tone: 'bad' };
  if (!lastRun) return { label: 'Running', tone: 'none' };

  const statuses = lastRun.steps.map((step) => step.status);
  for (const status of ['failed', 'problems', 'off'] as const) {
    if (statuses.includes(status)) return STEP_STATUS[status];
  }
  return STEP_STATUS.ok;
}

export function formatInterval(minutes: number): string {
  if (minutes % 60 !== 0) return minutes === 1 ? 'minute' : `${minutes} minutes`;
  return minutes === 60 ? 'hour' : `${minutes / 60} hours`;
}
