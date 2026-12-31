import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { SyncIssue } from '@daleelex/shared';
import { api } from '../api';
import { fixUrl, issueAdvice, STEP_LABEL } from '../lib/syncStatus';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';

const SHOWN_AT_FIRST = 10;

/** `finishedAt` is in the query key so that the list is fetched again after each run. */
export function SyncIssues({ finishedAt }: { finishedAt: string }) {
  const withToken = useWithToken();
  const { data, isPending } = useQuery({
    queryKey: ['sync', 'issues', finishedAt],
    queryFn: () => withToken(api.syncIssues),
  });

  if (isPending) return <p className="sync-issues-note">Loading problems...</p>;
  if (!data) {
    return (
      <p className="sync-issues-note" role="alert">
        The list of individual problems could not be loaded.
      </p>
    );
  }

  const blocking = data.data.filter((issue) => issue.reason !== 'file_warnings');
  const warnings = data.data.filter((issue) => issue.reason === 'file_warnings');
  return (
    <>
      <IssueList title="Needs fixing" issues={blocking} />
      <IssueList title="Synced with warnings" issues={warnings} />
    </>
  );
}

function IssueList({ title, issues }: { title: string; issues: SyncIssue[] }) {
  const [all, setAll] = useState(false);
  if (issues.length === 0) return null;
  const shown = all ? issues : issues.slice(0, SHOWN_AT_FIRST);

  return (
    <section className="sync-issues">
      <h3>
        {title} ({issues.length})
      </h3>
      <ul className="sync-steps">
        {shown.map((issue) => (
          <Issue key={issue.id} issue={issue} />
        ))}
      </ul>
      {issues.length > SHOWN_AT_FIRST && (
        <button type="button" className="btn-secondary sync-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${issues.length}`}
        </button>
      )}
    </section>
  );
}

function Issue({ issue }: { issue: SyncIssue }) {
  const url = fixUrl(issue);

  return (
    <li className="sync-step">
      <div className="sync-step-head">
        <strong>
          {issue.service ? (
            <Link to={`/services?service=${encodeURIComponent(issue.service.id)}`}>
              {issue.service.name}
            </Link>
          ) : (
            issue.repository
          )}
        </strong>
        <span className="sync-issue-meta">
          {STEP_LABEL[issue.step]} ·{' '}
          <time dateTime={issue.firstSeenAt} title={new Date(issue.firstSeenAt).toLocaleString()}>
            first seen {timeAgo(issue.firstSeenAt)}
          </time>
        </span>
      </div>
      {issue.messages.length > 0 && (
        <ul className="sync-messages">
          {issue.messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      <p className="sync-advice">
        {issueAdvice(issue.reason)}{' '}
        {url && (
          <a href={url} target="_blank" rel="noreferrer">
            Open catalog-info.yaml
          </a>
        )}
      </p>
    </li>
  );
}
