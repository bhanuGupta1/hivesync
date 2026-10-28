import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { useData, useOrchards, usePlacement } from '../data/DataProvider';
import type { OrchardDto } from '@hivesync/shared';
import type { LocalPlacement } from '../data/placementCommands';
import { PlacementInputError } from '../data/PlacementStore';
import { EmptyState } from '../pages/EmptyState';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { HiveIcon, WarningIcon } from '../ui/icons';
import { formatDay, formatMoment, placeName, todayInNz } from './format';
import { SyncBadge } from './SyncBadge';
import './placements.css';

/** One placement, with its lifecycle actions and any sync decision it needs. */
export function PlacementDetailPage() {
  const { id = '' } = useParams();
  const placement = usePlacement(id);
  const snapshot = useOrchards();
  const user = useUser();

  if (placement === undefined) return <p role="status">Loading placement…</p>;
  if (!placement) {
    return (
      <EmptyState
        title="Placement not found"
        action={
          <Link className="btn btn-primary" to="/hives">
            Back to hives
          </Link>
        }
      >
        It may have been removed, or your business no longer works on that orchard.
      </EmptyState>
    );
  }

  const place = placeName(snapshot?.orchards, placement.orchardId, placement.blockId);
  const canChange = user.role === 'beekeeper';

  return (
    <div className="stack-lg">
      <p>
        <Link className="btn btn-quiet back-link" to="/hives">
          ← All hives
        </Link>
      </p>
      <div className="stack-sm">
        <div className="page-head">
          <h1>
            {place.block} · {place.orchard}
          </h1>
          <SyncBadge state={placement.sync} />
        </div>
        {place.blockName && <p className="meta">{place.blockName}</p>}
      </div>

      {placement.sync === 'conflict' && (
        <ConflictPanel placement={placement} orchards={snapshot?.orchards} />
      )}
      {placement.sync === 'failed' && <FailedPanel placement={placement} />}

      <section className="card stack" aria-label="Details">
        <p className="placement-card-count">
          <HiveIcon size={32} />
          <span>
            {placement.hiveCount}{' '}
            <span className="placement-card-unit">
              {placement.hiveCount === 1 ? 'hive' : 'hives'}
            </span>
          </span>
        </p>
        <dl className="detail-grid">
          <dt>Placed</dt>
          <dd>{formatDay(placement.placedOn)}</dd>
          <dt>Remove by</dt>
          <dd>{formatDay(placement.removeBy)}</dd>
          <dt>Collected</dt>
          <dd>{placement.collectedOn ? formatDay(placement.collectedOn) : 'Not yet'}</dd>
          {placement.notes && (
            <>
              <dt>Notes</dt>
              <dd>{placement.notes}</dd>
            </>
          )}
          {placement.updatedAt && (
            <>
              <dt>Last synced change</dt>
              <dd>{formatMoment(placement.updatedAt)}</dd>
            </>
          )}
        </dl>
      </section>

      {canChange && placement.sync !== 'conflict' && placement.sync !== 'failed' && (
        <Actions placement={placement} />
      )}
    </div>
  );
}

function Actions({ placement }: { placement: LocalPlacement }) {
  const { store } = useData();
  const navigate = useNavigate();
  const fieldId = useId();
  const [collecting, setCollecting] = useState(false);
  const [collectedOn, setCollectedOn] = useState(todayInNz());
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const collect = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await store.recordCollection(placement.id, collectedOn);
      setCollecting(false);
    } catch (err) {
      if (err instanceof PlacementInputError) {
        setError(err.message);
      } else {
        console.error(err);
        setError("This phone couldn't save that. Free up some storage space, then try again.");
      }
    }
  };

  const remove = async () => {
    try {
      await store.remove(placement.id);
      navigate('/hives', { replace: true });
    } catch (err) {
      console.error(err);
      setConfirmRemove(false);
      setError("This phone couldn't save that. Free up some storage space, then try again.");
    }
  };

  return (
    <section className="stack" aria-label="Actions">
      {collecting ? (
        <form className="card stack form" onSubmit={(e) => void collect(e)}>
          <div className="field">
            <label htmlFor={`${fieldId}-collected`}>Collected on</label>
            <input
              id={`${fieldId}-collected`}
              type="date"
              min={placement.placedOn}
              value={collectedOn}
              onChange={(e) => setCollectedOn(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${fieldId}-error` : undefined}
            />
            {error && (
              <p className="error" id={`${fieldId}-error`}>
                <WarningIcon size={20} /> {error}
              </p>
            )}
          </div>
          <div className="actions">
            <button className="btn btn-primary" type="submit">
              Save collection
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setCollecting(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          {error && (
            <p className="alert alert-danger" role="alert">
              <WarningIcon /> {error}
            </p>
          )}
          {!placement.collectedOn && (
            <button className="btn btn-primary" type="button" onClick={() => setCollecting(true)}>
              Record collection
            </button>
          )}
          <Link className="btn btn-secondary" to={`/hives/${placement.id}/edit`}>
            Edit
          </Link>
          <button
            className="btn btn-destructive"
            type="button"
            onClick={() => setConfirmRemove(true)}
          >
            Remove (entered by mistake)
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirmRemove}
        title="Remove this placement?"
        confirmLabel="Remove placement"
        onConfirm={() => void remove()}
        onCancel={() => setConfirmRemove(false)}
      >
        <p>
          Only remove a placement that was entered by mistake. To record that the hives came out,
          use Record collection instead.
        </p>
      </ConfirmDialog>
    </section>
  );
}

const FIELDS = [
  ['hiveCount', 'Hives'],
  ['placedOn', 'Placed'],
  ['removeBy', 'Remove by'],
  ['collectedOn', 'Collected'],
  ['notes', 'Notes'],
] as const;

function ConflictPanel({
  placement,
  orchards,
}: {
  placement: LocalPlacement;
  orchards: OrchardDto[] | undefined;
}) {
  const { store, syncNow } = useData();
  const server = placement.serverCopy;
  const goneOnServer = Boolean(server?.deletedAt);
  const blockOf = (blockId: string) => placeName(orchards, placement.orchardId, blockId).block;
  const show = (field: (typeof FIELDS)[number][0], value: unknown) =>
    value === null || value === '' || value === undefined
      ? '—'
      : field.endsWith('On') || field === 'removeBy'
        ? formatDay(String(value))
        : String(value);

  return (
    <section className="card stack alert-danger-card" aria-labelledby="conflict-heading">
      <h2 id="conflict-heading" className="alert alert-danger">
        <WarningIcon /> Someone else changed this placement too
      </h2>
      {placement.removing ? (
        <p>
          You removed this placement, but someone changed it on HiveSync first. Keep HiveSync's
          version to undo your removal, or remove it again.
        </p>
      ) : goneOnServer ? (
        <p>
          This placement was removed on HiveSync while you were changing it, so your change can't be
          applied. Keep HiveSync's version to clear it from this phone.
        </p>
      ) : (
        <p>Your change is paused. Compare the two versions and choose which one to keep.</p>
      )}
      {server && !placement.removing && !goneOnServer && (
        <table className="compare">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Your change</th>
              <th scope="col">On HiveSync now</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Block</th>
              <td className={placement.blockId !== server.blockId ? 'changed' : undefined}>
                {blockOf(placement.blockId)}
              </td>
              <td>{blockOf(server.blockId)}</td>
            </tr>
            {FIELDS.map(([field, label]) => {
              const mine = placement[field];
              const theirs = server[field];
              return (
                <tr key={field}>
                  <th scope="row">{label}</th>
                  <td className={mine !== theirs ? 'changed' : undefined}>{show(field, mine)}</td>
                  <td>{show(field, theirs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="actions">
        <button
          className="btn btn-secondary"
          type="button"
          onClick={() => void store.keepServerVersion(placement.id).then(syncNow)}
        >
          Keep HiveSync's version
        </button>
        {!goneOnServer && (
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void store.reapply(placement.id).then(syncNow)}
          >
            {placement.removing ? 'Remove it again' : 'Apply my change again'}
          </button>
        )}
      </div>
    </section>
  );
}

function FailedPanel({ placement }: { placement: LocalPlacement }) {
  const { store } = useData();
  const navigate = useNavigate();
  return (
    <section className="card stack" aria-labelledby="failed-heading">
      <h2 id="failed-heading" className="alert alert-danger">
        <WarningIcon /> This change couldn't be saved
      </h2>
      <p>{placement.problem ?? 'HiveSync refused this change.'}</p>
      <div className="actions">
        <button
          className="btn btn-destructive"
          type="button"
          onClick={() =>
            void store.discard(placement.id).then(() => navigate('/hives', { replace: true }))
          }
        >
          Discard my change
        </button>
      </div>
    </section>
  );
}
