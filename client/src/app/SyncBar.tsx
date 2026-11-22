import { Link } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import type { SyncCounts } from '../data/PlacementStore';
import type { SyncStatus } from '../data/SyncEngine';
import { CloudCheckIcon, CloudClockIcon, WarningIcon } from '../ui/icons';
import { useOnline } from './useOnline';

export type SyncSummary = SyncCounts & { status: SyncStatus };

const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;

/**
 * The always-visible strip under the header. Offline is shown calmly, as normal, using the exact
 * sync words from DESIGN.md; anything needing a decision links straight to it.
 */
export function SyncBar({
  summary = { pending: 0, conflicts: 0, failed: 0, status: 'idle' },
  onSyncNow,
}: {
  summary?: SyncSummary;
  onSyncNow?: () => void;
}) {
  const online = useOnline();
  const { state, refresh } = useAuth();
  const unconfirmed = state.status === 'signedIn' && !state.confirmed;
  const { pending, conflicts, failed, status } = summary;

  let tone: 'ok' | 'warn' | 'danger' = 'ok';
  let icon = <CloudCheckIcon />;
  let text = 'Everything synced';
  let action: 'review' | 'sync' | 'reconnect' | null = null;

  if (conflicts > 0 || failed > 0) {
    tone = 'danger';
    icon = <WarningIcon />;
    const parts = [];
    if (conflicts > 0) {
      parts.push(
        `${conflicts === 1 ? '1 change needs' : `${conflicts} changes need`} your decision`,
      );
    }
    if (failed > 0)
      parts.push(`${failed === 1 ? '1 change' : `${failed} changes`} couldn't be saved`);
    text = parts.join(' · ');
    action = 'review';
  } else if (!online || unconfirmed || status === 'offline') {
    tone = 'warn';
    icon = <CloudClockIcon />;
    // Online but no answer (server down or busy) is not the same as no signal.
    const where = online ? "Can't reach HiveSync" : 'Offline';
    text =
      pending > 0
        ? `${where} · ${changes(pending)} saved on this phone`
        : `${where} · showing what was saved on this phone`;
    if (online && unconfirmed) action = 'reconnect';
    else if (online) action = 'sync';
  } else if (status === 'syncing' && pending > 0) {
    tone = 'warn';
    icon = <CloudClockIcon />;
    text = `Syncing ${changes(pending)}…`;
  } else if (pending > 0) {
    tone = 'warn';
    icon = <CloudClockIcon />;
    text = `${changes(pending)} saved on this phone`;
    action = 'sync';
  }

  return (
    <div className={`syncbar syncbar-${tone}`}>
      <p className="syncbar-text" role="status" aria-live="polite">
        {icon}
        <span>{text}</span>
      </p>
      {action === 'review' && (
        <Link className="btn btn-quiet syncbar-action" to="/hives">
          Review
        </Link>
      )}
      {action === 'sync' && onSyncNow && (
        <button className="btn btn-quiet syncbar-action" type="button" onClick={onSyncNow}>
          Sync now
        </button>
      )}
      {action === 'reconnect' && (
        // Opened from the cached profile and the server may be back: let the user check now.
        <button
          className="btn btn-quiet syncbar-action"
          type="button"
          onClick={() => void refresh()}
        >
          Reconnect
        </button>
      )}
    </div>
  );
}
