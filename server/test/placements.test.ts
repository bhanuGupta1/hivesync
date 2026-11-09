import { describe, expect, it } from 'vitest';
import { OutboxModel } from '../src/modules/notifications/outboxModel.js';
import { OrchardModel } from '../src/modules/orchards/model.js';
import { key, SEED, signIn, useTestEnv, writeHeaders, type SignedIn } from './helpers.js';

const env = useTestEnv();
const NEW_ID = '9d1b1a2e-3f4c-4a5b-8c6d-7e8f9a0b1c2d';

const body = (over: Record<string, unknown> = {}) => ({
  orchardId: SEED.orchards.number3Road.toString(),
  blockId: SEED.blocks.k4.toString(),
  hiveCount: 16,
  placedOn: '2026-10-12',
  removeBy: '2026-11-06',
  ...over,
});

function create(s: SignedIn, payload = body(), idempotencyKey = key(), id = NEW_ID) {
  return s.agent
    .put(`/api/placements/${id}`)
    .set(writeHeaders(s, { 'Idempotency-Key': idempotencyKey }))
    .send(payload);
}

describe('creating placements', () => {
  it('creates a placement with a client-generated id at version 1', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await create(aroha);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: NEW_ID, hiveCount: 16, version: 1, collectedOn: null });
    expect(res.body.pollinatorBusinessId).toBe(SEED.businesses.kauri.toString());
    expect(res.headers['idempotent-replayed']).toBe('false');
  });

  it('replays a repeated request instead of creating it twice', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const k = key();
    const first = await create(aroha, body(), k);
    const again = await create(aroha, body(), k);
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await OutboxModel.countDocuments({ type: 'placement.created' })).toBe(1);
  });

  it('refuses to reuse a key for a different request', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const k = key();
    await create(aroha, body(), k).expect(201);
    const res = await create(aroha, body({ hiveCount: 17 }), k);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('idempotency_mismatch');
  });

  it('requires an Idempotency-Key', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .put(`/api/placements/${NEW_ID}`)
      .set(writeHeaders(aroha))
      .send(body());
    expect(res.status).toBe(400);
  });

  it.each([
    ['unknown field', { version: 99 }],
    ['zero hives', { hiveCount: 0 }],
    ['too many hives', { hiveCount: 501 }],
    ['remove-by before placed', { removeBy: '2026-10-01' }],
    ['operator injection', { orchardId: { $ne: null } }],
  ])('rejects %s with field errors', async (_label, over) => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await create(aroha, body(over));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: expect.any(String) })]),
    );
  });

  it('refuses orchards the business is not assigned to', async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    const res = await create(
      sam,
      body({ orchardId: SEED.orchards.maketu.toString(), blockId: SEED.blocks.m1.toString() }),
    );
    expect(res.status).toBe(403);
  });

  it('refuses a block from a different orchard', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await create(aroha, body({ blockId: SEED.blocks.m1.toString() }));
    expect(res.status).toBe(403);
  });

  it('stops working on an orchard once the assignment is removed', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    await OrchardModel.updateOne(
      { _id: SEED.orchards.number3Road },
      { $pull: { pollinatorBusinessIds: SEED.businesses.kauri } },
    );
    expect((await create(aroha)).status).toBe(403);
  });

  it('only lets beekeepers create placements', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    expect((await create(grant)).status).toBe(403);
  });

  it('refuses an id that already exists', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await create(aroha, body(), key(), SEED.placements.k3);
    expect(res.status).toBe(409);
    expect(res.body.error.details.current.id).toBe(SEED.placements.k3);
  });
});

describe('reading placements', () => {
  it("shows a beekeeper only their own business's placements", async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    const res = await sam.agent.get('/api/placements').expect(200);
    expect(res.body).toEqual([]);
  });

  it("shows an orchard manager the placements on their business's orchards only", async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const ids = (await grant.agent.get('/api/placements').expect(200)).body.map(
      (p: { id: string }) => p.id,
    );
    expect(ids.sort()).toEqual([SEED.placements.k1, SEED.placements.k3, SEED.placements.p2].sort());

    const lisa = await signIn(env, SEED.users.lisa.email);
    const lisaIds = (await lisa.agent.get('/api/placements').expect(200)).body.map(
      (p: { id: string }) => p.id,
    );
    expect(lisaIds).toEqual([SEED.placements.m1]);
  });

  it('filters by orchard and status, soonest remove-by first', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .get('/api/placements')
      .query({ orchardId: SEED.orchards.number3Road.toString(), status: 'active' });
    expect(res.body.map((p: { id: string }) => p.id)).toEqual([
      SEED.placements.k1,
      SEED.placements.k3,
    ]);
  });

  it("cannot widen a manager's view with an orchard filter", async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const res = await grant.agent
      .get(`/api/placements?orchardId=${SEED.orchards.maketu.toString()}`)
      .expect(200);
    expect(res.body).toEqual([]);
  });

  it("hides another business's placement as not found", async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    await sam.agent.get(`/api/placements/${SEED.placements.k1}`).expect(404);
  });
});

describe('updating and removing placements', () => {
  it('updates with the current version and increments it', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .patch(`/api/placements/${SEED.placements.k3}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, hiveCount: 22 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      hiveCount: 22,
      version: 2,
      updatedBy: SEED.users.aroha.id.toString(),
    });
  });

  it('rejects a stale version with the current record, without losing the other change', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const mere = await signIn(env, SEED.users.mere.email);
    await mere.agent
      .patch(`/api/placements/${SEED.placements.k3}`)
      .set(writeHeaders(mere, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, hiveCount: 18 })
      .expect(200);
    const res = await aroha.agent
      .patch(`/api/placements/${SEED.placements.k3}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, hiveCount: 16 });
    expect(res.status).toBe(409);
    expect(res.body.error.details.current).toMatchObject({ hiveCount: 18, version: 2 });
  });

  it('checks dates against the merged record', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .patch(`/api/placements/${SEED.placements.k3}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, removeBy: '2026-01-01' });
    expect(res.status).toBe(422);
  });

  it('records a collection and queues a notification for the orchard manager', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .patch(`/api/placements/${SEED.placements.k1}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, collectedOn: '2026-10-12' })
      .expect(200);
    expect(res.body.collectedOn).toBe('2026-10-12');
    const events = await OutboxModel.find({ type: 'placement.collected' }).lean();
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ placementId: SEED.placements.k1, hiveCount: 12 });
  });

  it('removes a placement softly; it then reads as missing and its id cannot be reused', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent
      .delete(`/api/placements/${SEED.placements.k3}`)
      .query({ baseVersion: 1 })
      .set(writeHeaders(aroha, { 'Idempotency-Key': key() }));
    expect(res.status).toBe(200);
    expect(res.body.deletedAt).toEqual(expect.any(String));
    await aroha.agent.get(`/api/placements/${SEED.placements.k3}`).expect(404);
    expect((await create(aroha, body(), key(), SEED.placements.k3)).status).toBe(409);
  });

  it('does not let one pollination business change another business’s placement', async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    const res = await sam.agent
      .patch(`/api/placements/${SEED.placements.k3}`)
      .set(writeHeaders(sam, { 'Idempotency-Key': key() }))
      .send({ baseVersion: 1, hiveCount: 1 });
    expect(res.status).toBe(404);
  });

  it('replays an offline chain of create then edit in order', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const createKey = key();
    const editKey = key();
    const created = await create(aroha, body(), createKey);
    const edited = await aroha.agent
      .patch(`/api/placements/${NEW_ID}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': editKey }))
      .send({ baseVersion: created.body.version, hiveCount: 18 });
    // The phone lost both responses and replays the queue.
    const replayCreate = await create(aroha, body(), createKey);
    const replayEdit = await aroha.agent
      .patch(`/api/placements/${NEW_ID}`)
      .set(writeHeaders(aroha, { 'Idempotency-Key': editKey }))
      .send({ baseVersion: 1, hiveCount: 18 });
    expect(replayCreate.body).toEqual(created.body);
    expect(replayEdit.status).toBe(200);
    expect(replayEdit.body).toEqual(edited.body);
    expect(replayEdit.body.version).toBe(2);
  });
});
