import type { NoticeDto } from '@hivesync/shared';
import { ApiRequestError, NetworkError } from '../api/http';
import type { LocalDb } from '../data/localDb';
import type { NoticesApi } from './noticesApi';

export interface NoticeSnapshot {
  notices: NoticeDto[];
  /** When this list was downloaded; shown as "last checked" when it may be out of date. */
  fetchedAt: string;
}

/**
 * Spray notices for the screens: the server is the source of truth, and the last list downloaded
 * is kept on the device so notices stay readable without signal. Every successful change replaces
 * that notice in the saved list, so the screen shows the server's answer straight away.
 */
export class NoticeStore {
  private readonly listeners = new Set<() => void>();
  /** Drafts deleted on this device; a download that started before the delete must not restore them. */
  private readonly deleted = new Set<string>();
  /** When each notice was last changed on this device, counted in changes made here. */
  private readonly changedAt = new Map<string, number>();
  private changes = 0;
  private running: Promise<boolean> | null = null;

  constructor(
    private readonly db: LocalDb,
    readonly api: NoticesApi,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Calls `listener` after the saved list changes; returns the unsubscribe function. */
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The last list downloaded, or null if this device has never had one. */
  async saved(): Promise<NoticeSnapshot | null> {
    return ((await this.db.get('meta', 'notices')) as NoticeSnapshot | undefined) ?? null;
  }

  /**
   * Downloads the current list. Returns false (keeping the saved list) when there's no
   * connection; other errors are thrown for the screen to show.
   */
  refresh(): Promise<boolean> {
    // Mount, focus, visibility and reconnect can all ask at once; they share one download, so two
    // downloads can never finish in the wrong order and save the older list last.
    this.running ??= this.download().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async download(): Promise<boolean> {
    try {
      const startedAt = this.changes;
      const downloaded = await this.api.list();
      // A change that finished while this download was running is newer than what it returned.
      // Acknowledging doesn't move the version (it isn't an edit), so it is compared separately.
      const saved = new Map((await this.saved())?.notices.map((n) => [n.id, n]));
      const notices = downloaded
        .filter((n) => !this.deleted.has(n.id))
        .map((n) => {
          const mine = saved.get(n.id);
          const newer =
            mine &&
            (mine.version > n.version ||
              (mine.version === n.version &&
                mine.acknowledgements.length > n.acknowledgements.length));
          return newer ? mine : n;
        });
      // A notice created or changed here while the list was being fetched may be missing from it.
      const listed = new Set(downloaded.map((n) => n.id));
      for (const [id, at] of this.changedAt) {
        const mine = saved.get(id);
        if (at > startedAt && mine && !listed.has(id)) notices.unshift(mine);
      }
      await this.save({ notices, fetchedAt: this.now().toISOString() });
      return true;
    } catch (err) {
      if (err instanceof NetworkError) return false;
      if (err instanceof ApiRequestError && err.status >= 500) return false;
      throw err;
    }
  }

  /** Runs a change on the server and stores the notice it returns (or drops it when deleted). */
  async apply(
    change: () => Promise<NoticeDto | void>,
    deletedId?: string,
  ): Promise<NoticeDto | void> {
    const result = await change();
    if (!result && deletedId) this.deleted.add(deletedId);
    if (result) this.changedAt.set(result.id, ++this.changes);
    const snapshot = (await this.saved()) ?? { notices: [], fetchedAt: this.now().toISOString() };
    let notices = snapshot.notices.filter((n) => n.id !== (result ? result.id : deletedId));
    if (result) notices = [result, ...notices];
    await this.save({ ...snapshot, notices });
    return result;
  }

  private async save(snapshot: NoticeSnapshot) {
    await this.db.put('meta', snapshot, 'notices');
    for (const listener of this.listeners) listener();
  }
}
