/**
 * Pure logic behind Reserve & Allocation: the Stock Allocation tab, Set Channel Split, Adjust by
 * Produce and Override Split. No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/allocation-split.logic.test.ts).
 *
 * Why six display channels but four API channels: the approved design shows Online, Live Market,
 * HoReCa, B2B, Reserve and Buffer. docs/openapi.yaml `AllocationChannel` has only ONLINE,
 * LIVE_MARKET, RESERVE and BUFFER, and BR-13 (CONTESTED, deferred) says no B2B/Horeca allocation
 * path exists until the client resolves where those units come from. So HORECA and B2B are shown
 * (the design asks for them) but locked at 0 and never sent; a non-zero value for either is
 * invalid rather than silently dropped.
 *
 * Percentages are compared in integer hundredths so 33.33 + 33.33 + 33.34 is exactly 100.
 * Quantities are summed as integer grams (inventory-dashboard.logic), never as floats.
 */
import { parseKgToGrams, type BatchLike } from './inventory-dashboard.logic';

/** `AllocationChannel` in docs/openapi.yaml. */
export type ApiChannel = 'ONLINE' | 'LIVE_MARKET' | 'RESERVE' | 'BUFFER';
/** The six channels the design displays. */
export type DisplayChannel = 'ONLINE' | 'LIVE_MARKET' | 'HORECA' | 'B2B' | 'RESERVE' | 'BUFFER';

export interface DisplayChannelDef {
  key: DisplayChannel;
  /** The API bucket, or null for a channel BR-13 defers. */
  apiChannel: ApiChannel | null;
}

/** Display order of the design (Stock Allocation cards, Set Channel Split form, tables). */
export const DISPLAY_CHANNELS: readonly DisplayChannelDef[] = [
  { key: 'ONLINE', apiChannel: 'ONLINE' },
  { key: 'LIVE_MARKET', apiChannel: 'LIVE_MARKET' },
  { key: 'HORECA', apiChannel: null },
  { key: 'B2B', apiChannel: null },
  { key: 'RESERVE', apiChannel: 'RESERVE' },
  { key: 'BUFFER', apiChannel: 'BUFFER' },
];

/** The four buckets in the order `AllocationConfigUpdate.channels` is sent. */
const API_CHANNELS: readonly ApiChannel[] = ['ONLINE', 'LIVE_MARKET', 'RESERVE', 'BUFFER'];

export type ChannelSplit = Record<DisplayChannel, number>;

export function emptySplit(): ChannelSplit {
  return { ONLINE: 0, LIVE_MARKET: 0, HORECA: 0, B2B: 0, RESERVE: 0, BUFFER: 0 };
}

const HUNDREDTHS = 100;
const FULL = 100 * HUNDREDTHS;
const toHundredths = (p: number): number => Math.round(p * HUNDREDTHS);

/** Sum of the six channels, exact to two decimals. */
export function splitTotal(s: ChannelSplit): number {
  const sum = DISPLAY_CHANNELS.reduce((acc, c) => acc + toHundredths(s[c.key]), 0);
  return sum / HUNDREDTHS;
}

export type SplitInvalidReason = 'RANGE' | 'DEFERRED_CHANNEL' | 'SUM';
export interface SplitValidation {
  valid: boolean;
  reason: SplitInvalidReason | null;
}

/**
 * BR-12: every channel 0..100 and the total exactly 100 (the server answers 422
 * ALLOCATION_SUM_INVALID otherwise). BR-13: HORECA / B2B must stay 0.
 */
export function validateSplit(s: ChannelSplit): SplitValidation {
  for (const c of DISPLAY_CHANNELS) {
    const v = s[c.key];
    if (!Number.isFinite(v) || v < 0 || v > 100) return { valid: false, reason: 'RANGE' };
  }
  for (const c of DISPLAY_CHANNELS) {
    if (c.apiChannel === null && toHundredths(s[c.key]) !== 0) {
      return { valid: false, reason: 'DEFERRED_CHANNEL' };
    }
  }
  const sum = DISPLAY_CHANNELS.reduce((acc, c) => acc + toHundredths(s[c.key]), 0);
  if (sum !== FULL) return { valid: false, reason: 'SUM' };
  return { valid: true, reason: null };
}

export function splitsEqual(a: ChannelSplit, b: ChannelSplit): boolean {
  return DISPLAY_CHANNELS.every((c) => toHundredths(a[c.key]) === toHundredths(b[c.key]));
}

/** `AllocationConfig` (docs/openapi.yaml). */
export interface AllocationConfigLike {
  effectiveFrom: string;
  warehouseId?: string | null;
  cropId?: string | null;
  grade?: string | null;
  channels: { channel?: string; percentage?: number }[];
  setBy?: string | null;
  setAt?: string;
}

/** `AllocationConfigUpdate` (docs/openapi.yaml). */
export interface AllocationConfigUpdateBody {
  effectiveFrom: string;
  warehouseId?: string | null;
  cropId?: string | null;
  grade?: string | null;
  channels: { channel: ApiChannel; percentage: number }[];
}

export interface ConfigDimensions {
  effectiveFrom: string;
  warehouseId?: string | null | undefined;
  cropId?: string | null | undefined;
  grade?: string | null | undefined;
}

/** BR-148a: the configured channels as a display split; unknown channels are ignored. */
export function splitFromConfig(cfg: AllocationConfigLike): ChannelSplit {
  const s = emptySplit();
  for (const row of cfg.channels) {
    const key = API_CHANNELS.find((c) => c === row.channel);
    if (key && typeof row.percentage === 'number') s[key] = row.percentage;
  }
  return s;
}

/**
 * BR-12b / BR-13a / BR-166a: the PATCH /admin/allocation-config body, or null when the split is
 * not valid — the client never sends a body the server must refuse.
 */
export function buildConfigUpdate(s: ChannelSplit, dims: ConfigDimensions): AllocationConfigUpdateBody | null {
  if (!validateSplit(s).valid) return null;
  const body: AllocationConfigUpdateBody = { effectiveFrom: dims.effectiveFrom, channels: [] };
  if (dims.warehouseId !== undefined) body.warehouseId = dims.warehouseId;
  if (dims.cropId !== undefined) body.cropId = dims.cropId;
  if (dims.grade !== undefined) body.grade = dims.grade;
  body.channels = API_CHANNELS.map((channel) => ({ channel, percentage: s[channel] }));
  return body;
}

/** BR-166: the resolver fell back past the crop level, so the produce follows the default split. */
export function isDefaultSplit(cfg: AllocationConfigLike): boolean {
  return !cfg.cropId;
}

/**
 * "Online 30%, Live Market 20%, Reserve 20%, Buffer 30%": the four allocation buckets only
 * (HORECA / B2B are not buckets, BR-13).
 */
export function splitSummary(s: ChannelSplit, label: (channel: ApiChannel) => string): string {
  return API_CHANNELS.map((c) => `${label(c)} ${s[c]}%`).join(', ');
}

/**
 * The produce's own override for the "Before" cell: the resolved config only when it was found at
 * crop level (BR-166); a fallback to the warehouse / global default is not an override.
 */
export function previousOverride(cfg: AllocationConfigLike | null): ChannelSplit | null {
  if (!cfg || isDefaultSplit(cfg)) return null;
  return splitFromConfig(cfg);
}

/** Select options: 0..100 in steps of 5, plus the current value when it is off-step. */
export function percentOptions(current: number): number[] {
  const opts: number[] = [];
  for (let p = 0; p <= 100; p += 5) opts.push(p);
  if (Number.isFinite(current) && !opts.includes(current)) {
    opts.push(current);
    opts.sort((a, b) => a - b);
  }
  return opts;
}

/** Today's date in Asia/Kolkata as `YYYY-MM-DD` — the `effectiveFrom` of a split saved now. */
export function todayIsoIst(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The `Allocation` fields the figures read. */
export interface AllocationLike {
  warehouseId: string;
  channel: string;
  allocatedQtyKg?: string | undefined;
  consumedQtyKg?: string | undefined;
  reservedQtyKg?: string | undefined;
  availableQtyKg?: string | undefined;
}

export interface ChannelFigures {
  allocatedGrams: number;
  consumedGrams: number;
  reservedGrams: number;
  availableGrams: number;
}

/** Allocated / consumed / reserved / available per display channel, in grams. */
export function channelTotals(rows: readonly AllocationLike[]): Record<DisplayChannel, ChannelFigures> {
  const out = {} as Record<DisplayChannel, ChannelFigures>;
  for (const c of DISPLAY_CHANNELS) {
    out[c.key] = { allocatedGrams: 0, consumedGrams: 0, reservedGrams: 0, availableGrams: 0 };
  }
  for (const r of rows) {
    const key = DISPLAY_CHANNELS.find((c) => c.apiChannel !== null && c.apiChannel === r.channel)?.key;
    if (!key) continue;
    const f = out[key];
    f.allocatedGrams += parseKgToGrams(r.allocatedQtyKg) ?? 0;
    f.consumedGrams += parseKgToGrams(r.consumedQtyKg) ?? 0;
    f.reservedGrams += parseKgToGrams(r.reservedQtyKg) ?? 0;
    f.availableGrams += parseKgToGrams(r.availableQtyKg) ?? 0;
  }
  return out;
}

/**
 * Each channel's share of the allocated quantity, 2 decimals — what the stock actually split to.
 * Used where the caller cannot read the configured split (`GET /admin/allocation-config` is
 * Super Admin only). Null when nothing is allocated.
 */
export function derivedSplit(rows: readonly AllocationLike[]): ChannelSplit | null {
  const t = channelTotals(rows);
  const total = DISPLAY_CHANNELS.reduce((acc, c) => acc + t[c.key].allocatedGrams, 0);
  if (total === 0) return null;
  const s = emptySplit();
  for (const c of DISPLAY_CHANNELS) {
    s[c.key] = Math.round((t[c.key].allocatedGrams * 100 * HUNDREDTHS) / total) / HUNDREDTHS;
  }
  return s;
}

/** One produce (crop + grade) row of Adjust by Produce. */
export interface ProduceRow {
  cropId: string;
  cropName: string;
  grade: string;
  stockGrams: number;
}

/** ACTIVE batches grouped by crop + grade, summed in grams, ordered by name then grade. */
export function aggregateProduce(batches: readonly BatchLike[]): ProduceRow[] {
  const groups = new Map<string, ProduceRow>();
  for (const b of batches) {
    if (b.status !== 'ACTIVE') continue;
    const key = `${b.cropId}|${b.grade}`;
    const grams = parseKgToGrams(b.qtyAvailableKg ?? b.qtyAvailable) ?? 0;
    const row = groups.get(key);
    if (row) row.stockGrams += grams;
    else groups.set(key, { cropId: b.cropId, cropName: b.cropName ?? b.cropId, grade: b.grade, stockGrams: grams });
  }
  return [...groups.values()].sort(
    (a, b) => a.cropName.localeCompare(b.cropName) || a.grade.localeCompare(b.grade),
  );
}

export type ProduceSort = 'NAME' | 'STOCK_DESC' | 'GRADE';

export function sortProduce<T extends ProduceRow>(rows: readonly T[], sort: ProduceSort): T[] {
  const copy = [...rows];
  if (sort === 'STOCK_DESC') copy.sort((a, b) => b.stockGrams - a.stockGrams);
  else if (sort === 'GRADE') copy.sort((a, b) => a.grade.localeCompare(b.grade) || a.cropName.localeCompare(b.cropName));
  else copy.sort((a, b) => a.cropName.localeCompare(b.cropName) || a.grade.localeCompare(b.grade));
  return copy;
}

/** Case-insensitive match on produce name or grade label. */
export function matchesProduce(row: ProduceRow, query: string, gradeLabel: (g: string) => string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.cropName.toLowerCase().includes(q) || gradeLabel(row.grade).toLowerCase().includes(q);
}

/** Grams → metric tonnes with two decimals (the design's "Stock (MT)"), via integer arithmetic. */
export function formatTonnes(grams: number): string {
  // 1 MT = 1,000,000 g; round half up to hundredths of a tonne (10,000 g).
  const sign = grams < 0 ? '-' : '';
  const hundredths = Math.round(Math.abs(grams) / 10_000);
  const whole = Math.trunc(hundredths / 100);
  const frac = String(hundredths % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

/** Segment widths for a split bar: only channels with a share, in display order. */
export function splitSegments(s: ChannelSplit): { key: DisplayChannel; percent: number }[] {
  return DISPLAY_CHANNELS.filter((c) => s[c.key] > 0).map((c) => ({ key: c.key, percent: s[c.key] }));
}
