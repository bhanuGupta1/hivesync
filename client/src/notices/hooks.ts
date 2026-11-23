import type { NoticeDto } from '@hivesync/shared';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, NetworkError } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import { useData } from '../data/DataProvider';
import type { NoticeSnapshot } from './NoticeStore';

/** The notices saved on this device, re-read whenever a download or a change lands. */
export function useNotices(): NoticeSnapshot | null | undefined {
  const { notices } = useData();
  const [snapshot, setSnapshot] = useState<NoticeSnapshot | null>();
  useEffect(() => {
    let active = true;
    const read = () =>
      void notices.saved().then((next) => {
        if (active) setSnapshot(next);
      });
    read();
    const unsubscribe = notices.subscribe(read);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [notices]);
  return snapshot;
}

/**
 * Downloads the latest notices when a notice screen opens, and again whenever the app comes back
 * online or to the foreground. `offline` means the list on screen may be out of date.
 */
export function useNoticeRefresh() {
  const { notices } = useData();
  const { refresh: checkSession } = useAuth();
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const run = () =>
      void notices.refresh().then(
        (downloaded) => {
          if (!active) return;
          setOffline(!downloaded);
          setError(null);
        },
        (err: unknown) => {
          if (!active) return;
          // The session ended: re-checking it shows the sign-in screen, as for placements.
          if (err instanceof ApiRequestError && err.status === 401) void checkSession();
          else setError(noticeErrorMessage(err));
        },
      );
    run();
    const onReturn = () => {
      if (document.visibilityState === 'visible') run();
    };
    window.addEventListener('online', onReturn);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      active = false;
      window.removeEventListener('online', onReturn);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [notices, checkSession]);
  return { offline, error };
}

/**
 * Downloads one notice that isn't in the saved list: an older one beyond the list's limit, or one
 * opened from a notification before the list was refreshed. True while that download runs.
 */
export function useMissingNotice(id: string, missing: boolean) {
  const { notices } = useData();
  const [tried, setTried] = useState<string | null>(null);
  useEffect(() => {
    if (!missing || tried === id) return;
    let active = true;
    // Not found or no signal: the screen then says the notice isn't available.
    void notices
      .apply(() => notices.api.get(id))
      .catch(() => {})
      .finally(() => active && setTried(id));
    return () => {
      active = false;
    };
  }, [missing, id, notices, tried]);
  return missing && tried !== id;
}

/**
 * Runs one notice change on the server (publish, cancel, acknowledge…) with a busy flag and a
 * message for the screen when it fails. A version conflict re-downloads the list, so the person
 * sees what changed before trying again.
 */
export function useNoticeAction() {
  const { notices } = useData();
  const { ensureConfirmed } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (change: () => Promise<NoticeDto | void>, deletedId?: string) => {
      setBusy(true);
      setError(null);
      try {
        await ensureConfirmed();
        await notices.apply(change, deletedId);
        return true;
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === 'version_conflict') {
          void notices.refresh().catch(() => {});
        }
        setError(noticeErrorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [notices, ensureConfirmed],
  );
  return { busy, error, run, api: notices.api };
}

/** A short message for a notice change or download that failed. */
export function noticeErrorMessage(err: unknown): string {
  if (err instanceof NetworkError) {
    return 'No signal. Spray notices can only be changed with a connection, so nothing was sent.';
  }
  if (err instanceof ApiRequestError) return err.message;
  console.error(err);
  return 'Something went wrong. Please try again.';
}
