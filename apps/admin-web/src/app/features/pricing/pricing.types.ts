/**
 * Wire shapes (docs/openapi.yaml: FairPrice, RetailPrice, the bulk preview) and the view-models of Market & Pricing,
 * ported from the Super Admin mobile client (origin/Dev: api/pricing.ts, api/pricingTypes.ts). Money is a decimal
 * string on the wire. Members the API does not send are typed `null` on purpose: a screen draws the dash for them.
 */
import type { Money } from '@tohfa/shared-types';

export interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/**
 * pricing.schema.ts `gradeEnum`. NOT the shared-types `Grade` enum (A/B/C/REJECT),
 * which does not match what the pricing API accepts.
 */
export const PRICING_GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT'] as const;
export type PricingGrade = (typeof PRICING_GRADES)[number];

export const SELLABLE_PRICING_GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const;
export type SellablePricingGrade = (typeof SELLABLE_PRICING_GRADES)[number];

/** BR-08: how often a ceiling is meant to be reviewed; stored, not enforced. */
export const FAIR_PRICE_FREQUENCIES = ['DAILY', 'WEEKLY'] as const;
export type FairPriceFrequency = (typeof FAIR_PRICE_FREQUENCIES)[number];

/** docs/openapi.yaml `FairPrice`. Optional members are optional in the spec. */
export interface FairPriceDto {
  id: string;
  cropId: string;
  cropName?: string | undefined;
  categoryId?: string | null | undefined;
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
  iconKey?: string | null | undefined;
  imageUrl?: string | null | undefined;
  grade: PricingGrade;
  ceilingPrice: Money | string;
  frequency?: FairPriceFrequency | undefined;
  /** YYYY-MM-DD. */
  effectiveFrom: string;
  /** YYYY-MM-DD; null while the window is open. */
  effectiveTo?: string | null | undefined;
  /** The setter's user id (a uuid, not a name). */
  setBy?: string | null | undefined;
  notes?: string | null | undefined;
}

export type FairPricePage = CursorPage<FairPriceDto>;

/**
 * docs/openapi.yaml `FairPriceCreate`. Build it with buildFairPriceBody
 * (pricing-mappers.logic.ts) so the amount is never a float (root CLAUDE.md 2.2).
 */
export interface FairPriceCreateBody {
  cropId: string;
  grade: PricingGrade;
  /** > 0, at most 2 decimals. BR-07: every listing is bounded by this. */
  ceilingPrice: Money | string;
  /** Server default WEEKLY (BR-08). */
  frequency?: FairPriceFrequency | undefined;
  /** YYYY-MM-DD. Posting a window closes the open one the day before (BR-08). */
  effectiveFrom: string;
  /** At most 300 characters. */
  notes?: string | undefined;
  basisFairPriceId?: string | null | undefined;
  source?: 'PERCENT' | 'MANUAL' | undefined;
}

export type BulkFairPriceMode = 'PERCENT' | 'MANUAL';

export interface BulkPreviewRequest {
  effectiveFrom: string;
  mode: BulkFairPriceMode;
  percentHundredths?: number | undefined;
  filter?:
    | {
        categoryIds?: string[] | undefined;
        cropIds?: string[] | undefined;
        grades?: SellablePricingGrade[] | undefined;
      }
    | undefined;
  overrides?:
    | Array<{
        cropId: string;
        grade: SellablePricingGrade;
        ceilingPrice: Money | string;
      }>
    | undefined;
}

export type BulkPreviewRowStatus =
  | 'READY'
  | 'UNCHANGED'
  | 'NO_BASIS'
  | 'SAME_DATE_EXISTS'
  | 'SCHEDULED_CONFLICT'
  | 'NOT_CHANGED_IN_MANUAL';

export interface BulkPreviewRowDto {
  cropId: string;
  cropName: string;
  cropNameTa?: string | null | undefined;
  iconKey?: string | null | undefined;
  imageUrl?: string | null | undefined;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  grade: SellablePricingGrade;
  basisFairPriceId: string | null;
  currentCeiling: Money | null;
  currentEffectiveFrom: string | null;
  proposedCeiling: Money | null;
  changeHundredths: number | null;
  source: BulkFairPriceMode | null;
  status: BulkPreviewRowStatus;
  scheduledFrom: string | null;
  warnings: {
    retailAbove: Array<{
      retailPriceId: string;
      price: Money;
      effectiveFrom?: string;
      effectiveTo?: string | null;
    }>;
    listingsAbove: number;
    customerPriceFollows: boolean;
  };
}

export interface BulkPreviewResponseDto {
  effectiveFrom: string;
  mode: BulkFairPriceMode;
  percentHundredths: number | null;
  config: {
    roundingPaise: number;
    maxIncreasePct: number;
    maxDecreasePct: number;
  };
  rows: BulkPreviewRowDto[];
  summary: {
    ready: number;
    unchanged: number;
    blocked: number;
    noBasis: number;
  };
}

export interface BulkFairPriceUpsertPayload {
  mode?: BulkFairPriceMode | undefined;
  percentHundredths?: number | undefined;
  note?: string | undefined;
  items: readonly FairPriceCreateBody[];
}

/** docs/openapi.yaml: the 200 body of POST /fair-prices/bulk. */
export interface BulkFairPriceResult {
  batchId?: string | undefined;
  applied: number;
  items: FairPriceDto[];
  affectedRetailPrices?: RetailPriceDto[] | undefined;
}

/** docs/openapi.yaml `RetailPrice`. */
export interface RetailPriceDto {
  id: string;
  cropId: string;
  cropName?: string | undefined;
  categoryId?: string | null | undefined;
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
  grade: PricingGrade;
  price: Money | string;
  /** The ceiling in force for the crop and grade (BR-09). */
  ceilingPrice?: Money | string | undefined;
  markupPct?: number | null | undefined;
  gstInclusive?: boolean | undefined;
  effectiveFrom: string;
  effectiveTo?: string | null | undefined;
}

export type RetailPricePage = CursorPage<RetailPriceDto>;

/** docs/openapi.yaml `RetailPriceCreate`. Build it with buildRetailPriceBody (pricing-mappers.logic.ts). */
export interface CreateRetailPriceBody {
  cropId: string;
  grade: PricingGrade;
  /** > 0, at most 2 decimals, at or below the ceiling in force on effectiveFrom (BR-09a). */
  price: Money | string;
  /** 0-200; a percentage, not money. */
  markupPct?: number | undefined;
  /** Server default true. */
  gstInclusive?: boolean | undefined;
  /** YYYY-MM-DD. */
  effectiveFrom: string;
}

export type CeilingWindowStatus = 'current' | 'scheduled' | 'historical';

/**
 * A price compared with its ceiling, in integer paise. `difference` is the
 * absolute gap as Money; `position` says which side of the ceiling it is on.
 * Display only: BR-09 is enforced by the server.
 */
export interface CeilingComparison {
  position: 'below' | 'at' | 'above';
  differencePaise: number;
  difference: Money;
}

/** Category metadata joined from `crop_master -> categories` (BR-280). */
export interface PricingCategoryRef {
  id: string;
  slug: string | null;
  name: string;
}

/** One card of the fair price ceiling list, and its details sheet. */
export interface FairPriceRowView {
  id: string;
  cropId: string;
  /** The crop name the server sent; null if absent. */
  cropName: string | null;
  grade: PricingGrade;
  ceilingPrice: Money | null;
  /** BR-08: the stored frequency; the design's literal "Weekly" must not be used. */
  frequency: FairPriceFrequency | null;
  effectiveFrom: string;
  /** null = open-ended ("No end date"). */
  effectiveTo: string | null;
  windowStatus: CeilingWindowStatus;
  /** The setter's user id; the design shows a name, which the API does not send. */
  setById: string | null;
  /** Free-text notes; the closest the API has to the design's "reason". */
  notes: string | null;
  /** Crop category joined by the server (BR-280); null if absent. */
  category: PricingCategoryRef | null;
  /** Optional crop thumbnail URL (D15). */
  imageUrl?: string | null | undefined;
  /** Optional crop icon key (D15). */
  iconKey?: string | null | undefined;
  /** Not in the API: setBy is a uuid only. */
  setByName: null;
  /** Not in the API: no updated/created timestamp on a ceiling. */
  lastUpdatedAt: null;
  /** Not on the row: fetch the per-crop history (useFairPriceHistory) instead. */
  recentChanges: null;
  /** Not in the API: whether the crop+grade has a retail price is not on a ceiling. */
  hasRetailPrice: null;
}

/** One price-change record of the price history (ceiling windows only). */
export interface CeilingHistoryRowView {
  id: string;
  cropId: string;
  cropName: string | null;
  grade: PricingGrade;
  /** The only price type the history endpoint returns. */
  priceType: 'FAIR_PRICE_CEILING';
  newCeiling: Money | null;
  /**
   * The ceiling of the next older window for the same crop and grade among the
   * LOADED rows; null for the oldest loaded one (an older one may be on a later
   * page) and never guessed.
   */
  previousCeiling: Money | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  windowStatus: CeilingWindowStatus;
  setById: string | null;
  notes: string | null;
  /** Not in the API: setBy is a uuid only. */
  changedByName: null;
  /** Not in the API: no recorded-at timestamp. */
  recordedAt: null;
  /** Not in the API: no Valid/Failed/Applied validation result. */
  validation: null;
  /** Not in the API: no audit-log reference in the response. */
  auditRef: null;
}

/** One card of the retail price list. */
export interface RetailPriceRowView {
  id: string;
  cropId: string;
  cropName: string | null;
  grade: PricingGrade;
  retailPrice: Money | null;
  ceilingPrice: Money | null;
  /** A percentage, not money. */
  markupPct: number | null;
  gstInclusive: boolean | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  /** Retail vs ceiling in paise; null when either is unknown. */
  ceilingComparison: CeilingComparison | null;
  /** Crop category joined by the server (BR-280); null if absent. */
  category: PricingCategoryRef | null;
  /**
   * Not in the API: the design's "Action required" / "Review needed" / "No
   * retail price" / "Compliant" statuses have no source or rule.
   */
  reviewStatus: null;
  /** Not in the API. */
  actionNote: null;
}

/** What the edit drawer collects; buildRetailPriceBody turns it into the POST body. */
export interface RetailPriceFormValues {
  cropId: string;
  grade: PricingGrade;
  /** As typed ("55", "55.5", "₹55.50"). */
  priceInput: string;
  /** YYYY-MM-DD; the design has no date field, so the screen must decide (owner decision). */
  effectiveFrom: string;
  markupPct?: number | undefined;
  gstInclusive?: boolean | undefined;
}

/**
 * What the Update Fair Price screen collects; buildFairPriceBody turns it into
 * the POST /fair-prices body. `ceilingInput` is a typed rupee string, never a
 * float (root CLAUDE.md 2.2).
 */
export interface FairPriceFormValues {
  cropId: string;
  grade: PricingGrade;
  /** As typed or stepped ("48", "48.50"). */
  ceilingInput: string;
  /** YYYY-MM-DD. */
  effectiveFrom: string;
  frequency?: FairPriceFrequency | undefined;
  notes?: string | undefined;
}

/**
 * The Super Admin home figures, counted from the lists the screen loads. null is "cannot be counted honestly" (no
 * permission, or the list has pages left) and is drawn as the dash, never a zero.
 */
export interface PricingHomeKpisView {
  /** Ceiling windows in force today (GET /fair-prices). */
  activeFairPrices: number | null;
  /** Retail price rows in force (GET /retail-prices). */
  retailPriceRecords: number | null;
  /** Ceiling windows that came into force in the last 7 days (GET /fair-prices). */
  recentChanges7d: number | null;
}
