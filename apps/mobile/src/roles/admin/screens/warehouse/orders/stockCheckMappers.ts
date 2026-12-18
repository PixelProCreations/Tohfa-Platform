/**
 * GET /admin/orders/{id}/stock-check -> the Stock Check screen, and the
 * dashboard's "Stock Shortage" title. Pure (no React), so plain-Node vitest
 * covers it (../../../tests/orders_stock_check.test.ts).
 *
 * BR-309 (owner decision 2026-12-15): the SERVER decides every figure and
 * every status; nothing here recomputes the rule. Per line it sends:
 *   orderedKg        what was ordered;
 *   reservedKg       already set aside for THIS order at checkout;
 *   availableStockKg free on the shelf now, claimed by nothing else;
 *   availableKg      what can fill the line (min(ordered, set aside + free));
 *   shortageKg       ordered - available;
 *   status           IN_STOCK / SHORTAGE (order: AVAILABLE / INSUFFICIENT).
 * The screen's "Available" column is `availableKg` (what can fill the line),
 * so "Available" and "Shortage" always add up to "Ordered".
 *
 * Quantities are parsed as text into integer grams (parseKgToGrams), never
 * through a float; a figure that does not parse shows as "no value", never 0.
 * Allow-list: only the named fields are copied (BR-16).
 */
import type { StockCheckDto, StockCheckLineDto, StockCheckStatus } from '../../../api/orders';
import { t } from '../../../i18n';
import { formatKg, parseKgToGrams } from '../../../money/quantity';
import { gradeLabel } from '../inventory/mappers';

/** One order line as the Stock Check screen draws it. */
export interface StockCheckLineView {
  key: string;
  /** "Carrot · Grade 1". */
  name: string;
  /** The crop alone, for the shortage hero. */
  cropName: string;
  ordered: string;
  /** What can fill the line (`availableKg`). */
  available: string;
  shortage: string;
  /** Set aside for this order (`reservedKg`). */
  reserved: string;
  /** Free on the shelf (`availableStockKg`). */
  freeShelf: string;
  /** The server's line status. */
  short: boolean;
}

export interface StockCheckView {
  status: StockCheckStatus;
  lines: StockCheckLineView[];
  /** The SHORTAGE lines, in line order. */
  shortLines: StockCheckLineView[];
}

function kgLabel(value: string): string {
  const grams = parseKgToGrams(value);
  return grams === null || grams < 0 ? t('orders.noValue') : formatKg(grams);
}

function toLine(line: StockCheckLineDto): StockCheckLineView {
  return {
    key: line.orderItemId,
    name: t('orders.stockCheck.itemName', { name: line.cropName, grade: gradeLabel(line.grade) }),
    cropName: line.cropName,
    ordered: kgLabel(line.orderedKg),
    available: kgLabel(line.availableKg),
    shortage: kgLabel(line.shortageKg),
    reserved: kgLabel(line.reservedKg),
    freeShelf: kgLabel(line.availableStockKg),
    short: line.status === 'SHORTAGE',
  };
}

export function toStockCheckView(dto: StockCheckDto): StockCheckView {
  const lines = dto.lines.map(toLine);
  // The order status is the server's; a line flagged short with an AVAILABLE order (or the reverse)
  // would be a server bug, so the order is INSUFFICIENT if either says so.
  const anyShort = lines.some((l) => l.short);
  return {
    status: dto.status === 'INSUFFICIENT' || anyShort ? 'INSUFFICIENT' : 'AVAILABLE',
    lines,
    shortLines: lines.filter((l) => l.short),
  };
}

/**
 * The Main dashboard's "Stock Shortage" card title (BR-309 `stockShortageOrders`):
 * no value while loading, a plain "none" at 0 (a real figure, not a missing
 * one), singular at 1, plural above.
 */
export function stockShortageTitle(count: number | undefined): string {
  if (count === undefined) return t('ordersLive.dashboard.stockShortage', { count: t('orders.noValue') });
  if (count === 0) return t('ordersLive.dashboard.stockShortageNone');
  if (count === 1) return t('ordersLive.dashboard.stockShortageOne');
  return t('ordersLive.dashboard.stockShortage', { count: String(count) });
}

/** The card's second line: what to do about it, or that nothing needs doing. */
export function stockShortageHint(count: number | undefined): string {
  return count === 0 ? t('ordersLive.dashboard.stockShortageNoneHint') : t('ordersLive.dashboard.stockShortageHint');
}
