import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { assistantErrorMessage, citationHref, citationLabel } from './assistant';

describe('assistant citations', () => {
  it('link to the existing service, team and TechDocs deep links', () => {
    expect(
      citationHref({ kind: 'service', serviceId: 'svc a&b', serviceName: 'A', asOf: null }),
    ).toBe('/services?service=svc+a%26b');
    expect(citationHref({ kind: 'team', teamId: 'core', teamName: 'Core', asOf: null })).toBe(
      '/teams?team=core',
    );
    expect(
      citationHref({
        kind: 'doc',
        serviceId: 'svc-1',
        serviceName: 'One',
        docId: 4,
        title: 'Runbook',
        path: 'docs/runbook.md',
        asOf: null,
      }),
    ).toBe('/docs?service=svc-1&doc=4');
  });

  it('link and label the full lists', () => {
    expect(citationHref({ kind: 'list', list: 'teams', asOf: null })).toBe('/teams');
    expect(citationHref({ kind: 'list', list: 'services', asOf: null })).toBe('/services');
    expect(citationLabel({ kind: 'list', list: 'teams', asOf: null })).toBe('All teams');
  });

  it('label docs with their service', () => {
    expect(
      citationLabel({
        kind: 'doc',
        serviceId: 'svc-1',
        serviceName: 'One',
        docId: 4,
        title: 'Runbook',
        path: 'docs/runbook.md',
        asOf: null,
      }),
    ).toBe('One · Runbook');
  });
});

describe('assistantErrorMessage', () => {
  it('falls back to the API message for errors without an assistant code', () => {
    expect(assistantErrorMessage(new ApiError('Boom', 500, null))).toBe(
      'The assistant couldn’t answer: Boom',
    );
    expect(assistantErrorMessage('nope')).toBe('The assistant couldn’t answer. Try again.');
  });
});
