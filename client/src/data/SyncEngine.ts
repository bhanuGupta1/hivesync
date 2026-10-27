import type { PlacementDto } from '@hivesync/shared';
import { ApiRequestError, NetworkError } from '../api/http';
import type { PlacementCommand } from './placementCommands';
import type { PlacementsApi } from './placementsApi';
import type { PlacementStore } from './PlacementStore';

export type SyncStatus =
  | 'idle'
  | 'syncing'
  /** No connection, or the server is down for now: try again later. */
  | 'offline'
  /** The session ended: nothing is sent until the person signs in again. */
  | 'needsSignIn';

/** Runs `task` while holding a named lock, so only one tab replays at a time. */
export type Lock = (name: string, task: () => Promise<void>) => Promise<void>;

export const webLock: Lock = (name, task) =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(name, task)
    : task();

/** Why replay stopped early. */
type Stop = 'offline' | 'needsSignIn';
/** What happened to one command: sent and accepted, held back (paused or refused), or a stop. */
type Outcome = 'done' | 'held' | Stop;

/**
 * Sends this device's placement commands to the server, oldest first, then refreshes the
 * confirmed copies. Commands for one placement run strictly in order: a paused or refused command
 * holds back the later changes to that placement, while other placements carry on.
 */
export class SyncEngine {
  private running: Promise<void> | null = null;
  private again = false;
  private disposed = false;
  private status: SyncStatus = 'idle';
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: PlacementStore,
    private readonly api: PlacementsApi,
    private readonly lockName: string,
    private readonly lock: Lock = webLock,
  ) {}

  /** Current state, for the sync bar. */
  getStatus(): SyncStatus {
    return this.status;
  }

  /** Calls `listener` when the status changes; returns the unsubscribe function. */
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Sends what's waiting and refreshes from the server. A call made while a run is in progress
   * (for example a change saved mid-sync) schedules one more run, so nothing is left behind.
   */
  sync(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.lock(this.lockName, () => this.run());
      } while (this.again && !this.disposed && this.status === 'idle');
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Stops after the current request and waits for it, e.g. before erasing the data or switching user. */
  async dispose() {
    this.disposed = true;
    await this.running?.catch(() => {});
  }

  private async run() {
    if (this.disposed) return;
    this.setStatus('syncing');
    const stop = await this.replay();
    if (stop) return this.setStatus(stop);
    try {
      const [placements, orchards] = await Promise.all([this.api.list(), this.api.orchards()]);
      if (this.disposed) return;
      await this.store.replaceServerCopies(placements, orchards);
      this.setStatus('idle');
    } catch (err) {
      const stop = stopFor(err);
      // A bug (not a network or server answer) must not hide behind "offline".
      if (!stop && !(err instanceof ApiRequestError)) console.error('sync failed', err);
      this.setStatus(stop ?? 'offline');
    }
  }

  private async replay(): Promise<Stop | null> {
    const held = new Set<string>();
    for (const command of await this.store.queue()) {
      if (this.disposed) return null;
      if (held.has(command.placementId)) continue;
      if (command.state === 'conflict' || command.state === 'failed') {
        held.add(command.placementId);
        continue;
      }
      const outcome = await this.send(command);
      if (outcome === 'held') held.add(command.placementId);
      else if (outcome !== 'done') return outcome;
    }
    return null;
  }

  private async send(command: PlacementCommand): Promise<Outcome> {
    const sent = command.sent ?? (await this.freeze(command));
    if (!sent) {
      await this.store.markFailed(command, 'This placement is no longer on HiveSync.');
      return 'held';
    }
    try {
      let result: PlacementDto;
      if (command.type === 'create') {
        result = await this.api.create(command.placementId, sent.body, command.key);
      } else if (command.type === 'update') {
        result = await this.api.update(command.placementId, sent.body, command.key);
      } else {
        result = await this.api.remove(command.placementId, sent.baseVersion!, command.key);
      }
      await this.store.complete(command, result);
      return 'done';
    } catch (err) {
      const stop = stopFor(err);
      if (stop) return stop;
      const frozen = { ...command, sent };
      const current =
        err instanceof ApiRequestError && err.code === 'version_conflict'
          ? (err.details as { current?: PlacementDto } | undefined)?.current
          : undefined;
      if (current) await this.store.markConflict(frozen, current);
      else
        await this.store.markFailed(
          frozen,
          err instanceof Error ? err.message : 'Could not be saved',
        );
      return 'held';
    }
  }

  /**
   * Builds and saves the request before sending it. `baseVersion` comes from the confirmed copy at
   * this moment, which already includes any earlier command for the same placement.
   */
  private async freeze(command: PlacementCommand) {
    let sent: NonNullable<PlacementCommand['sent']>;
    if (command.type === 'create') {
      sent = { body: command.payload };
    } else {
      const base = await this.store.confirmedVersion(command.placementId);
      if (base === null) return null;
      sent =
        command.type === 'update'
          ? { body: { ...command.payload, baseVersion: base } }
          : { baseVersion: base };
    }
    await this.store.markSent(command, sent);
    return sent;
  }

  private setStatus(status: SyncStatus) {
    if (status === this.status) return;
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}

/** Errors that stop the whole replay rather than one command. */
function stopFor(err: unknown): Stop | null {
  if (err instanceof NetworkError) return 'offline';
  if (err instanceof ApiRequestError) {
    if (err.status === 401) return 'needsSignIn';
    // CSRF failures, rate limits and server errors are temporary: keep the command and retry later.
    if (err.code === 'csrf_failed' || err.status === 429 || err.status >= 500) return 'offline';
  }
  return null;
}
