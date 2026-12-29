/**
 * Express application assembly.
 *
 * Order matters and is deliberate:
 *   1. helmet          security headers before anything can respond
 *   2. correlationId   so every later log line and problem carries a traceId
 *   3. cors            preflight must be answered before body parsing
 *   4. json/urlencoded bounded body size
 *   5. rejectNulBytes  U+0000 in body/query/path is a 422 before any router sees it
 *   6. routes
 *   7. notFoundHandler turns an unmatched path into a NOT_FOUND AppError
 *   8. errorHandler    the single place that writes problem+json
 *
 * `createApp()` returns the app WITHOUT listening, so tests can drive it with
 * supertest and `server.ts` owns the socket.
 */
import cors from 'cors';
import express, { type Express, type RequestHandler, type Router } from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './http/errorHandler.js';
import { rejectNulBytes } from './http/rejectNulBytes.js';
import { logger, newTraceId, runWithContext } from './logger.js';
import { healthRouter } from './modules/health/health.routes.js';
import { warehousesRouter } from './modules/warehouses/warehouses.routes.js';
import {
  adminWarehouseMarketRouter,
  customerMarketRouter,
  farmerMarketRouter,
  warehouseMarketPublicRouter,
} from './modules/warehouses/market-control.js';
import { subAdminsRouter, warehouseOpsRouter } from './modules/warehouse-ops/routes.js';
import { warehouseTransfersRouter } from './modules/warehouse-transfers/warehouse-transfers.routes.js';
import { stockAdjustmentsRouter } from './modules/stock-adjustments/stock-adjustments.routes.js';
import { stockVerificationsRouter } from './modules/stock-verifications/stock-verifications.routes.js';
import { inventoryOverviewRouter } from './modules/inventory-overview/inventory-overview.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { listingsRouter } from './modules/listings/listings.routes.js';
import { uploadsRouter } from './modules/uploads/uploads.routes.js';
import { adminFarmerApplicationsRouter, farmerApplicationsRouter } from './modules/farmer-applications/farmer-applications.routes.js';
import {
  certificationsAdminRouter,
  certificationsFarmerRouter,
  configFarmerRouter,
} from './modules/certifications/certifications.routes.js';
import { adminNotificationTemplatesRouter, notificationsRouter } from './modules/notifications/notifications.routes.js';
import { notificationPreferencesRouter } from './modules/notification-preferences/notification-preferences.routes.js';
import { systemMessagesRouter } from './modules/system-messages/system-messages.routes.js';
import { fairPricesRouter, retailPricesRouter } from './modules/pricing/pricing.routes.js';
import {
  adminListingsRouter,
  farmerCounterOffersRouter,
} from './modules/listings/counter-offers.routes.js';
import { purchaseOrdersRouter } from './modules/purchase-orders/purchase-orders.routes.js';
import { goodsReceiptsRouter } from './modules/goods-receipts/goods-receipts.routes.js';
import {
  adminAllocationsRouter,
  adminAllocationConfigRouter,
} from './modules/allocations/allocations.routes.js';
import {
  adminBatchesRouter,
  adminStockLedgerRouter,
} from './modules/inventory/inventory.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { catalogSearchRouter } from './modules/catalog-search/catalog-search.routes.js';
import { pickupPointsRouter } from './modules/pickup-points/pickup-points.routes.js';
import { adminPickupPointsRouter } from './modules/pickup-points/pickup-points.admin.routes.js';
import {
  adminServiceAreaRequestsRouter,
  serviceAreaRequestsRouter,
  serviceabilityRouter,
} from './modules/serviceability/serviceability.routes.js';
import { adminLegalContentRouter, legalContentRouter } from './modules/legal-content/legal-content.routes.js';
import { walletsRouter } from './modules/wallet/wallet.routes.js';
import { adminWalletsRouter } from './modules/wallet/wallet.admin.js';
import { adminWalletTransfersRouter, walletTransfersRouter } from './modules/wallet-transfers/wallet-transfers.routes.js';
import {
  adminTopupRouter,
  topupRouter,
  webhookRouter,
} from './modules/topup/topup.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { deliverySlotsRouter } from './modules/delivery-slots/delivery-slots.routes.js';
import {
  adminFulfilmentRouter,
  orderTrackingRouter,
} from './modules/orders/fulfilment.routes.js';
import { adminDeliverySlotsRouter } from './modules/orders/delivery-slots.routes.js';
import { adminDeliveryPartnersRouter } from './modules/delivery-partners/delivery-partners.routes.js';
import {
  farmerPayoutsRouter,
  payoutDuesRouter,
  payoutsRouter,
} from './modules/payouts/payouts.routes.js';
import { adminPayoutBatchesRouter } from './modules/payouts/payout-batches.js';
import { adminApprovalsRouter } from './modules/approvals/approvals.js';
import { adminPlatformAccountsRouter } from './modules/platform-accounts/platform-accounts.js';
import {
  adminPestLibraryRouter,
  adminTreatmentGuidesRouter,
  adminWeatherRiskNotesRouter,
} from './modules/pest/pest.admin-catalog.js';
import { adminDisputesRouter, farmerDisputesRouter } from './modules/disputes/disputes.routes.js';
import { invoicesRouter } from './modules/invoices/invoices.routes.js';
import { adminFarmRatingsRouter, farmRatingsFarmerRouter } from './modules/farm-ratings/farm-ratings.routes.js';
import { farmerEarningsRouter } from './modules/farmer-earnings/farmer-earnings.routes.js';
import { adminAuditsRouter, farmerAuditsRouter } from './modules/audits/audits.routes.js';
import { weatherAdminRouter, weatherFarmerRouter } from './modules/weather/weather.routes.js';
import { farmDiaryRouter } from './modules/farm-diary/farm-diary.routes.js';
import { adminDiaryTaxonomyRouter, adminFarmerDiaryRouter } from './modules/farm-diary/farm-diary.admin.routes.js';
import { farmsRouter } from './modules/farms/farms.routes.js';
import { cropsRouter } from './modules/crops/crops.routes.js';
import {
  adminCropAttributeOptionsRouter,
  adminCropGrowthPatternsRouter,
  adminCropMasterRouter,
  adminFarmerCropsRouter,
} from './modules/crops/crops.admin.routes.js';
import { adminProduceRouter } from './modules/admin-produce/admin-produce.routes.js';
import { livestockRouter } from './modules/livestock/livestock.routes.js';
import { livestockAdminRouter } from './modules/livestock/livestock.admin.routes.js';
import { adminCatalogOptionsRouter, farmerCatalogOptionsRouter } from './modules/catalog-options/catalog-options.routes.js';
import { farmAssetsRouter } from './modules/farm-assets/farm-assets.routes.js';
import { adminFarmAssetsRouter } from './modules/farm-assets/farm-assets.admin.routes.js';
import { farmerDocumentsRouter } from './modules/farmer-documents/farmer-documents.routes.js';
import { soilRouter } from './modules/soil/soil.routes.js';
import { adminFarmerSoilRouter } from './modules/soil/soil.admin.routes.js';
import { adminPestIncidentsRouter, pestLibraryRouter, pestRouter, weatherRiskNotesRouter } from './modules/pest/pest.routes.js';
import { workforceRouter } from './modules/workforce/workforce.routes.js';
import {
  farmerBankAccountsRouter,
  farmerUpiRouter,
} from './modules/farmer-bank-accounts/farmer-bank-accounts.routes.js';
import { treePlantingsRouter } from './modules/tree-plantings/tree-plantings.routes.js';
import { cropInputsRouter } from './modules/crop-inputs/crop-inputs.routes.js';
import { cropMilestonesRouter } from './modules/crop-milestones/crop-milestones.routes.js';
import {
  adminPlatformEventsRouter,
  farmerCalendarRouter,
} from './modules/calendar/calendar.routes.js';
import {
  adminLearningRouter,
  farmerLearningRouter,
} from './modules/learning-hub/learning-hub.routes.js';
import { adminCommunitiesRouter, farmerCommunitiesRouter } from './modules/communities/communities.routes.js';
import { adminQaRouter, farmerQaRouter } from './modules/qa-chat/qa-chat.routes.js';
import {
  adminSupportTicketsRouter,
  farmerSupportTicketsRouter,
} from './modules/support-tickets/support-tickets.routes.js';
import { cropPlanningInsightRouter } from './modules/crop-planning-insight/crop-planning-insight.routes.js';
import { communityPlantingRouter } from './modules/community-planting/community-planting.routes.js';
import {
  adminExpenseCategoriesRouter,
  adminExpensesRouter,
  adminFinanceRouter,
} from './modules/finance/finance.routes.js';

import {
  adminReturnsRouter,
  customerReturnsRouter,
  returnRequestsRouter,
} from './modules/returnRequests/returnRequests.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { customersRouter } from './modules/customers/customers.routes.js';
import { salesRouter } from './modules/sales/sales.routes.js';
import { salesReadRouter } from './modules/sales-read/sales-read.routes.js';
import {
  adminStaffAttendanceRouter,
  adminWarehouseStaffRouter,
} from './modules/warehouse-staff/warehouse-staff.routes.js';
import { tasksAlertsRouter } from './modules/tasks-alerts/tasks-alerts.routes.js';
import { adminHelpRouter } from './modules/help-support/help-support.routes.js';
import { customerSupportRouter } from './modules/customer-support/customer-support.routes.js';
import { customerHelpRouter } from './modules/customer-help/customer-help.routes.js';
import { wishlistRouter } from './modules/wishlist/wishlist.routes.js';
import {
  adminReviewsRouter,
  orderReviewsRouter,
  productReviewsRouter,
} from './modules/reviews/reviews.routes.js';
import { reportExportsRouter } from './modules/report-exports/report-exports.routes.js';
import { auditLogRouter } from './modules/audit-log/audit-log.routes.js';
import { adminFarmersRouter } from './modules/admin-farmers/admin-farmers.routes.js';
import { tierConfigRouter } from './modules/tier-config/tier-config.routes.js';
import { adminAccountsRouter } from './modules/admin-accounts/admin-accounts.routes.js';
import { adminAnnouncementsRouter } from './modules/admin-announcements/admin-announcements.routes.js';
import { adminDailyTipsRouter, farmerDailyTipsRouter } from './modules/daily-tips/daily-tips.routes.js';
import { adminZonesRouter, publicZonesRouter } from './modules/zones/zones.routes.js';
import { adminMarketDaysRouter } from './modules/market-days/market-days.routes.js';
import { adminPaymentMethodsRouter } from './modules/payment-methods/payment-methods.routes.js';
import { adminPromotionsRouter } from './modules/admin-promotions/admin-promotions.routes.js';
import { adminBannersRouter, adminHomeSectionsRouter } from './modules/home-content/home-content.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { adminInputsRouter, inputsRouter } from './modules/inputs/inputs.routes.js';
import { adminSystemConfigRouter } from './modules/system-config/system-config.routes.js';
import { customerAddressesRouter } from './modules/customer-addresses/customer-addresses.routes.js';
import { customerProfileRouter } from './modules/customer-profile/customer-profile.routes.js';
import { storageReadRouter } from './storage/storage.routes.js';

export const CORRELATION_HEADER = 'x-correlation-id';

/** Where storage/storage.routes.ts is mounted; the contract test walks the same prefix. */
export const STORAGE_READ_PREFIX = '/storage';

/**
 * Every router the API exposes, with the path prefix it is mounted under.
 *
 * This is the single source of truth BOTH for `createApp()` (traffic) and for
 * the S-20 contract test (`apps/api/src/contract/contract.test.ts`), which
 * enumerates these routers to prove the live surface matches docs/openapi.yaml.
 */
export const API_MOUNTS: ReadonlyArray<{
  prefix: string;
  router: Router;
}> = [
  { prefix: '/v1/warehouses', router: warehouseMarketPublicRouter },
  { prefix: '/v1/warehouses', router: warehousesRouter },
  { prefix: '/v1/admin/warehouses', router: warehousesRouter },
  { prefix: '/v1/admin/warehouses', router: adminWarehouseMarketRouter },
  { prefix: '/v1/market', router: customerMarketRouter },
  { prefix: '/v1/warehouses', router: warehouseOpsRouter },
  { prefix: '/v1/admin/sub-warehouse-admins', router: subAdminsRouter },
  { prefix: '/v1/warehouse-transfers', router: warehouseTransfersRouter },
  { prefix: '/v1/auth', router: authRouter },
  { prefix: '/v1/uploads', router: uploadsRouter },
  { prefix: '/v1/farmers', router: farmerApplicationsRouter },
  { prefix: '/v1/farmers/me/certifications', router: certificationsFarmerRouter },
  { prefix: '/v1/farmers/me/bank-accounts', router: farmerBankAccountsRouter },
  { prefix: '/v1/farmers/me/upi', router: farmerUpiRouter },
  { prefix: '/v1/config', router: configFarmerRouter },
  { prefix: '/v1/admin/farmer-applications', router: adminFarmerApplicationsRouter },
  { prefix: '/v1/admin/certifications', router: certificationsAdminRouter },
  { prefix: '/v1/notifications', router: notificationsRouter },
  { prefix: '/v1/admin/notification-templates', router: adminNotificationTemplatesRouter },
  { prefix: '/v1/notification-preferences', router: notificationPreferencesRouter },
  { prefix: '/v1/system-messages', router: systemMessagesRouter },
  { prefix: '/v1/fair-prices', router: fairPricesRouter },
  { prefix: '/v1/retail-prices', router: retailPricesRouter },
  { prefix: '/v1/listings', router: listingsRouter },
  { prefix: '/v1/listings', router: farmerCounterOffersRouter },
  { prefix: '/v1/admin/listings', router: adminListingsRouter },
  { prefix: '/v1/admin/purchase-orders', router: purchaseOrdersRouter },
  { prefix: '/v1/admin/goods-receipts', router: goodsReceiptsRouter },
  { prefix: '/v1/admin/batches', router: adminBatchesRouter },
  { prefix: '/v1/admin/stock-ledger', router: adminStockLedgerRouter },
  { prefix: '/v1/admin/stock-adjustments', router: stockAdjustmentsRouter },
  { prefix: '/v1/admin/stock-verifications', router: stockVerificationsRouter },
  { prefix: '/v1/admin/inventory', router: inventoryOverviewRouter },
  { prefix: '/v1/admin/allocations', router: adminAllocationsRouter },
  { prefix: '/v1/admin/allocation-config', router: adminAllocationConfigRouter },
  { prefix: '/v1/admin/wallets', router: adminWalletsRouter },
  { prefix: '/v1/admin', router: adminTopupRouter },
  { prefix: '/v1/admin/orders', router: adminFulfilmentRouter },
  { prefix: '/v1/admin/delivery-partners', router: adminDeliveryPartnersRouter },
  { prefix: '/v1/admin/delivery-slots', router: adminDeliverySlotsRouter },
  { prefix: '/v1/admin/customers', router: customersRouter },
  { prefix: '/v1/admin/sales', router: salesRouter },
  { prefix: '/v1/admin/sales', router: salesReadRouter },
  { prefix: '/v1/catalog', router: catalogRouter },
  { prefix: '/v1/catalog/search', router: catalogSearchRouter },
  { prefix: '/v1/pickup-points', router: pickupPointsRouter },
  { prefix: '/v1/admin/pickup-points', router: adminPickupPointsRouter },
  { prefix: '/v1/serviceability', router: serviceabilityRouter },
  { prefix: '/v1/service-area-requests', router: serviceAreaRequestsRouter },
  { prefix: '/v1/admin/service-area-requests', router: adminServiceAreaRequestsRouter },
  { prefix: '/v1/legal', router: legalContentRouter },
  { prefix: '/v1/admin/legal', router: adminLegalContentRouter },
  { prefix: '/v1/wallets', router: walletsRouter },
  { prefix: '/v1/wallets', router: topupRouter },
  { prefix: '/v1/wallets', router: walletTransfersRouter },
  { prefix: '/v1/admin/wallet-transfers', router: adminWalletTransfersRouter },
  { prefix: '/v1/webhooks', router: webhookRouter },
  { prefix: '/v1/cart', router: cartRouter },
  { prefix: '/v1/orders', router: ordersRouter },
  { prefix: '/v1/delivery-slots', router: deliverySlotsRouter },
  { prefix: '/v1/orders', router: orderTrackingRouter },
  { prefix: '/v1/orders', router: returnRequestsRouter },
  { prefix: '/v1/admin/returns', router: adminReturnsRouter },
  { prefix: '/v1/returns', router: customerReturnsRouter },
  { prefix: '/v1/admin/reports', router: reportsRouter },
  { prefix: '/v1/admin', router: tasksAlertsRouter },
  { prefix: '/v1/admin/help', router: adminHelpRouter },
  { prefix: '/v1/support', router: customerSupportRouter },
  { prefix: '/v1/help', router: customerHelpRouter },
  { prefix: '/v1/wishlist', router: wishlistRouter },
  { prefix: '/v1/orders', router: orderReviewsRouter },
  { prefix: '/v1/catalog', router: productReviewsRouter },
  { prefix: '/v1/admin/reviews', router: adminReviewsRouter },
  { prefix: '/v1/admin/exports', router: reportExportsRouter },
  { prefix: '/v1/admin/audit-log', router: auditLogRouter },
  { prefix: '/v1/admin/payout-dues', router: payoutDuesRouter },
  { prefix: '/v1/admin/payouts', router: payoutsRouter },
  { prefix: '/v1/admin/payout-batches', router: adminPayoutBatchesRouter },
  { prefix: '/v1/admin/disputes', router: adminDisputesRouter },
  { prefix: '/v1/farmers/me/disputes', router: farmerDisputesRouter },
  { prefix: '/v1/invoices', router: invoicesRouter },
  { prefix: '/v1/admin/invoices', router: invoicesRouter },
  { prefix: '/v1/farmers/me/documents', router: farmerDocumentsRouter },
  { prefix: '/v1/farmers/me/rating', router: farmRatingsFarmerRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmRatingsRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmersRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmerDiaryRouter },
  { prefix: '/v1/admin', router: tierConfigRouter },
  { prefix: '/v1/admin/accounts', router: adminAccountsRouter },
  { prefix: '/v1/admin/announcements', router: adminAnnouncementsRouter },
  // BR-355: Tip of the Day (admin authoring; the farmer feed is /v1/farmers/me/daily-tips).
  { prefix: '/v1/admin/daily-tips', router: adminDailyTipsRouter },
  { prefix: '/v1/farmers/me/daily-tips', router: farmerDailyTipsRouter },
  { prefix: '/v1/zones', router: publicZonesRouter },
  { prefix: '/v1/admin/zones', router: adminZonesRouter },
  { prefix: '/v1/admin/market-days', router: adminMarketDaysRouter },
  { prefix: '/v1/admin/payment-methods', router: adminPaymentMethodsRouter },
  { prefix: '/v1/admin/promotions', router: adminPromotionsRouter },
  { prefix: '/v1/admin/banners', router: adminBannersRouter },
  { prefix: '/v1/admin/home-sections', router: adminHomeSectionsRouter },
  { prefix: '/v1/roles', router: rolesRouter },
  { prefix: '/v1/admin/audits', router: adminAuditsRouter },
  { prefix: '/v1/farmers/me/audits', router: farmerAuditsRouter },
  { prefix: '/v1/farmers/me/weather', router: weatherFarmerRouter },
  { prefix: '/v1/farmers/me/earnings', router: farmerEarningsRouter },
  { prefix: '/v1/farmers/me/payouts', router: farmerPayoutsRouter },
  { prefix: '/v1/farmers/me/market-status', router: farmerMarketRouter },
  { prefix: '/v1/admin/weather', router: weatherAdminRouter },
  { prefix: '/v1/farmers/me/diary', router: farmDiaryRouter },
  { prefix: '/v1/admin/diary', router: adminDiaryTaxonomyRouter },
  { prefix: '/v1/farms', router: farmsRouter },
  { prefix: '/v1/farmers/me', router: cropsRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmerCropsRouter },
  { prefix: '/v1/admin/crop-master', router: adminCropMasterRouter },
  { prefix: '/v1/admin/crop-growth-patterns', router: adminCropGrowthPatternsRouter },
  { prefix: '/v1/admin/crop-attribute-options', router: adminCropAttributeOptionsRouter },
  { prefix: '/v1/admin/produce', router: adminProduceRouter },
  { prefix: '/v1/farmers/me', router: farmAssetsRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmAssetsRouter },
  { prefix: '/v1/farmers/me/livestock', router: livestockRouter },
  { prefix: '/v1/admin/farmers', router: livestockAdminRouter },
  // BR-274: admin-managed master lists for the farmer app dropdowns.
  { prefix: '/v1/admin/catalog-options', router: adminCatalogOptionsRouter },
  { prefix: '/v1/farmers/me', router: farmerCatalogOptionsRouter },
  { prefix: '/v1/farms', router: soilRouter },
  { prefix: '/v1/admin/farmers', router: adminFarmerSoilRouter },
  { prefix: '/v1/farms', router: pestRouter },
  { prefix: '/v1/farms', router: workforceRouter },
  { prefix: '/v1/pest-library', router: pestLibraryRouter },
  { prefix: '/v1/weather-risk-notes', router: weatherRiskNotesRouter },
  { prefix: '/v1/admin/pest-incidents', router: adminPestIncidentsRouter },
  { prefix: '/v1/admin/pest-library', router: adminPestLibraryRouter },
  { prefix: '/v1/admin/treatment-guides', router: adminTreatmentGuidesRouter },
  // BR-310: admin-authored static weather risk notes (farmer read stays /v1/weather-risk-notes).
  { prefix: '/v1/admin/weather-risk-notes', router: adminWeatherRiskNotesRouter },
  { prefix: '/v1/admin/platform-accounts', router: adminPlatformAccountsRouter },
  { prefix: '/v1/admin/approvals', router: adminApprovalsRouter },
  { prefix: '/v1/farmers/me', router: treePlantingsRouter },
  { prefix: '/v1/farmers/me', router: cropInputsRouter },
  { prefix: '/v1/farmers/me', router: cropMilestonesRouter },
  { prefix: '/v1/farmers/me', router: farmerCalendarRouter },
  { prefix: '/v1/admin', router: adminPlatformEventsRouter },
  { prefix: '/v1/farmers/me', router: farmerLearningRouter },
  { prefix: '/v1/admin', router: adminLearningRouter },
  { prefix: '/v1/admin/communities', router: adminCommunitiesRouter },
  { prefix: '/v1/farmers/me', router: farmerCommunitiesRouter },
  { prefix: '/v1/farmers/me/qa', router: farmerQaRouter },
  { prefix: '/v1/admin/qa', router: adminQaRouter },
  { prefix: '/v1/farmers/me/learning/qa', router: farmerQaRouter },
  { prefix: '/v1/admin/learning/qa', router: adminQaRouter },
  { prefix: '/v1/farmers/me', router: farmerSupportTicketsRouter },
  { prefix: '/v1/admin', router: adminSupportTicketsRouter },
  { prefix: '/v1/farmers/me', router: cropPlanningInsightRouter },
  { prefix: '/v1/farmers/community', router: communityPlantingRouter },
  { prefix: '/v1/admin/expenses', router: adminExpensesRouter },
  { prefix: '/v1/admin/expense-categories', router: adminExpenseCategoriesRouter },
  { prefix: '/v1/admin/finance', router: adminFinanceRouter },
  { prefix: '/v1/admin/warehouse-staff', router: adminWarehouseStaffRouter },
  { prefix: '/v1/admin/staff-attendance', router: adminStaffAttendanceRouter },
  { prefix: '/v1/admin/inputs', router: adminInputsRouter },
  { prefix: '/v1/inputs', router: inputsRouter },
  { prefix: '/v1/admin/system-config', router: adminSystemConfigRouter },
  { prefix: '/v1/customers/me/addresses', router: customerAddressesRouter },
  { prefix: '/v1/customers/me', router: customerProfileRouter },
];

/**
 * Establishes the async-local logging context for the request. A client-supplied
 * correlation id is honoured (so a mobile crash report can be tied to server
 * logs) but length-capped so it cannot be used to bloat every log line.
 */
const correlationId: RequestHandler = (req, res, next) => {
  const incoming = req.header(CORRELATION_HEADER);
  const traceId =
    incoming !== undefined && incoming.length > 0 && incoming.length <= 128
      ? incoming
      : newTraceId();

  req.traceId = traceId;
  res.setHeader(CORRELATION_HEADER, traceId);
  runWithContext({ traceId }, () => {
    next();
  });
};

/** One line per completed request, at the level the status deserves. */
const requestLog: RequestHandler = (req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    const payload = {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      ms: Date.now() - startedAt,
    };
    if (res.statusCode >= 500) logger.error(payload, 'request');
    else logger.info(payload, 'request');
  });
  next();
};

export function createApp(): Express {
  const app = express();

  // Behind Azure App Gateway / nginx: trust one proxy hop so req.ip is real.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(correlationId);
  app.use(requestLog);
  app.use(
    cors({
      origin: config.CORS_ORIGINS,
      credentials: true,
      exposedHeaders: [CORRELATION_HEADER],
    }),
  );
  // Webhook raw body parser MUST mount before global express.json() for exact HMAC verification
  app.use('/v1/webhooks/razorpay', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  // U+0000 anywhere in a body, query or path is a 422 here, not a Postgres 500 later.
  app.use(rejectNulBytes);

  // Probes are unversioned: orchestrators should not care about the API version.
  app.use(healthRouter);

  // Dev/test storage reads (signed URLs only; 404 for everything when Azure is configured).
  // Unversioned like the probes: `/storage/<key>` is the URL shape the local storage mints.
  app.use(STORAGE_READ_PREFIX, storageReadRouter);

  // Every business router, mounted from the same table the contract test reads.
  for (const { prefix, router } of API_MOUNTS) {
    app.use(prefix, router);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
