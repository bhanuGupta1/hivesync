import type { NoticeContent, NoticeDto, OrchardDto } from '@hivesync/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { useOrchards } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { formatMoment, placeName } from '../placements/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { CheckIcon, WarningIcon } from '../ui/icons';
import { useNoticeAction, useNoticeRefresh, useNotices } from './hooks';
import { NoticeBadge } from './NoticeCard';
import { formatNzDateTime } from './nzTime';
import '../placements/placements.css';
import './notices.css';

const FIELDS: [keyof NoticeContent, string][] = [
  ['blockId', 'Block'],
  ['product', 'Product'],
  ['plannedStart', 'Starts'],
  ['plannedEnd', 'Finishes'],
  ['beePrecautions', 'Bee precautions'],
];

const HISTORY_LABELS: Record<NoticeDto['history'][number]['type'], string> = {
  created: 'Draft created',
  published: 'Sent to beekeepers',
  revised: 'Plan revised',
  acknowledged: 'Acknowledged',
  cancelled: 'Spray cancelled',
};

/** One spray notice: the plan, who has acknowledged it, its history and the actions for this role. */
export function NoticeDetailPage() {
  const { id = '' } = useParams();
  const user = useUser();
  const snapshot = useNotices();
  const orchards = useOrchards()?.orchards;
  const { offline, error: refreshError } = useNoticeRefresh();

  if (snapshot === undefined) return <p role="status">Loading spray notice…</p>;
  const notice = snapshot?.notices.find((n) => n.id === id);
  if (!notice) {
    return (
      <EmptyState
        title="Spray notice not found"
        action={
          <Link className="btn btn-primary" to="/notices">
            Back to spray notices
          </Link>
        }
      >
        It may have been deleted, or it hasn't downloaded to this device yet.
      </EmptyState>
    );
  }

  const beekeeper = user.role === 'beekeeper';
  const place = placeName(orchards, notice.orchardId, notice.current.blockId);
  const orchard = orchards?.find((o) => o.id === notice.orchardId);
  const recipient =
    orchard?.pollinators.find((p) => p.id === notice.recipientBusinessId)?.name ??
    'the pollination business';
  const show = (field: keyof NoticeContent, content: NoticeContent) =>
    field === 'blockId'
      ? placeName(orchards, notice.orchardId, content.blockId).block
      : field === 'plannedStart' || field === 'plannedEnd'
        ? formatNzDateTime(content[field])
        : content[field];
  const previous =
    notice.currentRevision && notice.currentRevision > 1
      ? notice.revisions.find((r) => r.number === notice.currentRevision! - 1)
      : undefined;
  const changed = previous
    ? FIELDS.filter(([k]) => show(k, previous) !== show(k, notice.current))
    : [];

  return (
    <div className="stack-lg">
      <p>
        <Link className="btn btn-quiet back-link" to="/notices">
