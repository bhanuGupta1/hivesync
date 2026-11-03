import { useEffect, useState } from 'react';
import { NetworkError } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import { WarningIcon } from '../ui/icons';
import { disablePush, enablePush, pushState, type PushState } from './push';

const EXPLAIN: Record<PushState, string> = {
  unsupported:
    "This browser can't show HiveSync notifications. On an iPhone, add HiveSync to the Home Screen first.",
  blocked:
    'Notifications are blocked for HiveSync. Allow them in your browser or phone settings, then come back here.',
  off: 'Get told on this device when a spray is planned, changed or cancelled near your hives, or when hives arrive on your blocks.',
  on: 'This device is told about new, changed and cancelled sprays and hive movements. Lock-screen messages never include spray details.',
};

/** Turns notifications on or off for this device; permission is only asked from the button. */
export function NotificationsSetting() {
  const { client, ensureConfirmed } = useAuth();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void pushState().then(
      (s) => active && setState(s),
      () => active && setState('unsupported'),
    );
    return () => {
      active = false;
    };
  }, []);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await ensureConfirmed();
      if (state === 'on') {
        await disablePush(client);
        setState('off');
      } else {
        setState(await enablePush(client));
      }
    } catch (err) {
      if (!(err instanceof NetworkError)) console.error(err);
      setError(
        err instanceof NetworkError
          ? 'You need a connection to change notifications.'
          : err instanceof Error
            ? err.message
            : 'Notifications could not be changed. Please try again.',
      );
      setState(await pushState().catch(() => 'unsupported' as const));
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  return (
    <section className="card stack-sm" aria-labelledby="notifications-heading">
      <h2 id="notifications-heading">Notifications</h2>
      <p className="meta">{EXPLAIN[state]}</p>
      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}
      {(state === 'on' || state === 'off') && (
        <div className="actions">
          <button
            className={state === 'on' ? 'btn btn-secondary' : 'btn btn-primary'}
            type="button"
            disabled={busy}
            onClick={() => void toggle()}
          >
            {busy
              ? 'Saving…'
              : state === 'on'
                ? 'Turn off notifications on this device'
                : 'Turn on notifications'}
          </button>
        </div>
      )}
    </section>
  );
}
