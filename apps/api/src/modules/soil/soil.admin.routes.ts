/**
 * Soil — admin read-only route (BR-248). Mounted at /v1/admin/farmers.
 *
 * Middleware order is FIXED: requireAuth -> requirePermission -> validate -> handler.
 * `farmer.soil.view` is granted SUPER_ADMIN/TOHFA_ADMIN `all` and FARMER_ADMIN `own` (own zone)
 * in docs/rbac.json, so a Farmer, a Customer and both warehouse admins are 403 here before any
 * handler runs. The zone confinement itself is applied in the service, where an out-of-scope
 * farmer is a 404 (BR-108a). There is no write path, so no audit_log row (mirrors
 * livestock.admin.routes.ts's read routes).
 *
 * Shares soil.schema.ts / soil.service.ts / soil.repo.ts with the farmer-facing router.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { adminFarmerSoilParams } from './soil.schema.js';
import { adminSoilService } from './soil.service.js';

export const adminFarmerSoilRouter: Router = Router();

// GET /v1/admin/farmers/:farmerId/soil-tests — every plot with its latest test (BR-248)
adminFarmerSoilRouter.get(
  '/:farmerId/soil-tests',
  requireAuth,
  requirePermission('farmer.soil.view'),
  validate({ params: adminFarmerSoilParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { farmerId } = getValidated(req, 'params', adminFarmerSoilParams);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await adminSoilService.listFarmerSoilTests(scope, farmerId));
  }),
);
