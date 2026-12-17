// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantQueryResponse } from '@daleelex/shared';

const ASSISTANT_NOT_ENOUGH_INFORMATION = "I couldn't find enough information in DaleelEx.";
import { ApiError } from '../api';
import { AssistantDrawer, type AskAssistant } from './AssistantDrawer';

afterEach(cleanup);

const ANSWER: AssistantQueryResponse = {
  answer: 'Platform Identity owns the Authentication Gateway [S1].',
  grounded: true,
  citations: [
    {
      kind: 'service',
      serviceId: 'svc-auth-001',
      serviceName: 'Authentication Gateway',
      asOf: '2026-12-01T00:00:00.000Z',
    },
    {
      kind: 'doc',
      serviceId: 'svc-auth-001',
      serviceName: 'Authentication Gateway',
      docId: 2,
      title: 'Runbook',
      path: 'docs/runbook.md',
      asOf: null,
    },
  ],
};

function renderDrawer(ask: AskAssistant, open = true) {
  const onClose = vi.fn();
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AssistantDrawer open={open} onClose={onClose} ask={ask} />
    </MemoryRouter>,
  );
  return { onClose };
}

function typeQuestion(text: string) {
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: text } });
}

describe('AssistantDrawer', () => {
  it('renders nothing while closed', () => {
    renderDrawer(vi.fn(), false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes from the close button, the backdrop and Escape', () => {
    const { onClose } = renderDrawer(vi.fn());

    fireEvent.click(screen.getByRole('button', { name: 'Close assistant' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(document.querySelector('.assistant-backdrop')!);

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('does not send an empty question', () => {
    const ask = vi.fn();
    renderDrawer(ask);

    typeQuestion('   ');
    expect(screen.getByRole('button', { name: 'Ask' })).toHaveProperty('disabled', true);
    fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter' });

    expect(ask).not.toHaveBeenCalled();
  });

  it('shows a loading state, then the answer with linked citations', async () => {
    let resolve!: (value: AssistantQueryResponse) => void;
    const ask = vi.fn(() => new Promise<AssistantQueryResponse>((r) => (resolve = r)));
    const { onClose } = renderDrawer(ask);

    typeQuestion('  Who owns auth?  ');
    fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter' });

    expect(ask).toHaveBeenCalledWith('Who owns auth?');
    expect(screen.getByText('Who owns auth?')).toBeTruthy();
    expect(screen.getByLabelText('Assistant is answering')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Asking…' })).toHaveProperty('disabled', true);

    await act(async () => resolve(ANSWER));

    expect(screen.queryByLabelText('Assistant is answering')).toBeNull();
    expect(screen.getByText(ANSWER.answer)).toBeTruthy();
    const service = screen.getByRole('link', { name: /Service\s*Authentication Gateway$/ });
    expect(service.getAttribute('href')).toBe('/services?service=svc-auth-001');
    const doc = screen.getByRole('link', { name: /TechDocs\s*Authentication Gateway · Runbook/ });
    expect(doc.getAttribute('href')).toBe('/docs?service=svc-auth-001&doc=2');

    fireEvent.click(doc);
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the decline without a sources list', async () => {
    const ask = vi.fn().mockResolvedValue({
      answer: ASSISTANT_NOT_ENOUGH_INFORMATION,
      grounded: false,
      citations: [],
    });
    renderDrawer(ask);

    typeQuestion('Weather in Paris?');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    });

    expect(screen.getByText(ASSISTANT_NOT_ENOUGH_INFORMATION)).toBeTruthy();
    expect(screen.queryByText('Sources')).toBeNull();
  });

  it.each([
    ['assistant_not_configured', 503, /isn’t set up on this server/],
    ['assistant_unavailable', 502, /offline right now/],
    ['assistant_timeout', 504, /took too long/],
    ['assistant_overloaded', 503, /busy answering other questions/],
  ])('explains %s and lets the user ask again', async (code, status, message) => {
    const ask = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('server text', status, code))
      .mockResolvedValueOnce(ANSWER);
    renderDrawer(ask);

    typeQuestion('Who owns auth?');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    });
    expect(screen.getByRole('alert').textContent).toMatch(message);

    typeQuestion('Who owns auth?');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    });
    expect(screen.getByText(ANSWER.answer)).toBeTruthy();
  });
});
