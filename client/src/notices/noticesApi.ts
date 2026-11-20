import {
  MAX_NOTICES_LISTED,
  type NoticeCreate,
  type NoticeDto,
  type NoticeUpdate,
} from '@hivesync/shared';
import type { HttpClient } from '../api/http';

/**
 * Server calls for spray notices. Notices are only changed online (each change is checked against
 * the 24-hour rule and the current version on the server), so there is no offline queue here.
 */
export class NoticesApi {
  constructor(private readonly client: HttpClient) {}

  /** Every notice the caller may see: managers get their drafts too, beekeepers only sent ones. */
  async list() {
    const all: NoticeDto[] = [];
    for (let after = ''; ;) {
      const page = await this.client.get<NoticeDto[]>(
        `/notices${after && `?after=${encodeURIComponent(after)}`}`,
      );
      all.push(...page);
      const last = page.at(-1);
      if (page.length < MAX_NOTICES_LISTED || !last) return all;
      after = `${last.updatedAt}~${last.id}`;
    }
  }

  /** One notice with its revisions, acknowledgements and history. */
  get(id: string) {
    return this.client.get<NoticeDto>(`/notices/${id}`);
  }

  /** Saves a new draft. */
  create(input: NoticeCreate) {
    return this.client.post<NoticeDto>('/notices', { body: input });
  }

  /** Edits a draft, or revises a published notice (which creates a new revision). */
  update(id: string, input: NoticeUpdate) {
    return this.client.patch<NoticeDto>(`/notices/${id}`, { body: input });
  }

  /** Sends a draft to the pollination business (needs 24 hours' notice). */
  publish(id: string, baseVersion: number) {
    return this.client.post<NoticeDto>(`/notices/${id}/publish`, { body: { baseVersion } });
  }

  /** Cancels a published notice; it stays in history and the beekeeper is told. */
  cancel(id: string, baseVersion: number) {
    return this.client.post<NoticeDto>(`/notices/${id}/cancel`, { body: { baseVersion } });
  }

  /** Deletes a draft that was never sent. */
  remove(id: string, baseVersion: number) {
    return this.client.delete<void>(`/notices/${id}?baseVersion=${baseVersion}`);
  }

  /** Records that the caller's business has seen this revision of the plan. */
  acknowledge(id: string, revision: number) {
    return this.client.post<NoticeDto>(`/notices/${id}/acknowledge`, { body: { revision } });
  }
}
