import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useAuth, useUser } from '../auth/AuthContext';
import { NoticesApi } from '../notices/noticesApi';
import { NoticeStore } from '../notices/NoticeStore';
import { deleteLocalDb, openLocalDb, type LocalDb, type OrchardSnapshot } from './localDb';
import type { LocalPlacement } from './placementCommands';
import { PlacementsApi } from './placementsApi';
import { PlacementStore, type SyncCounts } from './PlacementStore';
import { SyncEngine, type SyncStatus } from './SyncEngine';

interface DataValue {
  store: PlacementStore;
  engine: SyncEngine;
  /** Spray notices: changed online only, with the last list kept for reading offline. */
  notices: NoticeStore;
  /** Sends waiting changes and refreshes, once the session is confirmed. */
  syncNow(): Promise<void>;
  /** Closes and deletes this user's data on the device (after a confirmed sign-out). */
  erase(): Promise<void>;
}

const DataContext = createContext<DataValue | null>(null);

/**
 * Opens the signed-in user's device database and keeps it in step with the server. Render it with
 * `key={user.id}`, so a different user always gets a fresh provider and never the previous one's
 * data. It syncs when
 * the app starts, when the connection comes back, when the app returns to the foreground, and on
 * request. Placement changes are never sent until the session is confirmed (they need its CSRF token).
 */
export function DataProvider({ children }: { children: ReactNode }) {
  const user = useUser();
  const { state, ensureConfirmed, refresh, client } = useAuth();
  const [db, setDb] = useState<LocalDb | null>(null);

  useEffect(() => {
    let active = true;
    let opened: LocalDb | null = null;
    void openLocalDb(user.id).then((handle) => {
      opened = handle;
      if (active) setDb(handle);
      else handle.close();
    });
    return () => {
      active = false;
      opened?.close();
      setDb(null);
    };
  }, [user.id]);

  const parts = useMemo(() => {
    if (!db) return null;
    const store = new PlacementStore(db);
    const engine = new SyncEngine(store, new PlacementsApi(client), `hivesync-sync-${user.id}`);
    const notices = new NoticeStore(db, new NoticesApi(client));
    return { store, engine, notices };
  }, [db, client, user.id]);

  // An engine stops before its database closes (unmount, user switch), so it never runs on a
  // closed handle or sends one user's changes with another user's session.
  useEffect(() => {
    if (!parts) return;
    return () => {
      void parts.engine.dispose();
    };
  }, [parts]);

  const confirmed = state.status === 'signedIn' && state.confirmed;
  const syncNow = useCallback(async () => {
    if (!parts) return;
    await ensureConfirmed();
    await parts.engine.sync();
  }, [parts, ensureConfirmed]);

  useEffect(() => {
    if (!parts || !confirmed) return;
    void parts.engine.sync();
    const onReturn = () => {
      if (document.visibilityState === 'visible') void parts.engine.sync();
    };
    window.addEventListener('online', onReturn);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    // A change saved while online goes straight away. A sync already running takes the call as
    // "run once more" (so a change saved mid-sync is not left waiting). Changes held behind a
    // conflict or refusal do not count, so a blocked queue settles instead of syncing in a loop.
    const stopWatching = parts.store.subscribe(() => {
      if (!navigator.onLine) return;
      void parts.store.hasReady().then((ready) => {
        if (ready) void parts.engine.sync();
      });
    });
    return () => {
      stopWatching();
      window.removeEventListener('online', onReturn);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [parts, confirmed]);

  // The server said the session ended mid-sync: re-check it, which shows the sign-in screen. The
  // unsent changes stay in this user's database and go once they sign in again.
  useEffect(() => {
    if (!parts) return;
    return parts.engine.subscribe(() => {
      if (parts.engine.getStatus() === 'needsSignIn') void refresh();
    });
  }, [parts, refresh]);

  const erase = useCallback(async () => {
    // Stop sending first, then close and delete. Other tabs close on request, so this finishes.
    await parts?.engine.dispose();
    db?.close();
    setDb(null);
    await deleteLocalDb(user.id);
  }, [parts, db, user.id]);

  const value = useMemo(
    () => (parts ? { ...parts, syncNow, erase } : null),
    [parts, syncNow, erase],
  );
  if (!value) {
    return (
      <p className="visually-hidden" role="status">
        Opening your saved data…
      </p>
    );
  }
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** The device data for the signed-in user; only inside <DataProvider>. */
export function useData(): DataValue {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData must be used inside <DataProvider>');
  return value;
}

/** Re-reads `load` whenever the store changes. `undefined` while the first read is running. */
function useStoreValue<T>(
  load: (store: PlacementStore) => Promise<T>,
  deps: unknown[],
): T | undefined {
  const { store } = useData();
  // The value is tagged with the deps it was read for, so moving from one placement to another
  // never shows the previous one while the new read runs.
  const key = JSON.stringify(deps);
  const [entry, setEntry] = useState<{ key: string; value: T }>();
  useEffect(() => {
    let active = true;
    let latest = 0;
    const read = () => {
      const n = ++latest;
      void load(store).then((value) => {
        // Reads can finish out of order; only the newest one counts.
        if (active && n === latest) setEntry({ key, value });
      });
    };
    read();
    const unsubscribe = store.subscribe(read);
    return () => {
      active = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is described by `deps`.
  }, [store, key]);
  return entry?.key === key ? entry.value : undefined;
}

/** All placements as this person should see them. */
export function usePlacements(): LocalPlacement[] | undefined {
  return useStoreValue((s) => s.list(), []);
}

/** One placement, or null if it isn't there. */
export function usePlacement(id: string): LocalPlacement | null | undefined {
  return useStoreValue((s) => s.get(id), [id]);
}

/** Orchards and blocks from the last refresh. */
export function useOrchards(): OrchardSnapshot | null | undefined {
  return useStoreValue((s) => s.orchards(), []);
}

/** When the placements were last refreshed from the server. */
export function useSyncedAt(): string | null | undefined {
  return useStoreValue((s) => s.syncedAt(), []);
}

/** Queue counts plus the engine's status, for the sync bar. */
export function useSyncSummary(): SyncCounts & { status: SyncStatus } {
  const { engine } = useData();
  const counts = useStoreValue((s) => s.counts(), []) ?? { pending: 0, conflicts: 0, failed: 0 };
  const status = useSyncExternalStore(
    useCallback((onChange: () => void) => engine.subscribe(onChange), [engine]),
    () => engine.getStatus(),
  );
  return { ...counts, status };
}
