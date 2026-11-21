import { MAX_PLACEMENTS_LISTED, type PlacementDto } from '@hivesync/shared';
import { describe, expect, it } from 'vitest';
import { HttpClient } from '../api/http';
import { PlacementsApi } from './placementsApi';

describe('PlacementsApi.list', () => {
  it('keeps asking for the next page while pages come back full', async () => {
    const asked: string[] = [];
    const placement = (i: number, version = 1) =>
      ({ id: `p-${i}`, removeBy: '2026-12-10', version }) as PlacementDto;
    const fetchImpl = async (url: string | URL | Request) => {
      asked.push(String(url));
      // Page 1, page 2, then what changed meanwhile: p-3 was edited during the download.
      const body =
        asked.length === 1
          ? Array.from({ length: MAX_PLACEMENTS_LISTED }, (_, i) => placement(i))
          : asked.length === 2
            ? [placement(MAX_PLACEMENTS_LISTED)]
            : [placement(3, 2)];
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const api = new PlacementsApi(new HttpClient('/api', fetchImpl as typeof fetch));

    const all = await api.list();

    expect(all).toHaveLength(MAX_PLACEMENTS_LISTED + 1);
    expect(all.find((p) => p.id === 'p-3')?.version).toBe(2);
    expect(asked.slice(0, 2)).toEqual([
      '/api/placements?status=all',
      `/api/placements?status=all&after=${encodeURIComponent(`2026-12-10~p-${MAX_PLACEMENTS_LISTED - 1}`)}`,
    ]);
    expect(asked[2]).toMatch(/^\/api\/placements\?status=all&changedSince=/);
  });
});
