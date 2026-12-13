/**
 * Catalog options (BR-274) — HTTP wiring only.
 *
 *   adminCatalogOptionsRouter    mounted at /v1/admin/catalog-options   (admin.catalog_options.manage)
 *   farmerCatalogOptionsRouter   mounted at /v1/farmers/me              (farmer.catalog_options.view)
 *
 * Middleware order is FIXED: requireAuth -> requirePermission -> validate -> asyncHandler(handler).
 * There is no DELETE: an option is retired with PATCH `isActive: false`, never removed, the same
 * way crop_master and the diary taxonomy retire rows. The audit row for every write is written by
 * the service inside the same transaction.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import {
  adminListCatalogOptionsQuery,
  catalogOptionIdParams,
  createCatalogOptionBody,
  farmerListCatalogOptionsQuery,
  updateCatalogOptionBody,
} from './catalog-options.schema.js';
import { catalogOptionsAdminService, catalogOptionsFarmerService } from './catalog-options.service.js';

export const adminCatalogOptionsRouter: Router = Router();
export const farmerCatalogOptionsRouter: Router = Router();

const MANAGE = 'admin.catalog_options.manage';

// GET /v1/admin/catalog-options?kind=&parentId=&includeInactive=
adminCatalogOptionsRouter.get(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ query: adminListCatalogOptionsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', adminListCatalogOptionsQuery);
    res.json(await catalogOptionsAdminService.list(scope, query));
  }),
);

// POST /v1/admin/catalog-options
adminCatalogOptionsRouter.post(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ body: createCatalogOptionBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createCatalogOptionBody);
    res.status(201).json(await catalogOptionsAdminService.create(scope, body));
  }),
);

// PATCH /v1/admin/catalog-options/:id — includes isActive=false to retire.
adminCatalogOptionsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: catalogOptionIdParams, body: updateCatalogOptionBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', catalogOptionIdParams);
    const body = getValidated(req, 'body', updateCatalogOptionBody);
    res.json(await catalogOptionsAdminService.update(scope, id, body));
  }),
);

// GET /v1/farmers/me/catalog-options?kind=&parentId= — active options only.
farmerCatalogOptionsRouter.get(
  '/catalog-options',
  requireAuth,
  requirePermission('farmer.catalog_options.view'),
  validate({ query: farmerListCatalogOptionsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', farmerListCatalogOptionsQuery);
    res.json(await catalogOptionsFarmerService.list(scope, query));
  }),
);
