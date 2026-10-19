import type { UserDto } from '@hivesync/shared';
import { BusinessModel } from '../businesses/model.js';
import type { UserDoc } from './model.js';

export async function toUserDto(user: UserDoc): Promise<UserDto> {
  const business = await BusinessModel.findById(user.businessId).lean();
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.businessId.toString(),
    businessName: business?.name ?? '',
    onboardedAt: user.onboardedAt?.toISOString() ?? null,
  };
}
