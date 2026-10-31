import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import { BusinessModel } from '../modules/businesses/model.js';
import { SessionModel } from '../modules/auth/sessionModel.js';
import { OperationModel } from '../modules/idempotency/model.js';
import { NoticeModel } from '../modules/notices/model.js';
import { OutboxModel } from '../modules/notifications/outboxModel.js';
import { OrchardModel } from '../modules/orchards/model.js';
import { PlacementModel } from '../modules/placements/model.js';
import { PushSubscriptionModel } from '../modules/push/subscriptionModel.js';
import { UserModel } from '../modules/users/model.js';

const id = (hex: string) => new Types.ObjectId(hex.padStart(24, '0'));

/** Fixed ids so tests, end-to-end runs and the Postman collection can refer to the same records. */
export const SEED = {
  businesses: {
    kauri: id('b1'),
    pukehina: id('b2'),
    tePukeGold: id('b3'),
    pongakawa: id('b4'),
  },
  users: {
    aroha: { id: id('a1'), email: 'aroha@kauri.test' },
    mere: { id: id('a2'), email: 'mere@kauri.test' },
    sam: { id: id('a3'), email: 'sam@pukehina.test' },
    grant: { id: id('a4'), email: 'grant@tepukegold.test' },
    lisa: { id: id('a5'), email: 'lisa@pongakawa.test' },
  },
  orchards: {
    number3Road: id('c1'),
    pongakawa: id('c2'),
    maketu: id('c3'),
  },
  blocks: {
    k1: id('d1'),
    k2: id('d2'),
    k3: id('d3'),
    k4: id('d4'),
    p1: id('d5'),
    p2: id('d6'),
    m1: id('d7'),
  },
  placements: {
    k1: '7b6f2a10-0000-4000-8000-000000000001',
    k3: '7b6f2a10-0000-4000-8000-000000000003',
    p2: '7b6f2a10-0000-4000-8000-000000000006',
    m1: '7b6f2a10-0000-4000-8000-000000000007',
  },
  notices: {
    k3Published: id('e1'),
    k2Draft: id('e2'),
  },
} as const;

export interface SeedOptions {
  now: Date;
  /** Real Google accounts to sign in as the demo beekeeper and orchard manager. */
  beekeeperEmail?: string;
  managerEmail?: string;
}

export async function seedDatabase({ now, beekeeperEmail, managerEmail }: SeedOptions) {
  await Promise.all([
    BusinessModel.deleteMany({}),
    UserModel.deleteMany({}),
    OrchardModel.deleteMany({}),
    PlacementModel.deleteMany({}),
    NoticeModel.deleteMany({}),
    SessionModel.deleteMany({}),
    OperationModel.deleteMany({}),
    PushSubscriptionModel.deleteMany({}),
    OutboxModel.deleteMany({}),
  ]);

  const { businesses: b, users: u, orchards: o, blocks: k, placements: p, notices: n } = SEED;
  const nz = DateTime.fromJSDate(now, { zone: 'Pacific/Auckland' });
  const day = (offset: number) => nz.plus({ days: offset }).toISODate()!;
  const at = (offset: number, hour: number) =>
    nz.plus({ days: offset }).set({ hour, minute: 0, second: 0, millisecond: 0 }).toJSDate();

  await BusinessModel.insertMany([
    { _id: b.kauri, name: 'Kauri Pollination Ltd', kind: 'pollination' },
    { _id: b.pukehina, name: 'Pukehina Apiaries', kind: 'pollination' },
    { _id: b.tePukeGold, name: 'Te Puke Gold Orchards', kind: 'orchard' },
    { _id: b.pongakawa, name: 'Pongakawa Orchard Co', kind: 'orchard' },
  ]);

  await UserModel.insertMany([
    {
      _id: u.aroha.id,
      email: beekeeperEmail || u.aroha.email,
      name: 'Aroha Ngata',
      role: 'beekeeper',
      businessId: b.kauri,
    },
    {
      _id: u.mere.id,
      email: u.mere.email,
      name: 'Mere Tapsell',
      role: 'beekeeper',
      businessId: b.kauri,
    },
    {
      _id: u.sam.id,
      email: u.sam.email,
      name: 'Sam Patel',
      role: 'beekeeper',
      businessId: b.pukehina,
    },
    {
      _id: u.grant.id,
      email: managerEmail || u.grant.email,
      name: 'Grant Mitchell',
      role: 'orchardManager',
      businessId: b.tePukeGold,
    },
    {
      _id: u.lisa.id,
      email: u.lisa.email,
      name: 'Lisa Chen',
      role: 'orchardManager',
      businessId: b.pongakawa,
    },
  ]);

  await OrchardModel.insertMany([
    {
      _id: o.number3Road,
      name: 'Number 3 Road',
      region: 'Te Puke',
      businessId: b.tePukeGold,
      pollinatorBusinessIds: [b.kauri, b.pukehina],
      blocks: [
        { _id: k.k1, code: 'K1', name: 'Front pergola', variety: 'Gold3', hectares: 2.1 },
        { _id: k.k2, code: 'K2', name: 'Shelter belt', variety: 'Gold3', hectares: 1.8 },
        { _id: k.k3, code: 'K3', name: 'Back pergola', variety: 'Gold3', hectares: 2.6 },
        { _id: k.k4, code: 'K4', name: 'Creek block', variety: 'Gold3', hectares: 2.4 },
      ],
    },
    {
      _id: o.pongakawa,
      name: 'Pongakawa',
      region: 'Pongakawa',
      businessId: b.tePukeGold,
      pollinatorBusinessIds: [b.kauri],
      blocks: [
        { _id: k.p1, code: 'P1', name: 'Road block', variety: 'Hayward', hectares: 3.0 },
        { _id: k.p2, code: 'P2', name: 'Hill block', variety: 'Hayward', hectares: 2.2 },
      ],
    },
    {
      _id: o.maketu,
      name: 'Maketu Road',
      region: 'Maketu',
      businessId: b.pongakawa,
      pollinatorBusinessIds: [b.kauri],
      blocks: [{ _id: k.m1, code: 'M1', name: 'Main block', variety: 'Gold3', hectares: 4.0 }],
    },
  ]);

  const placement = (
    _id: string,
    orchardId: Types.ObjectId,
    blockId: Types.ObjectId,
    hiveCount: number,
    placed: number,
    remove: number,
    notes = '',
  ) => ({
    _id,
    orchardId,
    blockId,
    pollinatorBusinessId: b.kauri,
    hiveCount,
    placedOn: day(placed),
    removeBy: day(remove),
    notes,
    createdBy: u.aroha.id,
    updatedBy: u.aroha.id,
  });
  await PlacementModel.insertMany([
    placement(p.k1, o.number3Road, k.k1, 12, -10, 3, 'Gate code 4471. Track muddy after rain.'),
    placement(p.k3, o.number3Road, k.k3, 20, -6, 21),
    placement(p.p2, o.pongakawa, k.p2, 24, -12, 4),
    placement(p.m1, o.maketu, k.m1, 30, -4, 18),
  ]);

  const precautions =
    'Do not apply while bees are foraging. Close or remove hives from the block before spraying. Do not spray onto flowering plants.';
  const published = {
    blockId: k.k3,
    product: 'Spirotetramat 100 SC',
    plannedStart: at(8, 6),
    plannedEnd: at(8, 9),
    beePrecautions: precautions,
  };
  await NoticeModel.insertMany(
    [
      {
        _id: n.k3Published,
        orchardId: o.number3Road,
        orchardBusinessId: b.tePukeGold,
        recipientBusinessId: b.kauri,
        state: 'published',
        content: published,
        revisions: [{ number: 1, ...published, publishedAt: at(-2, 15), publishedBy: u.grant.id }],
        currentRevision: 1,
        acknowledgements: [],
        createdBy: u.grant.id,
        version: 2,
        createdAt: at(-2, 14),
        updatedAt: at(-2, 15),
      },
      {
        _id: n.k2Draft,
        orchardId: o.number3Road,
        orchardBusinessId: b.tePukeGold,
        recipientBusinessId: b.kauri,
        state: 'draft',
        content: {
          blockId: k.k2,
          product: 'Copper hydroxide',
          plannedStart: at(14, 6),
          plannedEnd: at(14, 8),
          beePrecautions: precautions,
        },
        createdBy: u.grant.id,
        version: 1,
        createdAt: at(-1, 10),
        updatedAt: at(-1, 10),
      },
    ],
    { timestamps: false },
  );
}
