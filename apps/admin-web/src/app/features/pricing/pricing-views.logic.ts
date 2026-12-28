/**
 * Which Market & Pricing view the URL asks for, where Back goes, and who may open what. The web keeps the state of the
 * mobile PricingFlow (origin/Dev) in the `/pricing` query params, so a reload reopens the same view.
 *
 * The codes are docs/rbac.json's and only hide what the server would refuse (root CLAUDE.md 2.1).
 */
import { PRICING_GRADES, type PricingGrade } from './pricing.types';

export const PERM = {
  /** Gates the whole module, as it gates the mobile menu row. */
  fairView: 'pricing.fair_price.view',
  fairSet: 'pricing.fair_price.set',
  /** The endpoint behind both ceiling forms (POST /fair-prices/bulk) and its preview. */
  fairBulk: 'pricing.fair_price.bulk_update',
  retailView: 'pricing.retail_price.view',
  retailSet: 'pricing.retail_price.set',
  listingView: 'listing.queue.view_pending',
  listingApprove: 'listing.approve',
  listingReject: 'listing.reject',
  listingCounter: 'listing.counter_offer.send',
  /** The crop master list behind the crop pickers and the crop pictures. */
  crops: 'admin.crop_taxonomy.manage',
  /** The delivery warehouses an approval can choose from. */
  warehouses: 'warehouse.all.view',
} as const;

export type Can = (code: string) => boolean;

/** The `tab` values. No tab is the home. */
export const PRICING_VIEWS = [
  'home',
  'fair-prices',
  'set-ceiling',
  'bulk-update',
  'retail-prices',
  'edit-retail',
  'breakdown',
  'history',
  'listings',
] as const;
export type PricingView = (typeof PRICING_VIEWS)[number];

/** Where the view was opened from, when Back depends on it. */
export type PricingOrigin = 'fair-prices' | 'dashboard';

export interface PricingTarget {
  view: PricingView;
  cropId?: string | undefined;
  grade?: PricingGrade | undefined;
  from?: PricingOrigin | undefined;
}

/** An unknown or removed tab (overview, categories-grades, ...) opens the home. */
export function parsePricingView(raw: string | null | undefined): PricingView {
  return PRICING_VIEWS.find((v) => v === raw) ?? 'home';
}

export function parseGrade(raw: string | null | undefined): PricingGrade | undefined {
  return PRICING_GRADES.find((g) => g === raw);
}

export function parseOrigin(raw: string | null | undefined): PricingOrigin | undefined {
  return raw === 'fair-prices' || raw === 'dashboard' ? raw : undefined;
}

export function pricingQueryParams(target: PricingTarget): Record<string, string> {
  return {
    ...(target.view === 'home' ? {} : { tab: target.view }),
    ...(target.cropId ? { cropId: target.cropId } : {}),
    ...(target.grade ? { grade: target.grade } : {}),
    ...(target.from ? { from: target.from } : {}),
  };
}

/** The view mobile's Back opens; null leaves the module (to the dashboard). */
export function parentTarget(target: PricingTarget): PricingTarget | null {
  if (target.view === 'home' || target.from === 'dashboard') return null;
  if (target.from === 'fair-prices') return { view: 'fair-prices' };
  if (target.view === 'edit-retail' || target.view === 'breakdown') return { view: 'retail-prices' };
  // A crop picked inside the history screen goes back to its picker.
  if (target.view === 'history' && target.cropId) return { view: 'history' };
  return { view: 'home' };
}

const NEEDS: Readonly<Record<PricingView, readonly string[]>> = {
  home: [PERM.fairView],
  'fair-prices': [PERM.fairView],
  'set-ceiling': [PERM.fairSet, PERM.fairBulk],
  'bulk-update': [PERM.fairView, PERM.fairBulk],
  'retail-prices': [PERM.retailView],
  'edit-retail': [PERM.retailSet],
  breakdown: [PERM.retailView],
  history: [PERM.fairView],
  listings: [PERM.listingView],
};

/** Every code the view needs; false shows the "not available" screen and requests nothing. */
export function canOpen(view: PricingView, can: Can): boolean {
  return NEEDS[view].every(can);
}
