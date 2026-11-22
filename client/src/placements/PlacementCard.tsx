import type { OrchardDto } from '@hivesync/shared';
import { Link } from 'react-router';
import type { LocalPlacement } from '../data/placementCommands';
import { HiveIcon } from '../ui/icons';
import { daysBetween, formatDay, placeName } from './format';
import { SyncBadge } from './SyncBadge';

/** A placement in a list: block and orchard as the title, the hive count large, dates beneath. */
export function PlacementCard({
  placement: p,
  orchards,
  today,
  to,
}: {
  placement: LocalPlacement;
  orchards: OrchardDto[] | undefined;
  today: string;
  to?: string;
}) {
  const place = placeName(orchards, p.orchardId, p.blockId);
  const daysLeft = daysBetween(today, p.removeBy);
  const body = (
    <>
      <div className="placement-card-head">
        <h3 className="placement-card-title">
          {place.block} · {place.orchard}
        </h3>
        <SyncBadge state={p.sync} />
      </div>
      <p className="placement-card-count">
        <HiveIcon size={28} />
        <span>
          {p.hiveCount}{' '}
          <span className="placement-card-unit">{p.hiveCount === 1 ? 'hive' : 'hives'}</span>
        </span>
      </p>
      <p className="meta">
        Placed {formatDay(p.placedOn)}
        {p.collectedOn
          ? ` · Collected ${formatDay(p.collectedOn)}`
          : ` · Remove by ${formatDay(p.removeBy)}`}
      </p>
      {!p.collectedOn && daysLeft <= 3 && (
        <p className={`badge ${daysLeft < 0 ? 'badge-danger' : 'badge-warn'}`}>
          {daysLeft < 0
            ? `Remove-by date passed ${-daysLeft} ${-daysLeft === 1 ? 'day' : 'days'} ago`
            : daysLeft === 0
              ? 'Remove today'
              : `Remove in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`}
        </p>
      )}
    </>
  );
  return to ? (
    <Link to={to} className="card placement-card placement-card-link">
      {body}
    </Link>
  ) : (
    <div className="card placement-card">{body}</div>
  );
}
