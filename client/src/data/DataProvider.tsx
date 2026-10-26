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
import { deleteLocalDb, openLocalDb, type LocalDb, type OrchardSnapshot } from './localDb';
import type { LocalPlacement } from './placementCommands';
import { PlacementsApi } from './placementsApi';
import { PlacementStore, type SyncCounts } from './PlacementStore';
import { SyncEngine, type SyncStatus } from './SyncEngine';

interface DataValue {
  store: PlacementStore;
  engine: SyncEngine;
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
    return { store, engine };
  }, [db, client, user.id]);

  // An engine stops before its database closes (unmount, user switch), so it never runs on a
  // closed handle or sends one user's changes with another user's session.
  useEffect(() => {
