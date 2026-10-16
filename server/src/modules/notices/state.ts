import type { NoticeState } from '@hivesync/shared';
import { invalidTransition } from '../../lib/errors.js';

export type NoticeAction = 'edit' | 'publish' | 'revise' | 'cancel' | 'delete' | 'acknowledge';

interface StateBehaviour {
  allows: ReadonlySet<NoticeAction>;
  /** The state a notice moves to after an action, when it changes. */
  next: Partial<Record<NoticeAction, NoticeState>>;
  refusal: string;
}

/**
 * State pattern: each notice state decides which actions it allows and where they lead, so the
 * lifecycle rules live here instead of in conditionals spread across the service.
 */
export const NOTICE_STATE_BEHAVIOUR: Record<NoticeState, StateBehaviour> = {
  draft: {
    allows: new Set(['edit', 'publish', 'delete']),
    next: { publish: 'published' },
    refusal: 'Drafts can only be edited, published or deleted',
  },
  published: {
    allows: new Set(['revise', 'cancel', 'acknowledge']),
    next: { cancel: 'cancelled' },
    refusal: 'Published notices can only be revised, cancelled or acknowledged',
  },
  cancelled: {
    allows: new Set(),
    next: {},
    refusal: 'This notice has been cancelled and can no longer change',
  },
};

export function assertAllowed(state: NoticeState, action: NoticeAction) {
  const behaviour = NOTICE_STATE_BEHAVIOUR[state];
  if (!behaviour.allows.has(action)) throw invalidTransition(behaviour.refusal);
  return behaviour.next[action] ?? state;
}
