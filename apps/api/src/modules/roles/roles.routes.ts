/**
 * Role definitions (BR-109) and in-app grant editing (BR-265). Wiring only:
 * requireAuth -> requirePermission -> validate -> handler.
 *
 * Mounted by app.ts at /v1/roles. Reads need `role.definition.view`; the two write routes need
 * `role.permission.edit` (SUPER_ADMIN only in docs/rbac.json). A write stores DB overrides of
 * docs/rbac.json; the rules are in rbac/grantPolicy.ts and roles.service.ts.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { roleCodeParams, updateRolePermissionsBody } from './roles.schema.js';
import { rolesService } from './roles.service.js';

export const rolesRouter: Router = Router();

rolesRouter.get(
  '/',
  requireAuth,
  requirePermission('role.definition.view'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.json(await rolesService.list(scope));
  }),
);

rolesRouter.get(
  '/:code',
  requireAuth,
  requirePermission('role.definition.view'),
  validate({ params: roleCodeParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { code } = getValidated(req, 'params', roleCodeParams);
    res.json(await rolesService.get(scope, code));
  }),
);

rolesRouter.put(
  '/:code/permissions',
  requireAuth,
  requirePermission('role.permission.edit'),
  validate({ params: roleCodeParams, body: updateRolePermissionsBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { code } = getValidated(req, 'params', roleCodeParams);
    const body = getValidated(req, 'body', updateRolePermissionsBody);
    res.json(await rolesService.updatePermissions(scope, code, body));
  }),
);

rolesRouter.delete(
  '/:code/permissions/overrides',
  requireAuth,
  requirePermission('role.permission.edit'),
  validate({ params: roleCodeParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { code } = getValidated(req, 'params', roleCodeParams);
    res.json(await rolesService.resetPermissions(scope, code));
  }),
);
