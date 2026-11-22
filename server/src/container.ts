import { IdempotencyStore } from './modules/idempotency/service.js';
import { MinimumLeadTimePolicy } from './modules/notices/publishPolicy.js';
import { NoticeRepository } from './modules/notices/repository.js';
import { NoticeService } from './modules/notices/service.js';
import { OutboxPublisher } from './modules/notifications/outbox.js';
import { OrchardRepository } from './modules/orchards/repository.js';
import { PlacementRepository } from './modules/placements/repository.js';
import { PlacementService } from './modules/placements/service.js';

/** Composition root: the one place that decides which implementation each service gets. */
export function createServices() {
  const orchards = new OrchardRepository();
  const events = new OutboxPublisher();
  return {
    orchards,
    placements: new PlacementService(
      new PlacementRepository(orchards),
      orchards,
      new IdempotencyStore(),
      events,
    ),
    notices: new NoticeService(
      new NoticeRepository(),
      orchards,
      events,
      new MinimumLeadTimePolicy(),
    ),
  };
}

export type Services = ReturnType<typeof createServices>;
