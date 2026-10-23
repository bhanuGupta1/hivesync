import type { SessionDto } from '@hivesync/shared';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { LoginOptions } from '../api/auth';
import { ApiRequestError, NetworkError } from '../api/http';
import { HexagonIcon, WarningIcon } from '../ui/icons';
import { useAuth } from './AuthContext';
import { loadGoogleIdentity as defaultLoadGoogle, type GoogleId } from './googleIdentity';
import './signIn.css';

/** Seeded demo accounts (see server/src/seed). Shown only when the server allows dev sign-in. */
const DEMO_ACCOUNTS = [
  { email: 'aroha@kauri.test', name: 'Aroha Ngata', role: 'Beekeeper, Kauri Pollination' },
  { email: 'sam@pukehina.test', name: 'Sam Patel', role: 'Beekeeper, Pukehina Apiaries' },
  { email: 'grant@tepukegold.test', name: 'Grant Mitchell', role: 'Orchard manager, Te Puke Gold' },
  {
    email: 'lisa@pongakawa.test',
    name: 'Lisa Chen',
    role: 'Orchard manager, Pongakawa Orchard Co',
  },
];

/** Google's button accepts 200-400px; it is sized to the space available up to 320px. */
const GOOGLE_MIN_WIDTH = 200;
const GOOGLE_MAX_WIDTH = 320;

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; options: LoginOptions }
  | { kind: 'offline' }
  | { kind: 'failed'; message: string };

/**
 * Sign-in with Google (and demo accounts in development). Each attempt uses the nonce from the
 * most recent /auth/nonce call; anything left over from an earlier attempt is ignored.
 */
export function SignInPage({
  loadGoogle = defaultLoadGoogle,
}: {
  loadGoogle?: () => Promise<GoogleId>;
}) {
  const { acceptSession, api } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [googleRetry, setGoogleRetry] = useState(0);
  const googleButton = useRef<HTMLDivElement>(null);
  const optionsRequest = useRef(0);
  // Only one nonce request may run at a time: each response sets the login cookie, so two in
  // flight (StrictMode's double mount, a quick retry) could leave a cookie that matches neither.
  const pendingOptions = useRef<Promise<LoginOptions> | null>(null);
  // Synchronous guard: a second click or a late Google callback can't start another attempt.
  const attempting = useRef(false);

  // The server clears the login cookie after every try, so each attempt needs a fresh nonce.
  const loadOptions = useCallback(async () => {
    const request = ++optionsRequest.current;
    setLoad({ kind: 'loading' });
    try {
      pendingOptions.current ??= api.loginOptions().finally(() => {
        pendingOptions.current = null;
      });
      const options = await pendingOptions.current;
      if (request === optionsRequest.current) setLoad({ kind: 'ready', options });
    } catch (err) {
      if (request !== optionsRequest.current) return;
      setLoad(
        err instanceof NetworkError
          ? { kind: 'offline' }
          : { kind: 'failed', message: messageFor(err) },
      );
    }
  }, [api]);

  useEffect(() => {
    // The state updates happen after the request resolves, not synchronously in the effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadOptions();
    return () => {
      optionsRequest.current += 1;
    };
  }, [loadOptions]);

  const attempt = useCallback(
    async (signIn: () => Promise<SessionDto>) => {
      if (attempting.current) return;
      attempting.current = true;
      setBusy(true);
      setError(null);
      try {
        acceptSession(await signIn());
      } catch (err) {
        setError(messageFor(err));
        await loadOptions();
      } finally {
        attempting.current = false;
        setBusy(false);
      }
    },
    [acceptSession, loadOptions],
  );

  const options = load.kind === 'ready' ? load.options : null;
  useEffect(() => {
    const target = googleButton.current;
    if (!options?.googleClientId || !target) return;
    let current = true;
    let resize: ResizeObserver | undefined;
    loadGoogle()
      .then((google) => {
        if (!current) return;
        google.initialize({
          client_id: options.googleClientId!,
          nonce: options.nonce,
          // A button rendered for an older nonce must never complete a sign-in.
          callback: ({ credential }) => {
            if (current) void attempt(() => api.signInWithGoogle(credential));
          },
        });
        let renderedWidth = 0;
        const render = () => {
          const available = Math.round(target.getBoundingClientRect().width) || GOOGLE_MAX_WIDTH;
          const width = Math.max(GOOGLE_MIN_WIDTH, Math.min(GOOGLE_MAX_WIDTH, available));
          if (!current || width === renderedWidth) return;
          renderedWidth = width;
          target.replaceChildren();
          google.renderButton(target, {
            type: 'standard',
            theme: 'outline',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            width,
          });
        };
        render();
        // Re-render (without re-initialising Google) when the panel narrows or widens.
        if (typeof ResizeObserver !== 'undefined') {
          resize = new ResizeObserver(render);
          resize.observe(target);
        }
      })
      .catch((err: Error) => current && setError(err.message));
    return () => {
      current = false;
      resize?.disconnect();
      target.replaceChildren();
    };
  }, [api, attempt, loadGoogle, options, googleRetry]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (address) void attempt(() => api.devSignIn(address));
  };

  return (
    <main className="signin" id="main">
      <div className="signin-panel stack-lg">
        <div className="signin-brand">
          <HexagonIcon size={40} className="signin-mark" />
          <div>
            <h1>HiveSync</h1>
            <p className="meta">
              Hive placements and spray notices, shared between beekeepers and orchards.
            </p>
          </div>
        </div>

        {error && (
          <div className="alert alert-danger" role="alert">
            <WarningIcon />
            <div className="stack-sm">
              <p>{error}</p>
              {options?.googleClientId && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => setGoogleRetry((n) => n + 1)}
                >
                  Reload Google sign-in
                </button>
              )}
            </div>
          </div>
        )}

        {load.kind === 'loading' && <p role="status">Getting sign-in ready…</p>}

        {(load.kind === 'offline' || load.kind === 'failed') && (
          <div className="alert alert-warn" role="status">
            <WarningIcon />
            <div className="stack-sm">
              <p>
                {load.kind === 'offline'
                  ? 'You need a connection to sign in the first time on this phone.'
                  : load.message}
              </p>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => void loadOptions()}
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {options?.googleClientId && (
          <section aria-labelledby="google-heading" className="stack-sm">
            <h2 id="google-heading">Sign in with your work Google account</h2>
            <div ref={googleButton} className="signin-google" aria-busy={busy} inert={busy} />
          </section>
        )}

        {options && !options.googleClientId && !options.devLogin && (
          <p className="alert alert-warn">
            Sign-in isn't set up on this server yet. Ask your administrator.
          </p>
        )}

        {options?.devLogin && (
          <section aria-labelledby="demo-heading" className="stack">
            <div className="stack-sm">
              <h2 id="demo-heading">Demo accounts</h2>
              <p className="meta">
                Local demo only. These accounts are refused on the live server.
              </p>
            </div>
            <ul className="signin-demo" role="list">
              {DEMO_ACCOUNTS.map((a) => (
                <li key={a.email}>
                  <button
                    className="btn btn-secondary btn-block signin-demo-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void attempt(() => api.devSignIn(a.email))}
                  >
                    <span>{a.name}</span>
                    <span className="meta">{a.role}</span>
                  </button>
                </li>
              ))}
            </ul>
            <form className="stack-sm" onSubmit={onSubmit}>
              <div className="field">
                <label htmlFor="dev-email">Or sign in as another demo email</label>
                <input
                  id="dev-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <button className="btn btn-primary" type="submit" disabled={busy || !email.trim()}>
                Sign in
              </button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}

function messageFor(err: unknown): string {
  if (err instanceof NetworkError)
    return "Can't reach HiveSync. Check your connection and try again.";
  if (err instanceof ApiRequestError) return err.message;
  return 'Something went wrong signing in. Please try again.';
}
