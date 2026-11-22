import type { OrchardDto, PlacementDto } from '@hivesync/shared';
import { http, type HttpClient } from '../api/http';

/** Server calls for placements and orchards. Writes always carry an Idempotency-Key. */
export class PlacementsApi {
  constructor(private readonly client: HttpClient = http) {}

  /** Every placement the caller may see (active and collected; removed ones are excluded). */
  list() {
    return this.client.get<PlacementDto[]>('/placements?status=all');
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
