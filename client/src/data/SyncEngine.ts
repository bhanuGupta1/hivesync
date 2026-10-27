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
