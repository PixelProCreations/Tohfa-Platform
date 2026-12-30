/**
 * Pure rules of the admin Produce listings screen (every listing, any status).
 * No React import, so plain-Node vitest covers them
 * (../../tests/produce_listings_logic.test.ts).
 *
 * Money arrives as a 2-dp decimal string and is shown through integer paise
 * (root CLAUDE.md 2.2), never a float; a value that is missing or not
 * well-formed money is null so the screen draws the dash instead of a guess.
 *
 * The card carries no farmer identity: this is a produce overview, and the
 * review the host opens from a card is where the farmer is shown.
 */
import { isMoney, parseMoney, toPaise } from '@tohfa/shared-types';
import { LISTING_GRADES, type ListingGrade } from '../../api/listings';
import {
  PRODUCE_LISTING_STATUSES,
  type ProduceListingDto,
  type ProduceListingPage,
  type ProduceListingStatus,
} from '../../api/produceListings';
import { t, type TranslationKey } from '../../i18n';
import { formatPaise } from '../../money/paise';
import type { Can } from '../../permissions/can';
import { formatAdminDay } from '../../utils/datetime';

/** docs/rbac.json: GET /admin/listings requires it. */
export const PRODUCE_LISTINGS_PERMISSION = 'listing.queue.view_pending';

export function produceListingsAllowed(can: Can): boolean {
  return can(PRODUCE_LISTINGS_PERMISSION);
}

export type ProduceListingFilter = 'ALL' | ProduceListingStatus;
export const PRODUCE_LISTING_FILTERS: readonly ProduceListingFilter[] = ['ALL', ...PRODUCE_LISTING_STATUSES];

export function filterToStatus(filter: ProduceListingFilter): ProduceListingStatus | undefined {
  return filter === 'ALL' ? undefined : filter;
}

export function filterLabel(filter: ProduceListingFilter): string {
  return t(filter === 'ALL' ? 'produceListings.filter.ALL' : (`produceListings.status.${filter}` as TranslationKey));
}

/** AdminStatusBadge tone; undefined is the neutral badge. */
export type ProduceListingTone = 'success' | 'warning' | 'info' | 'danger' | undefined;

/** Waiting amber, countered blue, decided-good green, ended red, else neutral (same scale as the review's badge). */
export function produceListingStatusTone(status: string): ProduceListingTone {
  switch (status) {
    case 'ACCEPTED':
    case 'FULFILLED':
      return 'success';
    case 'PENDING_APPROVAL':
      return 'warning';
    case 'COUNTER_OFFERED':
      return 'info';
    case 'REJECTED':
    case 'WITHDRAWN':
    case 'EXPIRED':
      return 'danger';
    default:
      return undefined;
  }
}

function isKnownStatus(status: string): status is ProduceListingStatus | 'DRAFT' {
  return status === 'DRAFT' || (PRODUCE_LISTING_STATUSES as readonly string[]).includes(status);
}

/** The translated status, or the raw code for a status this build does not know. */
export function produceListingStatusLabel(status: string): string {
  return isKnownStatus(status) ? t(`produceListings.status.${status}` as TranslationKey) : status;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function gradeText(value: unknown): string | null {
  return (LISTING_GRADES as readonly unknown[]).includes(value)
    ? t(`produceListings.grade.${value as ListingGrade}` as TranslationKey)
    : null;
}

/** "80.000" -> "80 kg", "12.500" -> "12.5 kg"; trimmed as text, never through a float. */
function quantityText(value: unknown): string | null {
  const raw = text(value);
  if (raw === null || !/^\d+(\.\d+)?$/.test(raw)) return null;
  const qty = raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw;
  return t('produceListings.card.qtyValue', { qty });
}

/** "₹40/kg", "₹41.50/kg" from an API Money string, through integer paise. */
function perKgText(value: unknown): string | null {
  if (typeof value !== 'string' || !isMoney(value)) return null;
  return t('produceListings.card.perKg', { price: formatPaise(toPaise(parseMoney(value))) });
}

function dayText(value: unknown): string | null {
  return typeof value === 'string' ? text(formatAdminDay(value)) : null;
}

/** One card. null = the API did not send it (render the dash, or leave the optional line out). */
export interface ProduceListingCard {
  id: string;
  reference: string | null;
  cropName: string | null;
  grade: string | null;
  quantity: string | null;
  askingPrice: string | null;
  /** Set once a counter-offer is accepted or the listing approved; null hides the line. */
  finalPrice: string | null;
  status: string;
  statusLabel: string;
  tone: ProduceListingTone;
  listedOn: string | null;
  availableFrom: string | null;
}

export function toProduceListingCard(dto: ProduceListingDto): ProduceListingCard {
  return {
    id: dto.id,
    reference: text(dto.listingNumber),
    cropName: text(dto.cropName),
    grade: gradeText(dto.grade),
    quantity: quantityText(dto.quantityKg),
    askingPrice: perKgText(dto.askingPricePerKg),
    finalPrice: perKgText(dto.finalPricePerKg),
    status: dto.status,
    statusLabel: produceListingStatusLabel(dto.status),
    tone: produceListingStatusTone(dto.status),
    listedOn: dayText(dto.createdAt),
    availableFrom: dayText(dto.availableFrom),
  };
}

/**
 * How many listings match the current filter, from the first page's
 * `summary.total` (the server counts the whole filter, not the page). null
 * when there is no page yet or the count is not a whole non-negative number.
 */
export function produceListingsTotal(page: ProduceListingPage | undefined): number | null {
  const total = page?.summary?.total;
  return typeof total === 'number' && Number.isInteger(total) && total >= 0 ? total : null;
}
