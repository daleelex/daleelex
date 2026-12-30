import type { RepositoryCandidate, TeamWithStats } from '@daleelex/shared';
import {
  EACH_SUGGESTED,
  missingTeams,
  suggestedOwnerChoice,
  teamNameFrom,
  type ImportDraft,
} from '../lib/importDrafts';
import { LIFECYCLES, TIERS, TYPES } from '../lib/importOptions';

interface Props {
  chosen: RepositoryCandidate[];
  draftOf: (candidate: RepositoryCandidate) => ImportDraft;
  teams: TeamWithStats[];
  ignored: boolean;
  problemCount: number;
  busy: 'importing' | 'ignoring' | null;
  onEdit: (change: (candidate: RepositoryCandidate) => Partial<ImportDraft>) => void;
  onImport: () => void;
  onIgnore: () => void;
}

const NO_OWNER = 'none';

/** Everything that acts on the selected repositories at once. */
export function ImportActions({
  chosen,
  draftOf,
  teams,
  ignored,
  problemCount,
  busy,
  onEdit,
  onImport,
  onIgnore,
}: Props) {
  const toCreate = missingTeams(chosen);
  const newTeams = new Set(
    chosen.map((candidate) => draftOf(candidate).owner).filter((owner) => owner.startsWith('new:')),
  ).size;

  function setOwner(value: string) {
    if (value === EACH_SUGGESTED) onEdit((c) => ({ owner: suggestedOwnerChoice(c) }));
    else onEdit(() => ({ owner: (value === NO_OWNER ? '' : value) as ImportDraft['owner'] }));
  }

  if (ignored) {
    return (
      <div className="import-actions">
        <strong>{chosen.length} selected</strong>
        <div className="import-buttons">
          <button
            type="button"
            className="import-secondary"
            disabled={busy !== null}
            onClick={onIgnore}
          >
            {busy ? 'Moving…' : `Stop ignoring ${chosen.length}`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="import-actions">
      <strong>{chosen.length} selected</strong>
      {/* Each select applies its choice and goes back to its label: the rows hold the values. */}
      <div className="import-bulk" role="group" aria-label="Set for all selected">
        <select
          aria-label="Set owner for all selected"
          value=""
          disabled={busy !== null}
          onChange={(event) => setOwner(event.target.value)}
        >
          <option value="" disabled>
            Set owner…
          </option>
          <option value={NO_OWNER}>No owner</option>
          <option value={EACH_SUGGESTED}>Each one’s CODEOWNERS team</option>
          {teams.length > 0 && (
            <optgroup label="Teams">
              {teams.map((team) => (
                <option key={team.id} value={`team:${team.id}`}>
                  {team.name}
                </option>
              ))}
            </optgroup>
          )}
          {toCreate.length > 0 && (
            <optgroup label="Create from CODEOWNERS">
              {toCreate.map((slug) => (
                <option key={slug} value={`new:${slug}`}>
                  Create “{teamNameFrom(slug)}”
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <BulkSelect
          label="type"
          options={TYPES}
          disabled={busy !== null}
          onPick={(type) => onEdit(() => ({ type }))}
        />
        <BulkSelect
          label="tier"
          options={TIERS}
          disabled={busy !== null}
          onPick={(tier) => onEdit(() => ({ tier }))}
        />
        <BulkSelect
          label="lifecycle"
          options={LIFECYCLES}
          disabled={busy !== null}
          onPick={(lifecycle) => onEdit(() => ({ lifecycle }))}
        />
      </div>
      <div className="import-buttons">
        <button
          type="button"
          className="import-secondary"
          disabled={busy !== null}
          onClick={onIgnore}
        >
          {busy === 'ignoring' ? 'Ignoring…' : `Ignore ${chosen.length}`}
        </button>
        <button
          type="button"
          className="import-primary"
          disabled={busy !== null}
          onClick={onImport}
        >
          {busy === 'importing' ? 'Importing…' : `Import ${chosen.length}`}
        </button>
      </div>
      {newTeams > 0 && (
        <p className="import-hint">
          Importing also creates {newTeams} new {newTeams === 1 ? 'team' : 'teams'}.
        </p>
      )}
      {problemCount > 0 && (
        <p className="import-hint import-problem" role="alert">
          {problemCount} of {chosen.length} selected {problemCount === 1 ? 'needs' : 'need'}{' '}
          attention before anything is imported. See the rows below.
        </p>
      )}
    </div>
  );
}

function BulkSelect<T extends string | number>({
  label,
  options,
  disabled,
  onPick,
}: {
  label: string;
  options: [T, string][];
  disabled: boolean;
  onPick: (value: T) => void;
}) {
  return (
    <select
      aria-label={`Set ${label} for all selected`}
      value=""
      disabled={disabled}
      onChange={(event) => {
        const picked = options.find(([value]) => String(value) === event.target.value);
        if (picked) onPick(picked[0]);
      }}
    >
      <option value="" disabled>
        Set {label}…
      </option>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
}
