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
