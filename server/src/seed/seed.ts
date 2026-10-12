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
