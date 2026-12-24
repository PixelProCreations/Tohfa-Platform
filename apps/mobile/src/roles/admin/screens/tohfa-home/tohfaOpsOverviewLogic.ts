/**
 * The pure half of the Operations overview (./TohfaOperationsOverviewScreen.tsx),
 * opened from the Home tab's "Operations summary".
 *
 * Why a dedicated screen: pressing Operations summary used to open the
 * Inventory tab (warehouse overview). The design (origin/tofhafarmfin-rbac
 * AdminOperationsOverviewScreen, `viewMode === 'overview'`) is an overview of
 * farmers, produce, audits, purchases and warehouses. Its figures there were
 * fixtures; here every figure comes from the live data the Home already loads
 * (useTohfaHomeData) and a figure without a source is TOHFA_HOME_DASH.
 *
 * Gating: a section link is drawn only when the host passed its callback AND
 * `can` grants its docs/rbac.json code. A missing `can` grants nothing (fail
 * closed). The server authorises every destination again (root CLAUDE.md 2.1).
 *
 * No React and no react-native import, so it runs in plain-Node vitest.
 */
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { countText } from '../dashboard/saOverviewFormat';
import { TOHFA_HOME_DASH, type TohfaHomeLiveData, type TohfaSummaryRowView } from './tohfaHomeLogic';

export type TohfaOpsOverviewLink = 'farmers' | 'applications' | 'produce' | 'audits' | 'purchases' | 'warehouses';

export type TohfaOpsOverviewCallback =
  | 'onOpenFarmers'
  | 'onOpenPendingApplications'
  | 'onOpenProduceListings'
  | 'onOpenAudits'
  | 'onOpenPurchaseOrders'
  | 'onOpenWarehouses';

export type TohfaOpsOverviewCallbacks = Partial<Record<TohfaOpsOverviewCallback, (() => void) | undefined>>;

export const TOHFA_OPS_OVERVIEW_LINKS: Readonly<
  Record<TohfaOpsOverviewLink, { callback: TohfaOpsOverviewCallback; code: string }>
> = {
  farmers: { callback: 'onOpenFarmers', code: 'farmer.profile.view_all' },
  applications: { callback: 'onOpenPendingApplications', code: 'farmer.application.view' },
  produce: { callback: 'onOpenProduceListings', code: 'listing.queue.view_pending' },
  audits: { callback: 'onOpenAudits', code: 'audit.view' },
  purchases: { callback: 'onOpenPurchaseOrders', code: 'purchase.order.view' },
  warehouses: { callback: 'onOpenWarehouses', code: 'warehouse.all.view' },
};

/** The press handler for a link: undefined (link not drawn) unless both callback and permission are present. */
export function tohfaOpsOverviewLinkHandler(
  link: TohfaOpsOverviewLink,
  can: Can | undefined,
  callbacks: TohfaOpsOverviewCallbacks,
): (() => void) | undefined {
  const def = TOHFA_OPS_OVERVIEW_LINKS[link];
  if (!can || !can(def.code)) return undefined;
  const fn = callbacks[def.callback];
  return typeof fn === 'function' ? fn : undefined;
}

export type TohfaOpsOverviewSectionId = 'farmers' | 'produce' | 'audits' | 'purchases' | 'warehouses';

export interface TohfaOpsOverviewSectionView {
  id: TohfaOpsOverviewSectionId;
  title: string;
  openA11y: string;
  rows: TohfaSummaryRowView[];
}

function pairText(first: number | undefined, second: number | undefined): string {
  if (first === undefined || second === undefined) return TOHFA_HOME_DASH;
  const a = countText(first);
  const b = countText(second);
  if (a === TOHFA_HOME_DASH || b === TOHFA_HOME_DASH) return TOHFA_HOME_DASH;
  return t('tohfaHome.opsOverview.pair', { first: a, second: b });
}

export function tohfaOpsOverviewSections(data: TohfaHomeLiveData): TohfaOpsOverviewSectionView[] {
  const fs = data.farmerSummary;
  return [
    {
      id: 'farmers',
      title: t('tohfaHome.opsOverview.farmers.title'),
      openA11y: t('tohfaHome.opsOverview.farmers.openA11y'),
      rows: [
        { label: t('tohfaHome.opsOverview.farmers.activeTotal'), value: pairText(fs?.activeFarmers, fs?.totalFarmers) },
        {
          label: t('tohfaHome.opsOverview.farmers.inactiveDeactivated'),
          value: pairText(fs?.inactiveFarmers, fs?.deactivatedFarmers),
        },
        { label: t('tohfaHome.opsOverview.farmers.pendingApplications'), value: countText(fs?.pendingApplications) },
        { label: t('tohfaHome.opsOverview.farmers.expiredCertifications'), value: countText(fs?.expiredCertifications) },
      ],
    },
    {
      id: 'produce',
      title: t('tohfaHome.opsOverview.produce.title'),
      openA11y: t('tohfaHome.opsOverview.produce.openA11y'),
      rows: [{ label: t('tohfaHome.opsOverview.produce.pending'), value: countText(data.pendingListingsCount) }],
    },
    {
      id: 'audits',
      title: t('tohfaHome.opsOverview.audits.title'),
      openA11y: t('tohfaHome.opsOverview.audits.openA11y'),
      rows: [{ label: t('tohfaHome.opsOverview.audits.active'), value: countText(data.activeAuditsCount) }],
    },
    {
      id: 'purchases',
      title: t('tohfaHome.opsOverview.purchases.title'),
      openA11y: t('tohfaHome.opsOverview.purchases.openA11y'),
      // No purchase-order summary is loaded by the Home yet: the dash, never a guess.
      rows: [{ label: t('tohfaHome.opsOverview.purchases.orders'), value: TOHFA_HOME_DASH }],
    },
    {
      id: 'warehouses',
      title: t('tohfaHome.opsOverview.warehouses.title'),
      openA11y: t('tohfaHome.opsOverview.warehouses.openA11y'),
      rows: [
        { label: t('tohfaHome.opsOverview.warehouses.active'), value: countText(data.warehousesTotal) },
        {
          label: t('tohfaHome.opsOverview.warehouses.discrepancies'),
          value: countText(data.transferDiscrepancyCount),
        },
      ],
    },
  ];
}
