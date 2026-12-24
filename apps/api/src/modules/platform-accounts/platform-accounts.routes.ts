import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { accountIdParams, createPlatformAccountBody, updatePlatformAccountBody } from './platform-accounts.schema.js';
import { platformAccountsService, type PlatformAccountsService } from './platform-accounts.service.js';

/** BR-331: mounted at /v1/admin/platform-accounts. All three routes are `system.config.manage` (SUPER_ADMIN). */
export function createPlatformAccountsRouter(service: PlatformAccountsService = platformAccountsService): Router {
  const router = Router();
  router.use(requireAuth);

  // GET /v1/admin/platform-accounts — every account, inactive included, number masked
  router.get(
    '/',
    requirePermission('system.config.manage'),
    asyncHandler(async (_req, res) => {
      res.status(200).json(await service.list());
    }),
  );

  // POST /v1/admin/platform-accounts — add an account (audit-logged)
  router.post(
    '/',
    requirePermission('system.config.manage'),
    validate({ body: createPlatformAccountBody }),
    asyncHandler(async (req, res) => {
      const scope = requireScope(req.scope);
      const body = getValidated(req, 'body', createPlatformAccountBody);
      res.status(201).json(await service.create(scope, body));
    }),
  );

  // PATCH /v1/admin/platform-accounts/:id — make primary, change purpose, remove (isActive=false)
  router.patch(
    '/:id',
    requirePermission('system.config.manage'),
    validate({ params: accountIdParams, body: updatePlatformAccountBody }),
    asyncHandler(async (req, res) => {
      const scope = requireScope(req.scope);
      const { id } = getValidated(req, 'params', accountIdParams);
      const body = getValidated(req, 'body', updatePlatformAccountBody);
      res.status(200).json(await service.update(scope, id, body));
    }),
  );

  return router;
}

export const adminPlatformAccountsRouter: Router = createPlatformAccountsRouter();
