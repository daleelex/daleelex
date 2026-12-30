import type { Service } from '@daleelex/shared';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { catalogFile, newCatalogFileLink } from './catalogFile';

function service(overrides: Partial<Service> = {}): Service {
  return {
    id: 'svc-checkout',
    name: 'Checkout',
    description: null,
    type: 'api',
    tier: 1,
    lifecycle: 'production',
    ownerTeamId: null,
    owner: null,
    language: null,
    repository: 'acme/checkout',
    sloTarget: null,
    sloWindow: null,
    tags: [],
    links: [],
    dependencies: [],
    createdAt: '2026-12-30T00:00:00Z',
    updatedAt: '2026-12-30T00:00:00Z',
    managementSource: 'portal',
    importedAt: '2026-12-30T00:00:00Z',
    ...overrides,
  };
}

describe('catalogFile', () => {
  it('writes only the fields the service has', () => {
    expect(catalogFile(service())).toBe(`apiVersion: daleelex.io/v1
kind: Service
metadata:
  id: svc-checkout
  name: Checkout
spec:
  type: api
  tier: 1
  lifecycle: production
  repository: acme/checkout
`);
  });

  it('carries every field across', () => {
    const file = parse(
      catalogFile(
        service({
          description: 'Takes payments.\nHandles refunds: "all" of them. # not a comment',
          ownerTeamId: 'payments',
          language: 'C#',
          sloTarget: '99.95%',
          sloWindow: '30d',
          tags: ['critical', 'pci'],
          links: [
            { id: 1, url: 'https://runbook.internal/a?b=1#c', title: 'Runbook', type: 'runbook' },
          ],
          dependencies: ['svc-ledger'],
        }),
      ),
    );

    expect(file).toEqual({
      apiVersion: 'daleelex.io/v1',
      kind: 'Service',
      metadata: {
        id: 'svc-checkout',
        name: 'Checkout',
        description: 'Takes payments.\nHandles refunds: "all" of them. # not a comment',
      },
      spec: {
        type: 'api',
        tier: 1,
        lifecycle: 'production',
        owner: 'payments',
        language: 'C#',
        repository: 'acme/checkout',
        slo: { target: '99.95%', window: '30d' },
        tags: ['critical', 'pci'],
        links: [{ url: 'https://runbook.internal/a?b=1#c', title: 'Runbook', type: 'runbook' }],
        dependencies: ['svc-ledger'],
      },
    });
  });

  it.each([
    'yes',
    'NULL',
    '123',
    '1.0',
    '2026-12-30',
    '- a',
    'a: b',
    '@x',
    '*',
    '~',
    ' pad ',
    'خدمة',
    'a\\b',
  ])('keeps %j as the same text', (name) => {
    expect(parse(catalogFile(service({ name }))).metadata.name).toBe(name);
  });
});

describe('newCatalogFileLink', () => {
  it('opens a new file with its name and contents filled in', () => {
    const content = catalogFile(service({ description: 'Q&A + 100% #1' }));
    const { url, prefilled } = newCatalogFileLink('acme/checkout', content);

    expect(prefilled).toBe(true);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://github.com/acme/checkout/new/HEAD');
    expect(parsed.searchParams.get('filename')).toBe('catalog-info.yaml');
    expect(parsed.searchParams.get('value')).toBe(content);
  });

  it('leaves the contents out when the link would be too long for GitHub', () => {
    const content = catalogFile(service({ description: 'long '.repeat(2000) }));

    expect(newCatalogFileLink('acme/checkout', content)).toEqual({
      url: 'https://github.com/acme/checkout/new/HEAD?filename=catalog-info.yaml',
      prefilled: false,
    });
  });
});
