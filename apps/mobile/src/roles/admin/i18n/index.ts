/**
 * The admin's i18n entry point: the admin's own strings plus the shared
 * `error.<ErrorCode>` bucket, on the shared engine in src/i18n/runtime.ts
 * (the same one src/i18n/farmer.ts uses). That engine gives `{{param}}`
 * interpolation and a ta -> en fallback, so a key with no Tamil string still
 * renders in English instead of as its key.
 *
 * Why the catalogue stays here and not in src/i18n/: runtime.ts keeps each
 * role's strings in its own JSON so one role's import graph never pulls in
 * another role's catalogue. Admin screens import this file, never
 * src/i18n/farmer.ts or customer.ts.
 *
 * Admin screens show admin-facing errors through `admin.error.*` keys (see
 * ../api/errors.ts), worded for warehouse staff; the shared `error.*` bucket is
 * merged in only so a shared message key also resolves here.
 */
import errorsEn from '../../../i18n/errors.en.json';
import errorsTa from '../../../i18n/errors.ta.json';
import { createI18n, LOCALES, type Locale } from '../../../i18n/runtime';
import adminEn from './en.json';
import adminTa from './ta.json';
// Farmers Management catalogues: one file per screen group so parallel work never edits the same JSON.
import farmerAppsEn from './farmerApps.en.json';
import farmerAppsTa from './farmerApps.ta.json';
import farmerDetailEn from './farmerDetail.en.json';
import farmerDetailTa from './farmerDetail.ta.json';
import farmersEntryEn from './farmersEntry.en.json';
import farmersEntryTa from './farmersEntry.ta.json';
import farmersListEn from './farmersList.en.json';
import farmersListTa from './farmersList.ta.json';
import farmersComplianceEn from './farmersCompliance.en.json';
// Settings & Notifications catalogues.
import settingsEn from './settings.en.json';
import settingsTa from './settings.ta.json';
// Market & Pricing catalogues: one file per screen group so parallel work never edits the same JSON.
import pricingCeilingEn from './pricingCeiling.en.json';
import pricingUpdateEn from './pricingUpdate.en.json';
import pricingUpdateTa from './pricingUpdate.ta.json';
import pricingCeilingTa from './pricingCeiling.ta.json';
import pricingEntryEn from './pricingEntry.en.json';
import pricingEntryTa from './pricingEntry.ta.json';
import pricingRetailEn from './pricingRetail.en.json';
import pricingRetailTa from './pricingRetail.ta.json';
import pricingOverviewEn from './pricingOverview.en.json';
// Shared admin "More" menu catalogue.
import moreMenuEn from './moreMenu.en.json';
import moreMenuTa from './moreMenu.ta.json';
// Super Admin "Switch dashboard" (view-as) picker and banner.
import dashboardSwitchEn from './dashboardSwitch.en.json';
import dashboardSwitchTa from './dashboardSwitch.ta.json';
// Inventory & Warehouse overview (M10-S01) catalogue.
import warehouseOverviewEn from './warehouseOverview.en.json';
import warehouseOverviewTa from './warehouseOverview.ta.json';
// Tohfa Admin Home tab catalogue.
import tohfaHomeEn from './tohfaHome.en.json';
import tohfaHomeTa from './tohfaHome.ta.json';
// Tohfa Admin shell (bottom tab bar) catalogue.
import tohfaShellEn from './tohfaShell.en.json';
import tohfaShellTa from './tohfaShell.ta.json';
// Tohfa Admin Work Queue tab catalogue.
import workQueueEn from './workQueue.en.json';
import workQueueTa from './workQueue.ta.json';
// Purchase Orders catalogue.
import purchaseOrdersEn from './purchaseOrders.en.json';
import purchaseOrdersTa from './purchaseOrders.ta.json';
// Listing approval (Tohfa "Produce list") catalogue.
import listingsAdminEn from './listingsAdmin.en.json';
import listingsAdminTa from './listingsAdmin.ta.json';
// Tamil for the listingsAdmin.* keys added for Farmer Admin listing approvals (Phase 3). Kept apart because
// tests/listings_admin.test.tsx pins listingsAdmin.ta.json itself to {}.
import listingsFarmerAdminTa from './listingsFarmerAdmin.ta.json';
// Notifications Center catalogue.
import disputesAdminEn from './disputesAdmin.en.json';
import disputesAdminTa from './disputesAdmin.ta.json';

import notificationsCenterEn from './notificationsCenter.en.json';
import notificationsCenterTa from './notificationsCenter.ta.json';
// Super Admin screens (origin/Superadmin-main port): one file per screen group.
import saShellEn from './saShell.en.json';
import saApprovalsEn from './saApprovals.en.json';
import saThresholdsEn from './saThresholds.en.json';
import saSystemSettingsEn from './saSystemSettings.en.json';
// Audits screens (origin/Superadmin-main port): one file per screen group.
import auditsManagementEn from './auditsManagement.en.json';
import auditsScheduleEn from './auditsSchedule.en.json';
import auditsDashboardScheduleEn from './auditsDashboardSchedule.en.json';
import auditsInspectionOverviewEn from './auditsInspectionOverview.en.json';
import auditsTierConfigEn from './auditsTierConfig.en.json';
import auditDetailsRecordsEn from './auditDetailsRecords.en.json';
// Warehouse order workflow screens (stock check, cancel, issue, delivery prep, dispatch) catalogue.
import ordersWorkflowEn from './ordersWorkflow.en.json';
import ordersWorkflowTa from './ordersWorkflow.ta.json';
// Warehouse order dashboard, detail, status history and ready-for-pickup screens catalogue.
import ordersLiveEn from './ordersLive.en.json';
import ordersLiveTa from './ordersLive.ta.json';
// Community & Knowledge (Learning Hub) screens catalogue.
import communityEn from './community.en.json';
import dailyTipsEn from './dailyTips.en.json';
import dailyTipsTa from './dailyTips.ta.json';
// Zone Management screens catalogue.
import zonesEn from './zones.en.json';
import zonesTa from './zones.ta.json';
// Admin wiring honesty pass (brief 07): one catalogue per work stream so parallel work never edits the same JSON.
import wiringFinanceEn from './wiringFinance.en.json';
import wiringPayoutsEn from './wiringPayouts.en.json';
import wiringSalesEn from './wiringSales.en.json';
import wiringReportsEn from './wiringReports.en.json';
import wiringFarmersEn from './wiringFarmers.en.json';
// Produce verification steps (grade check alert strings; the rest live in en.json).
import produceChecksEn from './produceChecks.en.json';
// Admin role home dashboards catalogue.
import homeDashboardsEn from './homeDashboards.en.json';
import homeDashboardsTa from './homeDashboards.ta.json';

// Staff & Admin Accounts module: one catalogue per screen group so parallel work never edits the same JSON.
import adminAccountsEn from './adminAccounts.en.json';
import adminAccountsTa from './adminAccounts.ta.json';
import adminAccountCreateEn from './adminAccountCreate.en.json';
import adminAccountCreateTa from './adminAccountCreate.ta.json';
import adminProfileEn from './adminProfile.en.json';
import adminProfileTa from './adminProfile.ta.json';
import adminGovernanceEn from './adminGovernance.en.json';
import adminGovernanceTa from './adminGovernance.ta.json';
// Create account (SA-M14) pickers and the "not saved yet" rows.
import staffAccountCreateEn from './staffAccountCreate.en.json';
import staffAccountCreateTa from './staffAccountCreate.ta.json';
// Staff list: floor staff and admin accounts in one list (staff-attendance/staffAccountsMerge.ts).
import staffAccountsEn from './staffAccounts.en.json';
import staffAccountsTa from './staffAccounts.ta.json';
// Super Admin Market Control card + schedule screen (BR-296).
import marketControlEn from './marketControl.en.json';
import marketControlTa from './marketControl.ta.json';
// Inputs & Pest admin reference data (BR-304..BR-310): one catalogue per screen group so parallel work never edits the same JSON.
import inputsCatalogEn from './inputsCatalog.en.json';
import inputsCatalogTa from './inputsCatalog.ta.json';
import pestCatalogEn from './pestCatalog.en.json';
import pestCatalogTa from './pestCatalog.ta.json';
import weatherNotesEn from './weatherNotes.en.json';
import weatherNotesTa from './weatherNotes.ta.json';
import inputsPestHomeLiveEn from './inputsPestHomeLive.en.json';
import inputsPestHomeLiveTa from './inputsPestHomeLive.ta.json';
import adminSessionEn from './adminSession.en.json';
import adminSessionTa from './adminSession.ta.json';
// Receiving wizard "Quality Check Photos" (BR-314).
import receivingQcPhotosEn from './receivingQcPhotos.en.json';
import receivingQcPhotosTa from './receivingQcPhotos.ta.json';
// Receiving short delivery: shortfall reason, receipt shortfall, close-short (BR-321).
import receivingShortfallEn from './receivingShortfall.en.json';
import receivingShortfallTa from './receivingShortfall.ta.json';
import receivingTokenEn from './receivingToken.en.json';
import receivingTokenTa from './receivingToken.ta.json';
// Customers Management "GST & Business" list and details (BR-323).
import gstBusinessEn from './gstBusiness.en.json';
import gstBusinessTa from './gstBusiness.ta.json';
// Customer support inbox: every visible customer's tickets in one list, and the reply (BR-328).
import customerSupportInboxEn from './customerSupportInbox.en.json';
import customerSupportInboxTa from './customerSupportInbox.ta.json';
// Customer support ticket assignment: assignee row, assign control, inbox chips (BR-329).
import customerSupportAssignEn from './customerSupportAssign.en.json';
import customerSupportAssignTa from './customerSupportAssign.ta.json';
// Super Admin Approvals Inbox: the detail opened from each row (payout detail states, BR-31 line).
import approvalDetailEn from './approvalDetail.en.json';
import approvalDetailTa from './approvalDetail.ta.json';
// Produce listings (TOHFA Home "Produce list"): every listing, any status, read-only.
import produceListingsEn from './produceListings.en.json';
import produceListingsTa from './produceListings.ta.json';
// Review 23 Dec 2026: strings of the screens wired to real data (finance, sales, audits, zones, market).
import moduleWiringEn from './moduleWiring.en.json';
import moduleWiringTa from './moduleWiring.ta.json';
// 12-step audit inspection, scheduling from the hub, review and findings (BR-336).
import auditFlowEn from './auditFlow.en.json';
import auditFlowTa from './auditFlow.ta.json';
import auditsInspectionOverviewTa from './auditsInspectionOverview.ta.json';
import auditsScheduleTa from './auditsSchedule.ta.json';
import auditsManagementTa from './auditsManagement.ta.json';

export const en = {
  ...errorsEn,
  ...adminEn,
  ...settingsEn,
  ...farmersListEn,
  ...farmersComplianceEn,
  ...farmerDetailEn,
  ...farmerAppsEn,
  ...farmersEntryEn,
  ...pricingCeilingEn,
  ...pricingUpdateEn,
  ...pricingRetailEn,
  ...pricingOverviewEn,
  ...pricingEntryEn,
  ...moreMenuEn,
  ...dashboardSwitchEn,
  ...warehouseOverviewEn,
  ...tohfaHomeEn,
  ...tohfaShellEn,
  ...workQueueEn,
  ...purchaseOrdersEn,
  ...listingsAdminEn,
  ...disputesAdminEn,
  ...notificationsCenterEn,
  ...saShellEn,
  ...saApprovalsEn,
  ...saThresholdsEn,
  ...saSystemSettingsEn,
  ...auditsManagementEn,
  ...auditsScheduleEn,
  ...auditsDashboardScheduleEn,
  ...auditsInspectionOverviewEn,
  ...auditsTierConfigEn,
  ...auditDetailsRecordsEn,
  ...ordersWorkflowEn,
  ...ordersLiveEn,
  ...communityEn,
  ...dailyTipsEn,
  ...zonesEn,
  ...wiringFinanceEn,
  ...wiringPayoutsEn,
  ...wiringSalesEn,
  ...wiringReportsEn,
  ...wiringFarmersEn,
  ...homeDashboardsEn,
  ...produceChecksEn,
  ...adminAccountsEn,
  ...adminAccountCreateEn,
  ...adminProfileEn,
  ...adminGovernanceEn,
  ...staffAccountCreateEn,
  ...staffAccountsEn,
  ...marketControlEn,
  ...inputsCatalogEn,
  ...pestCatalogEn,
  ...weatherNotesEn,
  ...inputsPestHomeLiveEn,
  ...adminSessionEn,
  ...receivingQcPhotosEn,
  ...receivingShortfallEn,
  ...receivingTokenEn,
  ...gstBusinessEn,
  ...customerSupportInboxEn,
  ...customerSupportAssignEn,
  ...approvalDetailEn,
  ...produceListingsEn,
  ...moduleWiringEn,
  ...auditFlowEn,
};
const ta: Record<string, string> = {
  ...errorsTa,
  ...adminTa,
  ...settingsTa,
  ...farmersListTa,
  ...farmerDetailTa,
  ...farmerAppsTa,
  ...farmersEntryTa,
  ...pricingCeilingTa,
  ...pricingUpdateTa,
  ...pricingRetailTa,
  ...pricingEntryTa,
  ...moreMenuTa,
  ...dashboardSwitchTa,
  ...warehouseOverviewTa,
  ...tohfaHomeTa,
  ...tohfaShellTa,
  ...workQueueTa,
  ...purchaseOrdersTa,
  ...listingsAdminTa,
  ...listingsFarmerAdminTa,
  ...disputesAdminTa,
  ...notificationsCenterTa,
  ...marketControlTa,
  ...zonesTa,
  ...homeDashboardsTa,
  ...receivingQcPhotosTa,
  ...receivingShortfallTa,
  ...receivingTokenTa,
  ...ordersWorkflowTa,
  ...ordersLiveTa,
  ...adminAccountsTa,
  ...adminAccountCreateTa,
  ...adminProfileTa,
  ...adminGovernanceTa,
  ...staffAccountCreateTa,
  ...staffAccountsTa,
  ...inputsCatalogTa,
  ...pestCatalogTa,
  ...weatherNotesTa,
  ...inputsPestHomeLiveTa,
  ...adminSessionTa,
  ...gstBusinessTa,
  ...customerSupportInboxTa,
  ...customerSupportAssignTa,
  ...approvalDetailTa,
  ...produceListingsTa,
  ...dailyTipsTa,
  ...moduleWiringTa,
  ...auditFlowTa,
  ...auditsInspectionOverviewTa,
  ...auditsScheduleTa,
  ...auditsManagementTa,
};

export type TranslationKey = keyof typeof en;

export { LOCALES };
export type { Locale };

const instance = createI18n<TranslationKey>({ en, ta });

export const setLocale = instance.setLocale;
export const getLocale = instance.getLocale;
export const t = instance.t;
export const missingKeys = instance.missingKeys;

/** True when `key` has an English string, for keys built at runtime (error codes). */
export function hasKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}
