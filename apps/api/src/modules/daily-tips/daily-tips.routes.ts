/**
 * daily-tips — wiring only (BR-332, Tip of the Day).
 *
 *   adminDailyTipsRouter   -> /v1/admin/daily-tips          `daily_tips.manage` (SUPER_ADMIN, TOHFA_ADMIN)
 *   farmerDailyTipsRouter  -> /v1/farmers/me/daily-tips     `farmer.learning.view` (the code that
 *                                                           guards the rest of the farmer's
 *                                                           learning / community content)
 *
 * Middleware order is fixed: requireAuth -> requirePermission -> validate -> asyncHandler.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { createDailyTipBody, dailyTipIdParams, updateDailyTipBody } from './daily-tips.schema.js';
import { dailyTipsService } from './daily-tips.service.js';

const MANAGE = 'daily_tips.manage';
const FARMER_VIEW = 'farmer.learning.view';

export const adminDailyTipsRouter: Router = Router();

// GET /v1/admin/daily-tips — every tip, active and inactive.
adminDailyTipsRouter.get(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.status(200).json(await dailyTipsService.list(scope));
  }),
);

// POST /v1/admin/daily-tips
adminDailyTipsRouter.post(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ body: createDailyTipBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createDailyTipBody);
    res.status(201).json(await dailyTipsService.create(scope, body));
  }),
);

// PATCH /v1/admin/daily-tips/:id
adminDailyTipsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: dailyTipIdParams, body: updateDailyTipBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', dailyTipIdParams);
    const body = getValidated(req, 'body', updateDailyTipBody);
    res.status(200).json(await dailyTipsService.update(scope, id, body));
  }),
);

// DELETE /v1/admin/daily-tips/:id
adminDailyTipsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: dailyTipIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', dailyTipIdParams);
    await dailyTipsService.remove(scope, id);
    res.status(204).end();
  }),
);

export const farmerDailyTipsRouter: Router = Router();

// GET /v1/farmers/me/daily-tips — active tips only, at most 10 (BR-332b).
farmerDailyTipsRouter.get(
  '/',
  requireAuth,
  requirePermission(FARMER_VIEW),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.status(200).json(await dailyTipsService.listForFarmer(scope));
  }),
);
