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
      return once(key, body, () => {
        const { baseVersion, ...changes } = body as { baseVersion: number };
        const current = records.get(id)!;
        if (current.version !== baseVersion) throw conflict(id);
        const next = { ...current, ...changes, version: current.version + 1 };
        records.set(id, next);
        return next;
      });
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
