// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ServiceSyncIssue, SyncStatusResponse } from '@daleelex/shared';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ServiceSyncIssues } from './ServiceSyncIssues';
import { SyncNotice } from './SyncNotice';

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'test-token' }) }));

function show(children: ReactNode) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const issue = (fields: Partial<ServiceSyncIssue>): ServiceSyncIssue => ({
  id: 1,
  step: 'catalog',
  reason: 'invalid_files',
  repository: 'acme/pay',
  firstSeenAt: '2026-12-01T00:00:00.000Z',
  messages: [],
  ...fields,
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ServiceSyncIssues', () => {
  const issues = [
    issue({ messages: ['spec.tier must be one of 1, 2, 3.'] }),
    issue({ id: 2, step: 'docs', reason: 'not_found' }),
  ];

  it('shows everything on the overview', async () => {
    vi.spyOn(api, 'serviceSyncIssues').mockResolvedValue({ data: issues, interrupted: ['docs'] });
    show(<ServiceSyncIssues serviceId="svc-pay" />);

    expect(await screen.findByText('spec.tier must be one of 1, 2, 3.')).toBeTruthy();
    expect(screen.getByText('Docs could not be synced')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toContain('acme/pay/edit');
  });

  it('shows a tab only its own problems, and the specific one over the general', async () => {
    vi.spyOn(api, 'serviceSyncIssues').mockResolvedValue({ data: issues, interrupted: ['docs'] });
    show(<ServiceSyncIssues serviceId="svc-pay" step="docs" />);

    expect(await screen.findByText('Docs could not be synced')).toBeTruthy();
    expect(screen.queryByText('catalog-info.yaml could not be used')).toBeNull();
    expect(screen.queryByText(/The last sync could not get docs/)).toBeNull();
  });

  it('says when the whole step was cut short', async () => {
    vi.spyOn(api, 'serviceSyncIssues').mockResolvedValue({ data: [], interrupted: ['docs'] });
    show(<ServiceSyncIssues serviceId="svc-pay" step="docs" />);

    expect(await screen.findByText(/The last sync could not get docs/)).toBeTruthy();
  });
});

describe('SyncNotice', () => {
  const status = (
    health: SyncStatusResponse['health'],
    stepStatus: 'ok' | 'problems' | 'failed',
  ): SyncStatusResponse => ({
    health,
    unfinishedSince: null,
    intervalMinutes: 60,
    lastRun: {
      startedAt: '',
      finishedAt: '',
      steps: [
        {
          step: 'catalog',
          status: stepStatus,
          reason: null,
          detail: null,
          done: 0,
          failed: 0,
          invalid: 0,
        },
      ],
    },
  });

  it.each([
    [status('current', 'failed'), /last GitHub sync failed/],
    [status('overdue', 'ok'), /has stopped running/],
    [status('stalled', 'ok'), /did not finish/],
  ])('speaks up when the catalog may be out of date', async (response, text) => {
    vi.spyOn(api, 'syncStatus').mockResolvedValue(response);
    show(<SyncNotice />);
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('stays quiet about problems with single repositories', async () => {
    const call = vi.spyOn(api, 'syncStatus').mockResolvedValue(status('current', 'problems'));
    const { container } = show(<SyncNotice />);
    await waitFor(() => expect(call).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
