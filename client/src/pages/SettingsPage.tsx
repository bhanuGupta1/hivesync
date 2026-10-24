import { useState } from 'react';
import { ApiRequestError, NetworkError } from '../api/http';
import { useAuth, useUser } from '../auth/AuthContext';
import { SignOutIcon, WarningIcon } from '../ui/icons';

/** The signed-in account and sign-out. */
export function SettingsPage() {
  const user = useUser();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOut();
    } catch (err) {
      setError(
        err instanceof NetworkError
          ? 'You need a connection to sign out, so your session can be ended on the server.'
          : err instanceof ApiRequestError
            ? err.message
            : 'Sign-out failed. Please try again.',
      );
      setBusy(false);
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
      {error && (
        <p className="alert alert-danger" role="alert">
          <WarningIcon /> {error}
        </p>
      )}
      <button
        className="btn btn-secondary"
        type="button"
        disabled={busy}
        onClick={() => void onSignOut()}
      >
        <SignOutIcon /> {busy ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}
