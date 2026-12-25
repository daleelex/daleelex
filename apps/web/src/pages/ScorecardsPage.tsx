import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ScorecardSummaryCheck, ScorecardSummaryService } from '@daleelex/shared';
import { api } from '../api';
import { ScorecardChanges } from '../components/ScorecardChanges';
import { ScorecardTrend } from '../components/ScorecardTrend';
import { ServiceDrawer } from '../components/ServiceDrawer';
import {
  filterScorecardServices,
  parsePeriod,
  passRate,
  PERIODS,
  UNOWNED,
} from '../lib/scorecards';
import { useWithToken } from '../lib/useWithToken';
import './ScorecardsPage.css';

export function ScorecardsPage() {
  const withToken = useWithToken();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();

  const days = parsePeriod(params.get('days'));

  const { data, isLoading, isError } = useQuery({
    queryKey: ['scorecards', 'summary'],
    queryFn: () => withToken(api.scorecardSummary),
  });
  // The drawer needs the full catalogue entry, which the summary does not carry.
  const catalog = useQuery({
    queryKey: ['services'],
    queryFn: () => withToken(api.services),
  });

  const selected = catalog.data?.data.find((s) => s.id === params.get('service')) ?? null;
  const activeCheck = data?.checks.find((check) => check.checkId === params.get('check')) ?? null;

  function setParam(key: string, value: string | null) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }

  const openService = (serviceId: string) => setParam('service', serviceId);
  const refreshScores = () => queryClient.invalidateQueries({ queryKey: ['scorecards'] });

  return (
    <div className="sc-body">
      <header className="sc-head">
        <div>
          <h1 className="sc-title">Scorecards</h1>
          <p className="sc-sub">
            Automated checks run against every service, weighted by importance. A service’s score is
            the share of the checks that apply to it which pass.
          </p>
        </div>
        <div className="sc-period" role="group" aria-label="Period">
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === days}
              onClick={() => setParam('days', value === PERIODS[0] ? null : String(value))}
            >
              {value} days
            </button>
          ))}
        </div>
      </header>

      {isLoading && <p className="sc-empty">Loading scorecards…</p>}
      {isError && (
        <p className="sc-empty" role="alert">
          The scorecards could not be loaded. Try again in a moment.
        </p>
      )}
      {data && data.scoredServiceCount === 0 && (
        <p className="sc-empty">
          No service has a score yet. Results appear after the ingestor’s next run.
        </p>
      )}

      {data && data.scoredServiceCount > 0 && (
        <>
          <section className="sc-panel sc-overview" aria-label="Average score">
            <div>
              <div className="sc-hero">
                {data.averageScore}
                <small>%</small>
              </div>
              <div className="sc-hero-label">Average score</div>
              <div className="sc-hero-sub">
                {data.scoredServiceCount} of {data.serviceCount} services scored
              </div>
            </div>
            <ScorecardTrend days={days} />
          </section>

          <ScorecardChanges days={days} onOpen={openService} />

          <section className="sc-panel" aria-labelledby="sc-checks-title">
            <div className="sc-panel-head">
              <h2 id="sc-checks-title">Checks</h2>
              <span>Select one to see the services failing it</span>
            </div>
            <div className="sc-checks">
              {data.checks.map((check) => (
                <CheckButton
                  key={check.checkId}
                  check={check}
                  active={activeCheck?.checkId === check.checkId}
                  onToggle={() =>
                    setParam('check', activeCheck?.checkId === check.checkId ? null : check.checkId)
                  }
                />
              ))}
            </div>
          </section>

          <ServicesPanel
            services={data.services}
            checks={data.checks}
            activeCheck={activeCheck}
            tier={params.get('tier')}
            owner={params.get('owner')}
            onFilter={setParam}
            onOpen={openService}
          />
        </>
      )}

      <ServiceDrawer
        service={selected}
        initialTab="scorecard"
        onClose={() => setParam('service', null)}
        onDeleteSuccess={refreshScores}
        onUpdateSuccess={refreshScores}
      />
    </div>
  );
}

function CheckButton({
  check,
  active,
  onToggle,
}: {
  check: ScorecardSummaryCheck;
  active: boolean;
  onToggle: () => void;
}) {
  const rate = passRate(check);

  return (
    <button
      type="button"
      className={`sc-check${active ? ' active' : ''}`}
      aria-pressed={active}
      onClick={onToggle}
    >
      <span className="sc-check-top">
        <span>{check.label}</span>
        <strong>{rate === null ? '–' : `${rate}%`}</strong>
      </span>
      <span className="sc-meter" aria-hidden="true">
        <span style={{ width: `${rate ?? 0}%` }} />
      </span>
      <small>
        {check.failCount} failing
        {check.skipCount > 0 && ` · ${check.skipCount} not applicable`}
      </small>
    </button>
  );
}

function ServicesPanel({
  services,
  checks,
  activeCheck,
  tier,
  owner,
  onFilter,
  onOpen,
}: {
  services: ScorecardSummaryService[];
  checks: ScorecardSummaryCheck[];
  activeCheck: ScorecardSummaryCheck | null;
  tier: string | null;
  owner: string | null;
  onFilter: (key: string, value: string | null) => void;
  onOpen: (serviceId: string) => void;
}) {
  const checkId = activeCheck?.checkId ?? null;
  const rows = useMemo(
    () => filterScorecardServices(services, { tier, owner, checkId }),
    [services, tier, owner, checkId],
  );
  const owners = useMemo(() => {
    const byId = new Map(services.flatMap((s) => (s.owner ? [[s.owner.id, s.owner.name]] : [])));
    return [...byId].sort((a, b) => a[1]!.localeCompare(b[1]!));
  }, [services]);
  const labels = useMemo(() => new Map(checks.map((c) => [c.checkId, c.label])), [checks]);

  return (
    <section className="sc-panel" aria-labelledby="sc-services-title">
      <div className="sc-panel-head">
        <h2 id="sc-services-title">
          {rows.length} {rows.length === 1 ? 'service' : 'services'}
          {activeCheck && ` failing “${activeCheck.label}”`}
        </h2>
        <div className="sc-filters">
          {activeCheck && (
            <button type="button" className="sc-clear" onClick={() => onFilter('check', null)}>
              Clear check
            </button>
          )}
          <select
            aria-label="Filter by team"
            value={owner ?? ''}
            onChange={(event) => onFilter('owner', event.target.value)}
          >
            <option value="">All teams</option>
            {owners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value={UNOWNED}>No owner</option>
          </select>
          <select
            aria-label="Filter by tier"
            value={tier ?? ''}
            onChange={(event) => onFilter('tier', event.target.value)}
          >
            <option value="">All tiers</option>
            {[1, 2, 3].map((value) => (
              <option key={value} value={value}>
                Tier {value}
              </option>
            ))}
          </select>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="sc-panel-empty">No services match these filters.</p>
      ) : (
        <div className="sc-table-wrap">
          <table className="sc-table">
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">Team</th>
                <th scope="col">Score</th>
                <th scope="col">Failing checks</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.serviceId}>
                  <th scope="row">
                    <button
                      type="button"
                      className="sc-service"
                      onClick={() => onOpen(row.serviceId)}
                    >
                      {row.serviceName}
                    </button>
                    <span className="sc-id">
                      {row.serviceId} · Tier {row.tier}
                    </span>
                  </th>
                  <td>{row.owner?.name ?? 'No owner'}</td>
                  <td className="sc-score">
                    {row.score === null ? 'Not scored' : `${row.score}%`}
                  </td>
                  <td>
                    {row.failingCheckIds.length === 0
                      ? 'None'
                      : row.failingCheckIds.map((id) => labels.get(id) ?? id).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
