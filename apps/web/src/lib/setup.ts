import { ApiError } from '../api';

export type WebKeyState = 'set' | 'missing' | 'secret' | 'invalid';
export type ApiKeyState = 'set' | 'missing' | 'unreachable';

/**
 * Whether Clerk will accept the publishable key. Anything else makes
 * ClerkProvider throw while rendering, which leaves a blank page.
 */
export function webKeyState(key: string | undefined): WebKeyState {
  const value = key?.trim();
  if (!value) return 'missing';
  if (value.startsWith('sk_')) return 'secret';

  const encoded = /^pk_(?:test|live)_(.+)$/.exec(value)?.[1];
  try {
    // The rest is the instance's hostname with a "$" after it, in base64.
    if (encoded && /^[^$]+\.[^$]+\$$/.test(atob(encoded))) return 'set';
  } catch {
    // Not base64, so not a key Clerk issued.
  }
  return 'invalid';
}

/**
 * Whether the API has its Clerk key. A signed-out request is enough to tell:
 * without the key the API says so before it looks for a session.
 */
export async function readApiKeyState(): Promise<ApiKeyState> {
  try {
    const res = await fetch('/api/v1/me');
    if (res.status === 401) return 'set';
    const body = (await res.json()) as { error?: { code?: string } };
    return body.error?.code === 'clerk_auth_not_configured' ? 'missing' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

/** Failures of a signed-in request that only a change to the server's settings can fix. */
export function isSetupError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.code === 'clerk_auth_not_configured' || error.code === 'invalid_session_token')
  );
}
