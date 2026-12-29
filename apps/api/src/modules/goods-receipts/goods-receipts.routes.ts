import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, resolveScope } from '../../rbac/requirePermission.js';
import {
  createGoodsReceiptBody,
  goodsReceiptDiscrepancyCreateBody,
  goodsReceiptIdParams,
  listGoodsReceiptDiscrepanciesQuery,
  listGoodsReceiptsQuery,
  qualityCheckCreateBody,
  buyAtAgreedPriceBody,
  qualityCounterOfferBody,
  returnToFarmerBody,
  tokenLookupBody,
} from './goods-receipts.schema.js';
import { goodsReceiptsService } from './goods-receipts.service.js';

export const goodsReceiptsRouter: Router = Router();

// POST /v1/admin/goods-receipts — warehouse intake
goodsReceiptsRouter.post(
  '/',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ body: createGoodsReceiptBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createGoodsReceiptBody);

    const result = await goodsReceiptsService.createGoodsReceipt(actor, scope, body, req.header('idempotency-key'));
    res.status(201).json(result);
  }),
);

// POST /v1/admin/goods-receipts/token-lookup — the accepted offer behind a farmer's delivery token (BR-335)
goodsReceiptsRouter.post(
  '/token-lookup',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ body: tokenLookupBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', tokenLookupBody);

    res.set('Cache-Control', 'no-store');
    res.json(await goodsReceiptsService.lookupDeliveryToken(actor, scope, body));
  }),
);

// POST /v1/admin/goods-receipts/:id/quality-check — record 5-point quality check
goodsReceiptsRouter.post(
  '/:id/quality-check',
  requireAuth,
  requirePermission('inventory.quality_check.perform'),
  validate({ params: goodsReceiptIdParams, body: qualityCheckCreateBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const body = getValidated(req, 'body', qualityCheckCreateBody);

    // BR-335.9: a check that also offers a new price needs the counter-offer permission as well;
    // whether it does depends on the body, so the service decides.
    const mayCounterOffer = resolveScope(actor, 'inventory.quality.counter_offer') !== null;
    const result = await goodsReceiptsService.recordQualityCheck(
      actor,
      scope,
      id,
      body,
      req.header('idempotency-key'),
      mayCounterOffer,
    );
    res.status(201).json(result);
  }),
);

// POST /v1/admin/goods-receipts/:id/counter-offer — send quality counter-offer
goodsReceiptsRouter.post(
  '/:id/counter-offer',
  requireAuth,
  requirePermission('inventory.quality.counter_offer'),
  validate({ params: goodsReceiptIdParams, body: qualityCounterOfferBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const body = getValidated(req, 'body', qualityCounterOfferBody);

    const result = await goodsReceiptsService.createQualityCounterOffer(actor, scope, id, body, req.header('idempotency-key'));
    res.status(201).json(result);
  }),
);

// POST /v1/admin/goods-receipts/:id/buy-at-agreed-price — the farmer refused the new price: buy at the old one (BR-335.13)
goodsReceiptsRouter.post(
  '/:id/buy-at-agreed-price',
  requireAuth,
  requirePermission('inventory.quality.counter_offer'),
  validate({ params: goodsReceiptIdParams, body: buyAtAgreedPriceBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const order = await goodsReceiptsService.buyAtAgreedPrice(
      requireActor(req.actor),
      requireScope(req.scope),
      id,
      req.header('idempotency-key'),
    );
    res.json(order);
  }),
);

// POST /v1/admin/goods-receipts/:id/return-to-farmer — the farmer refused the new price: give the goods back (BR-335.13)
goodsReceiptsRouter.post(
  '/:id/return-to-farmer',
  requireAuth,
  requirePermission('inventory.quality.counter_offer'),
  validate({ params: goodsReceiptIdParams, body: returnToFarmerBody }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const body = getValidated(req, 'body', returnToFarmerBody);
    const receipt = await goodsReceiptsService.returnToFarmer(
      requireActor(req.actor),
      requireScope(req.scope),
      id,
      body,
      req.header('idempotency-key'),
    );
    res.json(receipt);
  }),
);

// POST /v1/admin/goods-receipts/:id/discrepancies — report damage or a mismatch (BR-121).
// inventory.quality_check.perform: reporting what is wrong with delivered goods is part of inspecting them.
goodsReceiptsRouter.post(
  '/:id/discrepancies',
  requireAuth,
  requirePermission('inventory.quality_check.perform'),
  validate({ params: goodsReceiptIdParams, body: goodsReceiptDiscrepancyCreateBody }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const body = getValidated(req, 'body', goodsReceiptDiscrepancyCreateBody);

    const result = await goodsReceiptsService.createDiscrepancy(actor, scope, id, body, req.header('idempotency-key'));
    res.status(201).json(result);
  }),
);

// GET /v1/admin/goods-receipts/:id/discrepancies — the receipt's reports, newest first (BR-121).
// inventory.goods_receipt.record: the code every other goods-receipt read uses.
goodsReceiptsRouter.get(
  '/:id/discrepancies',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ params: goodsReceiptIdParams, query: listGoodsReceiptDiscrepanciesQuery }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);
    const query = getValidated(req, 'query', listGoodsReceiptDiscrepanciesQuery);

    const result = await goodsReceiptsService.listDiscrepancies(actor, scope, id, query);
    res.json(result);
  }),
);

// GET /v1/admin/goods-receipts/:id/document — the printable goods receipt note (BR-124).
// inventory.goods_receipt.record: the code every other goods-receipt read uses.
goodsReceiptsRouter.get(
  '/:id/document',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ params: goodsReceiptIdParams }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);

    // Set before the read, so the 404 is not kept by a shared cache either.
    res.set('Cache-Control', 'no-store');
    const result = await goodsReceiptsService.getDocument(actor, scope, id);
    res.json(result);
  }),
);

// GET /v1/admin/goods-receipts — list goods receipts with warehouse scoping
goodsReceiptsRouter.get(
  '/',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ query: listGoodsReceiptsQuery }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listGoodsReceiptsQuery);

    const result = await goodsReceiptsService.list(actor, scope, query);
    res.json(result);
  }),
);

// GET /v1/admin/goods-receipts/:id — get goods receipt detail
goodsReceiptsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('inventory.goods_receipt.record'),
  validate({ params: goodsReceiptIdParams }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', goodsReceiptIdParams);

    const result = await goodsReceiptsService.getById(actor, scope, id);
    res.json(result);
  }),
);
