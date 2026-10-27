import type { PlacementCreate, PlacementDto, PlacementUpdate } from '@hivesync/shared';

/** A placement change saved on this device, waiting to be accepted by the server (Command pattern). */
export type PlacementCommand = {
  /** Position in the queue; assigned by IndexedDB, so commands replay in the order they were made. */
  seq?: number;
  /** Idempotency-Key: the server applies a command with this key at most once. */
  key: string;
  placementId: string;
  createdAt: string;
  state: 'queued' | 'sent' | 'conflict' | 'failed';
  /**
   * The exact request, fixed the first time it is sent. A retry after a lost response must be
   * identical, or the server refuses the reused key as a different change.
   */
  sent?: { body?: unknown; baseVersion?: number };
  /** Why it stopped: the server's message for a failed command. */
  error?: string;
  /** For a conflict: the record as the server has it now. */
  current?: PlacementDto;
} & (
  | { type: 'create'; payload: PlacementCreate }
  | { type: 'update'; payload: Omit<PlacementUpdate, 'baseVersion'> }
  | { type: 'delete'; payload: Record<string, never> }
);

export type SyncState = 'synced' | 'pending' | 'conflict' | 'failed';

/** A placement as the person on this device should see it: the server copy plus their unsent changes. */
export interface LocalPlacement {
  id: string;
  orchardId: string;
  blockId: string;
  /** The pollination business; known once the server has confirmed the placement. */
  pollinatorBusinessId?: string;
  hiveCount: number;
  placedOn: string;
  removeBy: string;
  collectedOn: string | null;
  notes: string;
  /** The server version this view is based on; 0 for a placement the server hasn't seen yet. */
  version: number;
  sync: SyncState;
  /** The server's reason, when a change was refused. */
  problem?: string;
  /** For a conflict: the server's current record, to compare against. */
  serverCopy?: PlacementDto;
  /** For a conflict: the paused change is a removal. */
  removing?: boolean;
  updatedAt: string | null;
}

/**
 * Applies a placement's unsent commands, oldest first, on top of the server copy. Returns null when
 * the result is "no placement" (never created, or removed on this device).
 */
export function applyCommands(
  server: PlacementDto | undefined,
  commands: PlacementCommand[],
): LocalPlacement | null {
  let view: LocalPlacement | null = server
    ? {
        id: server.id,
        orchardId: server.orchardId,
        blockId: server.blockId,
        pollinatorBusinessId: server.pollinatorBusinessId,
        hiveCount: server.hiveCount,
        placedOn: server.placedOn,
        removeBy: server.removeBy,
        collectedOn: server.collectedOn,
        notes: server.notes,
        version: server.version,
        sync: 'synced',
        updatedAt: server.updatedAt,
      }
    : null;

  for (const command of commands) {
    if (command.type === 'create') {
      view = {
        id: command.placementId,
        ...command.payload,
        notes: command.payload.notes ?? '',
        collectedOn: null,
        version: 0,
        sync: 'synced',
        updatedAt: null,
      };
    } else if (command.type === 'update' && view) {
      view = { ...view, ...withoutUndefined(command.payload) };
    } else if (
      command.type === 'delete' &&
      command.state !== 'conflict' &&
      command.state !== 'failed'
    ) {
      // A refused removal keeps the placement on screen, so the person can see it and decide.
      view = null;
    }
  }
  if (!view || commands.length === 0) return view;

  const conflict = commands.find((c) => c.state === 'conflict');
  const failed = commands.find((c) => c.state === 'failed');
  if (conflict) {
    return {
      ...view,
      sync: 'conflict',
      serverCopy: conflict.current,
      removing: conflict.type === 'delete',
    };
  }
  if (failed) return { ...view, sync: 'failed', problem: failed.error };
  return { ...view, sync: 'pending' };
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
