import { Router } from 'express';
import { currentUser } from '../../middleware/security.js';
import type { OrchardRepository } from './repository.js';

export function orchardRoutes(orchards: OrchardRepository) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await orchards.toDtos(await orchards.listFor(currentUser(req))));
  });

  return router;
}
