import type { RepositoryCandidate, TeamWithStats } from '@daleelex/shared';
import { missingTeams, teamNameFrom, type ImportDraft } from '../lib/importDrafts';
import { LIFECYCLES, TIERS, TYPES } from '../lib/importOptions';
import { timeAgo } from '../lib/time';

interface Props {
  candidate: RepositoryCandidate;
  draft: ImportDraft;
  teams: TeamWithStats[];
  selected: boolean;
  editable: boolean;
  disabled: boolean;
  problem: string | null;
  onSelect: (on: boolean) => void;
  onEdit: (change: Partial<ImportDraft>) => void;
}

/** Plain text until it is selected; then the fields it would be imported with. */
export function ImportRow({
  candidate,
  draft,
  teams,
  selected,
  editable,
  disabled,
  problem,
  onSelect,
  onEdit,
}: Props) {
  const { repository, topics } = candidate;
  const editing = selected && editable;
  const toCreate = missingTeams([candidate]);

  return (
    <tr className={selected ? 'import-selected' : undefined}>
      <td className="import-check">
        <input
          type="checkbox"
          aria-label={`Select ${repository}`}
          checked={selected}
          disabled={disabled}
          onChange={(event) => onSelect(event.target.checked)}
        />
      </td>
      <th scope="row">
        <span className="import-repo">{repository}</span>
        {candidate.private && <span className="import-flag">Private</span>}
        {candidate.fork && <span className="import-flag">Fork</span>}
        {candidate.description && <span className="import-note">{candidate.description}</span>}
        {candidate.language && <span className="import-note">{candidate.language}</span>}
        {topics.length > 0 && <span className="import-note">Topics: {topics.join(', ')}</span>}
        {problem && (
          <span className="import-problem" role="alert">
            {problem}
          </span>
        )}
      </th>
      <td>
        {editing ? (
          <div className="import-fields">
            <input
              aria-label={`Name for ${repository}`}
              value={draft.name}
              maxLength={200}
              disabled={disabled}
              onChange={(event) => onEdit({ name: event.target.value })}
            />
            <input
              className="import-id-input"
              aria-label={`ID for ${repository}`}
              value={draft.id}
              maxLength={120}
              disabled={disabled}
              onChange={(event) => onEdit({ id: event.target.value.trim() })}
            />
          </div>
        ) : (
          <>
            <span className="import-name">{draft.name}</span>
            <span className="import-id">{draft.id}</span>
          </>
        )}
      </td>
      <td>
        {editing && (
          <div className="import-fields">
            <select
              aria-label={`Owner for ${repository}`}
              value={draft.owner}
              disabled={disabled}
              onChange={(event) => onEdit({ owner: event.target.value as ImportDraft['owner'] })}
            >
              <option value="">No owner</option>
              {/* A bulk edit can give this row a team another row suggested. */}
              {[...new Set([...toCreate, ...chosenNewTeam(draft)])].map((slug) => (
                <option key={slug} value={`new:${slug}`}>
                  Create “{teamNameFrom(slug)}”
                </option>
              ))}
              {teams.map((team) => (
                <option key={team.id} value={`team:${team.id}`}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <SuggestedOwners candidate={candidate} />
      </td>
      <td>
        {editing ? (
          <div className="import-fields">
            <select
              aria-label={`Type for ${repository}`}
              value={draft.type}
              disabled={disabled}
              onChange={(event) => onEdit({ type: event.target.value as ImportDraft['type'] })}
            >
              <option value="" disabled>
                Type
              </option>
              {TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={`Tier for ${repository}`}
              value={draft.tier}
              disabled={disabled}
              onChange={(event) =>
                onEdit({ tier: Number(event.target.value) as ImportDraft['tier'] })
              }
            >
              <option value="" disabled>
                Tier
              </option>
              {TIERS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={`Lifecycle for ${repository}`}
              value={draft.lifecycle}
              disabled={disabled}
              onChange={(event) =>
                onEdit({ lifecycle: event.target.value as ImportDraft['lifecycle'] })
              }
            >
              <option value="" disabled>
                Lifecycle
              </option>
              {LIFECYCLES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="import-unset">{editable ? 'Select to set' : '—'}</span>
        )}
      </td>
      <td className="import-when">{candidate.pushedAt ? timeAgo(candidate.pushedAt) : 'Never'}</td>
    </tr>
  );
}

function chosenNewTeam(draft: ImportDraft): string[] {
  return draft.owner.startsWith('new:') ? [draft.owner.slice('new:'.length)] : [];
}

function SuggestedOwners({ candidate }: { candidate: RepositoryCandidate }) {
  if (candidate.suggestedOwners.length === 0) {
    return <span className="import-note">No team in CODEOWNERS</span>;
  }
  return (
    <span className="import-note">
      CODEOWNERS:{' '}
      {candidate.suggestedOwners
        .map(({ teamId, teamName }) => teamName ?? `${teamId} (not a team here)`)
        .join(', ')}
    </span>
  );
}
