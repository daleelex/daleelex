import { describe, expect, it } from 'vitest';
import {
  buildMemberships,
  buildScorecardHistory,
  demoServices,
  demoTeams,
  demoUsers,
  isLocalDatabase,
} from '../prisma/demoCatalog.js';
import { services as baseServices, teams as baseTeams } from '../prisma/baseCatalog.js';

const teamIds = [...baseTeams, ...demoTeams].map(({ id }) => id);
const serviceIds = [...baseServices, ...demoServices].map(({ id }) => id);

describe('demo catalogue', () => {
  it('adds up to 30 teams and 250 services with unique ids', () => {
    expect(new Set(teamIds).size).toBe(30);
    expect(teamIds).toHaveLength(30);
    expect(new Set(serviceIds).size).toBe(250);
    expect(serviceIds).toHaveLength(250);
  });

  // Ids include a position, so unique ids alone would not catch a repeated slug.
  it('never repeats a service or its repository', () => {
    expect(new Set(demoServices.map(({ repository }) => repository)).size).toBe(
      demoServices.length,
    );
    expect(new Set(demoServices.map(({ name }) => name)).size).toBe(demoServices.length);
  });

  it('keeps ids that existing databases already hold', () => {
    const ids = demoServices.map(({ id }) => id);
    expect(ids[0]).toBe('svc-event-bus-101');
    expect(ids[67]).toBe('svc-sms-relay-168');
    expect(ids[68]).toBe('svc-edge-cdn-169');
  });

  it('refers only to teams and services that exist', () => {
    for (const service of demoServices) {
      if (service.ownerTeamId) expect(teamIds).toContain(service.ownerTeamId);
      for (const id of service.dependsOn) expect(serviceIds).toContain(id);
    }
  });

  it('has no dependency cycles', () => {
    const edges = new Map(demoServices.map(({ id, dependsOn }) => [id, dependsOn]));
    const visit = (id: string, path: string[]): void => {
      expect(path).not.toContain(id);
      for (const next of edges.get(id) ?? []) visit(next, [...path, id]);
    };
    for (const id of edges.keys()) visit(id, []);
  });

  it('gives every team a member and never lists anyone twice', () => {
    const memberships = buildMemberships(teamIds);
    expect(new Set(memberships.map(({ teamId }) => teamId)).size).toBe(teamIds.length);
    expect(new Set(memberships.map((m) => `${m.teamId}:${m.userId}`)).size).toBe(
      memberships.length,
    );
    expect(new Set(demoUsers.map(({ email }) => email)).size).toBe(demoUsers.length);
  });
});

describe('buildScorecardHistory', () => {
  const now = new Date('2026-01-01T00:00:00Z');

  it('ends on results that agree with the service, in date order', () => {
    for (const service of demoServices) {
      const latest = new Map<string, { status: string; ranAt: Date }>();
      for (const row of buildScorecardHistory(service, now)) {
        const before = latest.get(row.checkId);
        if (before) expect(row.ranAt.getTime()).toBeGreaterThan(before.ranAt.getTime());
        expect(row.ranAt.getTime()).toBeLessThan(now.getTime());
        latest.set(row.checkId, row);
      }
      const passes = (checkId: string) => latest.get(checkId)?.status === 'pass';
      expect(passes('owner-assigned')).toBe(service.ownerTeamId !== null);
      expect(passes('slo-defined')).toBe(service.sloTarget !== null);
      expect(passes('runbook-linked')).toBe(service.links.some(({ type }) => type === 'runbook'));
    }
  });
});

describe('isLocalDatabase', () => {
  it.each([
    ['postgresql://u:p@localhost:5432/db', true],
    ['postgresql://u:p@127.0.0.1:5432/db?schema=public', true],
    ['postgresql://u:p@[::1]:5432/db', true],
    ['postgresql://u:p@db.example.com:5432/db', false],
    ['postgresql://u:p@localhost.example.com/db', false],
    ['postgresql://u:p@localhost/db?host=db.example.com', false],
    ['not a url', false],
    [undefined, false],
  ])('%s -> %s', (url, expected) => {
    expect(isLocalDatabase(url)).toBe(expected);
  });
});
