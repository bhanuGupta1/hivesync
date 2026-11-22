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
