/**
 * counter-offers.routes — wiring only.
 *
 * Two routers mount one negotiation surface:
 *   adminCounterOffersRouter (`/v1/admin/listings`)  — admin sends / approve / reject
 *   counterOffersRouter        (`/v1/listings`)    — farmer accept / reject / counter
 *
 * Chain is always requireAuth -> requirePermission -> validate -> handler. No
 * business logic here. All three admin verbs resolve conditional `NOT_OWN_LISTING`
 * scope and the service evaluates that predicate after loading the row.
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { counterOffersService } from './counter-offers.service.js';
import {
  adminApproveListingBody,
  adminRejectListingBody,
  counterOfferCreateBody,
  counterOfferParams,
  counterOfferRejectBody,
  listAdminQueueQuery,
  listingIdParams,
} from './counter-offers.schema.js';

export const adminListingsRouter: Router = Router();
export const farmerCounterOffersRouter: Router = Router();

// ---- admin surface ---------------------------------------------------------

/**
 * GET /v1/admin/listings — the admin approval queue.
 * Returns listings paged by (created_at, id) with the active counter-offer
 * embedded. BR-29: Farmer Admin rows with routedAway=true are read-only.
 * D1: Farmer Admin is confined to their own zone.
 */
adminListingsRouter.get(
  '/',
  requireAuth,
  requirePermission('listing.queue.view_pending'),
  asyncHandler(async (req, res) => {
    await counterOffersService.sweepExpiredOffers().catch(() => undefined);
    const scope = requireScope(req.scope);
    const query = listAdminQueueQuery.parse(req.query);
    const result = await counterOffersService.listAdminQueue(scope, query);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  }),
);

/** GET /v1/admin/listings/:id — single listing detail, zone-scoped for FARMER_ADMIN (D1). */
adminListingsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('listing.queue.view_pending'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = listingIdParams.parse(req.params);
    const result = await counterOffersService.getAdminListing(scope, id);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  }),
);

adminListingsRouter.post(
  '/:id/counter-offers',
  requireAuth,
  requirePermission('listing.counter_offer.send'),
  asyncHandler(async (req, res) => {
    const { id } = listingIdParams.parse(req.params);
    const body = counterOfferCreateBody.parse(req.body);
    const result = await counterOffersService.sendCounterOffer(
      req.actor!,
      req.scope!,
      id,
      body,
      req.header('idempotency-key'),
    );
    res.status(201).json(result);
  }),
);

adminListingsRouter.post(
  '/:id/approve',
  requireAuth,
  requirePermission('listing.approve'),
  asyncHandler(async (req, res) => {
    const { id } = listingIdParams.parse(req.params);
    const body = adminApproveListingBody.parse(req.body);
    const result = await counterOffersService.approveListing(
      req.actor!,
      req.scope!,
      id,
      body,
      req.header('idempotency-key'),
    );
    res.json(result);
  }),
);

adminListingsRouter.post(
  '/:id/reject',
  requireAuth,
  requirePermission('listing.reject'),
  asyncHandler(async (req, res) => {
    const { id } = listingIdParams.parse(req.params);
    const body = adminRejectListingBody.parse(req.body);
    const result = await counterOffersService.rejectListing(
      req.actor!,
      req.scope!,
      id,
      body,
      req.header('idempotency-key'),
    );
    res.json(result);
  }),
);

// ---- farmer surface -------------------------------------------------------

farmerCounterOffersRouter.post(
  '/:id/counter-offers/:offerId/accept',
  requireAuth,
  requirePermission('listing.counter_offer.respond'),
  asyncHandler(async (req, res) => {
    const { id, offerId } = counterOfferParams.parse(req.params);
    const result = await counterOffersService.respondAccept(
      req.actor!,
      req.scope!,
      id,
      offerId,
      req.header('idempotency-key'),
    );
    res.json(result);
  }),
);

farmerCounterOffersRouter.post(
  '/:id/counter-offers/:offerId/reject',
  requireAuth,
  requirePermission('listing.counter_offer.respond'),
  asyncHandler(async (req, res) => {
    const { id, offerId } = counterOfferParams.parse(req.params);
    const { message } = counterOfferRejectBody.parse(req.body ?? {});
    const result = await counterOffersService.respondReject(
      req.actor!,
      req.scope!,
      id,
      offerId,
      message ?? null,
      req.header('idempotency-key'),
    );
    res.json(result);
  }),
);

farmerCounterOffersRouter.post(
  '/:id/counter-offers/:offerId/counter',
  requireAuth,
  requirePermission('listing.counter_offer.respond'),
  asyncHandler(async (req, res) => {
    const { id, offerId } = counterOfferParams.parse(req.params);
    const body = counterOfferCreateBody.parse(req.body);
    const result = await counterOffersService.respondCounter(
      req.actor!,
      req.scope!,
      id,
      offerId,
      body,
      req.header('idempotency-key'),
    );
    res.status(201).json(result);
  }),
);