import { describe, expect, it } from 'vitest';
import { GitHubError } from './github.js';
import { IssueLog, planIssues, repositorySubject } from './syncIssues.js';

const repo = repositorySubject('acme/pay');
const stored = (reason: string, id = 1) => ({ id, subject: 'acme/pay', reason });

describe('IssueLog', () => {
  it('merges what one step finds about one subject for one reason', () => {
    const log = new IssueLog();
    log.add(repo, 'invalid_files', ['a']);
    log.add(repo, 'invalid_files', ['a', 'b']);
    log.add(repo, 'file_warnings', ['c']);
    expect(log.found.map(({ reason, messages }) => [reason, messages])).toEqual([
      ['invalid_files', ['a', 'b']],
      ['file_warnings', ['c']],
    ]);
  });

  it('does not blame a repository for a token or a connection', () => {
    const log = new IssueLog();
    log.addError(repo, new GitHubError('', 'rate_limited'));
    log.addError(repo, new GitHubError('', 'unreachable'));
    expect(log.found).toEqual([]);
    expect(log.undetermined.has('acme/pay')).toBe(true);
  });
});

describe('planIssues', () => {
  it('clears an issue the run no longer finds', () => {
    expect(planIssues([stored('invalid_files')], new IssueLog())).toEqual([1]);
  });

  it('keeps one that is still there', () => {
    const log = new IssueLog();
    log.add(repo, 'invalid_files', ['still wrong']);
    expect(planIssues([stored('invalid_files')], log)).toEqual([]);
  });

  it('keeps everything about a subject that could not be checked', () => {
    const log = new IssueLog();
    log.addError(repo, new GitHubError('', 'unreachable'));
    expect(planIssues([stored('invalid_files'), stored('not_found', 2)], log)).toEqual([]);
  });

  it('replaces an old access problem with a new one, but not what the file said', () => {
    const log = new IssueLog();
    log.addError(repo, new GitHubError('', 'access_denied'));
    expect(planIssues([stored('invalid_files'), stored('not_found', 2)], log)).toEqual([2]);
  });
});
