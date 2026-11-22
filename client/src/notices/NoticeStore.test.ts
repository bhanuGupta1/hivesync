import type { NoticeDto } from '@hivesync/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteLocalDb, openLocalDb, type LocalDb } from '../data/localDb';
import type { NoticesApi } from './noticesApi';
import { NoticeStore } from './NoticeStore';

const sent = {
  id: '64c000000000000000000001',
  state: 'published',
  currentRevision: 1,
  acknowledgements: [],
  acknowledged: false,
  version: 2,
} as unknown as NoticeDto;
const acked = {
  ...sent,
  acknowledged: true,
  acknowledgements: [{ revision: 1, userId: 'u-aroha', userName: 'Aroha Ngata', at: 'now' }],
} as NoticeDto;

let db: LocalDb;
beforeEach(async () => {
  await deleteLocalDb('notice-test');
  db = await openLocalDb('notice-test');
});
afterEach(() => db.close());

describe('NoticeStore', () => {
  it('keeps an acknowledgement when a download that started before it finishes after it', async () => {
    let answer: (list: NoticeDto[]) => void = () => {};
    const api = {
      list: () => new Promise<NoticeDto[]>((resolve) => (answer = resolve)),
      acknowledge: async () => acked,
    } as unknown as NoticesApi;
    const store = new NoticeStore(db, api);

    const download = store.refresh();
    await store.apply(() => api.acknowledge(sent.id, 1));
    answer([sent]);
    await download;

    expect((await store.saved())!.notices[0]).toMatchObject({ acknowledged: true });
  });

  it('does not bring back a draft deleted while a download was running', async () => {
    const draft = { ...sent, state: 'draft', currentRevision: null } as NoticeDto;
    let answer: (list: NoticeDto[]) => void = () => {};
    const api = {
      list: () => new Promise<NoticeDto[]>((resolve) => (answer = resolve)),
    } as unknown as NoticesApi;
    const store = new NoticeStore(db, api);
    await store.apply(async () => draft);

    const download = store.refresh();
    await store.apply(async () => undefined, draft.id);
    answer([draft]);
    await download;

    expect((await store.saved())!.notices).toEqual([]);
  });

  it('keeps a draft created while a download was running, though the download lacks it', async () => {
    const draft = { ...sent, id: '64c000000000000000000002', state: 'draft' } as NoticeDto;
    let answer: (list: NoticeDto[]) => void = () => {};
    const api = {
      list: () => new Promise<NoticeDto[]>((resolve) => (answer = resolve)),
    } as unknown as NoticesApi;
    const store = new NoticeStore(db, api);

    const download = store.refresh();
    await store.apply(async () => draft);
    answer([sent]);
    await download;

    expect((await store.saved())!.notices.map((n) => n.id)).toEqual([draft.id, sent.id]);
  });

  it('shares one download when refresh is asked for again while one is running', async () => {
    let calls = 0;
    let answer: (list: NoticeDto[]) => void = () => {};
    const api = {
      list: () => {
        calls += 1;
        return new Promise<NoticeDto[]>((resolve) => (answer = resolve));
      },
    } as unknown as NoticesApi;
    const store = new NoticeStore(db, api);

    const first = store.refresh();
    const second = store.refresh();
    answer([sent]);
    await Promise.all([first, second]);

    expect(calls).toBe(1);
  });

  it('takes a newer server copy over the saved one', async () => {
    const revised = { ...sent, currentRevision: 2, version: 3 } as NoticeDto;
    const api = { list: async () => [revised] } as unknown as NoticesApi;
    const store = new NoticeStore(db, api);
    await store.apply(async () => acked);
    await store.refresh();
    expect((await store.saved())!.notices[0]).toMatchObject({ version: 3, currentRevision: 2 });
  });
});
