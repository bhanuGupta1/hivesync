import { MAX_NOTICES_LISTED, type NoticeDto } from '@hivesync/shared';
import { describe, expect, it } from 'vitest';
import { HttpClient } from '../api/http';
import { NoticesApi } from './noticesApi';

describe('NoticesApi.list', () => {
  it('keeps asking for the next page while pages come back full', async () => {
    const asked: string[] = [];
    const at = '2026-11-01T00:00:00.000Z';
    const notice = (i: number) => ({ id: `n-${i}`, updatedAt: at }) as NoticeDto;
    const fetchImpl = async (url: string | URL | Request) => {
      asked.push(String(url));
      const body =
        asked.length === 1
          ? Array.from({ length: MAX_NOTICES_LISTED }, (_, i) => notice(i))
          : [notice(MAX_NOTICES_LISTED)];
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const api = new NoticesApi(new HttpClient('/api', fetchImpl as typeof fetch));

    expect(await api.list()).toHaveLength(MAX_NOTICES_LISTED + 1);
    expect(asked).toEqual([
      '/api/notices',
      `/api/notices?after=${encodeURIComponent(`${at}~n-${MAX_NOTICES_LISTED - 1}`)}`,
    ]);
  });
});
