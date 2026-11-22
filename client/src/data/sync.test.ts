import { MAX_PLACEMENTS_LISTED } from '@hivesync/shared';
import type { OrchardDto, PlacementDto } from '@hivesync/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiRequestError, NetworkError } from '../api/http';
import { deleteLocalDb, openLocalDb, type LocalDb } from './localDb';
import type { PlacementsApi } from './placementsApi';
import { PlacementInputError, PlacementStore } from './PlacementStore';
import { SyncEngine } from './SyncEngine';

const ORCHARD = '64b000000000000000000001';
const BLOCK_K1 = '64b0000000000000000000a1';
const BLOCK_K2 = '64b0000000000000000000a2';
const input = {
  orchardId: ORCHARD,
  blockId: BLOCK_K1,
  hiveCount: 8,
  placedOn: '2026-11-01',
  removeBy: '2026-11-20',
};

/** A fake server with the API's rules: versions, idempotent keys, 409 with the current record. */
function fakeServer() {
  const records = new Map<string, PlacementDto>();
  const seen = new Map<string, { body: string; result: PlacementDto }>();
  const calls: { method: string; id: string; key: string; body: unknown }[] = [];
  let failNext: Error | null = null;
  let loseNext = false;

  const once = (key: string, body: unknown, run: () => PlacementDto) => {
    const prior = seen.get(key);
    if (prior) {
      if (prior.body !== JSON.stringify(body))
        throw new ApiRequestError(409, 'idempotency_mismatch', 'Different details');
      return prior.result;
    }
    const result = run();
    seen.set(key, { body: JSON.stringify(body), result });
    return result;
  };
  const conflict = (id: string) =>
    new ApiRequestError(409, 'version_conflict', 'This record was changed by someone else', {
      current: records.get(id),
    });

  const api = {
    async list() {
      return [...records.values()].filter((p) => !p.deletedAt);
    },
    async orchards(): Promise<OrchardDto[]> {
      return [];
    },
    async create(id: string, body: unknown, key: string) {
      calls.push({ method: 'PUT', id, key, body });
      if (failNext) throw ((e) => ((failNext = null), e))(failNext);
      return once(key, body, () => {
        const b = body as typeof input;
        const p: PlacementDto = {
          id,
          ...b,
          notes: '',
          collectedOn: null,
          pollinatorBusinessId: 'b1',
          version: 1,
          createdBy: 'u1',
          updatedBy: 'u1',
          createdAt: 'now',
          updatedAt: 'now',
          deletedAt: null,
        };
        records.set(id, p);
        return p;
      });
    },
    async update(id: string, body: unknown, key: string) {
      calls.push({ method: 'PATCH', id, key, body });
      if (failNext) throw ((e) => ((failNext = null), e))(failNext);
      const result = once(key, body, () => {
        const { baseVersion, ...changes } = body as { baseVersion: number };
        const current = records.get(id)!;
        if (current.version !== baseVersion) throw conflict(id);
        const next = { ...current, ...changes, version: current.version + 1 };
        records.set(id, next);
        return next;
      });
      if (loseNext) {
        loseNext = false;
        throw new NetworkError();
      }
      return result;
    },
    async remove(id: string, baseVersion: number, key: string) {
      calls.push({ method: 'DELETE', id, key, body: { baseVersion } });
      return once(key, { baseVersion }, () => {
        const current = records.get(id)!;
        if (current.version !== baseVersion) throw conflict(id);
        const next = { ...current, deletedAt: 'now', version: current.version + 1 };
        records.set(id, next);
        return next;
      });
    },
  };
  return {
    api: api as unknown as PlacementsApi,
    records,
    calls,
    failNextWith: (e: Error) => (failNext = e),
    /** The server applies the next update, but the answer never reaches the phone. */
    loseNextResponse: () => (loseNext = true),
  };
}

let ids = 0;
const opened: LocalDb[] = [];
async function setup() {
  const db = await openLocalDb('test-user');
  opened.push(db);
  const store = new PlacementStore(
    db,
    () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  );
  const server = fakeServer();
  const engine = new SyncEngine(store, server.api, 'test-lock', (_n, task) => task());
  return { db, store, server, engine };
}

beforeEach(async () => {
  await deleteLocalDb('test-user');
});

// An open connection blocks deleting the database before the next test.
afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('PlacementStore', () => {
  it('shows a placement saved offline straight away, marked as waiting', async () => {
    const { store } = await setup();
    const id = await store.create(input);
    const [view] = await store.list();
    expect(view).toMatchObject({ id, hiveCount: 8, sync: 'pending', version: 0 });
    expect(await store.counts()).toEqual({ pending: 1, conflicts: 0, failed: 0 });
  });

  it('rejects input the server would reject, before it is queued', async () => {
    const { store } = await setup();
    await expect(store.create({ ...input, removeBy: '2026-10-01' })).rejects.toBeInstanceOf(
      PlacementInputError,
    );
    await expect(store.create({ ...input, hiveCount: 0 })).rejects.toMatchObject({
      problems: [{ path: 'hiveCount' }],
    });
    expect(await store.queue()).toHaveLength(0);
  });

  it('checks dates against the merged record when editing', async () => {
    const { store } = await setup();
    const id = await store.create(input);
    await expect(store.update(id, { removeBy: '2026-10-30' })).rejects.toMatchObject({
      problems: [{ path: 'removeBy' }],
    });
  });
});

describe('SyncEngine', () => {
  it('sends an offline create and an edit made after it, using the version the create returned', async () => {
    const { store, server, engine } = await setup();
    const id = await store.create(input);
    await store.update(id, { hiveCount: 12 });
    await engine.sync();

    expect(server.calls.map((c) => c.method)).toEqual(['PUT', 'PATCH']);
    expect(server.calls[1]!.body).toEqual({ hiveCount: 12, baseVersion: 1 });
    expect(await store.get(id)).toMatchObject({ hiveCount: 12, version: 2, sync: 'synced' });
    expect(await store.counts()).toEqual({ pending: 0, conflicts: 0, failed: 0 });
    expect(engine.getStatus()).toBe('idle');
  });

  it('retries a lost response with the same key and body, and the server applies it once', async () => {
    const { store, server, engine } = await setup();
    const id = await store.create(input);
    await engine.sync();
    await store.update(id, { hiveCount: 9 });
    server.loseNextResponse();
    await engine.sync();
    expect(engine.getStatus()).toBe('offline');
    expect(await store.counts()).toMatchObject({ pending: 1 });
    // The server did apply it; only the phone doesn't know yet.
    expect(server.records.get(id)).toMatchObject({ hiveCount: 9, version: 2 });

    await engine.sync();
    const patches = server.calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(2);
    expect(patches[1]).toEqual(patches[0]);
    expect(server.records.get(id)).toMatchObject({ version: 2 });
    expect(await store.get(id)).toMatchObject({ hiveCount: 9, version: 2, sync: 'synced' });
  });

  it('pauses a conflicted placement, carries on with others, and reapplies on request', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    const b = await store.create({ ...input, blockId: BLOCK_K2 });
    await engine.sync();
    // Someone else changes A on the server.
    server.records.set(a, { ...server.records.get(a)!, hiveCount: 20, version: 2 });

    await store.update(a, { hiveCount: 10 });
    await store.update(a, { removeBy: '2026-11-25' });
    await store.update(b, { hiveCount: 6 });
    await engine.sync();

    const viewA = await store.get(a);
    expect(viewA).toMatchObject({ sync: 'conflict', hiveCount: 10 });
    expect(viewA?.serverCopy).toMatchObject({ hiveCount: 20, version: 2 });
    expect(await store.get(b)).toMatchObject({ hiveCount: 6, sync: 'synced' });
    // The second change to A waited behind the conflict, and does not count as ready to send.
    expect(server.calls.filter((c) => c.id === a && c.method === 'PATCH')).toHaveLength(1);
    expect(await store.hasReady()).toBe(false);

    const conflictKey = server.calls.find((c) => c.id === a && c.method === 'PATCH')!.key;
    await store.reapply(a);
    await engine.sync();
    const retried = server.calls.filter((c) => c.id === a && c.method === 'PATCH').slice(1);
    expect(retried[0]!.key).not.toBe(conflictKey);
    expect(retried[0]!.body).toEqual({ hiveCount: 10, baseVersion: 2 });
    expect(await store.get(a)).toMatchObject({
      hiveCount: 10,
      removeBy: '2026-11-25',
      sync: 'synced',
      version: 4,
    });
  });

  it('keeps the server version when asked, dropping the paused changes', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    server.records.set(a, { ...server.records.get(a)!, hiveCount: 20, version: 2 });
    await store.update(a, { hiveCount: 10 });
    await engine.sync();

    await store.keepServerVersion(a);
    await engine.sync();
    expect(await store.get(a)).toMatchObject({ hiveCount: 20, sync: 'synced' });
    expect(await store.counts()).toEqual({ pending: 0, conflicts: 0, failed: 0 });
  });

  it('pauses everything when the session has ended, keeping the changes', async () => {
    const { store, server, engine } = await setup();
    await store.create(input);
    server.failNextWith(new ApiRequestError(401, 'unauthenticated', 'Please sign in'));
    await engine.sync();
    expect(engine.getStatus()).toBe('needsSignIn');
    expect(await store.counts()).toMatchObject({ pending: 1 });
  });

  it('moves a refused change to the failed list, and discarding a refused create removes its edits too', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await store.update(a, { hiveCount: 3 });
    server.failNextWith(
      new ApiRequestError(403, 'forbidden', "Your business isn't assigned to that orchard block"),
    );
    await engine.sync();

    expect(await store.get(a)).toMatchObject({
      sync: 'failed',
      problem: "Your business isn't assigned to that orchard block",
    });
    expect(await store.counts()).toEqual({ pending: 1, conflicts: 0, failed: 1 });
    expect(await store.hasReady()).toBe(false);
    await store.discard(a);
    expect(await store.get(a)).toBeNull();
    expect(await store.queue()).toHaveLength(0);
  });

  it('removes a placement with the confirmed version, and it stays gone after the refresh', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    await store.remove(a);
    expect(await store.list()).toHaveLength(0);
    await engine.sync();
    expect(server.calls.at(-1)).toMatchObject({ method: 'DELETE', body: { baseVersion: 1 } });
    expect(await store.list()).toHaveLength(0);
  });

  it('drops confirmed copies the server no longer shares', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    server.records.delete(a);
    await engine.sync();
    expect(await store.list()).toHaveLength(0);
  });

  it('drops a removed placement even when the full list is longer than one page', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    const [confirmed] = await store.list();
    const others = Array.from({ length: MAX_PLACEMENTS_LISTED }, (_, i) => ({
      ...confirmed!,
      id: `other-${i}`,
    }));
    server.records.delete(a);
    await store.replaceServerCopies(others as never, []);
    const ids = (await store.list()).map((p) => p.id);
    expect(ids).not.toContain(a);
    expect(ids).toHaveLength(MAX_PLACEMENTS_LISTED);
  });

  it('keeps a removal that hit a conflict on screen, and keeping the server version undoes it', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    server.records.set(a, { ...server.records.get(a)!, hiveCount: 20, version: 2 });
    await store.remove(a);
    await engine.sync();

    expect(await store.get(a)).toMatchObject({ sync: 'conflict', removing: true });
    await store.keepServerVersion(a);
    expect(await store.get(a)).toMatchObject({ hiveCount: 20, sync: 'synced' });
  });

  it('a refresh that lands while a change is waiting does not overwrite it', async () => {
    const { store, server, engine } = await setup();
    const a = await store.create(input);
    await engine.sync();
    await store.update(a, { hiveCount: 3 });
    // Someone else's refresh of the list arrives before this phone has sent its edit.
    await store.replaceServerCopies(await server.api.list(), []);
    expect(await store.get(a)).toMatchObject({ hiveCount: 3, sync: 'pending' });
    await engine.sync();
    expect(server.records.get(a)).toMatchObject({ hiveCount: 3, version: 2 });
  });

  it('sends nothing once disposed (signed out or switched user)', async () => {
    const { store, server, engine } = await setup();
    await store.create(input);
    await engine.dispose();
    await engine.sync();
    expect(server.calls).toHaveLength(0);
    expect(await store.counts()).toMatchObject({ pending: 1 });
  });

  it('runs one sync at a time when asked twice', async () => {
    const { store, server, engine } = await setup();
    await store.create(input);
    await Promise.all([engine.sync(), engine.sync()]);
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });
});
