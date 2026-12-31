import { describe, expect, it, vi } from 'vitest';
import { blocksEverything, GitHubError, githubJson } from './github.js';
import { describeProblem } from './problem.js';
import { runStep } from './syncRun.js';

const quiet = () => {};

function answering(status: number, headers: Record<string, string> = {}) {
  const fetcher = (async () => new Response('{}', { status, headers })) as typeof fetch;
  return githubJson({ token: 't', apiUrl: 'https://api.test', fetcher }, '/x').catch((e) => e);
}

describe('why GitHub did not answer', () => {
  it.each([
    [401, {}, 'token_rejected'],
    [403, {}, 'access_denied'],
    [403, { 'x-ratelimit-remaining': '0' }, 'rate_limited'],
    [429, {}, 'rate_limited'],
    [404, {}, 'not_found'],
    [502, {}, 'github_error'],
  ])('reads %i %o as %s', async (status, headers, reason) => {
    expect(describeProblem(await answering(status, headers)).reason).toBe(reason);
  });

  it('tells a failed connection from a refusal', async () => {
    const fetcher = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    const error = await githubJson({ token: 't', apiUrl: 'https://api.test', fetcher }, '/x').catch(
      (e) => e,
    );
    expect(describeProblem(error).reason).toBe('unreachable');
  });

  it('only gives up on the rest when the cause is not about one repository', () => {
    expect(blocksEverything(new GitHubError('', 'token_rejected'))).toBe(true);
    expect(blocksEverything(new GitHubError('', 'rate_limited'))).toBe(true);
    expect(blocksEverything(new GitHubError('', 'not_found'))).toBe(false);
    expect(blocksEverything(new Error())).toBe(false);
  });
});

describe('runStep', () => {
  it('reports a clean step', async () => {
    const { result } = await runStep(
      'docs',
      async () => ({ done: 3, failed: 0, problem: null }),
      quiet,
    );
    expect(result).toEqual({
      step: 'docs',
      status: 'ok',
      reason: null,
      detail: null,
      done: 3,
      failed: 0,
      invalid: 0,
    });
  });

  it('turns a throw into a failed step', async () => {
    const onError = vi.fn();
    const { result, issues } = await runStep(
      'catalog',
      async () => {
        throw new GitHubError('GitHub request failed (401).', 'token_rejected');
      },
      onError,
    );
    expect(result).toMatchObject({ status: 'failed', reason: 'token_rejected' });
    expect(issues).toBeNull();
    expect(onError).toHaveBeenCalledOnce();
  });

  it('does not call a step where nothing worked a partial success', async () => {
    const work = async () => ({ done: 0, failed: 4, problem: null });
    expect(await runStep('docs', work, quiet)).toMatchObject({
      result: { status: 'failed', failed: 4 },
    });
  });

  it('calls unusable files a problem of their own', async () => {
    expect(
      await runStep(
        'catalog',
        async () => ({ done: 1, failed: 0, invalid: 2, problem: null }),
        quiet,
      ),
    ).toMatchObject({ result: { status: 'problems', reason: 'invalid_files', invalid: 2 } });
  });

  it('keeps database messages out of the record', () => {
    const error = new Error('Can not reach db.internal:5432');
    error.name = 'PrismaClientInitializationError';
    expect(describeProblem(error)).toEqual({ reason: 'unknown', detail: null });
  });

  it('does not trust a step that found nothing at all', async () => {
    const problem = { reason: 'nothing_found' as const, detail: null };
    const { issues } = await runStep(
      'catalog',
      async () => ({ done: 0, failed: 0, problem }),
      quiet,
    );
    expect(issues).toBeNull();
  });
});
