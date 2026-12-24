/**
 * Generated from the warehouses reference module. See CLAUDE.md.
 *
 * Wiring only: requireAuth -> requirePermission -> handler. There is no `validate` step
 * because the operation takes no input at all — the farmer id comes from the resolved
 * scope (BR-354e), so there is no parameter one farmer could use to read another's sums.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { farmerEarningsService } from './farmer-earnings.service.js';

export const farmerEarningsRouter: Router = Router();

// Mounted at /v1/farmers/me/earnings
farmerEarningsRouter.get(
  '/',
  requireAuth,
  requirePermission('farmer.earnings.view_own'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.json(await farmerEarningsService.getMyEarnings(scope));
  }),
);
