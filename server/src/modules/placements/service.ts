import {
  placementDateProblems,
  type PlacementCreate,
  type PlacementDto,
  type PlacementListQuery,
  type PlacementUpdate,
} from '@hivesync/shared';
import type { ClientSession, Types } from 'mongoose';
import { forbidden, HttpError, notFound, validationFailed, versionConflict } from '../../lib/errors.js';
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
    const result = await this.idempotency.runOnce<PlacementDto>(user, request.key, request.print, async (session) => {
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
