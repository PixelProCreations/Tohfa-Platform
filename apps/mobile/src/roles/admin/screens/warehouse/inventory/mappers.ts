/**
 * API rows -> the inventory UI types (./types.ts).
 *
 * Pure, so plain-Node vitest covers every branch
 * (../../../tests/mappers_inventory.test.ts). Every quantity becomes integer
 * grams through parseKgToGrams (the digits are read as text, never through
 * parseFloat), so sums, signs and shares are exact.
 *
 * What the server decides is shown as the server sends it:
 *  - available stock is the server's own figure: a batch's qtyAvailableKg and
 *    an allocation's availableQtyKg, which is already capped by the batch's
 *    unclaimed shelf (BR-100). Nothing here recomputes it from received,
 *    reserved or consumed, and a missing figure stays missing.
 *  - a ledger delta keeps its own sign; the stored balance_after is the batch
 *    balance plus that delta (BR-37), so the type only names the movement.
 *  - "low stock" needs a threshold that lives in system_config on the server,
 *    so a product is low only when the server raised a LOW_STOCK alert for it.
 *
 * What the API does not carry is not invented: a batch without cropName gets a
 * neutral label, never the crop uuid or a guessed name.
 */
import type { AlertItemDto } from '../../../api/alerts';
import type {
  AllocationConfigDto,
  AllocationConfigTarget,
  AllocationConfigUpdateDto,
  AllocationDto,
  BatchDto,
  StockLedgerEntryDto,
} from '../../../api/inventory';
import { t, type TranslationKey } from '../../../i18n';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { formatKg, parseKgToGrams } from '../../../money/quantity';
import { formatAdminDate, formatAdminDay } from '../../../utils/datetime';
import type { InfoFieldValue } from '../shared/infoFields';
import type {
  AllocationChannelKey,
  AllocationChannelSummary,
  AllocationDashboard,
  AllocationSplitBucket,
  AllocationSplitChannel,
  AllocationSplitDraft,
  AllocationSplitFigures,
  AllocationSplitView,
  WarehouseAllocationRow,
  BatchRow,
  BatchUiStatus,
  LowStockRow,
  MovementDirection,
  ProductStock,
  StockMovementKind,
  StockMovementRow,
  StockSummary,
  WarehouseScope,
} from './types';

function has<K extends string>(table: Record<K, unknown>, value: string): value is K {
  return Object.prototype.hasOwnProperty.call(table, value);
}

/**
 * The warehouseId an inventory request sends (BR-30). A Sub scope always sends
 * its own warehouse uuid, whatever a picker says; the Main view sends the
 * warehouse it picked, or nothing for all of them.
 */
export function inventoryWarehouseFilter(scope: WarehouseScope, selectedId: string | undefined): string | undefined {
  return scope.warehouseId !== undefined ? scope.warehouseId : selectedId;
}

/** docs/rbac.json code behind GET /warehouses (Main all, Sub none). */
export const WAREHOUSE_LIST_CODE = 'warehouse.all.view';

/**
 * The display name of a warehouse uuid. A Sub admin's own warehouse is named
 * from its scope (it cannot read GET /warehouses, BR-30); any other comes from
 * that list. Unknown -> undefined, so the screen hides the field rather than
 * printing a uuid.
 */
export function inventoryWarehouseName(
  scope: WarehouseScope,
  options: readonly { warehouseId: string; warehouseName: string }[],
  warehouseId: string | undefined,
): string | undefined {
  if (warehouseId === undefined) return undefined;
  if (warehouseId === scope.warehouseId && scope.warehouseName) return scope.warehouseName;
  return options.find((option) => option.warehouseId === warehouseId)?.warehouseName;
}

/** The key of one product (crop + grade), shared by batches, allocations and LOW_STOCK alerts. */
export function productKey(cropId: string, grade: string): string {
  return `${cropId}:${grade}`;
}

function cropLabel(cropName: string | null | undefined): string {
  return typeof cropName === 'string' && cropName.trim() !== '' ? cropName : t('inventory.crop.unnamed');
}

const GRADE_LABEL: Record<BatchDto['grade'], TranslationKey> = {
  GRADE_1: 'inventory.grade.GRADE_1',
  GRADE_2: 'inventory.grade.GRADE_2',
  GRADE_3: 'inventory.grade.GRADE_3',
  REJECT: 'inventory.grade.REJECT',
};

export function gradeLabel(grade: string): string {
  return t(has(GRADE_LABEL, grade) ? GRADE_LABEL[grade] : 'inventory.grade.unknown');
}

/** "Carrot · Grade 1". */
export function productLabelOf(productName: string, grade: string): string {
  return t('inventory.product.label', { product: productName, grade: gradeLabel(grade) });
}

/** A Quantity string as grams; null for an absent value or one that is not a Quantity. */
function grams(value: string | null | undefined): number | null {
  return typeof value === 'string' ? parseKgToGrams(value) : null;
}

// ─── Batches ─────────────────────────────────────────────────────────────────

const BATCH_STATUS: Record<BatchDto['status'], Exclude<BatchUiStatus, 'unknown'>> = {
  ACTIVE: 'active',
  DEPLETED: 'depleted',
  EXPIRED: 'expired',
  WRITTEN_OFF: 'writtenOff',
};

const BATCH_STATUS_LABEL: Record<BatchUiStatus, TranslationKey> = {
  active: 'inventory.batchStatus.active',
  depleted: 'inventory.batchStatus.depleted',
  expired: 'inventory.batchStatus.expired',
  writtenOff: 'inventory.batchStatus.writtenOff',
  unknown: 'inventory.batchStatus.unknown',
};

export function batchStatusOf(status: string): BatchUiStatus {
  return has(BATCH_STATUS, status) ? BATCH_STATUS[status] : 'unknown';
}

export function toBatchRow(dto: BatchDto): BatchRow {
  const status = batchStatusOf(dto.status);
  return {
    id: dto.id,
    batchCode: dto.batchCode,
    warehouseId: dto.warehouseId,
    cropId: dto.cropId,
    grade: dto.grade,
    productName: cropLabel(dto.cropName),
    gradeLabel: gradeLabel(dto.grade),
    status,
    statusLabel: t(BATCH_STATUS_LABEL[status]),
    availableGrams: grams(dto.qtyAvailableKg),
    receivedGrams: grams(dto.qtyReceivedKg),
    reservedGrams: grams(dto.qtyReservedKg),
    storageLocation: typeof dto.storageLocation === 'string' && dto.storageLocation.trim() !== '' ? dto.storageLocation : null,
    goodsReceiptNumber: typeof dto.goodsReceiptNumber === 'string' && dto.goodsReceiptNumber.trim() !== '' ? dto.goodsReceiptNumber : null,
    sourceFarmerName: typeof dto.sourceFarmerName === 'string' && dto.sourceFarmerName.trim() !== '' ? dto.sourceFarmerName : null,
    receivedOn: dto.receivedOn === undefined ? '' : formatAdminDay(dto.receivedOn),
    expiryOn: dto.expiryOn === undefined || dto.expiryOn === null ? '' : formatAdminDay(dto.expiryOn),
  };
}

/** cropId -> crop name, from batches whose server row carried a name. */
export function cropNamesOf(batches: readonly BatchRow[]): Map<string, string> {
  const unnamed = t('inventory.crop.unnamed');
  const names = new Map<string, string>();
  for (const batch of batches) {
    if (batch.productName !== unnamed && !names.has(batch.cropId)) names.set(batch.cropId, batch.productName);
  }
  return names;
}

export interface AggregateOptions {
  /** productKey()s the server raised LOW_STOCK for (lowStockKeysOf). */
  lowStockKeys?: ReadonlySet<string> | undefined;
  /** productKey() -> allocated grams (allocatedByProduct). */
  allocatedByProduct?: ReadonlyMap<string, number> | undefined;
}

interface ProductAccumulator {
  product: ProductStock;
  byLocation: Map<string, number>;
}

/**
 * Per crop + grade totals over the ACTIVE batches (depleted, expired and
 * written-off stock is not on offer), plus warehouse totals. Most available
 * first; ties by name then grade, so the order is stable.
 */
export function aggregateStockByProduct(batches: readonly BatchRow[], options: AggregateOptions = {}): StockSummary {
  const groups = new Map<string, ProductAccumulator>();
  for (const batch of batches) {
    if (batch.status !== 'active') continue;
    const key = productKey(batch.cropId, batch.grade);
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        product: {
          key,
          cropId: batch.cropId,
          grade: batch.grade,
          productName: batch.productName,
          gradeLabel: batch.gradeLabel,
          availableGrams: 0,
          reservedGrams: 0,
          allocatedGrams: options.allocatedByProduct === undefined ? null : options.allocatedByProduct.get(key) ?? 0,
          activeBatchCount: 0,
          storageLocations: [],
          primaryStorage: null,
          level: 'inStock',
          complete: true,
        },
        byLocation: new Map(),
      };
      groups.set(key, group);
    }
    const { product, byLocation } = group;
    product.activeBatchCount += 1;
    if (batch.availableGrams === null) product.complete = false;
    else product.availableGrams += batch.availableGrams;
    if (batch.reservedGrams !== null) product.reservedGrams += batch.reservedGrams;
    if (batch.storageLocation !== null) {
      if (!byLocation.has(batch.storageLocation)) product.storageLocations.push(batch.storageLocation);
      byLocation.set(batch.storageLocation, (byLocation.get(batch.storageLocation) ?? 0) + (batch.availableGrams ?? 0));
    }
  }

  const products: ProductStock[] = [];
  let totalAvailableGrams = 0;
  let totalReservedGrams = 0;
  for (const { product, byLocation } of groups.values()) {
    let best: [string, number] | null = null;
    for (const entry of byLocation) if (best === null || entry[1] > best[1]) best = entry;
    product.primaryStorage = best === null ? null : best[0];
    product.level =
      product.availableGrams === 0 ? 'out' : options.lowStockKeys?.has(product.key) === true ? 'low' : 'inStock';
    totalAvailableGrams += product.availableGrams;
    totalReservedGrams += product.reservedGrams;
    products.push(product);
  }
  products.sort(
    (a, b) =>
      b.availableGrams - a.availableGrams || a.productName.localeCompare(b.productName) || a.grade.localeCompare(b.grade),
  );
  return { products, totalAvailableGrams, totalReservedGrams };
}

// ─── Ledger ──────────────────────────────────────────────────────────────────

const MOVEMENT_KIND: Record<StockLedgerEntryDto['txnType'], Exclude<StockMovementKind, 'unknown'>> = {
  RECEIPT: 'receipt',
  SALE: 'sale',
  TRANSFER_OUT: 'transferOut',
  TRANSFER_IN: 'transferIn',
  ADJUSTMENT: 'adjustment',
  WASTAGE: 'wastage',
  RETURN_IN: 'returnIn',
  RESERVATION: 'reservation',
  RELEASE: 'release',
};

const MOVEMENT_LABEL: Record<StockMovementKind, TranslationKey> = {
  receipt: 'inventory.movement.receipt',
  sale: 'inventory.movement.sale',
  transferOut: 'inventory.movement.transferOut',
  transferIn: 'inventory.movement.transferIn',
  adjustment: 'inventory.movement.adjustment',
  wastage: 'inventory.movement.wastage',
  returnIn: 'inventory.movement.returnIn',
  reservation: 'inventory.movement.reservation',
  release: 'inventory.movement.release',
  unknown: 'inventory.movement.unknown',
};

export function stockMovementKindOf(txnType: string): StockMovementKind {
  return has(MOVEMENT_KIND, txnType) ? MOVEMENT_KIND[txnType] : 'unknown';
}

function directionOf(deltaGrams: number | null): MovementDirection {
  if (deltaGrams === null || deltaGrams === 0) return 'none';
  return deltaGrams > 0 ? 'in' : 'out';
}

/** "+100 kg" for an inflow, "-20 kg" for an outflow, '' when unreadable. */
export function signedKg(deltaGrams: number | null): string {
  if (deltaGrams === null) return '';
  return deltaGrams > 0 ? `+${formatKg(deltaGrams)}` : formatKg(deltaGrams);
}

function nonBlank(value: string | null | undefined): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * One ledger row. `batches` (batch uuid -> row) names the batch when it is
 * among the loaded ones; otherwise the row shows no batch rather than a guess.
 */
export function toStockMovementRow(
  dto: StockLedgerEntryDto,
  now: Date,
  batches?: ReadonlyMap<string, BatchRow>,
): StockMovementRow {
  const kind = stockMovementKindOf(dto.txnType);
  const deltaGrams = grams(dto.qtyDeltaKg);
  const balanceAfterGrams = grams(dto.balanceAfterKg);
  const batch = batches?.get(dto.batchId);
  const remarks = nonBlank(dto.remarks);
  const refType = nonBlank(dto.refType);
  const refId = nonBlank(dto.refId);
  const createdByName = nonBlank(dto.createdByName);
  const approvedByName = nonBlank(dto.approvedByName);
  return {
    id: dto.id,
    batchId: dto.batchId,
    warehouseId: dto.warehouseId,
    kind,
    typeLabel: t(MOVEMENT_LABEL[kind]),
    direction: directionOf(deltaGrams),
    deltaGrams,
    deltaText: signedKg(deltaGrams),
    balanceAfterGrams,
    balanceText: balanceAfterGrams === null ? '' : formatKg(balanceAfterGrams),
    performedAt: formatAdminDate(dto.performedAt, now),
    ...(batch === undefined
      ? {}
      : {
          batchCode: batch.batchCode,
          productLabel: productLabelOf(batch.productName, batch.grade),
          cropId: batch.cropId,
          grade: batch.grade,
          productName: batch.productName,
          gradeLabel: batch.gradeLabel,
          ...(batch.storageLocation === null ? {} : { storageLocation: batch.storageLocation }),
        }),
    ...(remarks === undefined ? {} : { remarks }),
    ...(refType === undefined ? {} : { refType }),
    ...(refId === undefined ? {} : { refId }),
    ...(createdByName === undefined ? {} : { createdByName }),
    ...(approvedByName === undefined ? {} : { approvedByName }),
  };
}

// ─── Allocations ─────────────────────────────────────────────────────────────

const KNOWN_CHANNELS: readonly Exclude<AllocationChannelKey, 'unknown'>[] = ['online', 'liveMarket', 'reserve', 'buffer'];

const CHANNEL_KEY: Record<AllocationDto['channel'], Exclude<AllocationChannelKey, 'unknown'>> = {
  ONLINE: 'online',
  LIVE_MARKET: 'liveMarket',
  RESERVE: 'reserve',
  BUFFER: 'buffer',
};

const CHANNEL_LABEL: Record<AllocationChannelKey, TranslationKey> = {
  online: 'inventory.channel.online',
  liveMarket: 'inventory.channel.liveMarket',
  reserve: 'inventory.channel.reserve',
  buffer: 'inventory.channel.buffer',
  unknown: 'inventory.channel.unknown',
};

export function allocationChannelOf(channel: string): AllocationChannelKey {
  return has(CHANNEL_KEY, channel) ? CHANNEL_KEY[channel] : 'unknown';
}

// BigInt() calls, not `0n` literals, so no bundler step has to know the literal syntax.
const ZERO = BigInt(0);
const ONE = BigInt(1);
const BASIS = BigInt(10000);

/**
 * `parts` as integer basis points of their sum, by largest remainder, so the
 * result sums to exactly 10000 (0 for every part when the sum is 0). BigInt,
 * because grams * 10000 can pass Number.MAX_SAFE_INTEGER.
 */
function basisPoints(parts: readonly number[]): number[] {
  const total = parts.reduce((sum, part) => sum + BigInt(part), ZERO);
  if (total <= ZERO) return parts.map(() => 0);
  const scaled = parts.map((part) => BigInt(part) * BASIS);
  const shares = scaled.map((value) => value / total);
  let left = BASIS - shares.reduce((sum, share) => sum + share, ZERO);
  // Hand the rounding leftovers to the largest remainders; earlier channels win ties.
  const order = scaled
    .map((value, index) => ({ index, remainder: value % total }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of order) {
    if (left === ZERO) break;
    shares[index] = (shares[index] ?? ZERO) + ONE;
    left -= ONE;
  }
  return shares.map((share) => Number(share));
}

function emptyChannel(channel: AllocationChannelKey): AllocationChannelSummary {
  return {
    channel,
    label: t(CHANNEL_LABEL[channel]),
    allocatedGrams: 0,
    consumedGrams: 0,
    reservedGrams: 0,
    availableGrams: 0,
    shareBasisPoints: 0,
  };
}

/**
 * Per-channel totals over every allocation row the server returned. The split
 * bar's shares are computed from integer grams; available is the server's
 * effective figure (BR-100), and a channel with any row lacking it shows none.
 */
export function buildAllocationDashboard(rows: readonly AllocationDto[]): AllocationDashboard {
  const byChannel = new Map<AllocationChannelKey, AllocationChannelSummary>(
    KNOWN_CHANNELS.map((channel) => [channel, emptyChannel(channel)]),
  );
  for (const row of rows) {
    const key = allocationChannelOf(row.channel);
    let summary = byChannel.get(key);
    if (summary === undefined) {
      summary = emptyChannel(key);
      byChannel.set(key, summary);
    }
    summary.allocatedGrams += grams(row.allocatedQtyKg) ?? 0;
    summary.consumedGrams += grams(row.consumedQtyKg) ?? 0;
    summary.reservedGrams += grams(row.reservedQtyKg) ?? 0;
    const available = grams(row.availableQtyKg);
    summary.availableGrams = summary.availableGrams === null || available === null ? null : summary.availableGrams + available;
  }
  const channels = [...byChannel.values()];
  const shares = basisPoints(channels.map((channel) => channel.allocatedGrams));
  channels.forEach((channel, index) => {
    channel.shareBasisPoints = shares[index] ?? 0;
  });
  return {
    channels,
    totalAllocatedGrams: channels.reduce((sum, channel) => sum + channel.allocatedGrams, 0),
  };
}

/** The per-bucket sheet of the allocation dashboard (design M3-08). */
export interface AllocationBucketDetail {
  channel: AllocationChannelKey;
  title: string;
  rows: InfoFieldValue[];
}

/**
 * The sheet for the tapped bucket, from the same per-channel totals the cards
 * show. Available is the server's figure (BR-100); a bucket without it leaves
 * that row out rather than computing one. undefined = no sheet.
 */
export function allocationBucketDetail(
  dashboard: AllocationDashboard | undefined,
  channel: AllocationChannelKey | undefined,
): AllocationBucketDetail | undefined {
  if (dashboard === undefined || channel === undefined) return undefined;
  const summary = dashboard.channels.find((c) => c.channel === channel);
  if (summary === undefined) return undefined;
  const rows: InfoFieldValue[] = [
    { label: t('inventory.allocation.detail.allocated'), value: formatKg(summary.allocatedGrams) },
    { label: t('inventory.allocation.detail.reserved'), value: formatKg(summary.reservedGrams) },
  ];
  if (summary.availableGrams !== null) {
    rows.push({ label: t('inventory.allocation.detail.available'), value: formatKg(summary.availableGrams) });
  }
  return { channel, title: t('inventory.allocation.detailTitle', { name: summary.label }), rows };
}

/** productKey() -> allocated grams over every channel row of that product. */
export function allocatedByProduct(rows: readonly AllocationDto[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = productKey(row.cropId, row.grade);
    totals.set(key, (totals.get(key) ?? 0) + (grams(row.allocatedQtyKg) ?? 0));
  }
  return totals;
}

// ─── Allocation split (design M3-08 split views) ────────────────────────────

/** Every design channel with no figure. */
function emptySplitFigures(): AllocationSplitFigures {
  return {
    online: ADMIN_NO_VALUE,
    liveMarket: ADMIN_NO_VALUE,
    horeca: ADMIN_NO_VALUE,
    b2b: ADMIN_NO_VALUE,
    reserve: ADMIN_NO_VALUE,
    buffer: ADMIN_NO_VALUE,
  };
}

/** Hundredths of a percent ('7050' -> '70.5%'), as integers so no float reaches the text. */
function percentFromHundredths(hundredths: number): string {
  const whole = Math.trunc(hundredths / 100);
  const fraction = Math.abs(hundredths % 100);
  const value = fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
  return t('inventory.allocation.percent', { value });
}

/**
 * The configured split from GET /admin/allocation-config, per design channel.
 * Only the four BR-12 buckets can carry a value; HORECA and B2B stay
 * ADMIN_NO_VALUE. The total is the sum of the server's own percentages, shown
 * only when all four buckets came back.
 */
export function allocationSplitView(config: AllocationConfigDto | undefined): AllocationSplitView {
  const figures = emptySplitFigures();
  if (config === undefined) return { figures, total: ADMIN_NO_VALUE };
  let totalHundredths = 0;
  const seen = new Set<AllocationSplitChannel>();
  for (const entry of config.channels ?? []) {
    if (entry.channel === undefined || typeof entry.percentage !== 'number' || !Number.isFinite(entry.percentage)) continue;
    const key = allocationChannelOf(entry.channel);
    if (key === 'unknown' || seen.has(key)) continue;
    const hundredths = Math.round(entry.percentage * 100);
    figures[key] = percentFromHundredths(hundredths);
    totalHundredths += hundredths;
    seen.add(key);
  }
  return { figures, total: seen.size === KNOWN_CHANNELS.length ? percentFromHundredths(totalHundredths) : ADMIN_NO_VALUE };
}

/** The split form as it opens: the configured percentages, or empty where the API gave none. */
export function splitDraftOf(view: AllocationSplitView): AllocationSplitDraft {
  const text = (bucket: AllocationSplitBucket) =>
    view.figures[bucket] === ADMIN_NO_VALUE ? '' : view.figures[bucket].replace('%', '').trim();
  return { online: text('online'), liveMarket: text('liveMarket'), reserve: text('reserve'), buffer: text('buffer') };
}

/** '62.5' -> 6250, or null for anything that is not a percentage from 0 to 100 with at most two decimals. */
function percentHundredths(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (match === null) return null;
  const value = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return value <= 10_000 ? value : null;
}

/** The sum of the form's percentages in hundredths; a field that cannot be read counts as nothing. */
export function splitDraftTotalHundredths(draft: AllocationSplitDraft): number {
  return KNOWN_CHANNELS.reduce((sum, bucket) => sum + (percentHundredths(draft[bucket]) ?? 0), 0);
}

/** The form's total as the total pill shows it. */
export function splitDraftTotalLabel(draft: AllocationSplitDraft): string {
  return percentFromHundredths(splitDraftTotalHundredths(draft));
}

const BUCKET_CHANNEL: Record<AllocationSplitBucket, AllocationDto['channel']> = {
  online: 'ONLINE',
  liveMarket: 'LIVE_MARKET',
  reserve: 'RESERVE',
  buffer: 'BUFFER',
};

/**
 * The PATCH /admin/allocation-config body, or null while a field is unreadable
 * or the split is not exactly 100 (BR-12). The server checks the sum again.
 */
export function allocationConfigBody(
  draft: AllocationSplitDraft,
  target: AllocationConfigTarget & { effectiveFrom: string },
): AllocationConfigUpdateDto | null {
  const channels: AllocationConfigUpdateDto['channels'] = [];
  for (const bucket of KNOWN_CHANNELS) {
    const hundredths = percentHundredths(draft[bucket]);
    if (hundredths === null) return null;
    channels.push({ channel: BUCKET_CHANNEL[bucket], percentage: hundredths / 100 });
  }
  if (splitDraftTotalHundredths(draft) !== 10_000) return null;
  return { ...target, channels };
}

/**
 * The warehouses the 'Warehouse allocation' table lists: the one the request
 * is narrowed to, otherwise every warehouse the host offered. Names come only
 * from the scope and the host's options.
 */
export function allocationTableWarehouses(
  scope: WarehouseScope,
  options: readonly WarehouseScope[] | undefined,
  warehouseId: string | undefined,
): { warehouseId: string; name: string }[] {
  if (warehouseId !== undefined) {
    const option = (options ?? []).find((o) => o.warehouseId === warehouseId);
    const name = option?.warehouseName ?? (scope.warehouseId === warehouseId ? scope.warehouseName : undefined);
    return [{ warehouseId, name: name ?? ADMIN_NO_VALUE }];
  }
  return (options ?? []).flatMap((o) =>
    o.warehouseId === undefined ? [] : [{ warehouseId: o.warehouseId, name: o.warehouseName ?? ADMIN_NO_VALUE }],
  );
}

/**
 * Each listed warehouse's channel shares of its own allocated grams (GET
 * /admin/allocations rows). Not the configured split, which is global: a
 * warehouse with nothing allocated, and HORECA and B2B always, show
 * ADMIN_NO_VALUE.
 */
export function warehouseAllocationRows(
  rows: readonly AllocationDto[],
  warehouses: readonly { warehouseId: string; name: string }[],
): WarehouseAllocationRow[] {
  return warehouses.map(({ warehouseId, name }) => {
    const figures = emptySplitFigures();
    const dashboard = buildAllocationDashboard(rows.filter((row) => row.warehouseId === warehouseId));
    if (dashboard.totalAllocatedGrams > 0) {
      for (const summary of dashboard.channels) {
        // Basis points are hundredths of a percent.
        if (summary.channel !== 'unknown') figures[summary.channel] = percentFromHundredths(summary.shareBasisPoints);
      }
    }
    return { warehouseId, name, figures };
  });
}

// ─── Low stock (LOW_STOCK alerts) ────────────────────────────────────────────

function stringParam(alert: AlertItemDto, key: string): string | undefined {
  const value = alert.params[key];
  return typeof value === 'string' ? value : undefined;
}

/** productKey()s of the LOW_STOCK alerts (params cropId + grade). */
export function lowStockKeysOf(alerts: readonly AlertItemDto[]): Set<string> {
  const keys = new Set<string>();
  for (const alert of alerts) {
    if (alert.type !== 'LOW_STOCK') continue;
    const cropId = stringParam(alert, 'cropId');
    const grade = stringParam(alert, 'grade');
    if (cropId !== undefined && grade !== undefined) keys.add(productKey(cropId, grade));
  }
  return keys;
}

/** A kg param as "12.5 kg", or as sent when it is not a Quantity (never NaN). */
function kgParam(alert: AlertItemDto, key: string): string {
  const value = alert.params[key];
  if (value === null || value === undefined) return '';
  const text = String(value);
  const parsed = parseKgToGrams(text);
  return parsed === null ? text : formatKg(parsed);
}

/** One LOW_STOCK alert as a row; `cropNames` (cropNamesOf) names the crop when known. */
export function toLowStockRow(alert: AlertItemDto, cropNames: ReadonlyMap<string, string>): LowStockRow {
  const cropId = stringParam(alert, 'cropId') ?? '';
  const grade = stringParam(alert, 'grade') ?? '';
  return {
    id: alert.itemKey,
    cropId,
    grade,
    name: productLabelOf(cropLabel(cropNames.get(cropId)), grade),
    available: kgParam(alert, 'totalQtyKg'),
    threshold: kgParam(alert, 'thresholdKg'),
    warehouseId: alert.warehouseId,
  };
}

// ─── Inventory overview (GET /admin/inventory/overview, BR-116) ──────────────

/**
 * True when the overview describes the warehouse a screen shows. The endpoint
 * takes no warehouse filter: it answers for the caller's whole scope (BR-30).
 * A Sub scope is its own warehouse; the Main view matches only with no
 * warehouse picked. A Main view narrowed to one warehouse gets nothing from it.
 */
export function overviewCoversView(scope: WarehouseScope, warehouseId: string | undefined): boolean {
  return scope.warehouseId !== undefined || warehouseId === undefined;
}

/** The overview figures the inventory screens draw; null = show the dash. */
export interface InventoryOverviewFigures {
  /** Stock verifications in RECORDED (BR-107). */
  verificationPendingCount: number | null;
  /** system_config.low_stock_threshold_kg as the server used it (BR-77e), as "20 kg". */
  lowStockThresholdLabel: string | null;
}

/**
 * The overview's figures for a screen, or nulls when the overview has not
 * loaded or does not cover the warehouse shown. A threshold the server sent as
 * null (system_config unusable) stays null: the screen shows the dash, never 0.
 */
export function inventoryOverviewFigures(
  overview: { unreconciledVerificationCount: number; thresholds: { lowStockThresholdKg: string | null } } | undefined,
  covers: boolean,
): InventoryOverviewFigures {
  if (overview === undefined || !covers) return { verificationPendingCount: null, lowStockThresholdLabel: null };
  const raw = overview.thresholds.lowStockThresholdKg;
  const grams = raw === null ? null : parseKgToGrams(raw);
  return {
    verificationPendingCount: overview.unreconciledVerificationCount,
    lowStockThresholdLabel: grams === null ? null : formatKg(grams),
  };
}

// ─── Consolidated stock (Main, all warehouses) ───────────────────────────────

/**
 * Available grams (BR-100 qtyAvailable) of each product per warehouse over the
 * ACTIVE batches: productKey -> warehouseId -> grams. A batch whose quantity
 * could not be read adds nothing (its product is already flagged incomplete by
 * aggregateStockByProduct).
 */
export function availableByProductAndWarehouse(batches: readonly BatchRow[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const batch of batches) {
    if (batch.status !== 'active' || batch.availableGrams === null) continue;
    const key = productKey(batch.cropId, batch.grade);
    let perWarehouse = out.get(key);
    if (perWarehouse === undefined) {
      perWarehouse = new Map();
      out.set(key, perWarehouse);
    }
    perWarehouse.set(batch.warehouseId, (perWarehouse.get(batch.warehouseId) ?? 0) + batch.availableGrams);
  }
  return out;
}
