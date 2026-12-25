import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ScorecardChange } from '@daleelex/shared';
import { api } from '../api';
import { timeAgo } from '../lib/time';
import { useWithToken } from '../lib/useWithToken';
import './ScorecardChanges.css';

// Enough to see what happened without burying the rest of the page.
const COLLAPSED_LIMIT = 5;

interface Props {
  days: number;
  onOpen: (serviceId: string) => void;
}

export function ScorecardChanges({ days, onOpen }: Props) {
  const withToken = useWithToken();
  const { data, isError, isPlaceholderData } = useQuery({
    queryKey: ['scorecards', 'changes', days],
    queryFn: () => withToken((token) => api.scorecardChanges(days, token)),
    placeholderData: keepPreviousData,
  });

  if (isError) {
    return (
      <p className="sc-empty" role="alert">
        Recent changes could not be loaded. Try again in a moment.
      </p>
    );
  }

  return (
    <div className={`sc-changes${isPlaceholderData ? ' stale' : ''}`} aria-busy={!data}>
      <ChangeList
        title="Got worse"
        kind="worse"
        empty={`Nothing that passed ${days} days ago is failing now.`}
        changes={data?.worse}
        onOpen={onOpen}
      />
      <ChangeList
        title="Got better"
        kind="better"
        empty={`Nothing that failed ${days} days ago has been fixed yet.`}
        changes={data?.better}
        onOpen={onOpen}
      />
    </div>
  );
}

function ChangeList({
  title,
  kind,
  empty,
  changes,
  onOpen,
}: {
  title: string;
  kind: 'worse' | 'better';
  empty: string;
  changes: ScorecardChange[] | undefined;
  onOpen: (serviceId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const titleId = `sc-${kind}-title`;
  const shown = expanded ? changes : changes?.slice(0, COLLAPSED_LIMIT);

  return (
    <section className="sc-panel" aria-labelledby={titleId}>
      <div className="sc-panel-head">
        <h2 id={titleId}>
          {title}
          {changes && ` (${changes.length})`}
        </h2>
      </div>
      {!shown && <p className="sc-panel-empty">Loading…</p>}
      {shown?.length === 0 && <p className="sc-panel-empty">{empty}</p>}
      {shown && shown.length > 0 && (
        <ul className="sc-change-list">
          {shown.map((change) => (
            <li key={`${change.serviceId}:${change.checkId}`}>
              <div className="sc-change-top">
                <button
                  type="button"
                  className="sc-service"
                  onClick={() => onOpen(change.serviceId)}
                >
                  {change.serviceName}
                </button>
                <time
                  dateTime={change.changedAt}
                  title={new Date(change.changedAt).toLocaleString()}
                >
                  {timeAgo(change.changedAt)}
                </time>
              </div>
              <div className={`sc-change-check ${kind}`}>
                {change.checkLabel}
                {change.message && <span>: {change.message}</span>}
              </div>
              <div className="sc-change-meta">
                {change.owner?.name ?? 'No owner'} · Tier {change.tier}
              </div>
            </li>
          ))}
        </ul>
      )}
      {changes && changes.length > COLLAPSED_LIMIT && (
        <button
          type="button"
          className="sc-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : `Show all ${changes.length}`}
        </button>
      )}
    </section>
  );
}
