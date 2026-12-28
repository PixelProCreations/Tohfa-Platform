/**
 * Bulk Update Ceilings (BR-08, BR-281), ported from the Super Admin mobile app (origin/Dev:
 * screens/dashboard/BulkPriceUpdateScreen.tsx). Every price is typed in its row, so the screen always previews and
 * applies in MANUAL; the server decides each row's status and the apply is all-or-nothing.
 */
import { fromPaise, type Money } from '@tohfa/shared-types';
import { problemDetails } from './pricing-forms.logic';
import { parseRupeesToPaise } from './pricing-money.logic';
import { noValue } from './pricing-ceiling.logic';
import { prt } from './pricing.strings';
import type {
  BulkFairPriceUpsertPayload,
  BulkPreviewRequest,
  BulkPreviewRowDto,
  FairPriceCreateBody,
  FairPriceFrequency,
  SellablePricingGrade,
} from './pricing.types';

export const ALL_FILTER = 'ALL';

export function rowKey(cropId: string, grade: string): string {
  return `${cropId}:${grade}`;
}

// ─── Preview request ─────────────────────────────────────────────────────────

/** The typed prices by rowKey, as typed. */
export type OverrideText = Readonly<Record<string, string>>;

export function validOverrides(overrides: OverrideText): NonNullable<BulkPreviewRequest['overrides']> {
  return Object.entries(overrides).flatMap(([key, raw]) => {
    const paise = parseRupeesToPaise(raw);
    const [cropId, grade] = key.split(':') as [string, SellablePricingGrade];
    return paise === null || paise <= 0 ? [] : [{ cropId, grade, ceilingPrice: fromPaise(paise) }];
  });
}

export interface BulkFilters {
  categoryId: string;
  cropId: string;
  grade: SellablePricingGrade | typeof ALL_FILTER;
  effectiveFrom: string;
  overrides: OverrideText;
}

export function bulkPreviewRequest(filters: BulkFilters): BulkPreviewRequest {
  const filter: NonNullable<BulkPreviewRequest['filter']> = {
    ...(filters.categoryId === ALL_FILTER ? {} : { categoryIds: [filters.categoryId] }),
    ...(filters.cropId === ALL_FILTER ? {} : { cropIds: [filters.cropId] }),
    ...(filters.grade === ALL_FILTER ? {} : { grades: [filters.grade] }),
  };
  const overrides = validOverrides(filters.overrides);
  return {
    effectiveFrom: filters.effectiveFrom,
    mode: 'MANUAL',
    ...(Object.keys(filter).length === 0 ? {} : { filter }),
    ...(overrides.length === 0 ? {} : { overrides }),
  };
}

// ─── Apply ───────────────────────────────────────────────────────────────────

export type Ticked = Readonly<Record<string, boolean>>;

export function selectedRows(rows: readonly BulkPreviewRowDto[], ticked: Ticked): BulkPreviewRowDto[] {
  return rows.filter((r) => r.status === 'READY' && ticked[rowKey(r.cropId, r.grade)] === true);
}

/** null when there is nothing (or nothing complete) to send. The stored review frequency is kept, not reset. */
export function bulkItems(
  rows: readonly BulkPreviewRowDto[],
  ticked: Ticked,
  frequencies: ReadonlyMap<string, FairPriceFrequency>,
  effectiveFrom: string,
): FairPriceCreateBody[] | null {
  const items: FairPriceCreateBody[] = [];
  for (const row of selectedRows(rows, ticked)) {
    if (row.proposedCeiling === null) return null;
    const frequency = frequencies.get(rowKey(row.cropId, row.grade));
    items.push({
      cropId: row.cropId,
      grade: row.grade,
      ceilingPrice: row.proposedCeiling,
      effectiveFrom,
      ...(frequency === undefined ? {} : { frequency }),
      basisFairPriceId: row.basisFairPriceId,
      source: 'MANUAL',
    });
  }
  return items.length === 0 ? null : items;
}

export function bulkPayload(items: readonly FairPriceCreateBody[], note: string): BulkFairPriceUpsertPayload {
  const trimmed = note.trim();
  return { mode: 'MANUAL', ...(trimmed === '' ? {} : { note: trimmed }), items };
}

// ─── Rows ────────────────────────────────────────────────────────────────────

/** A row's tick follows its price box (until the admin ticks it by hand): on when the typed price is a real change. */
export function changesPrice(row: BulkPreviewRowDto, typed: string): boolean {
  const typedPaise = parseRupeesToPaise(typed);
  const currentPaise = row.currentCeiling === null ? null : parseRupeesToPaise(row.currentCeiling);
  return typedPaise !== null && typedPaise > 0 && typedPaise !== currentPaise;
}

/** +833 (hundredths of a percent) -> "+8.33%", in whole numbers. */
export function formatChangeHundredths(change: number | null): string {
  if (change === null) return noValue();
  const abs = Math.abs(change);
  const fraction = abs % 100;
  const text = `${Math.trunc(abs / 100)}${fraction === 0 ? '' : `.${String(fraction).padStart(2, '0')}`}`;
  return `${change >= 0 ? '+' : '-'}${text}%`;
}

export interface BulkRowView {
  key: string;
  selectable: boolean;
  /** The box: what was typed, else the server's proposal. */
  input: string;
  placeholder: string;
  custom: boolean;
  change: { text: string; tone: 'plain' | 'danger' | 'muted' };
  /** At most one line under a row: its apply error, else its first preview warning. */
  note: { text: string; error: boolean } | null;
}

function changeCell(row: BulkPreviewRowDto, custom: boolean): BulkRowView['change'] {
  if (custom) return { text: prt('pricingUpdate.bulk.customLabel'), tone: 'plain' };
  switch (row.status) {
    case 'READY':
      return { text: formatChangeHundredths(row.changeHundredths), tone: 'plain' };
    case 'NO_BASIS':
      return { text: prt('pricingUpdate.bulk.statusMissing'), tone: 'danger' };
    case 'NOT_CHANGED_IN_MANUAL':
      return row.currentCeiling === null
        ? { text: prt('pricingUpdate.bulk.statusMissing'), tone: 'danger' }
        : { text: noValue(), tone: 'plain' };
    case 'SAME_DATE_EXISTS':
      return { text: prt('pricingUpdate.bulk.statusSameDate'), tone: 'danger' };
    case 'SCHEDULED_CONFLICT':
      return { text: prt('pricingUpdate.bulk.statusScheduled', { date: row.scheduledFrom ?? noValue() }), tone: 'danger' };
    default:
      return { text: prt('pricingUpdate.bulk.statusUnchanged'), tone: 'muted' };
  }
}

function warningNote(row: BulkPreviewRowDto): string | null {
  const retail = row.warnings.retailAbove[0];
  if (retail !== undefined) return prt('pricingUpdate.bulk.warnRetailAbove', { price: retail.price });
  if (row.warnings.listingsAbove > 0) return prt('pricingUpdate.bulk.warnListingsAbove', { count: row.warnings.listingsAbove });
  return row.warnings.customerPriceFollows ? prt('pricingUpdate.bulk.warnCustomerFollows') : null;
}

export function bulkRowView(row: BulkPreviewRowDto, typed: string | undefined, error: string | undefined): BulkRowView {
  const cleared = typed !== undefined && typed.trim() === '';
  const custom = (typed !== undefined && !cleared) || row.source === 'MANUAL';
  const serverPrice: Money | null = row.proposedCeiling ?? row.currentCeiling;
  const warning = warningNote(row);
  return {
    key: rowKey(row.cropId, row.grade),
    selectable: row.status === 'READY',
    input: typed ?? row.proposedCeiling ?? '',
    // A cleared box stays empty (nothing is sent) and hints the server's price.
    placeholder: cleared && serverPrice !== null ? serverPrice : prt('pricingUpdate.bulk.pricePlaceholder'),
    custom,
    change: changeCell(row, custom),
    note: error !== undefined ? { text: error, error: true } : warning === null ? null : { text: warning, error: false },
  };
}

export function warningTotals(rows: readonly BulkPreviewRowDto[]): { retail: number; listings: number } {
  return rows.reduce(
    (sum, r) => ({ retail: sum.retail + r.warnings.retailAbove.length, listings: sum.listings + r.warnings.listingsAbove }),
    { retail: 0, listings: 0 },
  );
}

/** A failed apply's messages by rowKey (or by the server's own key when it names no row). */
export function bulkRowErrors(err: unknown, sent: readonly FairPriceCreateBody[]): Record<string, string> {
  const problem = problemDetails(err);
  if (problem === null) return {};
  const out: Record<string, string> = {};
  const keyAt = (index: number): string | null => {
    const item = sent[index];
    return item === undefined ? null : rowKey(item.cropId, item.grade);
  };
  for (const [key, messages] of Object.entries(problem.errors ?? {})) {
    if (!Array.isArray(messages) || messages.length === 0) continue;
    const match = /^(?:body\.)?items\.(\d+)/.exec(key);
    out[(match === null ? null : keyAt(Number(match[1]))) ?? key] = String(messages[0]);
  }
  const reported = problem.meta?.['errors'];
  (Array.isArray(reported) ? (reported as unknown[]) : []).forEach((entry, i) => {
    if (entry === null || typeof entry !== 'object') return;
    const e = entry as Record<string, unknown>;
    const message = e['message'] ?? e['detail'] ?? e['reason'];
    if (typeof message !== 'string' || message.trim() === '') return;
    const named = typeof e['cropId'] === 'string' && typeof e['grade'] === 'string' ? rowKey(e['cropId'], e['grade']) : null;
    out[named ?? (typeof e['index'] === 'number' ? keyAt(e['index']) : null) ?? `row-${i}`] = message;
  });
  const { cropId, grade } = (problem.meta ?? {}) as { cropId?: unknown; grade?: unknown };
  if (typeof cropId === 'string' && typeof grade === 'string') out[rowKey(cropId, grade)] ??= problem.detail ?? problem.title ?? '';
  return out;
}
