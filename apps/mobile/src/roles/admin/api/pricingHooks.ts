/**
 * Live data for Market & Pricing. Thin wrappers over ./hooks.ts; every
 * decision lives in ./pricing.ts, ./pricingMappers.ts or ./queryKeys.ts, which
 * are tested (hooks cannot be rendered in this app's plain-Node vitest).
 *
 * Every hook takes `{ enabled }` so a screen can skip the fetch (or the write)
 * when `can('pricing.fair_price.view')`, `can('pricing.retail_price.view')` or
 * `can('pricing.retail_price.set')` denies. The server still decides
 * (root CLAUDE.md 2.1); `enabled` only avoids a request that would be a 403.
 *
 * Idempotency: POST /retail-prices, POST /fair-prices and POST
 * /fair-prices/bulk each declare a required Idempotency-Key; one key per
 * logical write (same body), released by `finish()`, so a retry after a lost
 * reply moves the price once.
 */
import { useEffect, useMemo, useRef } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  bulkUpsertFairPrices,
  createFairPrice,
  createRetailPrice,
  getFairPriceHistory,
  listFairPrices,
  listRetailPrices,
  previewBulkFairPrices,
  type BulkFairPriceResult,
  type BulkFairPriceUpsertPayload,
  type BulkPreviewRequest,
  type BulkPreviewResponseDto,
  type CreateRetailPriceBody,
  type FairPriceCreateBody,
  type FairPriceDto,
  type FairPricePage,
  type PricingGrade,
  type RetailPriceDto,
  type RetailPricePage,
} from './pricing';
import { derivePricingHomeKpis, toCeilingHistory, toFairPriceRow, toRetailPriceRow, todayInIndia } from './pricingMappers';
import { PRICING_HOME_KPIS_UNAVAILABLE, type CeilingHistoryRowView, type FairPriceRowView, type PricingHomeKpisView, type RetailPriceRowView } from './pricingTypes';
import { useAdminMutation, useCursorList, useIdempotencyKey, type CursorList } from './hooks';
import { adminKeys, pricingKeys, PRICING_FAIR_MODULE, PRICING_RETAIL_MODULE } from './queryKeys';

export interface PricingHookOptions {
  /** false: nothing is fetched (or sent) and nothing is loading. Default true. */
  enabled?: boolean | undefined;
}

function keepDto(dto: FairPriceDto): FairPriceDto {
  return dto;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface FairPriceListFilters {
  cropId?: string | undefined;
  categoryId?: string | undefined;
  grade?: PricingGrade | undefined;
  /** YYYY-MM-DD; the server defaults to today. */
  effectiveOn?: string | undefined;
}

/** pricing.fair_price.view: the ceilings in force, page by page (BR-08). */
export function useFairPriceList(
  warehouseId: string | undefined,
  filters: FairPriceListFilters = {},
  options: PricingHookOptions = {},
): CursorList<FairPriceRowView, FairPricePage> {
  // The window status is relative to the day the screen opened; a refresh after
  // midnight keeps that day until the screen is reopened.
  const today = useMemo(() => todayInIndia(), []);
  const map = useMemo(() => (dto: FairPriceDto) => toFairPriceRow(dto, today), [today]);
  return useCursorList<FairPriceDto, FairPriceRowView, FairPricePage>(
    pricingKeys.fairList(warehouseId, filters),
    (cursor, signal) => listFairPrices({ ...filters, cursor }, signal),
    map,
    { enabled: options.enabled ?? true },
  );
}

export interface FairPriceHistoryFilters {
  grade?: PricingGrade | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

/**
 * pricing.fair_price.view: every ceiling window for one crop (and grade),
 * newest first. Without a cropId nothing is fetched: the server has no
 * cross-crop history.
 */
export function useFairPriceHistory(
  warehouseId: string | undefined,
  cropId: string | undefined,
  filters: FairPriceHistoryFilters = {},
  options: PricingHookOptions = {},
): CursorList<CeilingHistoryRowView, FairPricePage> {
  const enabled = cropId !== undefined && (options.enabled ?? true);
  const today = useMemo(() => todayInIndia(), []);
  const list = useCursorList<FairPriceDto, FairPriceDto, FairPricePage>(
    pricingKeys.fairHistory(warehouseId, { cropId, ...filters }),
    (cursor, signal) => getFairPriceHistory({ cropId: cropId ?? '', ...filters, cursor }, signal),
    keepDto,
    { enabled },
  );
  // previousCeiling needs the neighbouring rows, so the whole loaded list is mapped at once.
  const items = useMemo(() => toCeilingHistory(list.items, today), [list.items, today]);
  return { ...list, items };
}

export interface RetailPriceListFilters {
  cropId?: string | undefined;
  categoryId?: string | undefined;
  grade?: PricingGrade | undefined;
}

/** pricing.retail_price.view: the retail prices in force today, each with its ceiling (BR-09). */
export function useRetailPriceList(
  warehouseId: string | undefined,
  filters: RetailPriceListFilters = {},
  options: PricingHookOptions = {},
): CursorList<RetailPriceRowView, RetailPricePage> {
  return useCursorList<RetailPriceDto, RetailPriceRowView, RetailPricePage>(
    pricingKeys.retailList(warehouseId, filters),
    (cursor, signal) => listRetailPrices({ ...filters, cursor }, signal),
    toRetailPriceRow,
    { enabled: options.enabled ?? true },
  );
}

// ---------------------------------------------------------------------------
// Market & Pricing home KPIs
// ---------------------------------------------------------------------------

export interface PricingHomeKpisOptions {
  /** pricing.fair_price.view; false means the ceiling list is not requested. */
  fairEnabled?: boolean | undefined;
  /** pricing.retail_price.view; false means the retail list is not requested. */
  retailEnabled?: boolean | undefined;
}

export interface PricingHomeKpis {
  kpis: PricingHomeKpisView;
  /**
   * The ceiling windows loaded from GET /fair-prices, for the home's recent
   * price changes list (recentCeilingChanges picks and sorts them). Empty when
   * the caller does not hold pricing.fair_price.view, so no request was made.
   */
  fairRows: FairPriceRowView[];
  isLoading: boolean;
  error: unknown;
}

/**
 * The home KPI figures, counted from the two list endpoints the home already
 * reads. There is no KPI endpoint, so this walks the lists the screen has
 * loaded: `loadMore` is called until the list ends, and until then (and for
 * any figure with no source at all) the value stays null and the card shows
 * the dash. No figure here is estimated.
 *
 * It shares the query keys of useFairPriceList / useRetailPriceList with no
 * filters, so a screen that also renders those lists costs no extra request.
 */
export function usePricingHomeKpis(warehouseId: string | undefined, options: PricingHomeKpisOptions = {}): PricingHomeKpis {
  const fairEnabled = options.fairEnabled ?? true;
  const retailEnabled = options.retailEnabled ?? true;
  const fair = useFairPriceList(warehouseId, {}, { enabled: fairEnabled });
  const retail = useRetailPriceList(warehouseId, {}, { enabled: retailEnabled });
  const today = useMemo(() => todayInIndia(), []);

  // Counting needs the whole list, so the remaining pages are pulled in one at
  // a time. `loadMore` is a no-op while a page is already in flight
  // (hookHelpers canLoadMore), and `hasMore` goes false on the last page, so
  // this walks the list once and stops. The callbacks go through a ref because
  // useCursorList hands back a fresh closure on every render; only `hasMore`
  // should wake the effect.
  const loaders = useRef({ fair: fair.loadMore, retail: retail.loadMore });
  loaders.current = { fair: fair.loadMore, retail: retail.loadMore };
  const fairMore = fair.hasMore;
  const retailMore = retail.hasMore;
  useEffect(() => {
    if (fairEnabled && fairMore) loaders.current.fair();
  }, [fairEnabled, fairMore]);
  useEffect(() => {
    if (retailEnabled && retailMore) loaders.current.retail();
  }, [retailEnabled, retailMore]);

  const kpis = useMemo(
    () =>
      derivePricingHomeKpis({
        fair: fairEnabled ? fair.items : [],
        fairComplete: fairEnabled && !fair.hasMore && !fair.isLoading,
        retail: retailEnabled ? retail.items : [],
        retailComplete: retailEnabled && !retail.hasMore && !retail.isLoading,
        today,
      }),
    [fairEnabled, fair.items, fair.hasMore, fair.isLoading, retailEnabled, retail.items, retail.hasMore, retail.isLoading, today],
  );

  const fairRows = useMemo(() => (fairEnabled ? fair.items : []), [fairEnabled, fair.items]);

  return {
    kpis: fairEnabled || retailEnabled ? kpis : PRICING_HOME_KPIS_UNAVAILABLE,
    fairRows,
    isLoading: fair.isLoading || retail.isLoading,
    error: fair.error ?? retail.error,
  };
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

export interface LiveRetailPriceWrite {
  /** Runs the write; `onDone` fires after the server stored it. Ignored while one is in flight. */
  run: (body: CreateRetailPriceBody, onDone?: (result: RetailPriceDto) => void) => void;
  isPending: boolean;
  /**
   * The last failure, for adminErrorKey: PRICE_ABOVE_CEILING (BR-09a; read the
   * reported ceiling with priceAboveCeilingDetails), NOT_FOUND (no ceiling in
   * force), FORBIDDEN, VALIDATION_FAILED, CONFLICT.
   */
  error: unknown;
  /** Call once the edit is done (or abandoned), so the next one gets a fresh Idempotency-Key. */
  finish: () => void;
}

function notPermitted(): Promise<never> {
  return Promise.reject(new Error('Retail price write is not enabled for this caller.'));
}

/**
 * POST /retail-prices (pricing.retail_price.set, SUPER_ADMIN only). Build the
 * body with buildRetailPriceBody. A success refetches the retail list only.
 * With enabled=false the write is refused locally and nothing is sent.
 */
export function useCreateRetailPrice(options: PricingHookOptions = {}): LiveRetailPriceWrite {
  const enabled = options.enabled ?? true;
  const keys = useIdempotencyKey();
  const mutation = useAdminMutation<CreateRetailPriceBody, RetailPriceDto>({
    mutationFn: (body) => (enabled ? createRetailPrice(body, keys.keyFor(body)) : notPermitted()),
    invalidates: [adminKeys.module(PRICING_RETAIL_MODULE)],
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (body: CreateRetailPriceBody, onDone?: (result: RetailPriceDto) => void) => {
        if (isPending) return;
        if (onDone === undefined) mutate(body);
        else mutate(body, { onSuccess: (result) => onDone(result) });
      },
      isPending,
      error,
      finish: () => {
        keys.reset();
        reset();
      },
    }),
    [mutate, isPending, error, reset, keys],
  );
}

// ---------------------------------------------------------------------------
// Fair price ceiling writes (BR-08, SUPER_ADMIN only)
// ---------------------------------------------------------------------------

export interface LiveFairPriceWrite {
  /** Runs the write; `onDone` fires only after the server stored it. Ignored while one is in flight. */
  run: (body: FairPriceCreateBody, onDone?: (result: FairPriceDto) => void) => void;
  isPending: boolean;
  /** The last failure, for adminErrorKey: FORBIDDEN (BR-08a), CONFLICT (BR-08b), VALIDATION_FAILED. */
  error: unknown;
  /** Call once the edit is done (or abandoned), so the next one gets a fresh Idempotency-Key. */
  finish: () => void;
}

function fairWriteNotPermitted(): Promise<never> {
  return Promise.reject(new Error('Fair price ceiling write is not enabled for this caller.'));
}

/**
 * POST /fair-prices (pricing.fair_price.set, SUPER_ADMIN only — BR-08). Build
 * the body with buildFairPriceBody. A success refetches the ceiling queries.
 * With enabled=false the write is refused locally and nothing is sent; the
 * server decides either way (root CLAUDE.md 2.1).
 */
export function useCreateFairPrice(options: PricingHookOptions = {}): LiveFairPriceWrite {
  const enabled = options.enabled ?? true;
  const keys = useIdempotencyKey();
  const mutation = useAdminMutation<FairPriceCreateBody, FairPriceDto>({
    mutationFn: (body) => (enabled ? createFairPrice(body, keys.keyFor(body)) : fairWriteNotPermitted()),
    invalidates: [adminKeys.module(PRICING_FAIR_MODULE)],
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (body: FairPriceCreateBody, onDone?: (result: FairPriceDto) => void) => {
        if (isPending) return;
        if (onDone === undefined) mutate(body);
        else mutate(body, { onSuccess: (result) => onDone(result) });
      },
      isPending,
      error,
      finish: () => {
        keys.reset();
        reset();
      },
    }),
    [mutate, isPending, error, reset, keys],
  );
}

/** Preview bulk fair price updates (POST /fair-prices/bulk/preview, BR-281). */
export function useBulkFairPricePreview(
  warehouseId: string | undefined,
  request: BulkPreviewRequest | null,
  options: PricingHookOptions = {},
) {
  const enabled = (options.enabled ?? true) && request !== null;
  return useQuery<BulkPreviewResponseDto>({
    queryKey: pricingKeys.bulkPreview(warehouseId, request),
    queryFn: ({ signal }) => previewBulkFairPrices(request!, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export interface LiveBulkFairPriceWrite {
  run: (
    payload: readonly FairPriceCreateBody[] | BulkFairPriceUpsertPayload,
    onDone?: (result: BulkFairPriceResult) => void,
  ) => void;
  mutateAsync: (
    payload: readonly FairPriceCreateBody[] | BulkFairPriceUpsertPayload,
  ) => Promise<BulkFairPriceResult>;
  isPending: boolean;
  error: unknown;
  finish: () => void;
  reset: () => void;
}

/**
 * POST /fair-prices/bulk (pricing.fair_price.bulk_update, SUPER_ADMIN only).
 * All-or-nothing on the server: one bad row rejects the batch, so a partial
 * success can never be reported here.
 */
export function useBulkFairPriceUpdate(options: PricingHookOptions = {}): LiveBulkFairPriceWrite {
  const enabled = options.enabled ?? true;
  const keys = useIdempotencyKey();
  const mutation = useAdminMutation<readonly FairPriceCreateBody[] | BulkFairPriceUpsertPayload, BulkFairPriceResult>({
    mutationFn: (payload) => (enabled ? bulkUpsertFairPrices(payload, keys.keyFor(payload)) : fairWriteNotPermitted()),
    invalidates: [adminKeys.module(PRICING_FAIR_MODULE)],
  });
  const { mutate, mutateAsync, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (
        payload: readonly FairPriceCreateBody[] | BulkFairPriceUpsertPayload,
        onDone?: (result: BulkFairPriceResult) => void,
      ) => {
        if (isPending) return;
        if (onDone === undefined) mutate(payload);
        else mutate(payload, { onSuccess: (result) => onDone(result) });
      },
      mutateAsync: (payload: readonly FairPriceCreateBody[] | BulkFairPriceUpsertPayload) =>
        mutateAsync(payload),
      isPending,
      error,
      finish: () => {
        keys.reset();
        reset();
      },
      reset,
    }),
    [mutate, mutateAsync, isPending, error, reset, keys],
  );
}
