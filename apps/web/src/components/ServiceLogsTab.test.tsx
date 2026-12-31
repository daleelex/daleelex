// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ServiceLogListResponse } from '@daleelex/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ServiceLogsTab } from './ServiceLogsTab';

const mocks = vi.hoisted(() => ({ role: undefined as string | undefined }));
vi.mock('@clerk/react', () => ({
  useAuth: () => ({ getToken: async () => 'test-token' }),
  useUser: () => ({ user: { publicMetadata: { role: mocks.role } } }),
}));

const ENTRY: ServiceLogListResponse['data'][number] = {
  id: 'log-1',
  timestamp: '2026-08-01T10:00:00.000Z',
  level: 'error',
  message: 'Request failed',
  labels: {},
};

function renderTab(response: Partial<ServiceLogListResponse>, role?: string) {
  mocks.role = role;
  vi.spyOn(api, 'serviceLogs').mockResolvedValue({
    data: [ENTRY],
    sample: true,
    next_cursor: null,
    ...response,
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ServiceLogsTab serviceId="svc-1" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ServiceLogsTab', () => {
  it('tells an administrator the lines are samples and where to fix it', async () => {
    renderTab({}, 'admin');

    expect(await screen.findByText('Sample logs')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Connect Loki/ }).getAttribute('href')).toBe(
      '/settings?section=loki',
    );
  });

  it('sends anyone else to an administrator, not to a page they cannot use', async () => {
    renderTab({});

    expect(await screen.findByText(/An administrator can connect Loki/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps the notice when a search matches no sample lines', async () => {
    renderTab({ data: [] });

    expect(await screen.findByText(/No logs matched/)).toBeTruthy();
    expect(screen.getByText('Sample logs')).toBeTruthy();
  });

  it('says nothing about samples over real logs', async () => {
    renderTab({ sample: false }, 'admin');

    expect(await screen.findByText('Request failed')).toBeTruthy();
    expect(screen.queryByText('Sample logs')).toBeNull();
  });
});
