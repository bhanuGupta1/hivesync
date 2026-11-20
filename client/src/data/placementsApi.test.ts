import { MAX_PLACEMENTS_LISTED, type PlacementDto } from '@hivesync/shared';
import { describe, expect, it } from 'vitest';
import { HttpClient } from '../api/http';
import { PlacementsApi } from './placementsApi';

describe('PlacementsApi.list', () => {
  it('keeps asking for the next page while pages come back full', async () => {
    const asked: string[] = [];
    const placement = (i: number) => ({ id: `p-${i}`, removeBy: '2026-12-10' }) as PlacementDto;
    const fetchImpl = async (url: string | URL | Request) => {
      asked.push(String(url));
      const body =
        asked.length === 1
          ? Array.from({ length: MAX_PLACEMENTS_LISTED }, (_, i) => placement(i))
          : [placement(MAX_PLACEMENTS_LISTED)];
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const api = new PlacementsApi(new HttpClient('/api', fetchImpl as typeof fetch));

    const all = await api.list();

    expect(all).toHaveLength(MAX_PLACEMENTS_LISTED + 1);
    expect(asked).toEqual([
      '/api/placements?status=all',
      `/api/placements?status=all&after=${encodeURIComponent(`2026-12-10~p-${MAX_PLACEMENTS_LISTED - 1}`)}`,
    ]);
  });
});
