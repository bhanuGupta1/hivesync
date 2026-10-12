import { describe, expect, it } from 'vitest';
import { OutboxModel } from '../src/modules/notifications/outboxModel.js';
import { hoursFromStart, SEED, signIn, useTestEnv, writeHeaders, type SignedIn } from './helpers.js';

const env = useTestEnv();

const draftBody = (over: Record<string, unknown> = {}) => ({
  orchardId: SEED.orchards.number3Road.toString(),
  recipientBusinessId: SEED.businesses.kauri.toString(),
  blockId: SEED.blocks.k4.toString(),
  product: 'Spirotetramat 100 SC',
  plannedStart: hoursFromStart(48),
  plannedEnd: hoursFromStart(51),
  beePrecautions: 'Do not apply while bees are foraging.',
  ...over,
});

async function createDraft(grant: SignedIn, over: Record<string, unknown> = {}) {
  const res = await grant.agent.post('/api/notices').set(writeHeaders(grant)).send(draftBody(over));
  expect(res.status).toBe(201);
  return res.body as { id: string; version: number };
}

async function publish(grant: SignedIn, id: string, baseVersion: number) {
  return grant.agent.post(`/api/notices/${id}/publish`).set(writeHeaders(grant)).send({ baseVersion });
}

describe('spray notice drafts', () => {
  it('creates a draft that only the orchard business can see', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const aroha = await signIn(env, SEED.users.aroha.email);
    const draft = await createDraft(grant);
    expect(draft).toMatchObject({ state: 'draft', currentRevision: null, version: 1 });
    await aroha.agent.get(`/api/notices/${draft.id}`).expect(404);
    const list = await aroha.agent.get('/api/notices').expect(200);
    expect(list.body.map((n: { id: string }) => n.id)).not.toContain(draft.id);
  });

  it('only sends notices to a pollination business working on the orchard', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const res = await grant.agent
      .post('/api/notices')
      .set(writeHeaders(grant))
      .send(draftBody({ orchardId: SEED.orchards.pongakawa.toString(), blockId: SEED.blocks.p1.toString(), recipientBusinessId: SEED.businesses.pukehina.toString() }));
    expect(res.status).toBe(422);
  });

  it("refuses blocks on another business's orchard", async () => {
    const lisa = await signIn(env, SEED.users.lisa.email);
    const res = await lisa.agent.post('/api/notices').set(writeHeaders(lisa)).send(draftBody());
    expect(res.status).toBe(403);
  });

  it('only lets orchard managers create notices', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent.post('/api/notices').set(writeHeaders(aroha)).send(draftBody());
    expect(res.status).toBe(403);
  });

  it('edits a draft without creating a revision', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant);
    const res = await grant.agent.patch(`/api/notices/${draft.id}`).set(writeHeaders(grant)).send({ baseVersion: 1, product: 'Copper' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'draft', revisions: [], version: 2 });
    expect(res.body.current.product).toBe('Copper');
  });

  it('deletes drafts but not published notices', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant);
    await grant.agent.delete(`/api/notices/${draft.id}`).query({ baseVersion: 1 }).set(writeHeaders(grant)).expect(204);
    const published = await grant.agent
      .delete(`/api/notices/${SEED.notices.k3Published}`)
      .query({ baseVersion: 2 })
      .set(writeHeaders(grant));
    expect(published.status).toBe(409);
    expect(published.body.error.code).toBe('invalid_transition');
  });

  it('rejects a stale version', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant);
    const res = await grant.agent.patch(`/api/notices/${draft.id}`).set(writeHeaders(grant)).send({ baseVersion: 7, product: 'Copper' });
    expect(res.status).toBe(409);
    expect(res.body.error.details.current.version).toBe(1);
  });
});

describe('publishing and the 24-hour rule', () => {
  it('publishes revision 1 and queues a notification', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant);
    const res = await publish(grant, draft.id, 1);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'published', currentRevision: 1, acknowledged: false });
    expect(await OutboxModel.countDocuments({ type: 'notice.published' })).toBe(1);
  });

  it('refuses to publish with less than 24 hours notice', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant, { plannedStart: hoursFromStart(23.9), plannedEnd: hoursFromStart(26) });
    const res = await publish(grant, draft.id, 1);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('notice_too_late');
  });

  it('allows publishing exactly 24 hours ahead', async () => {
    const grant = await signIn(env, SEED.users.grant.email);
    const draft = await createDraft(grant, { plannedStart: hoursFromStart(24), plannedEnd: hoursFromStart(26) });
    expect((await publish(grant, draft.id, 1)).status).toBe(200);
  });
});

describe('acknowledging, revising and cancelling', () => {
  const k3 = SEED.notices.k3Published.toString();

  it('lets the recipient business acknowledge the current revision once', async () => {
    const aroha = await signIn(env, SEED.users.aroha.email);
    const res = await aroha.agent.post(`/api/notices/${k3}/acknowledge`).set(writeHeaders(aroha)).send({ revision: 1 });
    expect(res.status).toBe(200);
    expect(res.body.acknowledged).toBe(true);
    expect(res.body.acknowledgements).toEqual([expect.objectContaining({ revision: 1, userName: 'Aroha Ngata' })]);

    const mere = await signIn(env, SEED.users.mere.email);
    const again = await mere.agent.post(`/api/notices/${k3}/acknowledge`).set(writeHeaders(mere)).send({ revision: 1 });
    expect(again.status).toBe(200);
    expect(again.body.acknowledgements).toHaveLength(1);
    expect(await OutboxModel.countDocuments({ type: 'notice.acknowledged' })).toBe(1);
  });

  it('does not let other businesses or managers acknowledge', async () => {
    const sam = await signIn(env, SEED.users.sam.email);
    await sam.agent.post(`/api/notices/${k3}/acknowledge`).set(writeHeaders(sam)).send({ revision: 1 }).expect(404);
    const grant = await signIn(env, SEED.users.grant.email);
    await grant.agent.post(`/api/notices/${k3}/acknowledge`).set(writeHeaders(grant)).send({ revision: 1 }).expect(403);
  });
