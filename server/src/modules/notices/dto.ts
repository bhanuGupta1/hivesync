import type { NoticeContent, NoticeDto, NoticeHistoryEntry } from '@hivesync/shared';
import { UserModel } from '../users/model.js';
import type { Notice } from './model.js';

export type NoticeRecord = Notice & {
  _id: { toString(): string };
  createdAt: Date;
  updatedAt: Date;
};

interface StoredContent {
  blockId: { toString(): string };
  product: string;
  plannedStart: Date;
  plannedEnd: Date;
  beePrecautions: string;
}

function content(c: StoredContent): NoticeContent {
  return {
    blockId: c.blockId.toString(),
    product: c.product,
    plannedStart: c.plannedStart.toISOString(),
    plannedEnd: c.plannedEnd.toISOString(),
    beePrecautions: c.beePrecautions,
  };
}

export async function toNoticeDtos(notices: NoticeRecord[]): Promise<NoticeDto[]> {
  const userIds = new Set<string>();
  for (const n of notices) {
    userIds.add(n.createdBy.toString());
    n.revisions.forEach((r) => userIds.add(r.publishedBy.toString()));
    n.acknowledgements.forEach((a) => userIds.add(a.userId.toString()));
  }
  const users = await UserModel.find({ _id: { $in: [...userIds] } }, { name: 1 }).lean();
  const names = new Map(users.map((u) => [u._id.toString(), u.name]));
  const nameOf = (id: { toString(): string }) => names.get(id.toString()) ?? 'Former user';

  return notices.map((n) => {
    const history: NoticeHistoryEntry[] = [
      {
        type: 'created' as const,
        at: n.createdAt.toISOString(),
        userName: nameOf(n.createdBy),
        revision: null,
      },
      ...n.revisions.map((r) => ({
        type: r.number === 1 ? ('published' as const) : ('revised' as const),
        at: r.publishedAt.toISOString(),
        userName: nameOf(r.publishedBy),
        revision: r.number,
      })),
      ...n.acknowledgements.map((a) => ({
        type: 'acknowledged' as const,
        at: a.at.toISOString(),
        userName: nameOf(a.userId),
        revision: a.revision,
      })),
      ...(n.cancelledAt
        ? [
            {
              type: 'cancelled' as const,
              at: n.cancelledAt.toISOString(),
              userName: '',
              revision: n.currentRevision ?? null,
            },
          ]
        : []),
    ].sort((a, b) => b.at.localeCompare(a.at));

    return {
      id: n._id.toString(),
      orchardId: n.orchardId.toString(),
      orchardBusinessId: n.orchardBusinessId.toString(),
      recipientBusinessId: n.recipientBusinessId.toString(),
      state: n.state,
      current: content(n.content),
      currentRevision: n.currentRevision ?? null,
      revisions: n.revisions.map((r) => ({
        ...content(r),
        number: r.number,
        publishedAt: r.publishedAt.toISOString(),
        publishedBy: r.publishedBy.toString(),
      })),
      acknowledgements: n.acknowledgements.map((a) => ({
        revision: a.revision,
        userId: a.userId.toString(),
        userName: nameOf(a.userId),
        at: a.at.toISOString(),
      })),
      acknowledged:
        n.currentRevision != null &&
        n.acknowledgements.some((a) => a.revision === n.currentRevision),
      cancelledAt: n.cancelledAt ? n.cancelledAt.toISOString() : null,
      history,
      createdBy: n.createdBy.toString(),
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
      version: n.version,
    };
  });
}

export async function toNoticeDto(notice: NoticeRecord) {
  const [dto] = await toNoticeDtos([notice]);
  return dto!;
}
