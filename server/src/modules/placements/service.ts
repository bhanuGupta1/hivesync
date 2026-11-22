import {
  placementDateProblems,
  type PlacementCreate,
  type PlacementDto,
  type PlacementListQuery,
  type PlacementUpdate,
} from '@hivesync/shared';
import type { ClientSession, Types } from 'mongoose';
import {
  forbidden,
  HttpError,
  notFound,
  validationFailed,
  versionConflict,
} from '../../lib/errors.js';
import type { IdempotencyStore } from '../idempotency/service.js';
import type { EventPublisher } from '../notifications/outbox.js';
import type { OrchardRepository } from '../orchards/repository.js';
import type { UserDoc } from '../users/model.js';
import { toPlacementDto, type PlacementRepository } from './repository.js';

export interface MutationRequest {
  /** Idempotency-Key sent by the client. */
  key: string;
  /** Fingerprint of the validated request, so a reused key with different details is refused. */
  print: string;
}

/**
 * Business rules for hive placements: who may place hives where, date rules, version checks and the
 * events that notify orchard managers. Storage, idempotency and notifications are injected.
 */
export class PlacementService {
  constructor(
    private readonly placements: PlacementRepository,
    private readonly orchards: OrchardRepository,
    private readonly idempotency: IdempotencyStore,
    private readonly events: EventPublisher,
  ) {}

  async list(user: UserDoc, query: PlacementListQuery) {
    return (await this.placements.list(user, query)).map(toPlacementDto);
  }

  async get(user: UserDoc, id: string) {
    const placement = await this.placements.findVisible(user, id);
    if (!placement) throw notFound('Placement');
    return toPlacementDto(placement);
  }

  async create(user: UserDoc, id: string, input: PlacementCreate, request: MutationRequest) {
    await this.requireAssignedBlock(user, input.orchardId, input.blockId);
    const result = await this.idempotency.runOnce<PlacementDto>(
      user,
      request.key,
      request.print,
      async (session) => {
        const existing = await this.placements.findAnyById(id, session);
        if (existing) {
          if (existing.deletedAt || !existing.pollinatorBusinessId.equals(user.businessId)) {
            throw new HttpError(409, 'version_conflict', 'A placement with this id already exists');
          }
          throw versionConflict(toPlacementDto(existing));
        }
        const created = await this.placements.create(
          {
            _id: id,
            orchardId: input.orchardId as unknown as Types.ObjectId,
            blockId: input.blockId as unknown as Types.ObjectId,
            pollinatorBusinessId: user.businessId,
            hiveCount: input.hiveCount,
            placedOn: input.placedOn,
            removeBy: input.removeBy,
            collectedOn: null,
            notes: input.notes ?? '',
            createdBy: user._id,
            updatedBy: user._id,
            version: 1,
            deletedAt: null,
          },
          session,
        );
        await this.events.publish(session, 'placement.created', {
          placementId: id,
          orchardId: input.orchardId,
          blockId: input.blockId,
          hiveCount: input.hiveCount,
          actorId: user.id,
        });
        return { status: 201, body: toPlacementDto(created) };
      },
    );
    return this.stillAssigned(user, result);
  }

  async update(user: UserDoc, id: string, input: PlacementUpdate, request: MutationRequest) {
    const { baseVersion, ...changes } = input;
    const result = await this.idempotency.runOnce<PlacementDto>(
      user,
      request.key,
      request.print,
      async (session) => {
        const current = await this.placements.findOwnedActive(user, id, session);
        if (!current) throw notFound('Placement');
        const orchardId = current.orchardId.toString();
        await this.requireAssignedBlock(
          user,
          orchardId,
          changes.blockId ?? current.blockId.toString(),
        );

        const problems = placementDateProblems({
          placedOn: changes.placedOn ?? current.placedOn,
          removeBy: changes.removeBy ?? current.removeBy,
          collectedOn:
            changes.collectedOn === undefined ? current.collectedOn : changes.collectedOn,
        });
        if (problems.length > 0) throw validationFailed(problems);

        const updated = await this.placements.updateIfVersion(
          user,
          id,
          baseVersion,
          changes,
          session,
        );
        if (!updated) return this.conflict(user, id, session);

        if (!current.collectedOn && updated.collectedOn) {
          await this.events.publish(session, 'placement.collected', {
            placementId: id,
            orchardId,
            blockId: updated.blockId.toString(),
            hiveCount: updated.hiveCount,
            actorId: user.id,
          });
        }
        return { status: 200, body: toPlacementDto(updated) };
      },
    );
    return this.stillAssigned(user, result);
  }

  /** Soft delete for a placement entered by mistake (collections are recorded with update). */
  async remove(
    user: UserDoc,
    id: string,
    baseVersion: number,
    request: MutationRequest,
    now: Date,
  ) {
    const result = await this.idempotency.runOnce<PlacementDto>(
      user,
      request.key,
      request.print,
      async (session) => {
        const current = await this.placements.findOwnedActive(user, id, session);
        if (!current) throw notFound('Placement');
        await this.requireAssignedBlock(
          user,
          current.orchardId.toString(),
          current.blockId.toString(),
        );
        const deleted = await this.placements.updateIfVersion(
          user,
          id,
          baseVersion,
          { deletedAt: now },
          session,
        );
        if (!deleted) return this.conflict(user, id, session);
        return { status: 200, body: toPlacementDto(deleted) };
      },
    );
    return this.stillAssigned(user, result);
  }

  private async requireAssignedBlock(user: UserDoc, orchardId: string, blockId: string) {
    const found = await this.orchards.findAssignedBlock(user, orchardId, blockId);
    if (!found) throw forbidden("Your business isn't assigned to that orchard block");
    return found;
  }

  /** A stored response is only replayed while the caller still works on that orchard block. */
  private async stillAssigned<R extends { replayed: boolean; body: PlacementDto }>(
    user: UserDoc,
    result: R,
  ) {
    if (result.replayed)
      await this.requireAssignedBlock(user, result.body.orchardId, result.body.blockId);
    return result;
  }

  /** A version conflict shows the current record only to someone who can already change it. */
  private async conflict(user: UserDoc, id: string, session: ClientSession): Promise<never> {
    const current = await this.placements.findOwnedActive(user, id, session);
    if (!current) throw notFound('Placement');
    throw versionConflict(toPlacementDto(current));
  }
}
