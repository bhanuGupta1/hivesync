import type { SyncState } from '../data/placementCommands';
import { CloudCheckIcon, CloudClockIcon, WarningIcon } from '../ui/icons';

const BADGES: Record<SyncState, { tone: string; icon: typeof CloudCheckIcon; label: string }> = {
  synced: { tone: 'badge-ok', icon: CloudCheckIcon, label: 'Synced' },
  pending: { tone: 'badge-warn', icon: CloudClockIcon, label: 'Saved on this phone' },
  conflict: { tone: 'badge-danger', icon: WarningIcon, label: 'Conflict: review' },
  failed: { tone: 'badge-danger', icon: WarningIcon, label: "Couldn't save" },
};

/** The sync state of one placement, as icon + word + colour (never colour alone). */
export function SyncBadge({ state }: { state: SyncState }) {
  const { tone, icon: Icon, label } = BADGES[state];
  return (
    <span className={`badge ${tone}`}>
      <Icon size={16} />
      {label}
    </span>
  );
}
