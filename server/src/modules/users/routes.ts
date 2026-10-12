import { Router } from 'express';
import { meUpdateSchema } from '@hivesync/shared';
import type { AppContext } from '../../context.js';
import { currentUser } from '../../middleware/security.js';
import { parse } from '../../middleware/validate.js';
import { toUserDto } from './dto.js';

export function meRoutes(ctx: AppContext) {
  const router = Router();

  router.patch('/', async (req, res) => {
    const input = parse(meUpdateSchema, req.body);
    const user = currentUser(req);
    if (input.onboarded && !user.onboardedAt) {
      user.onboardedAt = ctx.clock.now();
      await user.save();
    }
    res.json(await toUserDto(user));
  });

  return router;
}
