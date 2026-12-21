import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import {
  closeShortBody,
  listPurchaseOrdersQuery,
  purchaseOrderIdParams,
} from './purchase-orders.schema.js';
import { purchaseOrdersService } from './purchase-orders.service.js';

export const purchaseOrdersRouter: Router = Router();

// GET /v1/admin/purchase-orders — list purchase orders with warehouse scoping (BR-30)
purchaseOrdersRouter.get(
  '/',
  requireAuth,
  requirePermission('purchase.order.view'),
  validate({ query: listPurchaseOrdersQuery }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listPurchaseOrdersQuery);

    const result = await purchaseOrdersService.list(actor, scope, query);
    res.json(result);
  }),
);

// GET /v1/admin/purchase-orders/:id — get purchase order detail with goods receipts
purchaseOrdersRouter.get(
  '/:id',
  requireAuth,
  requirePermission('purchase.order.view'),
  validate({ params: purchaseOrderIdParams }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', purchaseOrderIdParams);

    const result = await purchaseOrdersService.getById(actor, scope, id);
    res.json(result);
  }),
);

// POST /v1/admin/purchase-orders/:id/close-short — BR-321: close a partially received order short
purchaseOrdersRouter.post(
  '/:id/close-short',
  requireAuth,
  requirePermission('purchase.order.close_short'),
  validate({ params: purchaseOrderIdParams, body: closeShortBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', purchaseOrderIdParams);
    const body = getValidated(req, 'body', closeShortBody);

    const result = await purchaseOrdersService.closeShort(actor, scope, id, body);
    res.json(result);
  }),
);
