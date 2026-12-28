/**
 * The two per-crop price forms, Set Fair Price Ceilings and Set / Edit Retail Price, ported from the Super Admin
 * mobile app (origin/Dev: screens/dashboard/UpdateFairPriceScreen.tsx, screens/pricing/overview/EditRetailPriceScreen.tsx).
 *
 * One crop at a time, every grade it sells (G1 to G3, never REJECT) at once; only the grades with a typed price are
 * sent. Every check is made in integer paise and mirrors what the server checks again (BR-08, BR-09).
 */
import { toPaise, type Money } from '@tohfa/shared-types';
import { parseRupeesToPaise } from './pricing-money.logic';
import { buildFairPriceBody, buildRetailPriceBody } from './pricing-mappers.logic';
import type { PricingStringKey } from './pricing.strings';
import {
  SELLABLE_PRICING_GRADES,
  type BulkFairPriceUpsertPayload,
  type CreateRetailPriceBody,
  type FairPriceCreateBody,
  type FairPriceFrequency,
  type RetailPriceRowView,
  type SellablePricingGrade,
} from './pricing.types';

export type GradeText = Partial<Record<SellablePricingGrade, string>>;
export type GradeMoney = Partial<Record<SellablePricingGrade, Money>>;

/** docs/openapi.yaml maxLength of a ceiling note: a request limit, not a business threshold. */
export const NOTE_MAX_LENGTH = 300;

export function isSellableGrade(grade: string | undefined): grade is SellablePricingGrade {
  return (SELLABLE_PRICING_GRADES as readonly (string | undefined)[]).includes(grade);
}

// ─── Crops ───────────────────────────────────────────────────────────────────

/** The crop's sellable grades in grade order, never REJECT; all three when the crop master names none. */
export function toSellableGrades(raw: readonly string[] | null | undefined): readonly SellablePricingGrade[] {
  const named = SELLABLE_PRICING_GRADES.filter((g) => raw?.includes(g));
  return named.length > 0 ? named : SELLABLE_PRICING_GRADES;
}

/** GET /admin/crop-master row, the members the pickers read. */
export interface CropLite {
  id: string;
  name: string;
  categoryId: string;
  isActive: boolean;
  supportedGrades?: readonly string[] | null | undefined;
}

export interface CropOption {
  cropId: string;
  cropName: string;
  categoryId: string;
  categoryName: string | null;
  supportedGrades: readonly SellablePricingGrade[];
}

export function cropOptions(crops: readonly CropLite[], categoryNames: ReadonlyMap<string, string>): CropOption[] {
  return crops
    .filter((c) => c.isActive)
    .map((c) => ({
      cropId: c.id,
      cropName: c.name,
      categoryId: c.categoryId,
      categoryName: categoryNames.get(c.categoryId) || null,
      supportedGrades: toSellableGrades(c.supportedGrades),
    }))
    .sort((a, b) => a.cropName.localeCompare(b.cropName));
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/** The calendar day after an ISO date; UTC arithmetic, so no timezone shifts it. */
export function nextDayIso(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** True when the day is unreadable or before today (Asia/Kolkata). The server refuses a past date on every row. */
export function effectiveDateError(iso: string, today: string): boolean {
  const day = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== iso) return true;
  return iso < today;
}

// ─── Fair price ceilings ─────────────────────────────────────────────────────

export interface CeilingFormInput {
  cropId: string;
  grades: readonly SellablePricingGrade[];
  /** As typed; blank = not sent. */
  ceilings: GradeText;
  retails: GradeText;
  /** The ceilings this form stored a moment ago, so a failed retail price can be retried alone. */
  saved: GradeMoney;
  /** pricing.retail_price.set: without it there is no retail column and ceilings are saved alone. */
  canSetRetail: boolean;
  effectiveFrom: string;
  frequency: FairPriceFrequency;
}

export interface CeilingFormRow {
  grade: SellablePricingGrade;
  priceInvalid: boolean;
  item: FairPriceCreateBody | null;
  retailBody: CreateRetailPriceBody | null;
  retailError: PricingStringKey | null;
}

export function ceilingFormRows(input: CeilingFormInput): CeilingFormRow[] {
  const { cropId, effectiveFrom, frequency } = input;
  return input.grades.map((grade) => {
    const raw = input.ceilings[grade] ?? '';
    const typed = raw.trim() !== '';
    const item = typed ? buildFairPriceBody({ cropId, grade, ceilingInput: raw, effectiveFrom, frequency }) : null;

    const retailRaw = input.canSetRetail ? (input.retails[grade] ?? '') : '';
    const retailTyped = retailRaw.trim() !== '';
    const retailPaise = retailTyped ? parseRupeesToPaise(retailRaw) : null;
    // BR-09: the retail price must stay under this grade's NEW ceiling, typed now or stored a moment ago.
    const ceiling = item?.ceilingPrice ?? input.saved[grade];
    const ceilingPaise = ceiling === undefined ? null : toPaise(ceiling as Money);

    let retailError: PricingStringKey | null = null;
    if (!retailTyped) {
      // Owner decision: a grade given a new ceiling must also be given its retail price.
      if (input.canSetRetail && typed) retailError = 'pricingUpdate.fair.retailRequired';
    } else if (retailPaise === null || retailPaise <= 0) retailError = 'pricingUpdate.fair.retailInvalid';
    else if (ceilingPaise === null) retailError = 'pricingUpdate.fair.retailNeedsCeiling';
    else if (retailPaise > ceilingPaise) retailError = 'pricingUpdate.fair.retailAboveCeiling';

    return {
      grade,
      priceInvalid: typed && item === null,
      item,
      retailBody: retailTyped && retailError === null ? buildRetailPriceBody({ cropId, grade, priceInput: retailRaw, effectiveFrom }) : null,
      retailError,
    };
  });
}

/** What one Save sends: the ceilings as one all-or-nothing batch (BR-281), then one retail price per grade. */
export interface CeilingBatch {
  /** null when only retail prices are left to retry. */
  payload: BulkFairPriceUpsertPayload | null;
  retail: CreateRetailPriceBody[];
}

export function ceilingBatch(rows: readonly CeilingFormRow[], note: string): CeilingBatch {
  const items = rows.flatMap((r) => (r.item === null ? [] : [{ ...r.item, source: 'MANUAL' as const }]));
  const trimmed = note.trim();
  return {
    payload: items.length === 0 ? null : { mode: 'MANUAL', ...(trimmed === '' ? {} : { note: trimmed }), items },
    retail: rows.flatMap((r) => (r.retailBody === null ? [] : [r.retailBody])),
  };
}

/** A message for one grade's row, as a string key (never the server's own English). */
export interface RowNote {
  key: PricingStringKey;
  params?: Record<string, string>;
}

/** null when the refusal is about the whole form (a past date is refused on every row): the form's error line says it. */
function rowNoteFor(reason: unknown, field: unknown, scheduledFrom: unknown): RowNote | null {
  if (reason === 'SAME_DATE_EXISTS') return { key: 'pricingUpdate.bulk.statusSameDate' };
  if (reason === 'SCHEDULED_CONFLICT' && typeof scheduledFrom === 'string') {
    return { key: 'pricingUpdate.bulk.statusScheduled', params: { date: scheduledFrom } };
  }
  if (field === 'effectiveFrom') return null;
  return { key: field === 'ceilingPrice' ? 'pricingUpdate.fair.rowPriceInvalid' : 'pricingUpdate.fair.rowNotSaved' };
}

export interface ProblemDetails {
  title?: string | undefined;
  detail?: string | undefined;
  errors?: Record<string, unknown> | undefined;
  meta?: Record<string, unknown> | undefined;
}

export function problemDetails(err: unknown): ProblemDetails | null {
  const problem = (err as { problem?: ProblemDetails } | null)?.problem;
  return typeof problem === 'object' && problem !== null ? problem : null;
}

/**
 * BR-281: the server reports every bad row by its index in `meta.errors` and in the `errors` map
 * (`body.items.<i>.<field>`); the index maps back to the grade that was sent.
 */
export function rowErrorsFromBulkFailure(err: unknown, sent: readonly FairPriceCreateBody[]): Partial<Record<SellablePricingGrade, RowNote>> {
  const problem = problemDetails(err);
  const out: Partial<Record<SellablePricingGrade, RowNote>> = {};
  const add = (index: number, reason: unknown, field: unknown, scheduledFrom?: unknown): void => {
    const grade = sent[index]?.grade;
    if (!isSellableGrade(grade) || out[grade] !== undefined) return;
    const note = rowNoteFor(reason, field, scheduledFrom);
    if (note !== null) out[grade] = note;
  };
  const reported = problem?.meta?.['errors'];
  for (const entry of Array.isArray(reported) ? (reported as unknown[]) : []) {
    if (entry === null || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e['index'] === 'number') add(e['index'], e['reason'], e['field'], e['scheduledFrom']);
  }
  for (const key of Object.keys(problem?.errors ?? {})) {
    const match = /^body\.items\.(\d+)\.(\w+)/.exec(key);
    if (match !== null) add(Number(match[1]), undefined, match[2]);
  }
  return out;
}

// ─── Retail prices ───────────────────────────────────────────────────────────

export interface RetailFormInput {
  cropId: string;
  grades: readonly SellablePricingGrade[];
  prices: GradeText;
  today: string;
  /** The ceiling in force for a grade; null when none is known. */
  ceilingOf: (grade: SellablePricingGrade) => Money | null;
  currentOf: (grade: SellablePricingGrade) => RetailPriceRowView | null;
}

export interface RetailFormRow {
  grade: SellablePricingGrade;
  typed: boolean;
  ceiling: Money | null;
  current: RetailPriceRowView | null;
  aboveCeiling: boolean;
  error: PricingStringKey | null;
  body: CreateRetailPriceBody | null;
  /**
   * BR-282: a second price on the day the current one started is a 409, but one from the next day is accepted, so a
   * grade whose price already started today is sent for tomorrow.
   */
  startsTomorrow: boolean;
}

export function retailFormRows(input: RetailFormInput): RetailFormRow[] {
  return input.grades.map((grade) => {
    const raw = input.prices[grade] ?? '';
    const typed = raw.trim() !== '';
    const paise = typed ? parseRupeesToPaise(raw) : null;
    const ceiling = input.ceilingOf(grade);
    const current = input.currentOf(grade);
    const invalid = typed && (paise === null || paise <= 0);
    const aboveCeiling = !invalid && paise !== null && ceiling !== null && paise > toPaise(ceiling);
    let error: PricingStringKey | null = null;
    if (invalid) error = 'pricingUpdate.fair.retailInvalid';
    else if (typed && ceiling === null) error = 'pricingUpdate.retail.rowNoCeiling';
    else if (aboveCeiling) error = 'pricingUpdate.fair.retailAboveCeiling';
    const startsTomorrow = current?.effectiveFrom === input.today;
    const body =
      typed && error === null
        ? buildRetailPriceBody({
            cropId: input.cropId,
            grade,
            priceInput: raw,
            effectiveFrom: startsTomorrow ? nextDayIso(input.today) : input.today,
            // Markup and the GST flag carry over from the grade's current retail price.
            markupPct: current?.markupPct ?? undefined,
            gstInclusive: current?.gstInclusive ?? undefined,
          })
        : null;
    return { grade, typed, ceiling, current, aboveCeiling, error, body, startsTomorrow };
  });
}
