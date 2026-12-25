import { Prisma } from '@prisma/client';
import type { AssistantCitation } from '@daleelex/shared';
import { prisma } from '../db.js';
import { weightedScore } from '../scorecard.js';

/** Upper bound on the context sent to the model; a small model's window is the constraint. */
export const MAX_CONTEXT_CHARS = 12_000;
const MAX_SERVICES = 5;
const MAX_TEAMS = 3;
const MAX_DOCS = 4;
const MAX_TERMS = 12;
const MAX_DESCRIPTION_CHARS = 600;
const MAX_DOC_EXCERPT_CHARS = 1_800;
/** Room for a few dozen names, leaving space for other sources on a small budget. */
const MAX_LIST_CHARS = 1_200;
/** Don't bother sending a source truncated below this; it would only add noise. */
const MIN_USEFUL_SOURCE_CHARS = 300;

type Candidate = { citation: AssistantCitation; text: string };

/** One retrieved catalogue record or document, labelled `S1`, `S2`… for the model to cite. */
export interface AssistantSource {
  label: string;
  citation: AssistantCitation;
  text: string;
}

// Question filler that would otherwise match nearly every record.
const STOPWORDS = new Set(
  (
    'a an and are as at be by can do does for from has have how i in is it its me my ' +
    'of on or our please show tell that the their them there this to us we what when ' +
    'where which who whom whose why will with you your about any all daleelex service services team teams list many'
  ).split(' '),
);

/** Lowercased search terms from a question: alphanumeric runs, stopwords dropped, deduped. */
export function searchTerms(question: string): string[] {
  const terms = question.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const unique = [...new Set(terms.filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];
  return unique.slice(0, MAX_TERMS);
}

/**
 * The full lists a question asks about: "what teams are there?" names no record, so
 * matching its words against records finds nothing useful. Plurals only: "which team
 * owns auth?" is about one record, which search finds.
 */
export function requestedLists(question: string): ('teams' | 'services')[] {
  const words = new Set(question.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  return (['teams', 'services'] as const).filter((list) => words.has(list));
}

/**
 * A `to_tsquery` expression that ORs prefix matches of every term. Terms are
 * `[a-z0-9]+` only (see searchTerms), so nothing here can break the tsquery syntax;
 * the expression is still passed as a bound parameter, never interpolated.
 */
export function toTsQuery(terms: readonly string[]): string {
  return terms.map((t) => `${t}:*`).join(' | ');
}

/**
 * The paragraphs of a Markdown document that mention the most search terms, in
 * document order, up to `budget` characters. Falls back to the opening when no
 * paragraph mentions any term (the match was on the title or path).
 */
export function docExcerpt(
  contentMd: string,
  terms: readonly string[],
  budget = MAX_DOC_EXCERPT_CHARS,
): string {
  const paragraphs = contentMd
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const scored = paragraphs.map((text, index) => {
    const lower = text.toLowerCase();
    return { text, index, score: terms.reduce((n, t) => n + (lower.includes(t) ? 1 : 0), 0) };
  });

  const ranked = scored.some((p) => p.score > 0)
    ? scored.filter((p) => p.score > 0).sort((a, b) => b.score - a.score || a.index - b.index)
    : scored;

  const chosen: typeof scored = [];
  let used = 0;
  for (const paragraph of ranked) {
    const remaining = budget - used;
    if (remaining <= 0) break;
    const text =
      paragraph.text.length > remaining
        ? `${paragraph.text.slice(0, remaining - 1)}…`
        : paragraph.text;
    chosen.push({ ...paragraph, text });
    used += text.length + 2;
  }

  return chosen
    .sort((a, b) => a.index - b.index)
    .map((p) => p.text)
    .join('\n\n');
}

export interface ServiceFacts {
  id: string;
  name: string;
  description: string | null;
  type: string;
  tier: number;
  lifecycle: string;
  language: string | null;
  repository: string | null;
  sloTarget: string | null;
  sloWindow: string | null;
  tags: string[];
  updatedAt: Date;
  owner: {
    id: string;
    name: string;
    slackChannel: string | null;
    onCallSchedule: string | null;
  } | null;
  dependsOn: { id: string; name: string }[];
  dependedOnBy: { id: string; name: string }[];
  links: { title: string | null; type: string; url: string }[];
  scorecard: {
    label: string;
    status: string;
    message: string | null;
    ranAt: Date;
    weight: number;
  }[];
}

export function formatService(s: ServiceFacts): string {
  const lines = [
    `Service: ${s.name} (id: ${s.id})`,
    `Type: ${s.type}; tier ${s.tier}; lifecycle: ${s.lifecycle}` +
      (s.language ? `; language: ${s.language}` : ''),
    s.owner
      ? `Owner team: ${s.owner.name} (id: ${s.owner.id})` +
        (s.owner.slackChannel ? `; Slack: ${s.owner.slackChannel}` : '') +
        (s.owner.onCallSchedule ? `; on-call: ${s.owner.onCallSchedule}` : '')
      : 'Owner team: none assigned',
  ];
  if (s.repository) lines.push(`Repository: ${s.repository}`);
  if (s.sloTarget) lines.push(`SLO: ${s.sloTarget}${s.sloWindow ? ` over ${s.sloWindow}` : ''}`);
  if (s.tags.length) lines.push(`Tags: ${s.tags.join(', ')}`);
  if (s.description) lines.push(`Description: ${truncate(s.description, MAX_DESCRIPTION_CHARS)}`);
  lines.push(
    `Depends on: ${s.dependsOn.length ? s.dependsOn.map(nameAndId).join(', ') : 'nothing recorded'}`,
  );
  lines.push(
    `Depended on by: ${s.dependedOnBy.length ? s.dependedOnBy.map(nameAndId).join(', ') : 'nothing recorded'}`,
  );
  if (s.links.length) {
    lines.push(
      `Links: ${s.links.map((l) => `${l.title ?? l.type} (${l.type}): ${l.url}`).join('; ')}`,
    );
  }

  if (s.scorecard.length) {
    const score = weightedScore(s.scorecard);
    lines.push(`Scorecard: ${score === null ? 'no applicable checks' : `${score}/100`}`);
    for (const check of s.scorecard) {
      lines.push(`- ${check.label}: ${check.status}${check.message ? ` (${check.message})` : ''}`);
    }
    const lastRun = new Date(Math.max(...s.scorecard.map((c) => c.ranAt.getTime())));
    lines.push(`Scorecard results as of: ${lastRun.toISOString()}`);
  } else {
    lines.push('Scorecard: no results recorded');
  }
  lines.push(`Catalogue record last updated: ${s.updatedAt.toISOString()}`);

  return lines.join('\n');
}

export interface TeamFacts {
  id: string;
  name: string;
  slackChannel: string | null;
  onCallSchedule: string | null;
  updatedAt: Date;
  services: { id: string; name: string; tier: number }[];
}

export function formatTeam(t: TeamFacts): string {
  const lines = [`Team: ${t.name} (id: ${t.id})`];
  if (t.slackChannel) lines.push(`Slack: ${t.slackChannel}`);
  if (t.onCallSchedule) lines.push(`On-call: ${t.onCallSchedule}`);
  lines.push(
    `Owns: ${
      t.services.length
        ? t.services.map((s) => `${s.name} (id: ${s.id}, tier ${s.tier})`).join(', ')
        : 'no services'
    }`,
  );
  lines.push(`Team record last updated: ${t.updatedAt.toISOString()}`);
  return lines.join('\n');
}

/** The total, then as many entries as fit; says how many were left out. */
export function formatList(
  list: 'teams' | 'services',
  entries: readonly string[],
  maxChars = MAX_LIST_CHARS,
): string {
  const lines = [`Complete count of ${list} in DaleelEx: ${entries.length}`];
  let used = lines[0].length;
  let shown = 0;
  for (const entry of entries) {
    const line = `- ${entry}`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
    shown++;
  }
  if (shown < entries.length) lines.push(`(${entries.length - shown} more not shown)`);
  return lines.join('\n');
}

export interface DocFacts {
  id: number;
  title: string;
  path: string;
  contentMd: string;
  fetchedAt: Date;
  service: { id: string; name: string };
}

export function formatDoc(d: DocFacts, terms: readonly string[]): string {
  return [
    `TechDocs page: "${d.title}" (${d.path}) for service ${d.service.name} (id: ${d.service.id})`,
    `Document fetched: ${d.fetchedAt.toISOString()}`,
    'Excerpt:',
    docExcerpt(d.contentMd, terms),
  ].join('\n');
}

/**
 * The context budget from `ASSISTANT_MAX_CONTEXT_CHARS`, for hosts too slow to read
 * the default in time. Anything invalid, or too small to hold a useful source,
 * falls back to the default.
 */
export function maxContextChars(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.ASSISTANT_MAX_CONTEXT_CHARS);
  return Number.isInteger(value) && value >= MIN_USEFUL_SOURCE_CHARS ? value : MAX_CONTEXT_CHARS;
}

/**
 * Fits sources into the context budget in the given order, labelling what fits
 * `S1`, `S2`… A source that doesn't fit whole is truncated if enough of it
 * remains to be useful; after that, nothing more is added.
 */
export function assembleSources(
  candidates: Candidate[],
  budget = MAX_CONTEXT_CHARS,
): AssistantSource[] {
  const sources: AssistantSource[] = [];
  let used = 0;
  for (const candidate of candidates) {
    const remaining = budget - used;
    if (candidate.text.length <= remaining) {
      sources.push({ label: `S${sources.length + 1}`, ...candidate });
      used += candidate.text.length;
      continue;
    }
    if (remaining >= MIN_USEFUL_SOURCE_CHARS) {
      sources.push({
        label: `S${sources.length + 1}`,
        citation: candidate.citation,
        text: `${candidate.text.slice(0, remaining - 1)}…`,
      });
    }
    break;
  }
  return sources;
}

/** Teams (short) up front, then each service followed by the next document. */
function interleave(teams: Candidate[], services: Candidate[], docs: Candidate[]): Candidate[] {
  const ordered = [...teams];
  for (let i = 0; i < Math.max(services.length, docs.length); i++) {
    if (services[i]) ordered.push(services[i]);
    if (docs[i]) ordered.push(docs[i]);
  }
  return ordered;
}

/**
 * Finds the catalogue records and TechDocs most relevant to a question, using
 * Postgres full-text matching, and returns them as bounded, labelled context. A
 * question about teams or services in general also gets the full list, first.
 *
 * Read-only by design: only SELECTs and findMany. Logs, integration configs and
 * users are never queried.
 */
export async function retrieveAssistantContext(question: string): Promise<AssistantSource[]> {
  const [lists, matches] = await Promise.all([
    Promise.all(requestedLists(question).map(loadList)),
    findMatches(searchTerms(question)),
  ]);
  return assembleSources([...lists, ...matches], maxContextChars());
}

async function findMatches(terms: readonly string[]): Promise<Candidate[]> {
  if (terms.length === 0) return [];
  const tsQuery = toTsQuery(terms);

  const [serviceHits, teamHits, docHits] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`
      SELECT s.id
      FROM services s
      LEFT JOIN teams t ON t.id = s.owner_team_id,
      to_tsquery('english', ${tsQuery}) q,
      LATERAL (
        SELECT
          setweight(to_tsvector('english', s.id || ' ' || s.name), 'A') ||
          setweight(to_tsvector('english',
            coalesce(s.description, '') || ' ' || array_to_string(s.tags, ' ') || ' ' ||
            coalesce(s.language, '') || ' ' || s.type || ' ' || s.lifecycle || ' ' ||
            coalesce(s.repository, '') || ' ' || coalesce(s.owner_team_id, '') || ' ' ||
            coalesce(t.name, '')
          ), 'B') AS doc
      ) v
      WHERE s.deleted_at IS NULL AND v.doc @@ q
      ORDER BY ts_rank(v.doc, q) DESC, s.tier, s.name
      LIMIT ${MAX_SERVICES}
    `,
    prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id
      FROM teams t,
      to_tsquery('english', ${tsQuery}) q,
      LATERAL (SELECT to_tsvector('english', t.id || ' ' || t.name) AS doc) v
      WHERE v.doc @@ q
      ORDER BY ts_rank(v.doc, q) DESC, t.name
      LIMIT ${MAX_TEAMS}
    `,
    prisma.$queryRaw<{ id: number }[]>`
      SELECT d.id
      FROM service_docs d
      JOIN services s ON s.id = d.service_id AND s.deleted_at IS NULL,
      to_tsquery('english', ${tsQuery}) q,
      LATERAL (
        SELECT
          setweight(to_tsvector('english', d.title || ' ' || d.path), 'A') ||
          setweight(to_tsvector('english', d.content_md), 'C') AS doc
      ) v
      WHERE v.doc @@ q
      ORDER BY ts_rank(v.doc, q) DESC, d.title
      LIMIT ${MAX_DOCS}
    `,
  ]);

  const [services, teams, docs] = await Promise.all([
    loadServices(serviceHits.map((h) => h.id)),
    loadTeams(teamHits.map((h) => h.id)),
    loadDocs(docHits.map((h) => h.id)),
  ]);

  return interleave(
    teams.map((t) => ({
      citation: { kind: 'team' as const, teamId: t.id, teamName: t.name, asOf: iso(t.updatedAt) },
      text: formatTeam(t),
    })),
    services.map((s) => ({
      citation: {
        kind: 'service' as const,
        serviceId: s.id,
        serviceName: s.name,
        asOf: iso(s.updatedAt),
      },
      text: formatService(s),
    })),
    docs.map((d) => ({
      citation: {
        kind: 'doc' as const,
        serviceId: d.service.id,
        serviceName: d.service.name,
        docId: d.id,
        title: d.title,
        path: d.path,
        asOf: iso(d.fetchedAt),
      },
      text: formatDoc(d, terms),
    })),
  );
}

async function loadList(list: 'teams' | 'services'): Promise<Candidate> {
  const entries =
    list === 'teams'
      ? (
          await prisma.team.findMany({
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          })
        ).map(nameAndId)
      : (
          await prisma.service.findMany({
            where: { deletedAt: null },
            select: { id: true, name: true, tier: true, owner: { select: { name: true } } },
            orderBy: [{ tier: 'asc' }, { name: 'asc' }],
          })
        ).map((s) => `${nameAndId(s)}, tier ${s.tier}, owner: ${s.owner?.name ?? 'none'}`);
  return { citation: { kind: 'list', list, asOf: null }, text: formatList(list, entries) };
}

async function loadServices(ids: string[]): Promise<ServiceFacts[]> {
  if (ids.length === 0) return [];

  const [rows, checks] = await Promise.all([
    prisma.service.findMany({
      where: { id: { in: ids }, deletedAt: null },
      include: {
        owner: { select: { id: true, name: true, slackChannel: true, onCallSchedule: true } },
        links: { select: { title: true, type: true, url: true }, orderBy: { id: 'asc' } },
        dependencies: {
          where: { dependsOn: { deletedAt: null } },
          select: { dependsOn: { select: { id: true, name: true } } },
        },
        dependents: {
          where: { service: { deletedAt: null } },
          select: { service: { select: { id: true, name: true } } },
        },
      },
    }),
    // Newest result per (service, check) for enabled checks; same shape as the
    // scorecard route, batched across the matched services.
    prisma.$queryRaw<
      {
        serviceId: string;
        label: string;
        weight: number;
        status: string;
        message: string | null;
        ranAt: Date;
      }[]
    >`
      SELECT * FROM (
        SELECT DISTINCT ON (r.service_id, r.check_id)
          r.service_id AS "serviceId",
          c.label,
          c.weight,
          c.enabled,
          r.status,
          r.message,
          r.ran_at AS "ranAt"
        FROM scorecard_results r
        JOIN scorecard_checks c ON c.id = r.check_id
        WHERE r.service_id IN (${Prisma.join(ids)})
        ORDER BY r.service_id, r.check_id, r.ran_at DESC
      ) latest
      WHERE latest.enabled
      ORDER BY latest.weight DESC, latest.label
    `,
  ]);

  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      type: r.type,
      tier: r.tier,
      lifecycle: r.lifecycle,
      language: r.language,
      repository: r.repository,
      sloTarget: r.sloTarget,
      sloWindow: r.sloWindow,
      tags: r.tags,
      updatedAt: r.updatedAt,
      owner: r.owner,
      links: r.links,
      dependsOn: r.dependencies.map((d) => d.dependsOn),
      dependedOnBy: r.dependents.map((d) => d.service),
      scorecard: checks.filter((c) => c.serviceId === r.id),
    }));
}

async function loadTeams(ids: string[]): Promise<TeamFacts[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.team.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      slackChannel: true,
      onCallSchedule: true,
      updatedAt: true,
      services: {
        where: { deletedAt: null },
        select: { id: true, name: true, tier: true },
        orderBy: [{ tier: 'asc' }, { name: 'asc' }],
      },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is TeamFacts => !!r);
}

async function loadDocs(ids: number[]): Promise<DocFacts[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.serviceDoc.findMany({
    where: { id: { in: ids }, service: { deletedAt: null } },
    select: {
      id: true,
      title: true,
      path: true,
      contentMd: true,
      fetchedAt: true,
      service: { select: { id: true, name: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is DocFacts => !!r);
}

function nameAndId(s: { id: string; name: string }) {
  return `${s.name} (id: ${s.id})`;
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function iso(date: Date | null | undefined) {
  return date ? date.toISOString() : null;
}
