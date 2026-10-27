import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useOrchards, usePlacements, useSyncedAt } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { PlusIcon } from '../ui/icons';
import { formatMoment, todayInNz } from './format';
import { PlacementCard } from './PlacementCard';
import './placements.css';

type Show = 'active' | 'collected' | 'all';

/** The beekeeper's placements: anything needing a decision first, then the filtered list. */
export function HivesPage() {
  const placements = usePlacements();
  const snapshot = useOrchards();
  const syncedAt = useSyncedAt();
  const [orchardId, setOrchardId] = useState('');
  const [show, setShow] = useState<Show>('active');
  const filterId = useId();
  const today = todayInNz();
  const orchards = snapshot?.orchards;

  if (placements === undefined) return <p role="status">Loading placements…</p>;

  const attention = placements.filter((p) => p.sync === 'conflict' || p.sync === 'failed');
  const listed = placements.filter(
    (p) =>
      !attention.includes(p) &&
      (!orchardId || p.orchardId === orchardId) &&
      (show === 'all' || (show === 'active' ? !p.collectedOn : !!p.collectedOn)),
  );
  const activeHives = placements
    .filter((p) => !p.collectedOn)
    .reduce((sum, p) => sum + p.hiveCount, 0);

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="stack-sm">
          <h1>Hives</h1>
          <p className="meta">
            {activeHives} {activeHives === 1 ? 'hive' : 'hives'} placed
            {syncedAt ? ` · last checked ${formatMoment(syncedAt)}` : ''}
          </p>
        </div>
        <Link to="/hives/new" className="btn btn-primary">
          <PlusIcon /> Add placement
        </Link>
      </div>

      {attention.length > 0 && (
        <section className="stack" aria-labelledby="attention-heading">
          <h2 id="attention-heading">Needs your decision</h2>
          <ul className="placement-list" role="list">
            {attention.map((p) => (
              <li key={p.id}>
                <PlacementCard
                  placement={p}
                  orchards={orchards}
                  today={today}
                  to={`/hives/${p.id}`}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stack" aria-labelledby="list-heading">
        <h2 id="list-heading" className="visually-hidden">
          Placements
        </h2>
        <div className="filters">
          <div className="field">
            <label htmlFor={`${filterId}-orchard`}>Orchard</label>
            <select
              id={`${filterId}-orchard`}
              value={orchardId}
              onChange={(e) => setOrchardId(e.target.value)}
            >
              <option value="">All orchards</option>
              {orchards?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="segmented">
            <legend>Show</legend>
            {(['active', 'collected', 'all'] as const).map((value) => (
              <label key={value} className="segmented-option">
                <input
                  type="radio"
                  name={`${filterId}-show`}
                  value={value}
                  checked={show === value}
                  onChange={() => setShow(value)}
                />
                <span>
                  {value === 'active' ? 'In place' : value === 'collected' ? 'Collected' : 'All'}
                </span>
              </label>
            ))}
          </fieldset>
        </div>

        {listed.length === 0 ? (
          <EmptyState
            title={placements.length === 0 ? 'No placements yet' : 'Nothing matches these filters'}
            action={
              placements.length === 0 ? (
                <Link to="/hives/new" className="btn btn-primary">
                  <PlusIcon /> Add your first placement
                </Link>
              ) : undefined
            }
          >
            {placements.length === 0
              ? 'Record where your hives are placed, block by block. It works without signal too.'
              : 'Try another orchard, or show all placements.'}
          </EmptyState>
        ) : (
          <ul className="placement-list" role="list">
            {listed.map((p) => (
              <li key={p.id}>
                <PlacementCard
                  placement={p}
                  orchards={orchards}
                  today={today}
                  to={`/hives/${p.id}`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
