// The large sample catalogue behind `pnpm db:seed:demo`. Everything here is made up.
// It extends the base sample data in seed.ts, whose services it depends on by id.
// This file is data and pure functions only; seedDemo.ts does the writing.

import { extraEntries, extraTeams } from './demoCatalogExtra.js';
import {
  ANALYTICS,
  AUTH,
  BILLING,
  FLAGS,
  GATEWAY,
  NOTIFY,
  PG,
  RECS,
  SEARCH,
  USERS,
  type Entry,
  type Gap,
} from './demoEntry.js';

export const demoTeams = [
  ['platform-observability', 'Platform Observability'],
  ['platform-devex', 'Developer Experience'],
  ['platform-security', 'Platform Security'],
  ['product-payments', 'Payments'],
  ['product-catalog', 'Product Catalog'],
  ['product-mobile', 'Mobile'],
  ['product-support', 'Customer Support'],
  ['ops-fulfilment', 'Fulfilment'],
  ['corp-finance', 'Finance Systems'],
  ...extraTeams,
].map(([id, name], index) => ({
  id: id!,
  name: name!,
  slackChannel: `#${id}`,
  onCallSchedule: `PD-SCHED-${201 + index}`,
  managementSource: 'portal',
}));

// prettier-ignore
const entries: Entry[] = [
  // Platform Infra
  { slug: 'event-bus', name: 'Event Bus', description: 'Kafka cluster carrying domain events between services.', type: 'db', tier: 1, team: 'platform-infra', language: null, tags: ['critical', 'messaging'] },
  { slug: 'redis-sessions', name: 'Session Cache', description: 'Redis cluster holding login sessions and short-lived tokens.', type: 'db', tier: 1, team: 'platform-infra', language: null, tags: ['critical', 'cache'] },
  { slug: 'object-storage', name: 'Object Storage', description: 'S3-compatible storage for uploads, exports and backups.', type: 'db', tier: 1, team: 'platform-infra', language: null, tags: ['storage'] },
  { slug: 'job-scheduler', name: 'Job Scheduler', description: 'Runs cron and delayed jobs on behalf of other services.', type: 'tool', tier: 2, team: 'platform-infra', language: 'Go', deps: [PG, 'event-bus'], tags: ['infrastructure'] },
  { slug: 'dns-manager', name: 'DNS Manager', description: 'Applies reviewed DNS changes to every managed zone.', type: 'tool', tier: 2, team: 'platform-infra', language: 'Go', tags: ['infrastructure'], missing: ['dashboard'] },
  { slug: 'legacy-cron', name: 'Legacy Cron Host', description: 'Single VM running the last unmigrated cron jobs. Being replaced by Job Scheduler.', type: 'tool', tier: 3, team: 'platform-infra', language: 'Bash', deps: [PG], lifecycle: 'deprecated', missing: ['slo', 'runbook', 'dashboard', 'docs'] },
  // Platform Identity
  { slug: 'permissions', name: 'Permissions Service', description: 'Evaluates role and resource permissions for every product surface.', type: 'api', tier: 1, team: 'platform-identity', language: 'Go', deps: [AUTH, PG, 'redis-sessions'], tags: ['critical', 'security'] },
  { slug: 'sso-connector', name: 'SSO Connector', description: 'SAML and SCIM integration for enterprise customers.', type: 'api', tier: 2, team: 'platform-identity', language: 'Go', deps: [AUTH, USERS], tags: ['enterprise', 'security'] },
  { slug: 'mfa', name: 'MFA Service', description: 'TOTP, passkey and SMS second-factor challenges.', type: 'api', tier: 1, team: 'platform-identity', language: 'Go', deps: [AUTH, NOTIFY], tags: ['security'], missing: ['dashboard'] },
  { slug: 'api-keys', name: 'API Key Manager', description: 'Issues, rotates and revokes API keys for partner integrations.', type: 'api', tier: 2, team: 'platform-identity', language: 'TypeScript', deps: [AUTH, PG], lifecycle: 'beta', missing: ['runbook'] },
  // Platform Data
  { slug: 'warehouse', name: 'Data Warehouse', description: 'Central analytical store for reporting and modelling.', type: 'db', tier: 1, team: 'platform-data', language: 'SQL', deps: ['object-storage'], tags: ['data'] },
  { slug: 'cdc-stream', name: 'Change Data Capture', description: 'Streams row-level changes from Postgres into the event bus.', type: 'tool', tier: 2, team: 'platform-data', language: 'Java', deps: [PG, 'event-bus'], tags: ['data', 'streaming'] },
  { slug: 'etl-orchestrator', name: 'ETL Orchestrator', description: 'Schedules and monitors the batch pipelines that fill the warehouse.', type: 'tool', tier: 2, team: 'platform-data', language: 'Python', deps: ['warehouse', 'cdc-stream'], tags: ['data'] },
  { slug: 'data-catalog', name: 'Data Catalog', description: 'Searchable inventory of tables, owners and column definitions.', type: 'web', tier: 3, team: 'platform-data', language: 'TypeScript', deps: ['warehouse'], tags: ['data', 'internal'], missing: ['slo'] },
  { slug: 'schema-registry', name: 'Schema Registry', description: 'Versioned event schemas with compatibility checks.', type: 'api', tier: 2, team: 'platform-data', language: 'Java', deps: ['event-bus'], tags: ['data'] },
  { slug: 'reverse-etl', name: 'Reverse ETL', description: 'Pushes warehouse segments back into operational tools.', type: 'tool', tier: 3, team: 'platform-data', language: 'Python', deps: ['warehouse'], lifecycle: 'beta', missing: ['runbook', 'dashboard'] },
  // Observability
  { slug: 'metrics-store', name: 'Metrics Store', description: 'Long-term Prometheus-compatible metrics storage.', type: 'db', tier: 1, team: 'platform-observability', language: 'Go', deps: ['object-storage'], tags: ['observability'] },
  { slug: 'log-pipeline', name: 'Log Pipeline', description: 'Collects, redacts and routes logs from every workload.', type: 'tool', tier: 1, team: 'platform-observability', language: 'Rust', deps: ['object-storage', 'event-bus'], tags: ['observability'] },
  { slug: 'trace-collector', name: 'Trace Collector', description: 'OpenTelemetry collector fleet with tail-based sampling.', type: 'tool', tier: 2, team: 'platform-observability', language: 'Go', deps: ['object-storage'], tags: ['observability'] },
  { slug: 'alert-router', name: 'Alert Router', description: 'Deduplicates alerts and sends them to the right on-call schedule.', type: 'api', tier: 1, team: 'platform-observability', language: 'Go', deps: ['metrics-store', 'log-pipeline'], tags: ['critical', 'on-call'] },
  { slug: 'status-page', name: 'Status Page', description: 'Public page showing incidents and component status.', type: 'web', tier: 2, team: 'platform-observability', language: 'TypeScript', deps: ['alert-router'], tags: ['public'], missing: ['dashboard'] },
  { slug: 'synthetic-checks', name: 'Synthetic Checks', description: 'Probes key customer journeys every minute from six regions.', type: 'tool', tier: 3, team: 'platform-observability', language: 'TypeScript', deps: ['alert-router', GATEWAY], lifecycle: 'beta' },
  // Developer Experience
  { slug: 'ci-runners', name: 'CI Runner Fleet', description: 'Autoscaled build runners for all repositories.', type: 'tool', tier: 2, team: 'platform-devex', language: 'Go', deps: ['artifact-registry'], tags: ['ci'] },
  { slug: 'artifact-registry', name: 'Artifact Registry', description: 'Private registry for container images and packages.', type: 'db', tier: 1, team: 'platform-devex', language: 'Go', deps: ['object-storage'], tags: ['ci'] },
  { slug: 'deploy-controller', name: 'Deploy Controller', description: 'Progressive rollouts with automatic rollback on SLO burn.', type: 'api', tier: 1, team: 'platform-devex', language: 'Go', deps: ['artifact-registry', 'metrics-store', FLAGS], tags: ['release', 'critical'] },
  { slug: 'preview-envs', name: 'Preview Environments', description: 'Creates a disposable environment for each pull request.', type: 'tool', tier: 3, team: 'platform-devex', language: 'TypeScript', deps: ['ci-runners', 'dns-manager'], missing: ['slo', 'runbook'] },
  { slug: 'design-system', name: 'Design System', description: 'Shared component library and its documentation site.', type: 'web', tier: 3, team: 'platform-devex', language: 'TypeScript', tags: ['frontend'], missing: ['runbook', 'dashboard'] },
  // Security
  { slug: 'secrets-vault', name: 'Secrets Vault', description: 'Stores and rotates service credentials.', type: 'db', tier: 1, team: 'platform-security', language: 'Go', tags: ['critical', 'security'] },
  { slug: 'audit-log', name: 'Audit Log', description: 'Append-only record of privileged actions.', type: 'api', tier: 1, team: 'platform-security', language: 'Rust', deps: ['event-bus', 'object-storage'], tags: ['security', 'compliance'] },
  { slug: 'fraud-detection', name: 'Fraud Detection', description: 'Scores signups and payments for fraud risk in real time.', type: 'ml', tier: 1, team: 'platform-security', language: 'Python', deps: ['event-bus', 'feature-store'], tags: ['ml', 'security'] },
  { slug: 'vuln-scanner', name: 'Vulnerability Scanner', description: 'Scans images and dependencies and files tickets for owners.', type: 'tool', tier: 2, team: 'platform-security', language: 'Python', deps: ['artifact-registry'], tags: ['security'], missing: ['dashboard'] },
  { slug: 'waf-config', name: 'WAF Rules', description: 'Reviewed web application firewall rules for public endpoints.', type: 'tool', tier: 2, team: 'platform-security', language: 'HCL', deps: [GATEWAY], tags: ['security'], missing: ['slo'] },
  // Payments
  { slug: 'payments', name: 'Payment Processor', description: 'Authorises, captures and refunds card and wallet payments.', type: 'api', tier: 1, team: 'product-payments', language: 'Java', deps: [PG, 'fraud-detection', 'secrets-vault'], tags: ['critical', 'payments', 'pci'] },
  { slug: 'ledger', name: 'Ledger', description: 'Double-entry ledger for all money movement.', type: 'api', tier: 1, team: 'product-payments', language: 'Java', deps: [PG, 'event-bus'], tags: ['critical', 'payments'] },
  { slug: 'payouts', name: 'Payouts Service', description: 'Schedules and reconciles seller payouts.', type: 'api', tier: 1, team: 'product-payments', language: 'Java', deps: ['ledger', 'job-scheduler'], tags: ['payments'] },
  { slug: 'disputes', name: 'Disputes Service', description: 'Tracks chargebacks and gathers evidence.', type: 'api', tier: 2, team: 'product-payments', language: 'TypeScript', deps: ['payments', 'object-storage'], tags: ['payments'], missing: ['dashboard'] },
  { slug: 'fx-rates', name: 'FX Rates', description: 'Serves hourly currency conversion rates.', type: 'api', tier: 2, team: 'product-payments', language: 'Go', deps: ['redis-sessions'], tags: ['payments'] },
  { slug: 'payments-v1', name: 'Payments v1', description: 'Original payment integration, still used by two legacy partners.', type: 'api', tier: 2, team: 'product-payments', language: 'Ruby', deps: [PG], lifecycle: 'deprecated', missing: ['dashboard', 'docs'] },
  // Product Core
  { slug: 'checkout', name: 'Checkout Service', description: 'Turns a cart into a paid order.', type: 'api', tier: 1, team: 'product-core', language: 'TypeScript', deps: ['cart', 'payments', 'pricing', 'inventory', 'orders'], tags: ['critical'] },
  { slug: 'cart', name: 'Cart Service', description: 'Stores shopping carts across devices.', type: 'api', tier: 1, team: 'product-core', language: 'TypeScript', deps: ['redis-sessions', USERS], tags: ['critical'] },
  { slug: 'orders', name: 'Order Service', description: 'Source of record for orders and their status.', type: 'api', tier: 1, team: 'product-core', language: 'Kotlin', deps: [PG, 'event-bus'], tags: ['critical'] },
  { slug: 'reviews', name: 'Reviews Service', description: 'Product reviews, ratings and moderation status.', type: 'api', tier: 3, team: 'product-core', language: 'TypeScript', deps: [PG, 'content-moderation'], missing: ['runbook'] },
  // Product Catalog
  { slug: 'product-catalog', name: 'Product Catalog API', description: 'Product details, variants and categories.', type: 'api', tier: 1, team: 'product-catalog', language: 'Kotlin', deps: [PG, SEARCH], tags: ['critical'] },
  { slug: 'pricing', name: 'Pricing Engine', description: 'Computes prices, discounts and taxes.', type: 'api', tier: 1, team: 'product-catalog', language: 'Kotlin', deps: ['product-catalog', 'fx-rates'], tags: ['critical'] },
  { slug: 'promotions', name: 'Promotions Service', description: 'Coupon codes and time-limited campaigns.', type: 'api', tier: 2, team: 'product-catalog', language: 'Kotlin', deps: ['pricing', FLAGS] },
  { slug: 'media-processor', name: 'Media Processor', description: 'Resizes and optimises product images and video.', type: 'tool', tier: 2, team: 'product-catalog', language: 'Rust', deps: ['object-storage', 'event-bus'], missing: ['dashboard'] },
  { slug: 'merchant-portal', name: 'Merchant Portal', description: 'Where sellers manage listings, orders and payouts.', type: 'web', tier: 2, team: 'product-catalog', language: 'TypeScript', deps: [GATEWAY, 'product-catalog', 'payouts'], tags: ['public', 'frontend'] },
  // Growth
  { slug: 'experiments', name: 'Experimentation Platform', description: 'Assigns A/B test variants and reports results.', type: 'api', tier: 2, team: 'product-growth', language: 'Python', deps: [FLAGS, ANALYTICS], tags: ['analytics'] },
  { slug: 'referrals', name: 'Referral Program', description: 'Tracks invites and issues referral credit.', type: 'api', tier: 3, team: 'product-growth', language: 'TypeScript', deps: [USERS, BILLING], missing: ['slo', 'runbook'] },
  { slug: 'email-campaigns', name: 'Email Campaigns', description: 'Marketing email builder and sender.', type: 'web', tier: 3, team: 'product-growth', language: 'TypeScript', deps: [NOTIFY, 'warehouse'], missing: ['dashboard'] },
  { slug: 'landing-pages', name: 'Landing Pages', description: 'Static marketing site and campaign pages.', type: 'web', tier: 2, team: 'product-growth', language: 'TypeScript', tags: ['public', 'frontend'], missing: ['runbook'] },
  // ML
  { slug: 'feature-store', name: 'Feature Store', description: 'Consistent online and offline features for models.', type: 'db', tier: 1, team: 'product-ml', language: 'Python', deps: ['warehouse', 'redis-sessions'], tags: ['ml', 'data'] },
  { slug: 'model-registry', name: 'Model Registry', description: 'Versions, approvals and lineage for trained models.', type: 'tool', tier: 2, team: 'product-ml', language: 'Python', deps: ['object-storage'], tags: ['ml'] },
  { slug: 'content-moderation', name: 'Content Moderation', description: 'Classifies user text and images against policy.', type: 'ml', tier: 2, team: 'product-ml', language: 'Python', deps: ['model-registry'], tags: ['ml', 'trust'] },
  { slug: 'demand-forecast', name: 'Demand Forecast', description: 'Weekly demand predictions per product and warehouse.', type: 'ml', tier: 3, team: 'product-ml', language: 'Python', deps: ['warehouse', 'feature-store'], lifecycle: 'beta', missing: ['slo', 'dashboard'] },
  // Mobile
  { slug: 'mobile-bff', name: 'Mobile BFF', description: 'Backend for the iOS and Android apps.', type: 'api', tier: 1, team: 'product-mobile', language: 'Kotlin', deps: [GATEWAY, USERS, 'orders', RECS], tags: ['critical', 'mobile'] },
  { slug: 'push-gateway', name: 'Push Gateway', description: 'Delivers push notifications through APNs and FCM.', type: 'api', tier: 2, team: 'product-mobile', language: 'Go', deps: ['event-bus', 'secrets-vault'], tags: ['mobile'] },
  { slug: 'app-config', name: 'App Config', description: 'Remote configuration and minimum-version rules for the apps.', type: 'api', tier: 2, team: 'product-mobile', language: 'TypeScript', deps: [FLAGS], tags: ['mobile'], missing: ['runbook'] },
  // Support
  { slug: 'helpdesk', name: 'Helpdesk', description: 'Ticket queue used by support agents.', type: 'web', tier: 2, team: 'product-support', language: 'TypeScript', deps: [USERS, 'orders'], tags: ['internal'] },
  { slug: 'live-chat', name: 'Live Chat', description: 'Real-time chat between customers and agents.', type: 'api', tier: 2, team: 'product-support', language: 'Elixir', deps: ['redis-sessions', 'helpdesk'], missing: ['dashboard'] },
  { slug: 'help-center', name: 'Help Center', description: 'Public self-service articles.', type: 'web', tier: 3, team: 'product-support', language: 'TypeScript', deps: [SEARCH], tags: ['public'], missing: ['slo'] },
  // Fulfilment
  { slug: 'inventory', name: 'Inventory Service', description: 'Stock levels and reservations by location.', type: 'api', tier: 1, team: 'ops-fulfilment', language: 'Java', deps: [PG, 'event-bus'], tags: ['critical'] },
  { slug: 'shipping', name: 'Shipping Service', description: 'Rates, labels and tracking across carriers.', type: 'api', tier: 1, team: 'ops-fulfilment', language: 'Java', deps: ['orders', NOTIFY] },
  { slug: 'returns', name: 'Returns Service', description: 'Return requests, labels and refund triggers.', type: 'api', tier: 2, team: 'ops-fulfilment', language: 'Java', deps: ['orders', 'shipping', 'payments'], missing: ['runbook'] },
  // Finance
  { slug: 'invoice-archive', name: 'Invoice Archive', description: 'Seven-year retention store for issued invoices.', type: 'db', tier: 2, team: 'corp-finance', language: null, deps: ['object-storage', BILLING], tags: ['compliance'] },
  // Nobody owns these: the ownership-gap views need real examples.
  { slug: 'pdf-renderer', name: 'PDF Renderer', description: 'Renders invoices and shipping labels to PDF.', type: 'tool', tier: 2, team: null, language: 'TypeScript', deps: ['object-storage'], missing: ['runbook', 'dashboard'] },
  { slug: 'geo-lookup', name: 'Geo Lookup', description: 'Resolves IP addresses to country and region.', type: 'api', tier: 3, team: null, language: 'Go', missing: ['slo', 'runbook', 'docs'] },
  { slug: 'sms-relay', name: 'SMS Relay', description: 'Old SMS sender kept alive for one regional carrier.', type: 'api', tier: 3, team: null, language: 'PHP', lifecycle: 'deprecated', missing: ['slo', 'runbook', 'dashboard', 'docs'] },
  // Keep last: ids include the position, so the rows above must not move.
  ...extraEntries,
];

const RUNBOOK_BY_TYPE: Record<Entry['type'], string> = {
  api: `## High error rate

**Symptoms:** 5xx responses above 1% for 5 minutes.

1. Compare the start time with the latest deploy.
2. Check the logs for timeouts and connection errors.
3. If a deploy lines up, roll back first and investigate afterwards.`,
  db: `## Storage or replication alarm

**Symptoms:** disk above 85%, or replica lag above 30 seconds.

1. Find the largest recent writer.
2. Pause bulk jobs before adding capacity.
3. Never fail over while replica lag is still growing.`,
  web: `## Blank page or failed assets

**Symptoms:** a spike in client-side errors after a release.

1. Confirm that the CDN serves the latest asset manifest.
2. Purge the CDN cache for the HTML entry point.
3. Roll back if errors continue for 10 minutes.`,
  ml: `## Prediction quality drop

**Symptoms:** score distribution moves sharply from last week's baseline.

1. Check that input features are fresh.
2. Compare the live model version with the last approved one.
3. Return to the previous model version if they differ.`,
  tool: `## Work is backing up

**Symptoms:** queue depth or run duration keeps growing.

1. Check for a single stuck job holding a worker.
2. Restart the affected worker.
3. Add workers only once the stuck job is cleared.`,
};

const SLO_BY_TIER = { 1: '99.95%', 2: '99.5%', 3: '99%' } as const;

const idBySlug = new Map(entries.map(({ slug }, index) => [slug, `svc-${slug}-${101 + index}`]));

function resolveDependency(ref: string): string {
  return idBySlug.get(ref) ?? ref;
}

export const demoServices = entries.map((entry) => {
  const lacks = (gap: Gap) => entry.missing?.includes(gap) ?? false;
  const links: { url: string; title: string; type: string }[] = [];
  if (!lacks('runbook')) {
    links.push({
      url: `https://runbook.internal/${entry.slug}`,
      title: 'Runbook',
      type: 'runbook',
    });
  }
  if (!lacks('dashboard')) {
    links.push({
      url: `https://grafana.internal/d/${entry.slug}`,
      title: 'Dashboard',
      type: 'dashboard',
    });
  }

  return {
    id: idBySlug.get(entry.slug)!,
    name: entry.name,
    description: entry.description,
    type: entry.type,
    tier: entry.tier,
    lifecycle: entry.lifecycle ?? 'production',
    ownerTeamId: entry.team,
    language: entry.language,
    repository: `daleelex-demo/${entry.slug}`,
    sloTarget: lacks('slo') ? null : SLO_BY_TIER[entry.tier],
    sloWindow: lacks('slo') ? null : '30d',
    tags: entry.tags ?? [],
    managementSource: 'portal',
    links,
    dependsOn: (entry.deps ?? []).map(resolveDependency),
    docs: lacks('docs') ? [] : buildDocs(entry),
  };
});

function buildDocs(entry: Entry) {
  const { name, slug, description, tier } = entry;
  const hasRunbook = !entry.missing?.includes('runbook');
  const deps = (entry.deps ?? []).map((ref) => `- \`${resolveDependency(ref)}\``).join('\n');
  const slo = entry.missing?.includes('slo')
    ? 'No SLO has been agreed yet.'
    : `${SLO_BY_TIER[tier]} availability over a 30-day window.`;

  const docs = [
    {
      path: 'docs/index.md',
      title: 'Overview',
      contentMd: `# ${name}

${description}

## Ownership

${entry.team ? `Owned by \`${entry.team}\`. Ask in \`#${entry.team}\`.` : 'This service currently has no owning team.'}

## Dependencies

${deps || 'None.'}

## SLO

${slo}

## Local development

\`\`\`bash
git clone git@github.com:daleelex-demo/${slug}.git
cd ${slug} && make dev
\`\`\`
`,
    },
  ];

  if (hasRunbook && tier <= 2) {
    docs.push({
      path: 'docs/runbook.md',
      title: 'Runbook',
      contentMd: `# ${name} Runbook

${RUNBOOK_BY_TYPE[entry.type]}

## Check dependencies

${deps ? `A failure upstream often shows up here first. Check:\n\n${deps}` : 'This service has no upstream dependencies, so start with its own logs.'}

## Roll back

\`\`\`bash
kubectl rollout undo deployment/${slug}
kubectl rollout status deployment/${slug}
\`\`\`

## Escalate

${tier === 1 ? 'This is a tier 1 service: open an incident if it is not recovering within 15 minutes.' : 'Outside working hours, escalate only if a tier 1 service is affected.'}
`,
    });
  }
  return docs;
}

const PEOPLE = [
  'Amira Haddad',
  'Ben Okafor',
  'Carla Mendes',
  'Daniel Kim',
  'Elif Yildiz',
  'Farah Nasser',
  'Gustav Lindqvist',
  'Hana Sato',
  'Ibrahim Diallo',
  'Julia Novak',
  'Karim Mansour',
  'Leila Farouk',
  'Marco Bianchi',
  'Nadia Petrova',
  'Omar Khalil',
  'Priya Raman',
  'Quentin Moreau',
  'Rosa Delgado',
  'Samuel Adeyemi',
  'Tara Whitfield',
  'Umar Siddiqui',
  'Vera Kowalski',
  'Wei Zhang',
  'Ximena Torres',
  'Yusuf Demir',
  'Zoe Papadakis',
  'Anton Berg',
  'Dina Saleh',
  'Mateo Rojas',
  'Grace Mwangi',
  'Aisha Bello',
  'Bruno Costa',
  'Chloe Dubois',
  'David Osei',
  'Emma Johansson',
  'Felix Wagner',
  'Giulia Romano',
  'Hassan Aziz',
  'Ines Carvalho',
  'Jonas Weber',
  'Kavya Nair',
  'Liam Gallagher',
  'Mina Park',
  'Noah Fischer',
  'Olga Ivanova',
  'Pablo Herrera',
  'Rania Khoury',
  'Sofia Lund',
  'Thabo Nkosi',
  'Uma Krishnan',
  'Victor Popescu',
  'Wanjiru Kamau',
  'Xavier Laurent',
  'Yara Shaheen',
  'Zain Malik',
  'Astrid Holm',
  'Bilal Chaudhry',
  'Camila Vargas',
  'Dmitri Volkov',
  'Esra Kaya',
  'Francesca Greco',
  'George Mensah',
  'Huda Rahman',
  'Igor Horvat',
  'Jasmine Lee',
  'Kofi Asante',
  'Lucia Navarro',
  'Mehmet Aydin',
  'Nora Eriksen',
  'Oscar Lindgren',
  'Paula Ribeiro',
  'Rashid Hamdan',
  'Selma Hodzic',
  'Tomas Dvorak',
  'Valentina Cruz',
];

// `demo-user-` can never collide with a Clerk id (`user_…`), and example.com is
// reserved, so no real person can sign in as, or be emailed through, these rows.
export const demoUsers = PEOPLE.map((name, index) => ({
  id: `demo-user-${String(index + 1).padStart(2, '0')}`,
  name,
  email: `${name.toLowerCase().replace(' ', '.')}@example.com`,
}));

/** Two people per team in turn, plus every fifth person also helping a second team. */
export function buildMemberships(teamIds: readonly string[]) {
  return demoUsers.flatMap((user, index) => {
    const first = index % teamIds.length;
    const teams = index % 5 === 0 ? [first, (first + 4) % teamIds.length] : [first];
    return teams.map((team) => ({ teamId: teamIds[team]!, userId: user.id }));
  });
}

// Mirrors apps/ingestor/src/checks, which stays the source of truth: the ingestor
// rewrites these fields on its next run.
export const demoChecks = [
  { id: 'readme-present', label: 'README present', category: 'basics', weight: 4 },
  { id: 'owner-assigned', label: 'Owner assigned', category: 'basics', weight: 8 },
  { id: 'repository-accessible', label: 'Repository accessible', category: 'basics', weight: 6 },
  { id: 'slo-defined', label: 'SLO defined', category: 'reliability', weight: 7 },
  { id: 'runbook-linked', label: 'Runbook linked', category: 'reliability', weight: 6 },
  {
    id: 'vulnerability-scan-clean',
    label: 'Vulnerability scan clean',
    category: 'security',
    weight: 7,
  },
];

export interface ScoredService {
  id: string;
  ownerTeamId: string | null;
  repository: string | null;
  sloTarget: string | null;
  sloWindow: string | null;
  links: { type: string }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * About four months of scorecard history for one service, oldest first.
 *
 * Like the ingestor, it holds a row only where an outcome changed. The latest row
 * for each check agrees with the service record; README and vulnerability results
 * are invented, since these repositories do not exist.
 */
export function buildScorecardHistory(service: ScoredService, now: Date) {
  const hash = [...service.id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  const alerts = (hash % 4) + 1;
  const outcomes: Record<string, { ok: boolean; pass: string; fail: string }> = {
    'readme-present': {
      ok: hash % 9 !== 0,
      pass: `${service.repository} has a README.`,
      fail: `No README was found in ${service.repository}.`,
    },
    'owner-assigned': {
      ok: service.ownerTeamId !== null,
      pass: `Owned by ${service.ownerTeamId}.`,
      fail: 'No owning team is assigned.',
    },
    'repository-accessible': {
      ok: true,
      pass: `${service.repository} is reachable.`,
      fail: `${service.repository} was not found, or the ingestor's token cannot see it.`,
    },
    'slo-defined': {
      ok: service.sloTarget !== null,
      pass: `Target ${service.sloTarget}${service.sloWindow ? ` over ${service.sloWindow}` : ''}.`,
      fail: 'No SLO target is declared.',
    },
    'runbook-linked': {
      ok: service.links.some((link) => link.type === 'runbook'),
      pass: 'A runbook is linked.',
      fail: 'No link of type "runbook" is declared.',
    },
    'vulnerability-scan-clean': {
      ok: hash % 4 !== 0,
      pass: 'No open high or critical Dependabot alerts.',
      fail: `${alerts} open high or critical Dependabot ${alerts === 1 ? 'alert' : 'alerts'}.`,
    },
  };

  return demoChecks.flatMap(({ id: checkId }, index) => {
    const { ok, pass, fail } = outcomes[checkId]!;
    const row = (passed: boolean, daysAgo: number) => ({
      serviceId: service.id,
      checkId,
      status: passed ? 'pass' : 'fail',
      message: passed ? pass : fail,
      ranAt: new Date(now.getTime() - daysAgo * DAY_MS),
    });

    if (checkId === 'vulnerability-scan-clean') {
      return [row(ok, 120), row(!ok, 60 + (hash % 30)), row(ok, 1 + (hash % 20))];
    }
    // Some gaps were closed along the way. A gap that is still open never was, or
    // its "pass" message would describe an owner or SLO the service never had.
    if (ok && (hash + index) % 3 === 0 && checkId !== 'repository-accessible') {
      return [row(false, 120), row(true, 10 + ((hash + index * 13) % 90))];
    }
    return [row(ok, 120)];
  });
}

/** Whether a Postgres URL points at this machine. */
export function isLocalDatabase(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    // `?host=` overrides the URL's own host in Prisma, so it cannot be ignored.
    const host = parsed.searchParams.get('host') ?? parsed.hostname;
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host) || host.startsWith('/');
  } catch {
    return false;
  }
}
