import type { ServiceLifecycle, ServiceTier, ServiceType } from '@daleelex/shared';

export const TYPES: [ServiceType, string][] = [
  ['api', 'API'],
  ['web', 'Web'],
  ['db', 'Database'],
  ['ml', 'ML'],
  ['tool', 'Tool'],
];

export const TIERS: [ServiceTier, string][] = [
  [1, 'Tier 1 (critical)'],
  [2, 'Tier 2 (important)'],
  [3, 'Tier 3 (internal)'],
];

export const LIFECYCLES: [ServiceLifecycle, string][] = [
  ['production', 'Production'],
  ['beta', 'Beta'],
  ['deprecated', 'Deprecated'],
];
