// Shared by the two halves of the demo catalogue: demoCatalog.ts and demoCatalogExtra.ts.

export type Gap = 'slo' | 'runbook' | 'dashboard' | 'docs';

export interface Entry {
  slug: string;
  name: string;
  description: string;
  type: 'api' | 'db' | 'web' | 'ml' | 'tool';
  tier: 1 | 2 | 3;
  team: string | null;
  language: string | null;
  /** Slugs of other demo services, or full ids of base sample services. */
  deps?: string[];
  tags?: string[];
  lifecycle?: 'production' | 'beta' | 'deprecated';
  /** What this service deliberately lacks, so health views have something to show. */
  missing?: Gap[];
}

// Ids of base sample services, from seed.ts.
export const PG = 'svc-pg-main-006';
export const AUTH = 'svc-auth-001';
export const GATEWAY = 'svc-gw-002';
export const USERS = 'svc-users-003';
export const NOTIFY = 'svc-notify-004';
export const SEARCH = 'svc-search-005';
export const BILLING = 'svc-billing-007';
export const ANALYTICS = 'svc-analytics-008';
export const RECS = 'svc-recs-010';
export const FLAGS = 'svc-feature-flags-012';
