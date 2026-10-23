import { useEffect, useState } from 'react';

/** Chrome's install event; not in the DOM typings yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallOption =
  /** Already running as an installed app: nothing to offer. */
  | { kind: 'installed' }
  /** The browser can show its own install dialog. */
  | { kind: 'prompt'; install: () => Promise<void> }
  /** iPhone and iPad: installing is a manual Share-menu step. */
  | { kind: 'ios' }
  /** Other browsers: point to the browser menu. */
  | { kind: 'manual' };

/** How (or whether) this device can install HiveSync to its home screen. */
export function useInstallPrompt(): InstallOption {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(
    () => window.matchMedia?.('(display-mode: standalone)').matches ?? false,
  );

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return { kind: 'installed' };
  if (deferred) {
    return {
      kind: 'prompt',
      install: async () => {
        await deferred.prompt();
        await deferred.userChoice;
        setDeferred(null);
      },
    };
  }
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ? { kind: 'ios' } : { kind: 'manual' };
}
