import type { NoticeDto } from '@hivesync/shared';
import { Link } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { useOrchards } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { formatMoment } from '../placements/format';
import { PlusIcon, WarningIcon } from '../ui/icons';
import { useNoticeRefresh, useNotices } from './hooks';
import { NoticeCard } from './NoticeCard';
import '../placements/placements.css';

/**
 * Spray notices, grouped by what they need: beekeepers see what to acknowledge first; orchard
 * managers see their drafts, then what has been sent.
 */
export function NoticesPage() {
  const user = useUser();
  const beekeeper = user.role === 'beekeeper';
  const snapshot = useNotices();
  const orchards = useOrchards()?.orchards;
  const { offline, error } = useNoticeRefresh();

  if (snapshot === undefined) return <p role="status">Loading spray notices…</p>;

  const notices = [...(snapshot?.notices ?? [])].sort(
    (a, b) => Date.parse(a.current.plannedStart) - Date.parse(b.current.plannedStart),
  );
  const sent = notices.filter((n) => n.state === 'published');
  const cancelled = notices.filter((n) => n.state === 'cancelled');
  const groups: [string, NoticeDto[]][] = beekeeper
    ? [
        ['Needs your acknowledgement', sent.filter((n) => !n.acknowledged)],
        ['Acknowledged', sent.filter((n) => n.acknowledged)],
        ['Cancelled', cancelled],
      ]
    : [
        ['Drafts', notices.filter((n) => n.state === 'draft')],
        ['Sent to beekeepers', sent],
        ['Cancelled', cancelled],
      ];

  const checked = snapshot ? `last checked ${formatMoment(snapshot.fetchedAt)}` : null;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="stack-sm">
          <h1>Spray notices</h1>
          <p className="meta" role="status">
            {offline
              ? checked
                ? `Offline · ${checked}`
                : 'Offline · open HiveSync with signal to download spray notices'
              : checked && `Up to date · ${checked}`}
          </p>
        </div>
        {!beekeeper && (
          <Link className="btn btn-primary" to="/notices/new">
            <PlusIcon /> New spray notice
          </Link>
        )}
      </div>

      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}

      {notices.length === 0 ? (
        <EmptyState title="No spray notices yet">
          {beekeeper
            ? 'When an orchard manager plans a spray on a block where you have hives, it appears here.'
            : 'Plan a spray to tell the beekeepers on that orchard at least 24 hours before it starts.'}
        </EmptyState>
      ) : (
        groups
          .filter(([, items]) => items.length > 0)
          .map(([title, items], i) => (
            <section key={title} className="stack" aria-labelledby={`notice-group-${i}`}>
              <h2 id={`notice-group-${i}`}>
                {title} <span className="meta">({items.length})</span>
              </h2>
              <ul className="placement-list" role="list">
                {items.map((n) => (
                  <li key={n.id}>
                    <NoticeCard notice={n} orchards={orchards} beekeeper={beekeeper} />
                  </li>
                ))}
              </ul>
            </section>
          ))
      )}
    </div>
  );
}
