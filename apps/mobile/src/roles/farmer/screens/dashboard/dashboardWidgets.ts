/**
 * Pure view helpers for the farmer Dashboard's live widgets: the header tiles
 * (upcoming harvest, earned this month, wallet balance), the audit countdown the Profile
 * audits card shares, the certification summary, the Active Crops preview,
 * the counter-offer alert ordering and the BR-296 market status card. No React
 * and no i18n import (the screen picks the keys), so they unit-test in plain
 * Node (tests/dashboard.test.ts, tests/br-296.market_status_card.test.ts) -- the same reason the
 * audit screens' helpers live in api/audits.ts.
 */
import { isMoney, parseMoney, type Money } from '@tohfa/shared-types';
import { isUpcoming, istDateParts, type AuditStatus, type FarmerAuditSummary } from '../../api/audits';
import type { ActiveFarmCropsResult, FarmCropStatus, PlotFarmCrop } from '../../api/crops';
import {
  parseServerTime,
  respondableOffer,
  SELLABLE_GRADES,
  toIsoTimestamp,
  type CounterOffer,
  type FairPriceCeiling,
  type Listing,
} from '../../api/listings';
import { formatMoneyAmount, type Wallet } from '../../api/wallet';
import type { MarketStatus } from '../../api/market';

/**
 * One independently loaded dashboard widget. Each widget has its own fetch
 * and its own state, so a failing crops call never blanks the audit card or
 * the rest of the dashboard.
 */
export type WidgetState<T> =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown }
  | { kind: 'ready'; data: T };

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Day number (days since the epoch) of a value's calendar date in IST, or
 * null when unparseable. A plain `YYYY-MM-DD` (e.g. farm_crops.planted_on) is
 * already a calendar date and is not shifted; a timestamp -- ISO or the
 * Postgres text form Hermes cannot parse -- is normalized first.
 */
function istDayNumber(value: string): number | null {
  const dateOnly = DATE_ONLY_RE.exec(value.trim());
  if (dateOnly !== null) {
    return Math.round(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) / DAY_MS);
  }
  const parts = istDateParts(toIsoTimestamp(value));
  if (parts === null) return null;
  return Math.round(Date.UTC(parts.year, parts.monthIndex, parts.day) / DAY_MS);
}

/** IST calendar days from `now` to `value`: 0 = today, 1 = tomorrow, negative = past. */
export function istDayDiff(value: string, now: Date): number | null {
  const target = istDayNumber(value);
  const today = istDayNumber(now.toISOString());
  if (target === null || today === null) return null;
  return target - today;
}

function compareNumbers(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Epoch ms of a server timestamp, with an unparseable one sorting last. */
function serverTimeOrLast(value: string): number {
  const ms = parseServerTime(value);
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
}

function dayNumberOrLast(value: string | null): number {
  const day = value === null ? null : istDayNumber(value);
  return day === null ? Number.POSITIVE_INFINITY : day;
}

// ---------------------------------------------------------------------------
// Audit mini-card (GET /farmers/me/audits)
// ---------------------------------------------------------------------------

export const UPCOMING_AUDIT_STATUSES: readonly AuditStatus[] = ['SCHEDULED', 'IN_PROGRESS'];

/**
 * The audit the mini-card is about. An audit already IN_PROGRESS is happening
 * now, so it wins over any scheduled one; otherwise the earliest scheduled.
 */
export function selectNextAudit(items: readonly FarmerAuditSummary[]): FarmerAuditSummary | null {
  const upcoming = items.filter(isUpcoming);
  const inProgress = upcoming.filter((a) => a.status === 'IN_PROGRESS');
  const pool = inProgress.length > 0 ? inProgress : upcoming;
  return (
    [...pool].sort((a, b) => compareNumbers(serverTimeOrLast(a.scheduledFor), serverTimeOrLast(b.scheduledFor)))[0] ??
    null
  );
}

export type AuditCountdown =
  | { kind: 'none' }
  | { kind: 'inProgress' }
  | { kind: 'today' }
  | { kind: 'tomorrow' }
  | { kind: 'inDays'; days: number }
  /** Still SCHEDULED but its day has passed: show the date, never a negative countdown. */
  | { kind: 'past'; day: number; monthIndex: number }
  | { kind: 'unknown' };

export function auditCountdown(next: FarmerAuditSummary | null, now: Date): AuditCountdown {
  if (next === null) return { kind: 'none' };
  if (next.status === 'IN_PROGRESS') return { kind: 'inProgress' };
  const days = istDayDiff(next.scheduledFor, now);
  if (days === null) return { kind: 'unknown' };
  if (days === 0) return { kind: 'today' };
  if (days === 1) return { kind: 'tomorrow' };
  if (days > 1) return { kind: 'inDays', days };
  const parts = istDateParts(toIsoTimestamp(next.scheduledFor));
  return parts === null ? { kind: 'unknown' } : { kind: 'past', day: parts.day, monthIndex: parts.monthIndex };
}

// ---------------------------------------------------------------------------
// Active Crops preview (api/crops.ts listAllActiveFarmCrops)
// ---------------------------------------------------------------------------

/** The design's three preview cards; "View all" opens ActiveCropsScreen for the rest. */
export const DASHBOARD_CROP_PREVIEW_LIMIT = 3;

const CROP_STATUS_ORDER: Record<FarmCropStatus, number> = { GROWING: 0, PLANNED: 1, HARVESTED: 2, FAILED: 3 };

export interface CropPreview {
  shown: PlotFarmCrop[];
  /** Every active crop fetched, not just the shown ones. */
  total: number;
  hiddenCount: number;
  /** False when the loader gave up on a looping cursor, so `total` is a lower bound. */
  totalIsExact: boolean;
}

/** In the ground first, then planned; within each, the soonest expected harvest first. */
export function selectCropPreview(result: ActiveFarmCropsResult, limit: number): CropPreview {
  const sorted = [...result.items].sort(
    (a, b) =>
      CROP_STATUS_ORDER[a.crop.status] - CROP_STATUS_ORDER[b.crop.status] ||
      compareNumbers(dayNumberOrLast(a.crop.expectedHarvestOn), dayNumberOrLast(b.crop.expectedHarvestOn)) ||
      a.crop.cropName.localeCompare(b.crop.cropName),
  );
  const shown = sorted.slice(0, Math.max(0, limit));
  return { shown, total: sorted.length, hiddenCount: sorted.length - shown.length, totalIsExact: result.complete };
}

export interface CropCardView {
  id: string;
  name: string;
  plotName: string;
  status: FarmCropStatus;
  /** Whole days since planting; null with no planting date, or one still ahead. */
  daysOld: number | null;
  /** IST calendar days to the expected harvest (negative = overdue); null when not recorded. */
  daysToHarvest: number | null;
  /** 0-100 from planting to expected harvest; null without both dates -- never a guessed figure. */
  progressPercent: number | null;
}

export function cropCardView({ crop, plot }: PlotFarmCrop, now: Date): CropCardView {
  // Negative = planted that many days ago.
  const plantedDiff = crop.plantedOn === null ? null : istDayDiff(crop.plantedOn, now);
  const daysToHarvest = crop.expectedHarvestOn === null ? null : istDayDiff(crop.expectedHarvestOn, now);

  let progressPercent: number | null = null;
  if (plantedDiff !== null && daysToHarvest !== null) {
    const span = daysToHarvest - plantedDiff;
    const elapsed = 0 - plantedDiff;
    if (span > 0) progressPercent = Math.min(100, Math.max(0, Math.round((elapsed / span) * 100)));
  }

  return {
    id: crop.id,
    name: crop.cropName,
    plotName: plot.name,
    status: crop.status,
    daysOld: plantedDiff === null || plantedDiff > 0 ? null : 0 - plantedDiff,
    daysToHarvest,
    progressPercent,
  };
}

// ---------------------------------------------------------------------------
// Certification card (api/farmer.ts listAllMyCertifications)
// ---------------------------------------------------------------------------

// The status function lives in api/farmer.ts so the market-access banner
// (`evalMarketBlock`) and this card share one implementation; re-exported here
// for the dashboard's existing imports.
export { summarizeCertifications, type CertSummary } from '../../api/farmer';

// ---------------------------------------------------------------------------
// Counter-offer alert
// ---------------------------------------------------------------------------

export type PendingCounterOfferListing = Listing & { activeCounterOffer: CounterOffer };

/**
 * BR-10/BR-11: only an offer the server still reports as PENDING is
 * actionable; soonest expiry first. Expiries are parsed with
 * `parseServerTime` because the listings repo emits Postgres text timestamps
 * (`2026-10-05 07:42:36.490266+00`) that `new Date()` cannot parse on Hermes.
 */
export function soonestPendingCounterOffers(
  listings: readonly Listing[],
  nowMs?: number,
): PendingCounterOfferListing[] {
  return listings
    .filter((l): l is PendingCounterOfferListing =>
      nowMs === undefined
        ? l.activeCounterOffer != null && l.activeCounterOffer.status === 'PENDING'
        : respondableOffer(l, nowMs) !== null,
    )
    .sort((a, b) =>
      compareNumbers(serverTimeOrLast(a.activeCounterOffer.expiresAt), serverTimeOrLast(b.activeCounterOffer.expiresAt)),
    );
}

export interface CounterOfferAlert {
  listing: PendingCounterOfferListing;
  cropName: string;
  /** The offer's Money string, or null when the server sent a malformed one -- never a stand-in figure. */
  pricePerKg: string | null;
}

/**
 * BR-10: the dashboard alert card, or null when there is nothing to answer.
 * Only a respondable offer counts (admin-made, PENDING, not yet past
 * `expiresAt`), so the card never renders as a placeholder.
 */
export function counterOfferAlert(listings: readonly Listing[], nowMs: number): CounterOfferAlert | null {
  const urgent = soonestPendingCounterOffers(listings, nowMs)[0];
  if (urgent === undefined) return null;
  const price = urgent.activeCounterOffer.pricePerKg.trim();
  return { listing: urgent, cropName: urgent.cropName, pricePerKg: isMoney(price) ? price : null };
}

// ---------------------------------------------------------------------------
// Market status card (api/market.ts getMyMarketStatus, BR-296)
// ---------------------------------------------------------------------------
//
//   open,   no scheduled change -> no card
//   open,   CLOSE scheduled     -> CLOSING "Market closes on <date> at <time>"
//   closed, OPEN scheduled      -> CLOSED  "Market is closed" + "Reopens on <date> at <time>"
//   closed, no reopen scheduled -> CLOSED  "Market is closed" (no reopen line)
//
// If the device clock has already passed `nextChangeAt` (the refetch has not
// landed yet) the state is treated as flipped, so the card changes exactly on
// time. After a flip the following change is unknown, so a flipped-to-closed
// card has no reopen line. Only `isOpen`, `nextChangeAt` and `nextChangeAction`
// are read: no other field can reach the card.

/**
 * Technical: refetch this long after `nextChangeAt`, giving the server a moment
 * to have applied the scheduled change. Not a business threshold.
 */
export const MARKET_FLIP_REFETCH_BUFFER_MS = 5 * 1000;
/**
 * Technical: only arm the flip timer for changes within this horizon; anything
 * later is picked up by the poll / foreground refetch. Keeps setTimeout far
 * below its 32-bit limit.
 */
export const MARKET_FLIP_REFETCH_HORIZON_MS = 24 * 60 * 60 * 1000;
/** Technical background poll interval for the card (not a business threshold). */
export const MARKET_STATUS_POLL_MS = 5 * 60 * 1000;

/** An instant as IST wall-clock parts, ready for the screen to translate. */
export interface IstMoment {
  day: number;
  /** 0 = January; the screen maps it through shortMonthKey. */
  monthIndex: number;
  year: number;
  /** 1-12 */
  hour12: number;
  /** Zero-padded, "05". */
  minute: string;
  pm: boolean;
}

export type MarketCardModel =
  | { kind: 'CLOSED'; reopenAt: IstMoment | null }
  | { kind: 'CLOSING'; closeAt: IstMoment };

/** Asia/Kolkata is a fixed UTC+05:30 (no DST); same offset as api/audits.ts. */
const MARKET_IST_OFFSET_MS = 330 * 60 * 1000;

export function istMoment(ms: number): IstMoment {
  const ist = new Date(ms + MARKET_IST_OFFSET_MS); // read with getUTC* = IST wall clock
  const h24 = ist.getUTCHours();
  return {
    day: ist.getUTCDate(),
    monthIndex: ist.getUTCMonth(),
    year: ist.getUTCFullYear(),
    hour12: h24 % 12 === 0 ? 12 : h24 % 12,
    minute: String(ist.getUTCMinutes()).padStart(2, '0'),
    pm: h24 >= 12,
  };
}

function marketChangeAtMs(status: MarketStatus): number | null {
  if (!status.nextChangeAt || !status.nextChangeAction) return null;
  const ms = Date.parse(status.nextChangeAt);
  return Number.isNaN(ms) ? null : ms;
}

/** BR-296: the dashboard market card, or null when there is nothing to say (or no data). */
export function marketStatusCard(status: MarketStatus | null | undefined, nowMs: number): MarketCardModel | null {
  if (!status) return null;
  const at = marketChangeAtMs(status);
  const passed = at !== null && nowMs >= at;

  if (status.isOpen) {
    if (at === null || status.nextChangeAction !== 'CLOSE') return null;
    if (passed) return { kind: 'CLOSED', reopenAt: null };
    return { kind: 'CLOSING', closeAt: istMoment(at) };
  }

  if (at !== null && status.nextChangeAction === 'OPEN') {
    return passed ? null : { kind: 'CLOSED', reopenAt: istMoment(at) };
  }
  return { kind: 'CLOSED', reopenAt: null };
}

/** Ms from `nowMs` until `nextChangeAt`; null when none, already passed, or beyond the horizon. */
export function msUntilMarketChange(status: MarketStatus | null | undefined, nowMs: number): number | null {
  if (!status) return null;
  const at = marketChangeAtMs(status);
  if (at === null) return null;
  const delta = at - nowMs;
  if (delta <= 0 || delta > MARKET_FLIP_REFETCH_HORIZON_MS) return null;
  return delta;
}

// ---------------------------------------------------------------------------
// Header tiles: next harvest, today's max price, wallet
// ---------------------------------------------------------------------------

export interface NextHarvest {
  entry: PlotFarmCrop;
  /** IST calendar days to the expected harvest: 0 = today, negative = overdue. */
  daysToHarvest: number;
}

/**
 * The crop in the ground whose expected harvest comes first. Only GROWING
 * crops with a parseable `expectedHarvestOn` count: a PLANNED crop is not in
 * the ground yet, and an undated one has nothing to count down to. An overdue
 * crop (negative days) sorts first -- it is the most pressing.
 */
export function selectNextHarvest(result: ActiveFarmCropsResult, now: Date): NextHarvest | null {
  let best: NextHarvest | null = null;
  for (const entry of result.items) {
    if (entry.crop.status !== 'GROWING' || entry.crop.expectedHarvestOn === null) continue;
    const days = istDayDiff(entry.crop.expectedHarvestOn, now);
    if (days === null) continue;
    if (
      best === null ||
      days < best.daysToHarvest ||
      (days === best.daysToHarvest && entry.crop.cropName.localeCompare(best.entry.crop.cropName) < 0)
    ) {
      best = { entry, daysToHarvest: days };
    }
  }
  return best;
}

/**
 * BR-07: the fair-price ceiling the dashboard's "Today's max price" row shows for a crop -- the highest
 * sellable grade that has one in effect (GRADE_1, then GRADE_2, then GRADE_3; REJECT is never listed).
 * The server's decimal string is normalised through `parseMoney` (string -> integer paise -> Money),
 * never through a float. Null when the crop has no ceiling in effect or the value is malformed.
 */
export function selectTileCeiling(items: readonly FairPriceCeiling[], cropMasterId: string): Money | null {
  for (const grade of SELLABLE_GRADES) {
    const row = items.find((i) => i.cropId === cropMasterId && i.grade === grade && isMoney(i.ceilingPrice));
    if (row !== undefined) return parseMoney(row.ceilingPrice);
  }
  return null;
}

/**
 * BR-331: the "Earned This Month" card. The amount is the server's Money string normalised through
 * `parseMoney` (never a float); the change is the server's own `percentChange`, shown only when
 * the server sent one (null = no paid payouts last month -> no chip, never an invented number).
 * Null when the summary is malformed, so the card shows the dash.
 */
export interface EarningsView {
  amount: Money;
  /** `percent` is the absolute value to one decimal ("12.5"); the screen adds the sign and %. */
  change: { direction: 'up' | 'down' | 'flat'; percent: string } | null;
}

export function earningsView(summary: { thisMonth: string; percentChange: number | null } | null): EarningsView | null {
  if (summary === null || !isMoney(summary.thisMonth)) return null;
  const p = summary.percentChange;
  const change =
    typeof p === 'number' && Number.isFinite(p)
      ? { direction: p > 0 ? ('up' as const) : p < 0 ? ('down' as const) : ('flat' as const), percent: Math.abs(p).toFixed(1) }
      : null;
  return { amount: parseMoney(summary.thisMonth), change };
}

/**
 * A header card amount as the design writes it: "₹ 24,560" -- the app's money formatter (Indian
 * grouping, exact from the Money string), with whole rupees when there are no paise and the two
 * decimals when there are ("₹ 8,210.50"), and a space after the rupee sign.
 */
export function headerAmount(amount: Money): string {
  const formatted = formatMoneyAmount(amount);
  const trimmed = formatted.endsWith('.00') ? formatted.slice(0, -3) : formatted;
  return trimmed.replace(/^(-?)(\D+)/, '$1$2 ');
}

/** The wallet balance as Money, or null when there is no wallet or the server sent a malformed value. */
export function walletBalance(wallet: Wallet | null): Money | null {
  if (wallet === null || !isMoney(wallet.balance)) return null;
  return parseMoney(wallet.balance);
}
