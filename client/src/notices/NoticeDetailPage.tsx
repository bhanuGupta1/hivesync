import type { NoticeContent, NoticeDto, OrchardDto } from '@hivesync/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { useOrchards } from '../data/DataProvider';
import { EmptyState } from '../pages/EmptyState';
import { formatMoment, placeName } from '../placements/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { CheckIcon, WarningIcon } from '../ui/icons';
import { useMissingNotice, useNoticeAction, useNoticeRefresh, useNotices } from './hooks';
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
  const notice = snapshot?.notices.find((n) => n.id === id);
  const fetching = useMissingNotice(id, snapshot !== undefined && !notice);

  if (snapshot === undefined || fetching) return <p role="status">Loading spray notice…</p>;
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
          ← All spray notices
        </Link>
      </p>
      <div className="stack-sm">
        <div className="page-head">
          <h1>
            {place.block} · {place.orchard}
          </h1>
          <NoticeBadge notice={notice} beekeeper={beekeeper} />
        </div>
        <p className="meta">
          {notice.currentRevision ? `Revision ${notice.currentRevision}` : 'Not sent yet'}
          {offline && snapshot && ` · Offline, last checked ${formatMoment(snapshot.fetchedAt)}`}
        </p>
      </div>

      {refreshError && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {refreshError}
        </p>
      )}
      {notice.state === 'cancelled' && (
        <p className="alert alert-warn">
          <WarningIcon /> This spray was cancelled
          {notice.cancelledAt ? ` on ${formatMoment(notice.cancelledAt)}` : ''}. Nothing needs to be
          done with the hives for it.
        </p>
      )}
      {previous && changed.length > 0 && notice.state === 'published' && (
        <section className="card stack-sm" aria-labelledby="changed-heading">
          <h2 id="changed-heading">Changed since revision {previous.number}</h2>
          <table className="compare">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Was</th>
                <th scope="col">Now</th>
              </tr>
            </thead>
            <tbody>
              {changed.map(([field, label]) => (
                <tr key={field}>
                  <th scope="row">{label}</th>
                  <td>{show(field, previous)}</td>
                  <td className="changed">{show(field, notice.current)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card stack" aria-label="Spray plan">
        <dl className="detail-grid">
          <dt>Product</dt>
          <dd>{notice.current.product}</dd>
          <dt>Starts</dt>
          <dd>{formatNzDateTime(notice.current.plannedStart)}</dd>
          <dt>Finishes</dt>
          <dd>{formatNzDateTime(notice.current.plannedEnd)}</dd>
          <dt>Block</dt>
          <dd>
            {place.block}
            {place.blockName && ` · ${place.blockName}`}
          </dd>
          <dt>Bee precautions</dt>
          <dd className="notice-precautions">{notice.current.beePrecautions}</dd>
          <dt>Sent to</dt>
          <dd>{recipient}</dd>
        </dl>
      </section>

      {notice.state === 'published' && (
        <Acknowledgement notice={notice} beekeeper={beekeeper} recipient={recipient} />
      )}
      {!beekeeper && notice.state !== 'cancelled' && (
        <ManagerActions notice={notice} orchard={orchard} />
      )}

      <section className="card stack-sm" aria-labelledby="history-heading">
        <h2 id="history-heading">History</h2>
        <ol className="history">
          {notice.history.map((h, i) => (
            <li key={i}>
              <strong>
                {HISTORY_LABELS[h.type]}
                {h.revision ? ` (revision ${h.revision})` : ''}
              </strong>{' '}
              <span className="meta">
                · {h.userName} · <time dateTime={h.at}>{formatNzDateTime(h.at)}</time>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Acknowledgement({
  notice,
  beekeeper,
  recipient,
}: {
  notice: NoticeDto;
  beekeeper: boolean;
  recipient: string;
}) {
  const { busy, error, run, api } = useNoticeAction();
  const ack = notice.acknowledgements.find((a) => a.revision === notice.currentRevision);

  if (ack) {
    return (
      <p className="alert alert-ok" role="status">
        <CheckIcon /> Acknowledged by {ack.userName}, {formatNzDateTime(ack.at)}
      </p>
    );
  }
  if (!beekeeper) {
    return (
      <p className="alert alert-warn" role="status">
        <WarningIcon /> {recipient} hasn't acknowledged revision {notice.currentRevision} yet.
      </p>
    );
  }
  return (
    <section className="card stack" aria-labelledby="ack-heading">
      <h2 id="ack-heading">Acknowledge this spray plan</h2>
      <p>
        Read the times and bee precautions, then acknowledge so the orchard knows your business has
        seen revision {notice.currentRevision}.
      </p>
      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}
      <div className="actions">
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy}
          onClick={() => void run(() => api.acknowledge(notice.id, notice.currentRevision!))}
        >
          <CheckIcon /> {busy ? 'Acknowledging…' : 'Acknowledge'}
        </button>
      </div>
    </section>
  );
}

function ManagerActions({ notice, orchard }: { notice: NoticeDto; orchard?: OrchardDto }) {
  const { busy, error, run, api } = useNoticeAction();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null);
  const draft = notice.state === 'draft';

  const cancelSpray = async () => {
    await run(() => api.cancel(notice.id, notice.version));
    setConfirm(null);
  };
  const deleteDraft = async () => {
    if (await run(() => api.remove(notice.id, notice.version), notice.id)) {
      navigate('/notices', { replace: true });
    } else {
      setConfirm(null);
    }
  };

  return (
    <section className="stack" aria-label="Actions">
      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}
      <div className="actions">
        {draft ? (
          <>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void run(() => api.publish(notice.id, notice.version))}
            >
              {busy ? 'Sending…' : 'Send to beekeepers'}
            </button>
            <Link className="btn btn-secondary" to={`/notices/${notice.id}/edit`}>
              Edit draft
            </Link>
            <button
              className="btn btn-destructive"
              type="button"
              disabled={busy}
              onClick={() => setConfirm('delete')}
            >
              Delete draft
            </button>
          </>
        ) : (
          <>
            <Link className="btn btn-secondary" to={`/notices/${notice.id}/edit`}>
              Revise
            </Link>
            <button
              className="btn btn-destructive"
              type="button"
              disabled={busy}
              onClick={() => setConfirm('cancel')}
            >
              Cancel spray
            </button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm === 'cancel'}
        title="Cancel this spray?"
        confirmLabel="Cancel spray"
        busy={busy}
        onConfirm={() => void cancelSpray()}
        onCancel={() => setConfirm(null)}
      >
        <p>
          The beekeepers on {orchard?.name ?? 'this orchard'} are told the spray is off. The notice
          stays in the history.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'delete'}
        title="Delete this draft?"
        confirmLabel="Delete draft"
        busy={busy}
        onConfirm={() => void deleteDraft()}
        onCancel={() => setConfirm(null)}
      >
        <p>It was never sent, so no beekeeper has seen it.</p>
      </ConfirmDialog>
    </section>
  );
}
