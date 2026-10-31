import { Router } from 'express';
import { z } from 'zod';
import {
  baseVersionSchema,
  placementCreateSchema,
  placementListQuerySchema,
  placementUpdateSchema,
  uuidSchema,
} from '@hivesync/shared';
import type { Clock } from '../../lib/clock.js';
import { currentUser, requireRole } from '../../middleware/security.js';
import { parse } from '../../middleware/validate.js';
import { fingerprint, requireIdempotencyKey } from '../idempotency/service.js';
import type { PlacementService } from './service.js';

const idParams = z.strictObject({ id: uuidSchema });
const deleteQuery = z.strictObject({ baseVersion: z.coerce.number().pipe(baseVersionSchema) });

export function placementRoutes(placements: PlacementService, clock: Clock) {
  const router = Router();
  const beekeeperOnly = requireRole('beekeeper');

  router.get('/', async (req, res) => {
    res.json(await placements.list(currentUser(req), parse(placementListQuerySchema, req.query)));
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(idParams, req.params);
    res.json(await placements.get(currentUser(req), id));
  });

  router.put('/:id', beekeeperOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const key = requireIdempotencyKey(req.get('idempotency-key'));
    const input = parse(placementCreateSchema, req.body);
    const result = await placements.create(currentUser(req), id, input, {
      key,
      print: fingerprint('PUT', `/placements/${id}`, input),
    });
    res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
  });

  router.patch('/:id', beekeeperOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const key = requireIdempotencyKey(req.get('idempotency-key'));
    const input = parse(placementUpdateSchema, req.body);
    const result = await placements.update(currentUser(req), id, input, {
      key,
      print: fingerprint('PATCH', `/placements/${id}`, input),
    });
    res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
  });

  router.delete('/:id', beekeeperOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { baseVersion } = parse(deleteQuery, req.query);
    const key = requireIdempotencyKey(req.get('idempotency-key'));
    const request = { key, print: fingerprint('DELETE', `/placements/${id}`, { baseVersion }) };
    const result = await placements.remove(currentUser(req), id, baseVersion, request, clock.now());
    res.status(result.status).set('Idempotent-Replayed', String(result.replayed)).json(result.body);
  });

  return router;
}
