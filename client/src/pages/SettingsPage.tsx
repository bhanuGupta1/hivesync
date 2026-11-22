import { useState } from 'react';
import { ApiRequestError, NetworkError } from '../api/http';
import { useAuth, useUser } from '../auth/AuthContext';
import { useData, useSyncSummary } from '../data/DataProvider';
import { disablePush } from '../push/push';
import { NotificationsSetting } from '../push/NotificationsSetting';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SignOutIcon, WarningIcon } from '../ui/icons';
import '../placements/placements.css';

/** The signed-in account and sign-out (which also clears this user's data from the device). */
export function SettingsPage() {
  const user = useUser();
  const { signOut, client, ensureConfirmed } = useAuth();
  const { erase } = useData();
  const { pending, conflicts, failed } = useSyncSummary();
  const unsynced = pending + conflicts + failed;
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      // Stop this device's notifications while the session can still tell the server. The browser
      // side goes even without signal, and the server forgets an endpoint the first time it fails.
      await ensureConfirmed();
      await disablePush(client).catch(() => {});
      // Saved data is only erased after the server has ended the session.
      await signOut(erase);
    } catch (err) {
      setError(
        err instanceof NetworkError
          ? 'You need a connection to sign out, so your session can be ended on the server. Nothing was deleted.'
          : err instanceof ApiRequestError
            ? err.message
            : 'Sign-out failed. Please try again.',
      );
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="stack-lg">
      <h1>Settings</h1>
      <section className="card stack-sm" aria-labelledby="account-heading">
        <h2 id="account-heading">Your account</h2>
        <p>{user.name}</p>
        <p className="meta">{user.email}</p>
        <p className="meta">
          {user.role === 'beekeeper' ? 'Beekeeper' : 'Orchard manager'}, {user.businessName}
        </p>
      </section>
      <NotificationsSetting />
      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}
      <button
        className="btn btn-secondary"
        type="button"
        disabled={busy}
        onClick={() => (unsynced > 0 ? setConfirming(true) : void doSignOut())}
      >
        <SignOutIcon /> {busy ? 'Signing out…' : 'Sign out'}
      </button>
      <ConfirmDialog
        open={confirming}
        title="Sign out and delete unsynced changes?"
        confirmLabel="Sign out and delete them"
        busy={busy}
        onConfirm={() => void doSignOut()}
        onCancel={() => setConfirming(false)}
      >
        <p>
          {unsynced === 1 ? '1 change on this phone has' : `${unsynced} changes on this phone have`}{' '}
          not reached HiveSync yet. Signing out deletes {unsynced === 1 ? 'it' : 'them'} from this
          phone.
        </p>
        <p>To keep {unsynced === 1 ? 'it' : 'them'}, cancel and sync first.</p>
      </ConfirmDialog>
    </div>
  );
}
