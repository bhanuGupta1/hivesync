import {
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

  /** One placement as this person should see it, or null if it isn't there (or was removed here). */
  async get(id: string): Promise<LocalPlacement | null> {
    const [server, commands] = await Promise.all([
      this.db.get('placements', id),
      this.db.getAllFromIndex('commands', 'byPlacement', id),
    ]);
    return applyCommands(server, sortBySeq(commands));
  }

  /** The version of the server's confirmed copy, or null if the server hasn't confirmed it. */
  async confirmedVersion(id: string): Promise<number | null> {
    return (await this.db.get('placements', id))?.version ?? null;
  }

  /** All unsent commands, in the order they were made. */
  queue(): Promise<PlacementCommand[]> {
    return this.db.getAll('commands');
  }

  /** How many changes are waiting, paused or refused. */
  async counts(): Promise<SyncCounts> {
    const commands = await this.queue();
    return {
      pending: commands.filter((c) => c.state === 'queued' || c.state === 'sent').length,
      conflicts: commands.filter((c) => c.state === 'conflict').length,
      failed: commands.filter((c) => c.state === 'failed').length,
    };
  }

  /** Orchards and blocks from the last refresh, for forms and names while offline. */
  /** Whether a sync would send anything: a waiting change not held behind a paused or refused one. */
  async hasReady(): Promise<boolean> {
    const held = new Set<string>();
    for (const c of await this.queue()) {
      if (c.state === 'conflict' || c.state === 'failed') held.add(c.placementId);
      else if (!held.has(c.placementId)) return true;
    }
    return false;
  }

  async orchards(): Promise<OrchardSnapshot | null> {
    return ((await this.db.get('meta', 'orchards')) as OrchardSnapshot | undefined) ?? null;
  }

  /** When the placement list was last refreshed from the server. */
  async syncedAt(): Promise<string | null> {
    return ((await this.db.get('meta', 'placementsSyncedAt')) as string | undefined) ?? null;
  }

  /** Saves a new placement on this device; it syncs when there's a connection. Returns its id. */
  async create(input: PlacementCreate): Promise<string> {
    const parsed = placementCreateSchema.safeParse(input);
    if (!parsed.success) throw new PlacementInputError(problemsFrom(parsed.error.issues));
    const id = this.newId();
    await this.add({ type: 'create', placementId: id, payload: parsed.data });
    return id;
  }

  /** Saves changes to a placement on this device. */
  async update(id: string, changes: Omit<PlacementUpdate, 'baseVersion'>) {
    const parsed = updateChangesSchema.safeParse(changes);
    if (!parsed.success) throw new PlacementInputError(problemsFrom(parsed.error.issues));
    const current = await this.get(id);
    if (!current)
      throw new PlacementInputError([{ path: 'id', message: 'This placement is no longer here' }]);
    const merged = { ...current, ...withoutUndefined(parsed.data) };
    const problems = placementDateProblems(merged);
    if (problems.length > 0) throw new PlacementInputError(problems);
    await this.add({ type: 'update', placementId: id, payload: parsed.data });
  }

  /** Records that the hives were collected on `date` (kept in history, unlike a removal). */
  recordCollection(id: string, date: string) {
    return this.update(id, { collectedOn: date });
  }

  /** Removes a placement entered by mistake. */
  async remove(id: string) {
    if (!(await this.get(id))) return;
    await this.add({ type: 'delete', placementId: id, payload: {} });
  }

  /**
   * Conflict: drop this device's changes to the placement and keep the server's version, installed
   * in the same step so the screen never shows the old copy as "Synced".
   */
  async keepServerVersion(placementId: string) {
    const tx = this.db.transaction(['commands', 'placements'], 'readwrite');
    const commands = await tx.objectStore('commands').index('byPlacement').getAll(placementId);
    const current = commands.find((c) => c.state === 'conflict')?.current;
    if (current) {
      if (current.deletedAt) await tx.objectStore('placements').delete(current.id);
      else await tx.objectStore('placements').put(current);
    }
    await Promise.all(commands.map((c) => tx.objectStore('commands').delete(c.seq!)));
    await tx.done;
    this.notify();
  }

  /** Conflict: send the paused change again, on top of the server's current version. */
  async reapply(placementId: string) {
    const tx = this.db.transaction(['commands', 'placements'], 'readwrite');
    const commands = sortBySeq(
      await tx.objectStore('commands').index('byPlacement').getAll(placementId),
    );
    const paused = commands.find((c) => c.state === 'conflict');
    if (paused) {
      if (paused.current) await tx.objectStore('placements').put(paused.current);
      // A new key: the old one belongs to the request the server already refused.
      await tx.objectStore('commands').put({
        ...paused,
        key: this.newId(),
        state: 'queued',
        sent: undefined,
        current: undefined,
        error: undefined,
      });
    }
    await tx.done;
    this.notify();
  }

  /** Refused change: forget it. A refused create takes the placement's later changes with it. */
  async discard(placementId: string) {
    const commands = sortBySeq(
      await this.db.getAllFromIndex('commands', 'byPlacement', placementId),
    );
    const failed = commands.find((c) => c.state === 'failed');
    if (!failed) return;
    await this.deleteCommands(placementId, (c) => failed.type === 'create' || c.seq === failed.seq);
  }

  // ---- Used by the sync engine ----

  /** Fixes the exact request for a command before it is sent (see PlacementCommand.sent). */
  async markSent(command: PlacementCommand, sent: NonNullable<PlacementCommand['sent']>) {
    await this.db.put('commands', { ...command, state: 'sent', sent });
  }

  /** The server accepted a command: store its answer and drop the command. */
  async complete(command: PlacementCommand, result: PlacementDto) {
    const tx = this.db.transaction(['commands', 'placements'], 'readwrite');
    if (result.deletedAt) await tx.objectStore('placements').delete(result.id);
    else await tx.objectStore('placements').put(result);
    await tx.objectStore('commands').delete(command.seq!);
    await tx.done;
    this.notify();
  }

  /** Someone else changed the placement first; pause until the person decides. */
  async markConflict(command: PlacementCommand, current: PlacementDto | undefined) {
    await this.db.put('commands', { ...command, state: 'conflict', current });
    this.notify();
  }

  /** The server refused the change for good. */
  async markFailed(command: PlacementCommand, error: string) {
    await this.db.put('commands', { ...command, state: 'failed', error });
    this.notify();
  }

  /**
   * Installs a fresh server list, so removed or no-longer-shared placements go. Two exceptions keep
   * changes safe: a placement with changes still on this device keeps the copy those changes were
   * made against (moving it on would silently rebase them), and a list that hit the server's limit
   * is only merged in, because records missing from it may simply be on the next page.
   */
  async replaceServerCopies(placements: PlacementDto[], orchards: OrchardDto[]) {
    const tx = this.db.transaction(['placements', 'meta', 'commands'], 'readwrite');
    const store = tx.objectStore('placements');
    const local = new Set((await tx.objectStore('commands').getAll()).map((c) => c.placementId));
    // The list is complete (the API client follows every page), so anything missing from it was
    // removed or is no longer shared; changes still waiting on this phone are kept.
    const keys = await store.getAllKeys();
    await Promise.all(keys.filter((id) => !local.has(id)).map((id) => store.delete(id)));
    await Promise.all(placements.filter((p) => !local.has(p.id)).map((p) => store.put(p)));
    const at = this.now().toISOString();
    await tx
      .objectStore('meta')
      .put({ orchards, fetchedAt: at } satisfies OrchardSnapshot, 'orchards');
    await tx.objectStore('meta').put(at, 'placementsSyncedAt');
    await tx.done;
    this.notify();
  }

  private async add(command: Omit<PlacementCommand, 'key' | 'createdAt' | 'state'>) {
    await this.db.add('commands', {
      ...command,
      key: this.newId(),
      createdAt: this.now().toISOString(),
      state: 'queued',
    } as PlacementCommand);
    this.notify();
  }

  private async deleteCommands(placementId: string, which: (c: PlacementCommand) => boolean) {
    const tx = this.db.transaction('commands', 'readwrite');
    const commands = await tx.store.index('byPlacement').getAll(placementId);
    await Promise.all(commands.filter(which).map((c) => tx.store.delete(c.seq!)));
    await tx.done;
    this.notify();
  }
}

function sortBySeq(commands: PlacementCommand[]) {
  return [...commands].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

function problemsFrom(issues: { path: PropertyKey[]; message: string }[]) {
  return issues.map((i) => ({ path: String(i.path[0] ?? ''), message: i.message }));
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
