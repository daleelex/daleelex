import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { describeTrend, formatDay, scoredPoints, type ScoredPoint } from '../lib/scorecards';
import { useWithToken } from '../lib/useWithToken';
import './ScorecardTrend.css';

const HEIGHT = 170;
const MARGIN = { top: 12, right: 14, bottom: 24, left: 34 };
const TICKS = [0, 50, 100];

export function ScorecardTrend({ days }: { days: number }) {
  const withToken = useWithToken();
  const { data, isError, isPlaceholderData } = useQuery({
    queryKey: ['scorecards', 'trend', days],
    queryFn: () => withToken((token) => api.scorecardTrend(days, token)),
    placeholderData: keepPreviousData,
  });

  if (isError) {
    return (
      <p className="sc-empty" role="alert">
        The trend could not be loaded. Try again in a moment.
      </p>
    );
  }
  if (!data) return <p className="sc-empty">Loading trend…</p>;

  const points = scoredPoints(data.points);
  const summary = describeTrend(points);
  if (!summary) {
    return <p className="sc-empty">The trend appears once there are two days of results.</p>;
  }

  return (
    <div className={`sc-trend${isPlaceholderData ? ' stale' : ''}`}>
      <h2>{summary}</h2>
      <TrendChart points={points} label={`Average score by day. ${summary}.`} />
      <p className="sc-trend-note">
        Past scores use today’s services, checks and weights. New services can move the average.
      </p>
      <details>
        <summary>View as a table</summary>
        <div className="sc-trend-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Average score</th>
                <th scope="col">Services scored</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((point) => (
                <tr key={point.at}>
                  <th scope="row">{formatDay(point.at)}</th>
                  <td>{point.averageScore}%</td>
                  <td>{point.scoredServiceCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function TrendChart({ points, label }: { points: ScoredPoint[]; label: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  // Drawn at its real pixel width, so text and strokes keep their size.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const last = points.length - 1;
  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 1);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (index: number) => MARGIN.left + (index / last) * plotWidth;
  const y = (score: number) => MARGIN.top + (1 - score / 100) * plotHeight;

  // The number of points changes with the period, so an old index may be gone.
  const index = active === null ? null : Math.min(active, last);
  const point = index === null ? null : points[index]!;
  const marked = index ?? last;

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left;
    setActive(Math.max(0, Math.min(last, Math.round((offset / plotWidth) * last))));
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(last, (index ?? last) + step)));
  }

  return (
    <div className="sc-chart" ref={frame}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((current) => current ?? last)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {TICKS.map((tick) => (
            <g key={tick}>
              <line
                className="sc-grid"
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          <text x={x(0)} y={HEIGHT - 6}>
            {formatDay(points[0]!.at)}
          </text>
          <text x={x(last)} y={HEIGHT - 6} textAnchor="end">
            Today
          </text>
          {index !== null && (
            <line
              className="sc-crosshair"
              x1={x(index)}
              x2={x(index)}
              y1={MARGIN.top}
              y2={HEIGHT - MARGIN.bottom}
            />
          )}
          <polyline
            className="sc-line"
            points={points.map((p, i) => `${x(i)},${y(p.averageScore)}`).join(' ')}
          />
          <circle className="sc-dot" cx={x(marked)} cy={y(points[marked]!.averageScore)} r={5} />
        </svg>
      )}
      {point && index !== null && (
        <div
          className="sc-tooltip"
          role="status"
          style={index > last / 2 ? { right: width - x(index) + 12 } : { left: x(index) + 12 }}
        >
          <strong>{point.averageScore}%</strong>
          <span>{formatDay(point.at)}</span>
          <span>{point.scoredServiceCount} services scored</span>
        </div>
      )}
    </div>
  );
}
