import { NOTICE_MIN_LEAD_HOURS } from '@hivesync/shared';
import { HttpError } from '../../lib/errors.js';

/**
 * Decides whether a spray plan may be published or revised now. Swapping the policy (for example a
 * 48-hour rule for one orchard) needs no change to NoticeService.
 */
export interface PublishPolicy {
  assertCanPublish(plannedStart: Date, now: Date): void;
}

export class MinimumLeadTimePolicy implements PublishPolicy {
  constructor(private readonly hours = NOTICE_MIN_LEAD_HOURS) {}

  assertCanPublish(plannedStart: Date, now: Date) {
    if (plannedStart.getTime() - now.getTime() < this.hours * 60 * 60 * 1000) {
      throw new HttpError(
        422,
        'notice_too_late',
        `Notices must be published at least ${this.hours} hours before the spray starts. Cancel and phone the beekeeper for late changes.`,
      );
    }
  }
}
