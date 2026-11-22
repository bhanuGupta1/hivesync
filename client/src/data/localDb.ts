import type { OrchardDto, PlacementDto } from '@hivesync/shared';
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PlacementCommand } from './placementCommands';

interface HiveSyncDb extends DBSchema {
  /** The last copy of each placement the server confirmed. */
  placements: { key: string; value: PlacementDto };
  /** Placement changes made on this device and not yet accepted, in the order they were made. */
  commands: {
    key: number;
    value: PlacementCommand;
    indexes: { byKey: string; byPlacement: string };
  };
  /** Small values: the orchard list and when things were last refreshed. */
  meta: { key: string; value: unknown };
}

export type LocalDb = IDBPDatabase<HiveSyncDb>;

/** One database per signed-in user, so one person's data never shows for another on a shared phone. */
export function dbName(userId: string) {
  return `hivesync-${userId}`;
}

/** Opens (and on first use creates) this user's local database. */
export function openLocalDb(userId: string): Promise<LocalDb> {
  return openDB<HiveSyncDb>(dbName(userId), 1, {
    upgrade(db) {
      db.createObjectStore('placements', { keyPath: 'id' });
      const commands = db.createObjectStore('commands', { keyPath: 'seq', autoIncrement: true });
      commands.createIndex('byKey', 'key', { unique: true });
      commands.createIndex('byPlacement', 'placementId');
      db.createObjectStore('meta');
    },
    // Another tab is deleting this database (sign-out): let go at once so it isn't blocked.
    blocking(_current, _blocked, event) {
      (event.target as IDBDatabase).close();
    },
  });
}

/**
 * Removes everything this user saved on the device (used on sign-out). Other tabs close their
 * connection when asked (see `blocking` above), so the deletion completes instead of waiting.
 */
export function deleteLocalDb(userId: string) {
  return deleteDB(dbName(userId));
}

export interface OrchardSnapshot {
  orchards: OrchardDto[];
  fetchedAt: string;
}
