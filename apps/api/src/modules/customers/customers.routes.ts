/**
 * SWA Module 7 (Customers): `/v1/admin/customers/**`. Wiring only (CLAUDE.md §4):
 *
 *   requireAuth -> requirePermission -> validate -> asyncHandler(handler)
 *
 * Mount at `/v1/admin/customers`.
 *
 * BR-93: the wallet paths are GET-only. There is deliberately no POST/PUT/PATCH/DELETE on any
 * wallet path, so a write falls through to the 404 handler; the test suite asserts the route
 * table. The mutating routes are create, profile edit, the support reply and the support ticket
 * assignment (BR-318, `support.ticket.manage_any`: SUPER_ADMIN and TOHFA_ADMIN only).
 *
 * The reply route resolves TWO scopes. `support.ticket.respond` is granted at `all` to the
 * warehouse admins in docs/rbac.json (it predates the per-warehouse customer surface), so it
 * cannot decide which customers an actor may see. Visibility therefore comes from
 * `customer.support_history.view` (BR-91, BR-97), resolved first and kept on `res.locals`, and the
 * reply itself is authorised by `support.ticket.respond` (BR-97d).
 */
import { Router, type RequestHandler } from 'express';
import { requireAuth, requireActor } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, resolveScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import { customersService, type CustomersService } from './customers.service.js';
import {
  assignTicketBody,
  createCustomerBody,
  customerDashboardQuery,
  customerIdParams,
  listCustomersQuery,
  pageQuery,
  replyBody,
  supportInboxQuery,
  ticketParams,
  updateCustomerBody,
  walletTxnParams,
} from './customers.schema.js';

const VISIBILITY_SCOPE = 'customerVisibilityScope';

/** Keeps the scope just resolved by `requirePermission` before the next one overwrites it. */
const keepScopeAsVisibility: RequestHandler = (req, res, next) => {
  res.locals[VISIBILITY_SCOPE] = requireScope(req.scope);
  next();
};

export function createCustomersRouter(service: CustomersService = customersService): Router {
  const router = Router();

  router.get(
    '/',
    requireAuth,
    requirePermission('customer.list.view'),
    validate({ query: listCustomersQuery }),
    asyncHandler(async (req, res) => {
      res.json(await service.list(requireScope(req.scope), getValidated(req, 'query', listCustomersQuery)));
    }),
  );

  router.post(
    '/',
    requireAuth,
    requirePermission('customer.record.create'),
    validate({ body: createCustomerBody }),
    asyncHandler(async (req, res) => {
      const body = getValidated(req, 'body', createCustomerBody);
      const created = await service.create(requireScope(req.scope), body);
      res.status(201).json(created);
    }),
  );

  router.get(
    '/dashboard',
    requireAuth,
    requirePermission('customer.list.view'),
    validate({ query: customerDashboardQuery }),
    asyncHandler(async (req, res) => {
      const { period } = getValidated(req, 'query', customerDashboardQuery);
      res.json(await service.dashboard(requireScope(req.scope), period));
    }),
  );

  // BR-317: the central support inbox. Registered before '/:customerId' so the literal segment is
  // never read as a customer id. Visibility is `customer.support_history.view` (BR-91), the same
  // code as the per-customer ticket routes; the service applies the scope in SQL.
  router.get(
    '/support-tickets',
    requireAuth,
    requirePermission('customer.support_history.view'),
    validate({ query: supportInboxQuery }),
    asyncHandler(async (req, res) => {
      res.json(await service.listAllSupportTickets(requireScope(req.scope), getValidated(req, 'query', supportInboxQuery)));
    }),
  );

  router.get(
    '/:customerId',
    requireAuth,
    requirePermission('customer.detail.view'),
    validate({ params: customerIdParams }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(await service.get(requireScope(req.scope), customerId));
    }),
  );

  router.patch(
    '/:customerId',
    requireAuth,
    requirePermission('customer.profile.edit'),
    validate({ params: customerIdParams, body: updateCustomerBody }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      const body = getValidated(req, 'body', updateCustomerBody);
      const actor = requireActor(req.actor);
      const gstScope = resolveScope(actor, 'customer.gst_details.manage');
      res.json(await service.update(requireScope(req.scope), gstScope, customerId, body));
    }),
  );

  router.get(
    '/:customerId/purchases',
    requireAuth,
    requirePermission('customer.purchase_history.view'),
    validate({ params: customerIdParams, query: pageQuery }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(await service.listPurchases(requireScope(req.scope), customerId, getValidated(req, 'query', pageQuery)));
    }),
  );

  router.get(
    '/:customerId/orders',
    requireAuth,
    requirePermission('customer.purchase_history.view'),
    validate({ params: customerIdParams, query: pageQuery }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(await service.listOrders(requireScope(req.scope), customerId, getValidated(req, 'query', pageQuery)));
    }),
  );

  router.get(
    '/:customerId/wallet',
    requireAuth,
    requirePermission('customer.wallet.view'),
    validate({ params: customerIdParams }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(await service.getWallet(requireScope(req.scope), customerId));
    }),
  );

  router.get(
    '/:customerId/wallet/transactions',
    requireAuth,
    requirePermission('customer.wallet.view'),
    validate({ params: customerIdParams, query: pageQuery }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(
        await service.listWalletTransactions(requireScope(req.scope), customerId, getValidated(req, 'query', pageQuery)),
      );
    }),
  );

  router.get(
    '/:customerId/wallet/transactions/:txnId',
    requireAuth,
    requirePermission('customer.wallet.view'),
    validate({ params: walletTxnParams }),
    asyncHandler(async (req, res) => {
      const { customerId, txnId } = getValidated(req, 'params', walletTxnParams);
      res.json(await service.getWalletTransaction(requireScope(req.scope), customerId, txnId));
    }),
  );

  router.get(
    '/:customerId/issues',
    requireAuth,
    requirePermission('customer.issues.view'),
    validate({ params: customerIdParams, query: pageQuery }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(await service.listIssues(requireScope(req.scope), customerId, getValidated(req, 'query', pageQuery)));
    }),
  );

  router.get(
    '/:customerId/support-tickets',
    requireAuth,
    requirePermission('customer.support_history.view'),
    validate({ params: customerIdParams, query: pageQuery }),
    asyncHandler(async (req, res) => {
      const { customerId } = getValidated(req, 'params', customerIdParams);
      res.json(
        await service.listSupportTickets(requireScope(req.scope), customerId, getValidated(req, 'query', pageQuery)),
      );
    }),
  );

  router.get(
    '/:customerId/support-tickets/:ticketId',
    requireAuth,
    requirePermission('customer.support_history.view'),
    validate({ params: ticketParams }),
    asyncHandler(async (req, res) => {
      const { customerId, ticketId } = getValidated(req, 'params', ticketParams);
      res.json(await service.getSupportTicket(requireScope(req.scope), customerId, ticketId));
    }),
  );

  router.post(
    '/:customerId/support-tickets/:ticketId/replies',
    requireAuth,
    requirePermission('customer.support_history.view'),
    keepScopeAsVisibility,
    requirePermission('support.ticket.respond'),
    validate({ params: ticketParams, body: replyBody }),
    asyncHandler(async (req, res) => {
      const { customerId, ticketId } = getValidated(req, 'params', ticketParams);
      const visibility = res.locals[VISIBILITY_SCOPE] as ResolvedScope;
      const message = await service.reply(
        requireScope(req.scope),
        visibility,
        customerId,
        ticketId,
        getValidated(req, 'body', replyBody),
      );
      res.status(201).json(message);
    }),
  );

  // BR-318: only `support.ticket.manage_any` (SUPER_ADMIN, TOHFA_ADMIN) may assign. Its resolved
  // scope also decides customer visibility in the service (out of scope = 404, never 403).
  router.patch(
    '/:customerId/support-tickets/:ticketId/assign',
    requireAuth,
    requirePermission('support.ticket.manage_any'),
    validate({ params: ticketParams, body: assignTicketBody }),
    asyncHandler(async (req, res) => {
      const { customerId, ticketId } = getValidated(req, 'params', ticketParams);
      res.json(
        await service.assignSupportTicket(requireScope(req.scope), customerId, ticketId, getValidated(req, 'body', assignTicketBody)),
      );
    }),
  );

  return router;
}

/** The production router. Mount at `/v1/admin/customers`. */
export const customersRouter: Router = createCustomersRouter();
