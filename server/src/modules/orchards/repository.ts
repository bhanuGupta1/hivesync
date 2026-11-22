import type { OrchardDto } from '@hivesync/shared';
import { Types } from 'mongoose';
import { BusinessModel } from '../businesses/model.js';
import type { UserDoc } from '../users/model.js';
import { OrchardModel, type OrchardDoc } from './model.js';

/** Reads orchards and their blocks, always limited to what the signed-in user may see. */
export class OrchardRepository {
  /** Orchards a user may see: their own (orchard manager) or ones they pollinate (beekeeper). */
  scopeFor(user: UserDoc) {
    return user.role === 'orchardManager'
      ? { businessId: user.businessId }
      : { pollinatorBusinessIds: user.businessId };
  }

  listFor(user: UserDoc) {
    return OrchardModel.find(this.scopeFor(user)).sort({ name: 1 });
  }

  findFor(user: UserDoc, orchardId: string) {
    if (!Types.ObjectId.isValid(orchardId)) return Promise.resolve(null);
    return OrchardModel.findOne({ _id: orchardId, ...this.scopeFor(user) });
  }

  /** The block, if the beekeeper's business is currently assigned to its orchard. */
  async findAssignedBlock(user: UserDoc, orchardId: string, blockId: string) {
    if (!Types.ObjectId.isValid(orchardId)) return null;
    const orchard = await OrchardModel.findOne({
      _id: orchardId,
      pollinatorBusinessIds: user.businessId,
    });
    return this.withBlock(orchard, blockId);
  }

  /** The block, if its orchard belongs to the manager's business. */
  async findOwnedBlock(user: UserDoc, orchardId: string, blockId: string) {
    if (!Types.ObjectId.isValid(orchardId)) return null;
    const orchard = await OrchardModel.findOne({ _id: orchardId, businessId: user.businessId });
    return this.withBlock(orchard, blockId);
  }

  ownedOrchardIds(businessId: Types.ObjectId) {
    return OrchardModel.find({ businessId }).distinct('_id');
  }

  async toDtos(orchards: OrchardDoc[]): Promise<OrchardDto[]> {
    const businessIds = [
      ...new Set(
        orchards.flatMap((o) => [o.businessId.toString(), ...o.pollinatorBusinessIds.map(String)]),
      ),
    ];
    const businesses = await BusinessModel.find({ _id: { $in: businessIds } }).lean();
    const names = new Map(businesses.map((b) => [b._id.toString(), b.name]));
    return orchards.map((o) => ({
      id: o.id,
      name: o.name,
      region: o.region,
      businessId: o.businessId.toString(),
      businessName: names.get(o.businessId.toString()) ?? '',
      pollinators: o.pollinatorBusinessIds.map((id) => ({
        id: id.toString(),
        name: names.get(id.toString()) ?? '',
      })),
      blocks: o.blocks.map((b) => ({
        id: b._id.toString(),
        code: b.code,
        name: b.name,
        variety: b.variety,
        hectares: b.hectares,
      })),
    }));
  }

  private withBlock(orchard: OrchardDoc | null, blockId: string) {
    const block = orchard?.blocks.find((b) => b._id.toString() === blockId);
    return orchard && block ? { orchard, block } : null;
  }
}
