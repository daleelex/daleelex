import { isDemoRepository } from './checks/repository.js';
import type { RepositoryListing } from './githubCatalog.js';

export interface CandidateFields extends RepositoryListing {
  suggestedId: string;
  suggestedName: string;
}

export interface DiscoveryPlan {
  /** `readOwner` is false when CODEOWNERS cannot have changed since it was last read. */
  candidates: { fields: CandidateFields; readOwner: boolean }[];
  /** Stored candidates that are now in the catalogue, archived or gone. */
  removals: string[];
  /** Why nothing was removed although something could have been; null otherwise. */
  removalsHeld: string | null;
}

export interface DiscoveryInput {
  listings: readonly RepositoryListing[];
  /** Repositories a service or a catalog-info.yaml already speaks for. */
  catalogued: readonly string[];
  /** Repositories whose catalog file could not be read this run. */
  unreadable: ReadonlySet<string>;
  /** Stored candidates, with when each one's CODEOWNERS was last read. */
  stored: ReadonlyMap<string, Date | null>;
}

/** Decides which repositories to offer for import. Pure, like planCatalogSync. */
export function planDiscovery({
  listings,
  catalogued,
  unreadable,
  stored,
}: DiscoveryInput): DiscoveryPlan {
  // GitHub names are case-insensitive, and portal entries are typed by hand.
  const known = new Set(catalogued.map((repository) => repository.toLowerCase()));

  const candidates = listings
    .filter(
      ({ repository }) =>
        !known.has(repository.toLowerCase()) &&
        // It may well be registered; offering it could create a duplicate.
        !unreadable.has(repository) &&
        !isDemoRepository(repository),
    )
    .map((listing) => {
      const checkedAt = stored.get(listing.repository);
      return {
        fields: {
          ...listing,
          suggestedId: suggestId(listing.repository),
          suggestedName: suggestName(listing.repository),
        },
        readOwner: !checkedAt || (listing.pushedAt !== null && listing.pushedAt > checkedAt),
      };
    });

  const offered = new Set(candidates.map(({ fields }) => fields.repository));
  const stale = [...stored.keys()].filter(
    (repository) => !offered.has(repository) && !unreadable.has(repository),
  );

  // As with retirement: an empty organisation is far more likely a token that
  // lost access than every repository being deleted at once.
  if (listings.length === 0 && stale.length > 0) {
    return {
      candidates,
      removals: [],
      removalsHeld: `GitHub listed no repositories, so ${stale.length} import candidate(s) were kept. Check the token's access and GITHUB_ORG.`,
    };
  }
  return { candidates, removals: stale, removalsHeld: null };
}

/** The part of "owner/repo" after the slash, as lowercase words joined by hyphens. */
function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function repositoryName(repository: string): string {
  return repository.slice(repository.indexOf('/') + 1);
}

export function suggestId(repository: string): string {
  const name = slug(repositoryName(repository)) || 'repository';
  return name.startsWith('svc-') ? name : `svc-${name}`;
}

const ACRONYMS = new Set(['api', 'cli', 'db', 'ml', 'sdk', 'ui']);

export function suggestName(repository: string): string {
  const name = repositoryName(repository);
  const words = name.split(/[-_.]+/).filter(Boolean);
  if (words.length === 0) return name;
  return words
    .map((word) =>
      ACRONYMS.has(word.toLowerCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');
}

const WHOLE_REPOSITORY = new Set(['*', '**', '/**']);

/**
 * The team that owns the whole repository according to CODEOWNERS, as a portal
 * team ID, or null when no single answer can be read from it.
 *
 * Only catch-all lines count, since a line for one folder says nothing about
 * who runs the service. The last one wins, as it does on GitHub, even when it
 * names only individuals: an earlier team has then been overridden.
 */
export function ownerSlug(codeowners: string, repository: string): string | null {
  const org = repository.slice(0, repository.indexOf('/')).toLowerCase();
  let owners: string[] = [];

  for (const line of codeowners.split(/\r?\n/)) {
    const [pattern, ...rest] = line
      .replace(/(^|\s)#.*$/, '')
      .trim()
      .split(/\s+/);
    if (WHOLE_REPOSITORY.has(pattern)) owners = rest;
  }

  for (const owner of owners) {
    const team = /^@([^/]+)\/(.+)$/.exec(owner);
    if (team && team[1].toLowerCase() === org) return slug(team[2]) || null;
  }
  return null;
}
