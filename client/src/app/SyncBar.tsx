import { useAuth } from '../auth/AuthContext';
import { CloudCheckIcon, CloudClockIcon, WarningIcon } from '../ui/icons';
import { useOnline } from './useOnline';

export interface SyncSummary {
  /** Changes saved on this phone and not yet accepted by the server. */
  pending: number;
  /** Changes paused because someone else changed the same record. */
  conflicts: number;
}

/**
 * The always-visible strip under the header. Offline is shown calmly, as normal, using the exact
 * sync words from DESIGN.md.
 */
export function SyncBar({ summary = { pending: 0, conflicts: 0 } }: { summary?: SyncSummary }) {
  const online = useOnline();
  const { state, refresh } = useAuth();
  const unconfirmed = state.status === 'signedIn' && !state.confirmed;
  const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;

  let tone: 'ok' | 'warn' | 'danger' = 'ok';
  let icon = <CloudCheckIcon />;
  let text = 'Everything synced';

  if (summary.conflicts > 0) {
    tone = 'danger';
    icon = <WarningIcon />;
    text = `${summary.conflicts === 1 ? '1 change needs' : `${summary.conflicts} changes need`} your decision`;
  } else if (!online || unconfirmed) {
    tone = 'warn';
    icon = <CloudClockIcon />;
    text =
      summary.pending > 0
        ? `Offline · ${changes(summary.pending)} saved on this phone`
        : 'Offline · showing what was saved on this phone';
  } else if (summary.pending > 0) {
    tone = 'warn';
    icon = <CloudClockIcon />;
    text = `Syncing ${changes(summary.pending)}…`;
  }

  return (
    <div className={`syncbar syncbar-${tone}`}>
      <p className="syncbar-text" role="status" aria-live="polite">
        {icon}
        <span>{text}</span>
      </p>
      {online && unconfirmed && (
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
