import { useOrchards, usePlacements, useSyncedAt } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { HiveIcon } from '../ui/icons';
import { daysBetween, formatDay, formatMoment, todayInNz } from './format';
import './placements.css';

/** Orchard managers: each block on their orchards and the hives currently placed on it. */
export function OrchardsPage() {
  const snapshot = useOrchards();
  const placements = usePlacements();
  const syncedAt = useSyncedAt();
  const today = todayInNz();

  if (snapshot === undefined || placements === undefined)
    return <p role="status">Loading orchards…</p>;
  if (!snapshot || snapshot.orchards.length === 0) {
    return (
      <EmptyState title="No orchards on this phone yet">
        Open HiveSync once with signal so it can download your orchards and the hives on them.
      </EmptyState>
    );
  }

  const active = placements.filter((p) => !p.collectedOn);

  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <h1>Orchards</h1>
        <p className="meta">
          Hives placed on your blocks{syncedAt ? ` · last checked ${formatMoment(syncedAt)}` : ''}
        </p>
      </div>
      {snapshot.orchards.map((orchard) => {
        const businessName = (id?: string) =>
          orchard.pollinators.find((b) => b.id === id)?.name ?? 'Pollination business';
        return (
          <section key={orchard.id} className="stack" aria-labelledby={`orchard-${orchard.id}`}>
            <div className="stack-sm">
              <h2 id={`orchard-${orchard.id}`}>{orchard.name}</h2>
              <p className="meta">
                {orchard.region} · Pollinators:{' '}
                {orchard.pollinators.map((b) => b.name).join(', ') || 'none assigned'}
              </p>
            </div>
            <ul className="placement-list" role="list">
              {orchard.blocks.map((block) => {
                const here = active.filter(
                  (p) => p.orchardId === orchard.id && p.blockId === block.id,
                );
                const hives = here.reduce((sum, p) => sum + p.hiveCount, 0);
                return (
                  <li key={block.id} className="card stack-sm">
                    <h3 className="placement-card-title">
                      {block.code} · {block.name}
                    </h3>
                    <p className="meta">
                      {block.variety} · {block.hectares} ha
                    </p>
                    <p className="placement-card-count">
                      <HiveIcon size={28} />
                      <span>
                        {hives}{' '}
                        <span className="placement-card-unit">
                          {hives === 1 ? 'hive' : 'hives'} in place
                        </span>
                      </span>
                    </p>
                    {here.length > 0 && (
                      <ul
                        className="stack-sm"
                        role="list"
                        style={{ margin: 0, padding: 0, listStyle: 'none' }}
                      >
                        {here.map((p) => {
                          const daysLeft = daysBetween(today, p.removeBy);
                          return (
                            <li key={p.id}>
                              <strong>{p.hiveCount}</strong> from{' '}
                              {businessName(p.pollinatorBusinessId)} · remove by{' '}
                              {formatDay(p.removeBy)}
                              {daysLeft <= 3 && (
                                <>
                                  {' '}
                                  <span
                                    className={`badge ${daysLeft < 0 ? 'badge-danger' : 'badge-warn'}`}
                                  >
                                    {daysLeft < 0
                                      ? 'Overdue'
                                      : daysLeft === 0
                                        ? 'Today'
                                        : `In ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`}
                                  </span>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
