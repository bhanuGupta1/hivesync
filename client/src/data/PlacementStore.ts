import {
  MAX_PLACEMENTS_LISTED,
  placementCreateSchema,
  placementDateProblems,
  placementUpdateSchema,
  type OrchardDto,
  type PlacementCreate,
  type PlacementDto,
  type PlacementUpdate,
} from '@hivesync/shared';
import type { LocalDb, OrchardSnapshot } from './localDb';
import { applyCommands, type LocalPlacement, type PlacementCommand } from './placementCommands';

/** A change the form can't save: the field it belongs to and what to fix. */
export class PlacementInputError extends Error {
  constructor(readonly problems: { path: string; message: string }[]) {
    super(problems[0]?.message ?? 'Some fields need attention');
    this.name = 'PlacementInputError';
  }
}

export interface SyncCounts {
  /** Changes saved on this device, still to be sent. */
  pending: number;
  /** Changes paused because someone else changed the same placement. */
  conflicts: number;
  /** Changes the server refused. */
  failed: number;
}

const updateChangesSchema = placementUpdateSchema.omit({ baseVersion: true });

/**
 * The placements repository on the device (Repository + Observer). Reads combine the server's last
 * confirmed copy with this device's unsent commands; writes only add commands. Listeners are told
 * after every change, so screens and the sync bar stay current.
 */
export class PlacementStore {
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly db: LocalDb,
    private readonly newId: () => string = () => crypto.randomUUID(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify() {
    for (const listener of this.listeners) listener();
  }

  /** Every placement this person should see, oldest remove-by date first. */
  async list(): Promise<LocalPlacement[]> {
    const [server, commands] = await Promise.all([this.db.getAll('placements'), this.queue()]);
    const byPlacement = groupBy(commands, (c) => c.placementId);
    const ids = new Set([...server.map((p) => p.id), ...byPlacement.keys()]);
    const serverById = new Map(server.map((p) => [p.id, p]));
    const views: LocalPlacement[] = [];
    for (const id of ids) {
      const view = applyCommands(serverById.get(id), byPlacement.get(id) ?? []);
      if (view) views.push(view);
    }
    return views.sort((a, b) => a.removeBy.localeCompare(b.removeBy) || a.id.localeCompare(b.id));
  }
