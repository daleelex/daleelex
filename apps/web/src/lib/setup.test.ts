import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { isSetupError, readApiKeyState, webKeyState } from './setup';

const encode = (host: string) => btoa(host);

describe('webKeyState', () => {
  it.each([
    [undefined, 'missing'],
    ['', 'missing'],
    ['   ', 'missing'],
    [`pk_test_${encode('example.clerk.accounts.dev$')}`, 'set'],
    [`pk_live_${encode('clerk.example.com$')}`, 'set'],
    ['sk_test_abc', 'secret'],
    ['pk_test_', 'invalid'],
    ['pk_test_not base64!', 'invalid'],
    [`pk_test_${encode('example.clerk.accounts.dev')}`, 'invalid'],
    ['your-key-here', 'invalid'],
  ])('reads %j as %s', (key, expected) => {
    expect(webKeyState(key)).toBe(expected);
  });
});

describe('readApiKeyState', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function answer(status: number, body: string) {
    vi.stubGlobal('fetch', async () => new Response(body, { status }));
  }
  const envelope = (code: string) => JSON.stringify({ error: { code } });

  it('takes "sign in first" to mean the key is there', async () => {
    answer(401, envelope('missing_session_token'));
    expect(await readApiKeyState()).toBe('set');
  });

  it('recognises an API without its key', async () => {
    answer(503, envelope('clerk_auth_not_configured'));
    expect(await readApiKeyState()).toBe('missing');
  });

  it("does not mistake the dev server's proxy error for an answer", async () => {
    answer(500, '');
    expect(await readApiKeyState()).toBe('unreachable');
  });

  it('reports an API that cannot be reached', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await readApiKeyState()).toBe('unreachable');
  });
});

describe('isSetupError', () => {
  it('leaves ordinary failures to the page that hit them', () => {
    expect(isSetupError(new ApiError('', 503, 'clerk_auth_not_configured'))).toBe(true);
    expect(isSetupError(new ApiError('', 401, 'invalid_session_token'))).toBe(true);
    expect(isSetupError(new ApiError('', 500, null))).toBe(false);
    expect(isSetupError(new Error('Not authenticated'))).toBe(false);
  });
});
