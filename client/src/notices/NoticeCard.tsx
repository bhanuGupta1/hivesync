import type { NoticeDto, OrchardDto } from '@hivesync/shared';
import { Link } from 'react-router';
import { placeName } from '../placements/format';
import { CheckIcon, DropletIcon, WarningIcon } from '../ui/icons';
import { formatNzDateTime } from './nzTime';
import './notices.css';

/** Where a notice is in its life, as icon + word + colour; the wording depends on who is looking. */
export function NoticeBadge({ notice, beekeeper }: { notice: NoticeDto; beekeeper: boolean }) {
  if (notice.state === 'draft') {
    return (
      <span className="badge badge-neutral">
        <DropletIcon size={16} />
        Draft, not sent
      </span>
    );
  }
  if (notice.state === 'cancelled') {
    return (
      <span className="badge badge-neutral">
        <DropletIcon size={16} />
        Spray cancelled
      </span>
    );
  }
  if (notice.acknowledged) {
    return (
      <span className="badge badge-ok">
        <CheckIcon size={16} />
        Acknowledged
      </span>
    );
  }
  return (
    <span className="badge badge-warn">
      <WarningIcon size={16} />
      {beekeeper ? 'Needs acknowledging' : 'Not acknowledged yet'}
    </span>
  );
}

/** A notice in a list: block and orchard as the title, the product, then the spray window. */
export function NoticeCard({
  notice,
  orchards,
  beekeeper,
}: {
  notice: NoticeDto;
  orchards: OrchardDto[] | undefined;
  beekeeper: boolean;
}) {
  const place = placeName(orchards, notice.orchardId, notice.current.blockId);
  return (
    <Link to={`/notices/${notice.id}`} className="card placement-card placement-card-link">
      <div className="placement-card-head">
        <h3 className="placement-card-title">
          {place.block} · {place.orchard}
        </h3>
        <NoticeBadge notice={notice} beekeeper={beekeeper} />
      </div>
      <p className="notice-product">
        <DropletIcon size={24} />
        <span>{notice.current.product}</span>
      </p>
      <p className="meta">
        {formatNzDateTime(notice.current.plannedStart)} to{' '}
        {formatNzDateTime(notice.current.plannedEnd)}
        {notice.currentRevision && notice.currentRevision > 1
          ? ` · Revision ${notice.currentRevision}`
          : ''}
      </p>
    </Link>
  );
}
