import { describe, expect, it } from 'vitest';
import { pgEnvironment } from '../prisma/backup.js';
import { removableServices, sampleServices, type PresentService } from '../prisma/demoData.js';

const present = (): PresentService[] =>
  sampleServices.map(({ id, repository, managementSource, dependsOn }) => ({
    id,
    repository,
    managementSource,
    hasPortalDocs: false,
    dependsOn,
  }));
const change = (id: string, fields: Partial<PresentService>) =>
  present().map((service) => (service.id === id ? { ...service, ...fields } : service));
const own = (dependsOn: string[]): PresentService => ({
  id: 'svc-real-1',
  repository: 'acme/real',
  managementSource: 'repository',
  hasPortalDocs: false,
  dependsOn,
});

describe('sample services', () => {
  it('all claim a distinct made-up repository, which is what the ingestor skips', () => {
    const repositories = sampleServices.map(({ repository }) => repository);
    expect(repositories.every((name) => name.startsWith('daleelex-demo/'))).toBe(true);
    expect(new Set(repositories).size).toBe(repositories.length);
  });
});

describe('removableServices', () => {
  it('takes every untouched sample service and nothing else', () => {
    const removable = removableServices([...present(), own([])]);
    expect(removable.size).toBe(sampleServices.length);
    expect(removable.has('svc-real-1')).toBe(false);
  });

  it('keeps what a real service depends on, and what that depends on in turn', () => {
    // Users depends on Auth, which depends on the primary database.
    const removable = removableServices([...present(), own(['svc-users-003'])]);
    for (const id of ['svc-users-003', 'svc-auth-001', 'svc-pg-main-006']) {
      expect(removable.has(id)).toBe(false);
    }
    expect(removable.size).toBe(sampleServices.length - 3);
  });

  it.each([
    ['moved to another repository', { repository: 'acme/flags' }],
    ['left without a repository', { repository: null }],
    ['managed from a repository', { managementSource: 'repository' }],
    ['documented in the portal', { hasPortalDocs: true }],
  ])('keeps a sample service that was %s', (_label, fields) => {
    const id = 'svc-feature-flags-012';
    expect(removableServices(change(id, fields)).has(id)).toBe(false);
  });
});

describe('pgEnvironment', () => {
  it('decodes credentials and drops the parameters only Prisma understands', () => {
    expect(
      pgEnvironment('postgresql://me:p%40ss@db.example.com/app?schema=public&sslmode=require'),
    ).toEqual({
      PGHOST: 'db.example.com',
      PGPORT: '5432',
      PGUSER: 'me',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'app',
      PGSSLMODE: 'require',
    });
  });

  it('follows ?host= and unwraps IPv6 addresses', () => {
    expect(pgEnvironment('postgresql://u:p@localhost/db?host=/run/pg').PGHOST).toBe('/run/pg');
    expect(pgEnvironment('postgresql://u:p@[::1]:5433/db')).toMatchObject({
      PGHOST: '::1',
      PGPORT: '5433',
    });
  });
});
