import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { counterOffersService } from './counter-offers.service.js';
import {
  createListingBody,
  listListingsQuery,
  listingIdParam,
  updateListingBody,
} from './listings.schema.js';
import { listingsService } from './listings.service.js';

export const listingsRouter: Router = Router();

// 1. Create produce listing
listingsRouter.post(
  '/',
  requireAuth,
  requirePermission('listing.create_own'),
  asyncHandler(async (req, res) => {
    const body = createListingBody.parse(req.body);
    const idempotencyKey = req.header('idempotency-key');
    const result = await listingsService.createListing(
      req.actor!,
      req.scope!,
      body,
      idempotencyKey,
    );
    res.status(201).json(result);
  }),
);

// 1b. Crops the caller grows, for the Create Listing picker (BR-253). Guarded by the create
// permission: it exists only to feed listing creation. Declared before `GET /:id`, which would
// otherwise shadow the literal path.
listingsRouter.get(
  '/growable-crops',
  requireAuth,
  requirePermission('listing.create_own'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.json(await listingsService.listGrowableCrops(scope));
  }),
);

// 2. List caller's own listings
listingsRouter.get(
  '/',
  requireAuth,
  requirePermission('listing.view_own'),
  asyncHandler(async (req, res) => {
    await counterOffersService.sweepExpiredOffers().catch(() => undefined);
    const query = listListingsQuery.parse(req.query);
    const result = await listingsService.listMyListings(req.actor!, req.scope!, query);
    res.json(result);
  }),
);

// 2b. One of the caller's own listings, with its delivery token (BR-335)
listingsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('listing.view_own'),
  asyncHandler(async (req, res) => {
    // Set before the read, so no shared cache keeps the token or the 404.
    res.set('Cache-Control', 'no-store');
    const { id } = listingIdParam.parse(req.params);
    res.json(await listingsService.getMyListing(req.actor!, id));
  }),
);

// 3. Edit pending listing
listingsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('listing.update_own'),
  asyncHandler(async (req, res) => {
    const { id } = listingIdParam.parse(req.params);
    const body = updateListingBody.parse(req.body);
    const result = await listingsService.updateListing(req.actor!, req.scope!, id, body);
    res.json(result);
  }),
);

// 4. Withdraw pending listing
listingsRouter.post(
  '/:id/withdraw',
  requireAuth,
  requirePermission('listing.withdraw_own'),
  asyncHandler(async (req, res) => {
    const { id } = listingIdParam.parse(req.params);
    const version = req.body?.version ? Number(req.body.version) : undefined;
    const result = await listingsService.withdrawListing(
      req.actor!,
      req.scope!,
      id,
      version,
      req.header('idempotency-key'),
    );
    res.json(result);
  }),
);
