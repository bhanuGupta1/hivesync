import { useState } from 'react';
import { useInstallPrompt } from '../app/useInstallPrompt';
import { useAuth, useUser } from '../auth/AuthContext';
import { ApiRequestError, NetworkError } from '../api/http';
import {
  CloudClockIcon,
  DropletIcon,
  HexagonIcon,
  HiveIcon,
  HomeIcon,
  PhoneIcon,
  WarningIcon,
} from '../ui/icons';
import './onboarding.css';

const STEPS = {
  beekeeper: [
    {
      icon: HiveIcon,
      title: 'Record where your hives are',
      text: 'Add each placement by orchard block: how many hives, the day they went in and when they need to come out.',
    },
    {
      icon: CloudClockIcon,
      title: 'No signal? Keep going',
      text: 'Changes made without a connection are saved on this phone and sync by themselves when you are back in range.',
    },
    {
      icon: DropletIcon,
      title: 'See every spray plan',
      text: 'Orchards send you spray notices. Acknowledge each one so the orchard knows you have seen the latest plan.',
    },
  ],
  orchardManager: [
    {
      icon: HiveIcon,
      title: 'See the hives on your blocks',
      text: 'Placements from your pollination businesses appear here as soon as they sync, with their remove-by dates.',
    },
    {
      icon: DropletIcon,
      title: 'Publish sprays 24 hours ahead',
      text: 'Draft a notice with the product and its bee precautions, then publish it at least 24 hours before the start.',
    },
    {
      icon: PhoneIcon,
      title: 'Know who has seen the plan',
      text: 'Each change is a new revision that needs a fresh acknowledgement. If it is not acknowledged, call the beekeeper.',
    },
    {
      icon: CloudClockIcon,
      title: 'Out of signal in the orchard?',
      text: 'Notices and placements you have already opened stay readable. Publishing, revising and cancelling need a connection.',
    },
  ],
} as const;

/** Shown once, before the app, until the user finishes it. */
export function OnboardingPage() {
  const user = useUser();
  const { completeOnboarding } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstName = user.name.split(' ')[0];
  const install = useInstallPrompt();

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding();
    } catch (err) {
      setError(
        err instanceof NetworkError
          ? 'You need a connection to finish setting up. Try again when you have signal.'
          : err instanceof ApiRequestError
            ? err.message
            : 'Something went wrong. Please try again.',
      );
      setBusy(false);
    }
  };

  return (
    <main className="onboarding" id="main">
      <div className="onboarding-panel stack-lg">
        <HexagonIcon size={48} className="onboarding-mark" />
        <div className="stack-sm">
          <h1>Kia ora, {firstName}</h1>
          <p className="meta">
            Welcome to HiveSync for {user.businessName}. A few things to know before you start:
          </p>
        </div>
        <ol className="onboarding-steps" role="list">
          {STEPS[user.role].map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="onboarding-step">
              <span className="onboarding-icon">
                <Icon size={28} />
              </span>
              <div className="stack-sm">
                <h2>
                  <span className="visually-hidden">Step {i + 1}: </span>
                  {title}
                </h2>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
        {install.kind !== 'installed' && (
          <section className="onboarding-step" aria-labelledby="install-heading">
            <span className="onboarding-icon">
              <HomeIcon size={28} />
            </span>
            <div className="stack-sm">
              <h2 id="install-heading">Optional: add HiveSync to your home screen</h2>
              {install.kind === 'prompt' && (
                <>
                  <p>It then opens like an app and works without signal.</p>
                  <button
                    className="btn btn-secondary"
                    type="button"
                    onClick={() => void install.install()}
                  >
                    Install HiveSync
                  </button>
                </>
              )}
              {install.kind === 'ios' && (
                <p>In Safari, tap the Share button, then Add to Home Screen.</p>
              )}
              {install.kind === 'manual' && (
                <p>Open your browser menu and choose Install app or Add to Home screen.</p>
              )}
            </div>
          </section>
        )}
        {error && (
          <p className="alert alert-danger" role="alert">
            <WarningIcon /> {error}
          </p>
        )}
        <button
          className="btn btn-primary btn-block"
          type="button"
          disabled={busy}
          onClick={() => void start()}
        >
          {busy ? 'Setting up…' : 'Get started'}
        </button>
      </div>
    </main>
  );
}
