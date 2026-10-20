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
  return s.agent.put(`/api/placements/${id}`).set(writeHeaders(s, { 'Idempotency-Key': idempotencyKey })).send(payload);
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
    const res = await aroha.agent.put(`/api/placements/${NEW_ID}`).set(writeHeaders(aroha)).send(body());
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
    expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: expect.any(String) })]));
  });

  it('refuses orchards the business is not assigned to', async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    const res = await create(sam, body({ orchardId: SEED.orchards.maketu.toString(), blockId: SEED.blocks.m1.toString() }));
