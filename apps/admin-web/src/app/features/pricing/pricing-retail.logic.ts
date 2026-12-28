/**
 * The retail price list and the markup breakdown, ported from the Super Admin mobile app (origin/Dev:
 * screens/pricing/retail/retailPricingLogic.ts, markup/markupBreakdownLogic.ts). The within / above display compares
 * integer paise and is display only: BR-09 is enforced by the server (422 PRICE_ABOVE_CEILING).
 */
import type { Money } from '@tohfa/shared-types';
import { formatAdminDay } from '../notifications/notifications.logic';
import type { PriceListParams } from './pricing-api.logic';
import { gradeLabel, noValue } from './pricing-ceiling.logic';
import { formatPrice } from './pricing-mappers.logic';
import { PERM, type Can } from './pricing-views.logic';
import { prt } from './pricing.strings';
import type { CeilingComparison, PricingGrade, RetailPriceRowView } from './pricing.types';

// ─── Access ──────────────────────────────────────────────────────────────────

export interface RetailPricingAccess {
  canViewRetail: boolean;
  /** pricing.fair_price.view, on top of canViewRetail. */
  canViewCeiling: boolean;
  /** pricing.retail_price.set, on top of canViewRetail. */
  canEditRetail: boolean;
}

export function retailPricingAccess(can: Can): RetailPricingAccess {
  const canViewRetail = can(PERM.retailView);
  return {
    canViewRetail,
    canViewCeiling: canViewRetail && can(PERM.fairView),
    canEditRetail: canViewRetail && can(PERM.retailSet),
  };
}

// ─── Shared text helpers ─────────────────────────────────────────────────────

export function moneyText(money: Money | null): string {
  return formatPrice(money) ?? noValue();
}

export function rowTitle(cropName: string | null, grade: PricingGrade): string {
  return prt('pricingRetail.card.title', { crop: cropName ?? noValue(), grade: gradeLabel(grade) });
}

// ─── Card ────────────────────────────────────────────────────────────────────

/** 'within' covers below and at the ceiling (BR-09 allows retail <= ceiling). */
export type CeilingBadge = 'within' | 'above';

export function ceilingBadge(comparison: CeilingComparison | null): CeilingBadge | null {
  if (comparison === null) return null;
  return comparison.position === 'above' ? 'above' : 'within';
}

// ─── Per-crop card (owner 2026-12-11: "the same card" as the ceiling list) ───

/** The grade strip's columns, in order. REJECT is never sold, so it has no column. */
export const RETAIL_STRIP_GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const;
type StripGrade = (typeof RETAIL_STRIP_GRADES)[number];

/** Every loaded retail row of one crop, for one card. */
export interface RetailCropGroup {
  cropId: string;
  cropName: string | null;
  categoryName: string | null;
  /** Grade 1 when the crop has one, else its first row: what the card's Details / Edit hand over. */
  primaryRow: RetailPriceRowView;
  byGrade: Partial<Record<StripGrade, RetailPriceRowView>>;
  rows: RetailPriceRowView[];
}

/**
 * Groups rows by crop in the order they arrive. The server sorts by crop name
 * then grade (pricing.repo listRetailPrices), so the cards keep the list's
 * crop-name order. If a crop has two rows for one grade, the first is shown.
 */
export function groupRetailRowsByCrop(rows: readonly RetailPriceRowView[]): RetailCropGroup[] {
  const byCrop = new Map<string, RetailPriceRowView[]>();
  for (const row of rows) {
    const existing = byCrop.get(row.cropId);
    if (existing) existing.push(row);
    else byCrop.set(row.cropId, [row]);
  }
  const groups: RetailCropGroup[] = [];
  for (const [cropId, cropRows] of byCrop) {
    const byGrade: Partial<Record<StripGrade, RetailPriceRowView>> = {};
    for (const grade of RETAIL_STRIP_GRADES) {
      const found = cropRows.find((r) => r.grade === grade);
      if (found) byGrade[grade] = found;
    }
    const primaryRow = byGrade.GRADE_1 ?? cropRows[0]!;
    const named = cropRows.find((r) => r.cropName !== null);
    const categorised = cropRows.find((r) => r.category?.name);
    groups.push({
      cropId,
      cropName: named?.cropName ?? null,
      categoryName: categorised?.category?.name ?? null,
      primaryRow,
      byGrade,
      rows: cropRows,
    });
  }
  return groups;
}

export interface RetailCropCell {
  key: StripGrade;
  label: string;
  /** "₹280/kg", or the dash for a grade with no retail price. */
  price: string;
}

export interface RetailCropCardView {
  /** The most recent effective-from among the crop's grades, with that grade: "20 Nov 2026 · Grade 1". */
  dateLine: string;
  cells: RetailCropCell[];
  /** Any grade above its ceiling flags the crop; null without fair_price.view or without a ceiling. */
  badge: CeilingBadge | null;
}

export function retailPerKgText(money: Money | null): string {
  const formatted = formatPrice(money);
  return formatted === null ? noValue() : prt('pricingRetail.perKg', { price: formatted });
}

function latestRow(rows: readonly RetailPriceRowView[]): RetailPriceRowView {
  // YYYY-MM-DD compares as text; on a tie the earlier (lower) grade stays.
  return rows.reduce((latest, r) => (r.effectiveFrom > latest.effectiveFrom ? r : latest));
}

export function retailCropCardView(group: RetailCropGroup, access: RetailPricingAccess): RetailCropCardView {
  const latest = latestRow(group.rows);
  let badge: CeilingBadge | null = null;
  if (access.canViewCeiling) {
    for (const row of group.rows) {
      const one = ceilingBadge(row.ceilingComparison);
      if (one === 'above') {
        badge = 'above';
        break;
      }
      if (one === 'within') badge = 'within';
    }
  }
  return {
    dateLine: prt('pricingRetail.cropCard.dateLine', {
      date: formatAdminDay(latest.effectiveFrom) || noValue(),
      grade: gradeLabel(latest.grade),
    }),
    cells: RETAIL_STRIP_GRADES.map((grade) => ({
      key: grade,
      label: gradeLabel(grade),
      price: retailPerKgText(group.byGrade[grade]?.retailPrice ?? null),
    })),
    badge,
  };
}

// ─── Search and filter ───────────────────────────────────────────────────────

/** The loaded rows whose crop name or grade label contains `search` (GET /retail-prices takes no text query). */
export function filterRetailRows(rows: readonly RetailPriceRowView[], search: string): RetailPriceRowView[] {
  const q = search.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter((r) => (r.cropName ?? '').toLowerCase().includes(q) || gradeLabel(r.grade).toLowerCase().includes(q));
}

export const ALL_GRADES = 'ALL';
export type GradeChoice = PricingGrade | typeof ALL_GRADES;

/** Category + Grade filter values for GET /retail-prices (BR-280). */
export interface RetailFilterValues {
  grade: GradeChoice;
  categoryId?: string | undefined;
}

export function toRetailListFilters(values: RetailFilterValues): PriceListParams {
  return {
    ...(values.grade === ALL_GRADES ? {} : { grade: values.grade }),
    ...(values.categoryId ? { categoryId: values.categoryId } : {}),
  };
}

// ─── Markup breakdown ────────────────────────────────────────────────────────

/*
 * Only what a RetailPrice carries is real: the retail price, its ceiling and markupPct. The owner has not defined the
 * markup formula, so the purchase price, cost components, expenses, discount and final price are the dash (mobile stub).
 */
export interface MarkupAccess {
  canView: boolean;
  canViewCeiling: boolean;
}

export function markupAccess(can: Can): MarkupAccess {
  const canView = can(PERM.retailView);
  return { canView, canViewCeiling: canView && can(PERM.fairView) };
}

export interface MarkupScreenView {
  title: string;
  purchasePrice: string;
  costComponents: string;
  markup: string;
  retail: string;
  ceiling: string;
  validation: string;
  validationAbove: boolean;
  expenses: string;
  freight: string;
  loading: string;
  unloading: string;
  customerDiscount: string;
  finalPrice: string;
}

export function markupView(row: RetailPriceRowView, access: MarkupAccess): MarkupScreenView {
  const comparison = access.canViewCeiling ? row.ceilingComparison : null;
  const above = comparison !== null && comparison.position === 'above';
  return {
    title: rowTitle(row.cropName, row.grade),
    purchasePrice: noValue(),
    costComponents: noValue(),
    markup: row.markupPct === null ? noValue() : prt('pricingRetail.markup.pct', { pct: String(row.markupPct) }),
    retail: moneyText(row.retailPrice),
    ceiling: access.canViewCeiling ? moneyText(row.ceilingPrice) : noValue(),
    validation:
      comparison === null
        ? noValue()
        : prt(above ? 'pricingRetail.markup.validation.above' : 'pricingRetail.markup.validation.within'),
    validationAbove: above,
    expenses: noValue(),
    freight: noValue(),
    loading: noValue(),
    unloading: noValue(),
    customerDiscount: noValue(),
    finalPrice: noValue(),
  };
}
