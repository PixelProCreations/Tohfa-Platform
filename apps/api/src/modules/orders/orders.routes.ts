import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission } from '../../rbac/requirePermission.js';
import {
  checkoutRequestSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  quoteRequestSchema,
  verifyOrderPaymentSchema,
  type VerifyOrderPaymentPendingResponse,
} from './orders.schema.js';
import { ordersService } from './orders.service.js';

export const ordersRouter: Router = Router();

ordersRouter.post(
  '/',
  requireAuth,
  requirePermission('order.place'),
  validate({ body: checkoutRequestSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const body = getValidated(req, 'body', checkoutRequestSchema);
    const idempotencyKey = req.header('idempotency-key');

    const result = await ordersService.checkout(
      actor,
      req.scope!,
      body,
      idempotencyKey,
    );
    res.status(201).json(result);
  }),
);

// BR-200: what checkout would charge right now. Same permission and body as checkout; no
// Idempotency-Key because nothing is reserved, debited or booked.
ordersRouter.post(
  '/quote',
  requireAuth,
  requirePermission('order.place'),
  validate({ body: quoteRequestSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const body = getValidated(req, 'body', quoteRequestSchema);
    res.status(200).json(await ordersService.quote(actor, req.scope!, body));
  }),
);

ordersRouter.get(
  '/',
  requireAuth,
  requirePermission('order.view_own'),
  validate({ query: listOrdersQuerySchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const query = getValidated(req, 'query', listOrdersQuerySchema);

    const result = await ordersService.listOrders(actor, req.scope!, query);
    res.status(200).json(result);
  }),
);

ordersRouter.get(
  '/:id',
  requireAuth,
  requirePermission('order.view_own'),
  validate({ params: orderIdParamSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const params = getValidated(req, 'params', orderIdParamSchema);

    const result = await ordersService.getOrder(actor, req.scope!, params.id);
    res.status(200).json(result);
  }),
);

// BR-162: rebuild the cart from one of the caller's own past orders.
ordersRouter.post(
  '/:id/reorder',
  requireAuth,
  requirePermission('order.reorder_own'),
  validate({ params: orderIdParamSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const params = getValidated(req, 'params', orderIdParamSchema);

    const result = await ordersService.reorder(
      actor,
      req.scope!,
      params.id,
      req.header('idempotency-key'),
    );
    res.status(200).json(result);
  }),
);

// BR-305: confirm a UPI/CARD/NETBANKING order from the Razorpay handler response. Same permission
// as checkout: paying is the second half of placing. 200 -> the Order; 202 -> not captured yet.
// No Idempotency-Key: the confirm is idempotent by state (guarded PENDING_PAYMENT, row lock).
ordersRouter.post(
  '/:id/payment/verify',
  requireAuth,
  requirePermission('order.place'),
  validate({ params: orderIdParamSchema, body: verifyOrderPaymentSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const params = getValidated(req, 'params', orderIdParamSchema);
    const body = getValidated(req, 'body', verifyOrderPaymentSchema);
    const result = await ordersService.verifyPayment(actor, req.scope!, params.id, body);
    if (result.kind === 'pending') {
      const pending: VerifyOrderPaymentPendingResponse = {
        code: 'PAYMENT_PENDING',
        orderId: result.orderId,
        detail: 'The payment is not captured yet; the order is confirmed as soon as it is.',
      };
      res.status(202).json(pending);
      return;
    }
    res.status(200).json(result.order);
  }),
);

// BR-247: customer-initiated order cancellation while status = CONFIRMED (WALLET);
// BR-306: a UPI/CARD/NETBANKING order only while PENDING_PAYMENT.
ordersRouter.post(
  '/:id/cancel',
  requireAuth,
  requirePermission('order.cancel_own'),
  validate({ params: orderIdParamSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req.actor);
    const params = getValidated(req, 'params', orderIdParamSchema);
    const reason =
      typeof (req.body as { reason?: unknown } | undefined)?.reason === 'string'
        ? (req.body as { reason: string }).reason.trim()
        : 'Cancelled by customer';
    const result = await ordersService.cancelOwnOrder(actor, req.scope!, params.id, reason);
    res.status(200).json(result);
  }),
);
