import { Router } from 'express';
import { z } from 'zod';
import {
  acknowledgeSchema,
  baseVersionSchema,
  noticeCreateSchema,
  noticeListQuerySchema,
  noticeUpdateSchema,
  noticeVersionSchema,
  objectIdSchema,
} from '@hivesync/shared';
import type { Clock } from '../../lib/clock.js';
import { currentUser, requireRole } from '../../middleware/security.js';
import { parse } from '../../middleware/validate.js';
import type { NoticeService } from './service.js';

const idParams = z.strictObject({ id: objectIdSchema });
const deleteQuery = z.strictObject({ baseVersion: z.coerce.number().pipe(baseVersionSchema) });

export function noticeRoutes(notices: NoticeService, clock: Clock) {
  const router = Router();
  const managerOnly = requireRole('orchardManager');
  const beekeeperOnly = requireRole('beekeeper');

  router.get('/', async (req, res) => {
    res.json(await notices.list(currentUser(req), parse(noticeListQuerySchema, req.query)));
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(idParams, req.params);
    res.json(await notices.get(currentUser(req), id));
  });

  router.post('/', managerOnly, async (req, res) => {
    res
      .status(201)
      .json(
        await notices.create(currentUser(req), parse(noticeCreateSchema, req.body), clock.now()),
      );
  });

  router.patch('/:id', managerOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    res.json(
      await notices.update(currentUser(req), id, parse(noticeUpdateSchema, req.body), clock.now()),
    );
  });

  router.post('/:id/publish', managerOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { baseVersion } = parse(noticeVersionSchema, req.body);
    res.json(await notices.publish(currentUser(req), id, baseVersion, clock.now()));
  });

  router.post('/:id/cancel', managerOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { baseVersion } = parse(noticeVersionSchema, req.body);
    res.json(await notices.cancel(currentUser(req), id, baseVersion, clock.now()));
  });

  router.delete('/:id', managerOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { baseVersion } = parse(deleteQuery, req.query);
    await notices.remove(currentUser(req), id, baseVersion);
    res.status(204).end();
  });

  router.post('/:id/acknowledge', beekeeperOnly, async (req, res) => {
    const { id } = parse(idParams, req.params);
    const { revision } = parse(acknowledgeSchema, req.body);
    res.json(await notices.acknowledge(currentUser(req), id, revision, clock.now()));
  });

  return router;
}
