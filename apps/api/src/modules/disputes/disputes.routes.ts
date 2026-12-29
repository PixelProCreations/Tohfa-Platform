import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, resolveScope } from '../../rbac/requirePermission.js';
import {
  createDisputeNoteBody,
  createFarmerDisputeBody,
  disputeIdParams,
  listAdminDisputesQuery,
  listFarmerDisputesQuery,
  mediateDisputeBody,
} from './disputes.schema.js';
import { disputesService } from './disputes.service.js';

export const adminDisputesRouter: Router = Router();
export const farmerDisputesRouter: Router = Router();

adminDisputesRouter.get(
  '/',
  requireAuth,
  requirePermission('dispute.farmer.mediate'),
  validate({ query: listAdminDisputesQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listAdminDisputesQuery);
    res.json(await disputesService.listAdmin(scope, query));
  }),
);

adminDisputesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('dispute.farmer.mediate'),
  validate({ params: disputeIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', disputeIdParams);
    res.json(await disputesService.getAdmin(scope, id));
  }),
);

adminDisputesRouter.post(
  '/:id/mediate',
  requireAuth,
  requirePermission('dispute.farmer.mediate'),
  validate({ params: disputeIdParams, body: mediateDisputeBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', disputeIdParams);
    const body = getValidated(req, 'body', mediateDisputeBody);
    // BR-331d/e: whether this code is needed depends on the body and the dispute's state, so the
    // service decides; null means the actor does not hold it.
    const settleScope = resolveScope(requireActor(req.actor), 'dispute.farmer.settle');
    res.json(await disputesService.mediate(scope, settleScope, id, req.header('idempotency-key'), body));
  }),
);

adminDisputesRouter.post(
  '/:id/notes',
  requireAuth,
  requirePermission('dispute.farmer.mediate'),
  validate({ params: disputeIdParams, body: createDisputeNoteBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', disputeIdParams);
    const body = getValidated(req, 'body', createDisputeNoteBody);
    res.status(201).json(await disputesService.addNote(scope, id, body));
  }),
);

farmerDisputesRouter.get(
  '/',
  requireAuth,
  requirePermission('dispute.farmer.manage_own'),
  validate({ query: listFarmerDisputesQuery }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const query = getValidated(req, 'query', listFarmerDisputesQuery);
    res.json(await disputesService.listFarmer(actor, query));
  }),
);

farmerDisputesRouter.get(
  '/:id',
  requireAuth,
  requirePermission('dispute.farmer.manage_own'),
  validate({ params: disputeIdParams }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const { id } = getValidated(req, 'params', disputeIdParams);
    res.json(await disputesService.getFarmer(actor, id));
  }),
);

farmerDisputesRouter.post(
  '/',
  requireAuth,
  requirePermission('dispute.farmer.manage_own'),
  validate({ body: createFarmerDisputeBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const body = getValidated(req, 'body', createFarmerDisputeBody);
    res.status(201).json(await disputesService.createFarmer(actor, requireScope(req.scope), body));
  }),
);
