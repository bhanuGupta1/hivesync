import { MAX_NOTICES_LISTED, type NoticeDto } from '@hivesync/shared';
import { describe, expect, it } from 'vitest';
import { HttpClient } from '../api/http';
import { NoticesApi } from './noticesApi';

describe('NoticesApi.list', () => {
  it('keeps asking for the next page while pages come back full', async () => {
    const asked: string[] = [];
    const at = '2026-11-01T00:00:00.000Z';
    const notice = (i: number, version = 1) =>
      ({ id: `n-${i}`, updatedAt: at, version }) as NoticeDto;
    const fetchImpl = async (url: string | URL | Request) => {
      asked.push(String(url));
      // Page 1, then page 2, then page 1 again: meanwhile n-5 was edited and moved to the front.
      const body =
        asked.length === 1
          ? Array.from({ length: MAX_NOTICES_LISTED }, (_, i) => notice(i))
          : asked.length === 2
            ? [notice(MAX_NOTICES_LISTED)]
            : [notice(5, 2)];
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const api = new NoticesApi(new HttpClient('/api', fetchImpl as typeof fetch));

    const all = await api.list();
    expect(all).toHaveLength(MAX_NOTICES_LISTED + 1);
    expect(all.find((n) => n.id === 'n-5')?.version).toBe(2);
    expect(asked).toEqual([
      '/api/notices',
      `/api/notices?after=${encodeURIComponent(`${at}~n-${MAX_NOTICES_LISTED - 1}`)}`,
      '/api/notices',
    ]);
  });
});
