/**
 * Fair price ceilings: grouping, labels, filters and the details rows, ported from the Super Admin mobile app
 * (origin/Dev: screens/pricing/ceiling/pricingLogic.ts and CeilingCards.tsx). Money stays a Money string and is
 * formatted through the paise helpers.
 */
import type { Money } from '@tohfa/shared-types';
import { formatAdminDay } from '../notifications/notifications.logic';
import { formatPrice } from './pricing-mappers.logic';
import { prt, type PricingStringKey } from './pricing.strings';
import {
  PRICING_GRADES,
  type CeilingWindowStatus,
  type FairPriceFrequency,
  type FairPriceRowView,
  type PricingGrade,
} from './pricing.types';

export interface GroupedCropCeiling {
  cropId: string;
  cropName: string | null;
  primaryRow: FairPriceRowView;
  grade1: FairPriceRowView | null;
  grade2: FairPriceRowView | null;
  grade3: FairPriceRowView | null;
  frequency: FairPriceFrequency | null;
}

/** Group loaded ceiling rows by crop for the multi-grade Super Admin cards. */
export function groupCeilingRowsByCrop(rows: readonly FairPriceRowView[]): GroupedCropCeiling[] {
  const byCrop = new Map<string, FairPriceRowView[]>();
  for (const row of rows) {
    const existing = byCrop.get(row.cropId);
    if (existing) existing.push(row);
    else byCrop.set(row.cropId, [row]);
  }
  const groups: GroupedCropCeiling[] = [];
  for (const [cropId, cropRows] of byCrop) {
    const grade1 = cropRows.find((r) => r.grade === 'GRADE_1') ?? null;
    const grade2 = cropRows.find((r) => r.grade === 'GRADE_2') ?? null;
    const grade3 = cropRows.find((r) => r.grade === 'GRADE_3') ?? null;
    const primaryRow = grade1 ?? cropRows[0]!;
    groups.push({
      cropId,
      cropName: primaryRow.cropName,
      primaryRow,
      grade1,
      grade2,
      grade3,
      frequency: primaryRow.frequency,
    });
  }
  return groups;
}

// ─── Labels ──────────────────────────────────────────────────────────────────

/** The dash shown for every value the API does not send. */
export function noValue(): string {
  return prt('pricingCeiling.noValue');
}

export function gradeLabel(grade: PricingGrade): string {
  return prt(`pricingCeiling.grade.${grade}` as PricingStringKey);
}

/** BR-08: the stored frequency; a ceiling without one shows the dash, never a guessed "Weekly". */
export function frequencyLabel(frequency: FairPriceFrequency | null): string {
  return frequency === null ? noValue() : prt(`pricingCeiling.frequency.${frequency}` as PricingStringKey);
}

export function windowStatusLabel(status: CeilingWindowStatus): string {
  return prt(`pricingCeiling.status.${status}` as PricingStringKey);
}

export type PricingTone = 'success' | 'info' | 'muted' | 'danger';

export function windowStatusTone(status: CeilingWindowStatus): PricingTone {
  if (status === 'current') return 'success';
  if (status === 'scheduled') return 'info';
  return 'muted';
}

/** "Okra · Grade 1"; a crop the server sent without a name shows the dash. */
export function cropGradeTitle(cropName: string | null, grade: PricingGrade): string {
  return prt('pricingCeiling.cropGrade', { crop: cropName ?? noValue(), grade: gradeLabel(grade) });
}

/** "₹61.25/kg" through the paise formatter; null shows the dash. */
export function priceText(money: Money | null): string {
  const formatted = formatPrice(money);
  return formatted === null ? noValue() : prt('pricingCeiling.perKg', { price: formatted });
}

/** "1 Nov 2026" for a YYYY-MM-DD; null or unreadable shows the dash. */
export function dayText(isoDay: string | null): string {
  if (isoDay === null) return noValue();
  const text = formatAdminDay(isoDay);
  return text === '' ? noValue() : text;
}

// ─── Filters and search ──────────────────────────────────────────────────────

export const GRADE_ALL = 'ALL';
export type GradeFilter = PricingGrade | typeof GRADE_ALL;
export const GRADE_FILTER_OPTIONS: readonly GradeFilter[] = [GRADE_ALL, ...PRICING_GRADES];

export function gradeFilterLabel(grade: GradeFilter): string {
  return grade === GRADE_ALL ? prt('pricingCeiling.filter.all') : gradeLabel(grade);
}

export type InForceDate = { kind: 'none' } | { kind: 'ok'; iso: string } | { kind: 'invalid' };

const DMY_RE = /^(\d{2})-(\d{2})-(\d{4})$/;

/** The design's "In force on" field (dd-mm-yyyy) as the API's YYYY-MM-DD. */
export function parseInForceDate(input: string): InForceDate {
  const trimmed = input.trim();
  if (trimmed === '') return { kind: 'none' };
  const m = DMY_RE.exec(trimmed);
  if (m === null) return { kind: 'invalid' };
  const iso = `${m[3] ?? ''}-${m[2] ?? ''}-${m[1] ?? ''}`;
  // Round-trip through a UTC date so 31-02 or 00-13 is refused. Calendar maths, not money.
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return { kind: 'invalid' };
  return { kind: 'ok', iso };
}

/** The applied ceiling-list filters, as the hook takes them (unset ones left out). */
export interface CeilingFilterState {
  grade: GradeFilter;
  categoryId?: string | undefined;
  /** As typed (dd-mm-yyyy); validated on Apply. */
  inForceOn: string;
}

export const INITIAL_CEILING_FILTERS: CeilingFilterState = { grade: GRADE_ALL, inForceOn: '' };

export function toFairListFilters(state: CeilingFilterState): {
  grade?: PricingGrade;
  categoryId?: string;
  effectiveOn?: string;
} {
  const date = parseInForceDate(state.inForceOn);
  return {
    ...(state.grade === GRADE_ALL ? {} : { grade: state.grade }),
    ...(state.categoryId ? { categoryId: state.categoryId } : {}),
    ...(date.kind === 'ok' ? { effectiveOn: date.iso } : {}),
  };
}

/**
 * The API takes no text search, so the search box narrows the LOADED rows by
 * crop name and grade label (as the farmers' applications tab does).
 */
export function matchesSearch(cropName: string | null, grade: PricingGrade, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return (cropName ?? '').toLowerCase().includes(q) || gradeLabel(grade).toLowerCase().includes(q);
}

export function filterCeilingRows<T extends { cropName: string | null; grade: PricingGrade }>(rows: readonly T[], query: string): T[] {
  return rows.filter((r) => matchesSearch(r.cropName, r.grade, query));
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

/** The three figures over the LOADED rows, as mobile counts them; null (not loaded, or failed) is the dash. */
export function ceilingKpis(rows: readonly FairPriceRowView[] | null): { total: string; active: string; upcoming: string } {
  if (rows === null) return { total: noValue(), active: noValue(), upcoming: noValue() };
  return {
    total: String(rows.length),
    active: String(rows.filter((r) => r.windowStatus === 'current').length),
    upcoming: String(rows.filter((r) => r.windowStatus === 'scheduled').length),
  };
}

// ─── Details ─────────────────────────────────────────────────────────────────

export interface SpecRow {
  key: string;
  label: string;
  value: string;
}

/** Who set it, when, and a structured reason are not in the API: the dash, as on mobile. */
export function ceilingDetailRows(row: FairPriceRowView): SpecRow[] {
  const dash = noValue();
  const rows: SpecRow[] = [
    { key: 'product', label: prt('pricingCeiling.details.product'), value: row.cropName ?? dash },
    { key: 'category', label: prt('pricingCeiling.details.category'), value: row.category?.name ?? dash },
    { key: 'grade', label: prt('pricingCeiling.details.grade'), value: gradeLabel(row.grade) },
    { key: 'ceiling', label: prt('pricingCeiling.details.ceiling'), value: priceText(row.ceilingPrice) },
    { key: 'frequency', label: prt('pricingCeiling.details.frequency'), value: frequencyLabel(row.frequency) },
    { key: 'from', label: prt('pricingCeiling.details.effectiveFrom'), value: dayText(row.effectiveFrom) },
    { key: 'until', label: prt('pricingCeiling.details.effectiveUntil'), value: untilText(row.effectiveTo) },
    { key: 'status', label: prt('pricingCeiling.details.status'), value: windowStatusLabel(row.windowStatus) },
    { key: 'updatedBy', label: prt('pricingCeiling.details.updatedBy'), value: dash },
    { key: 'lastUpdated', label: prt('pricingCeiling.details.lastUpdated'), value: dash },
    { key: 'reason', label: prt('pricingCeiling.details.reason'), value: dash },
  ];
  if (row.notes !== null && row.notes.trim() !== '') rows.push({ key: 'notes', label: prt('pricingCeiling.details.notes'), value: row.notes });
  return rows;
}

export function untilText(effectiveTo: string | null): string {
  return effectiveTo === null ? prt('pricingCeiling.details.noEndDate') : dayText(effectiveTo);
}
