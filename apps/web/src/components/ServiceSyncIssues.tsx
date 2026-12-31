import { useQuery } from '@tanstack/react-query';
import type { ServiceSyncIssuesResponse, SyncStepId } from '@daleelex/shared';
import { api } from '../api';
import { fixUrl, serviceAdvice, serviceIssueTitle } from '../lib/syncStatus';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';
import './ServiceSyncIssues.css';

const INTERRUPTED: Record<ServiceSyncIssuesResponse['interrupted'][number], string> = {
  docs: 'The last sync could not get docs from GitHub, so docs may be missing or out of date.',
  scorecards:
    'The last sync could not run the checks that ask GitHub, so they show their previous result.',
};

/** This service's sync problems; with `step`, only those that affect that step. */
export function useServiceSync(serviceId: string, step?: SyncStepId) {
  const withToken = useWithToken();
  const { data } = useQuery({
    queryKey: ['service-sync-issues', serviceId],
    queryFn: () => withToken((token) => api.serviceSyncIssues(serviceId, token)),
  });
  const issues = (data?.data ?? []).filter((issue) => !step || issue.step === step);
  const interrupted = (data?.interrupted ?? []).filter((id) => id === step);
  return { issues, interrupted, troubled: issues.length > 0 || interrupted.length > 0 };
}

export function ServiceSyncIssues({ serviceId, step }: { serviceId: string; step?: SyncStepId }) {
  const { issues, interrupted, troubled } = useServiceSync(serviceId, step);
  if (!troubled) return null;

  return (
    <div className="service-sync" role="note" aria-label="Sync problems">
      {issues.map((issue) => {
        const url = fixUrl(issue);
        return (
          <div key={issue.id}>
            <strong>{serviceIssueTitle(issue)}</strong>
            <span className="service-sync-since"> · first seen {timeAgo(issue.firstSeenAt)}</span>
            {issue.messages.length > 0 && (
              <ul>
                {issue.messages.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
            <p>
              {serviceAdvice(issue.reason)}{' '}
              {url && (
                <a href={url} target="_blank" rel="noreferrer">
                  Open catalog-info.yaml
                </a>
              )}
            </p>
          </div>
        );
      })}
      {/* A problem of the service's own explains more than the general one. */}
      {issues.length === 0 &&
        interrupted.map((id) => (
          <div key={id}>
            <p>{INTERRUPTED[id]} Administrators can see why in Settings, under GitHub sync.</p>
          </div>
        ))}
    </div>
  );
}
