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
          if (active) setError(noticeErrorMessage(err));
        },
      );
    run();
    const onReturn = () => {
      if (document.visibilityState === 'visible') run();
    };
    window.addEventListener('online', onReturn);
    window.addEventListener('focus', onReturn);
