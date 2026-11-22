import { MAX_PLACEMENTS_LISTED, type OrchardDto, type PlacementDto } from '@hivesync/shared';
import { http, type HttpClient } from '../api/http';

/** Server calls for placements and orchards. Writes always carry an Idempotency-Key. */
export class PlacementsApi {
  constructor(private readonly client: HttpClient = http) {}

  /** Every placement the caller may see (active and collected; removed ones are excluded). */
  async list() {
    // A minute's margin for clock differences between this device and the server.
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    const all: PlacementDto[] = [];
    for (let after = ''; ;) {
      const page = await this.client.get<PlacementDto[]>(
        `/placements?status=all${after && `&after=${encodeURIComponent(after)}`}`,
      );
      all.push(...page);
      const last = page.at(-1);
      if (page.length < MAX_PLACEMENTS_LISTED || !last) break;
      after = `${last.removeBy}~${last.id}`;
    }
    if (all.length < MAX_PLACEMENTS_LISTED) return all;
    // A placement edited while later pages were read can move behind the cursor; fetch what
    // changed since the download began and keep the newest version of each.
    const byId = new Map(all.map((p) => [p.id, p]));
    const changed = await this.client.get<PlacementDto[]>(
      `/placements?status=all&changedSince=${encodeURIComponent(startedAt)}`,
    );
    for (const p of changed) {
      const seen = byId.get(p.id);
      if (!seen || p.version >= seen.version) byId.set(p.id, p);
    }
    return [...byId.values()];
  }

  /** Orchards and blocks in the caller's scope. */
  orchards() {
    return this.client.get<OrchardDto[]>('/orchards');
  }

  /** Creates a placement with a client-generated UUID. */
  create(id: string, body: unknown, key: string) {
    return this.client.put<PlacementDto>(`/placements/${id}`, { body, idempotencyKey: key });
  }

  /** Applies changes on top of `baseVersion` (in the body). */
  update(id: string, body: unknown, key: string) {
    return this.client.patch<PlacementDto>(`/placements/${id}`, { body, idempotencyKey: key });
  }

  /** Removes a placement entered by mistake (soft delete on the server). */
  remove(id: string, baseVersion: number, key: string) {
    return this.client.delete<PlacementDto>(`/placements/${id}?baseVersion=${baseVersion}`, {
      idempotencyKey: key,
    });
  }
}
