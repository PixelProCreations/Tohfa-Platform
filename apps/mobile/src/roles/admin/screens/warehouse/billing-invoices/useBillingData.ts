/**
 * Live data for the billing area. Thin wrappers over the admin hooks
 * (../../../api/hooks.ts); every decision lives in ./mappers.ts or the API
 * module, which are tested.
 *
 * No invoice route takes a warehouse: the server scopes the caller (BR-36; a
 * Sub admin sees the invoices of orders placed at its own warehouse, BR-30).
 * The scope's warehouse is still part of every query key, so one warehouse's
 * cached invoices never answer another warehouse's screen. Hooks that need an
 * invoice take its uuid (invoiceIdParam); without one nothing is fetched and
 * the screen shows "not found".
 */
import { useCallback, useMemo, useState } from 'react';
import type { DocumentPreview } from '@tohfa/mobile-ui';
import { useAdminMutation, useAdminQuery, useCursorList, useIdempotencyKey, type CursorList } from '../../../api/hooks';
import {
  createInvoice,
  getInvoice,
  getInvoiceDownloadUrl,
  getInvoiceSummary,
  listInvoices,
  type CreateInvoiceBody,
  type InvoiceDetailDto,
  type InvoiceDto,
  type InvoiceType,
} from '../../../api/invoices';
import { adminKeys } from '../../../api/queryKeys';
import { useAdminDocumentPreview } from '../../../utils/useAdminDocumentPreview';
import { getSale, listSales, type SaleDto, type SaleListItemDto } from '../../../api/sales';
import { toInvoiceDetail, toInvoiceKpis, toInvoiceRow, toInvoiceTransaction, toWizardSale } from './mappers';
import type { InvoiceDetailView, InvoiceKpiView, InvoiceRow, InvoiceTransactionRecord, WizardSaleView } from './types';

const INVOICES = 'invoices';

/** The invoices visible to the caller, newest first; `type` is the server's InvoiceType filter. */
export function useInvoiceList(warehouseId: string | undefined, type: InvoiceType | undefined): CursorList<InvoiceRow> {
  return useCursorList<InvoiceDto, InvoiceRow>(
    adminKeys.scoped(INVOICES, warehouseId, { resource: 'list', type: type ?? null }),
    (cursor, signal) => listInvoices({ cursor, type }, signal),
    toInvoiceRow,
  );
}

/** Today as the YYYY-MM-DD the summary's date filters take (the device's calendar day). */
function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * The hub's four KPI tiles from GET /invoices/summary (the caller's whole
 * visible set, and today's). A tile whose summary has not arrived, or has no
 * source, carries the dash: the tiles are always drawn.
 */
export function useInvoiceKpis(warehouseId: string | undefined): InvoiceKpiView {
  const today = todayIso();
  const all = useAdminQuery(adminKeys.scoped(INVOICES, warehouseId, { resource: 'summary', day: null }), (signal) =>
    getInvoiceSummary({}, signal),
  );
  const day = useAdminQuery(adminKeys.scoped(INVOICES, warehouseId, { resource: 'summary', day: today }), (signal) =>
    getInvoiceSummary({ fromDate: today, toDate: today }, signal),
  );
  return useMemo(() => toInvoiceKpis(all.data, day.data), [all.data, day.data]);
}

export interface LiveInvoice {
  invoice: InvoiceDetailView | undefined;
  isLoading: boolean;
  error: unknown;
  refresh: () => void;
  isRefreshing: boolean;
}

/** One invoice with its lines; 404 outside the caller's scope (BR-36). */
export function useInvoice(warehouseId: string | undefined, invoiceId: string | undefined): LiveInvoice {
  const query = useAdminQuery(
    adminKeys.scoped(INVOICES, warehouseId, { resource: 'invoice', invoiceId: invoiceId ?? null }),
    (signal) => getInvoice(invoiceId ?? '', signal),
    { enabled: invoiceId !== undefined },
  );
  const invoice = useMemo(() => (query.data === undefined ? undefined : toInvoiceDetail(query.data)), [query.data]);
  return {
    invoice,
    isLoading: invoiceId !== undefined && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
    isRefreshing: query.isRefetching,
  };
}

export interface InvoicePreview {
  /** Shows the invoice PDF in the in-app viewer. Ignored while one is opening. */
  run: (invoiceId: string, invoiceNumber: string) => void;
  /** The invoice whose link is being fetched (its Preview spins), or null. */
  openingId: string | null;
  /** The last failure, for ActionError / adminErrorKey (404 outside the scope, network). */
  error: unknown;
  reset: () => void;
  /** The viewer modal: render it once in the screen. */
  viewer: DocumentPreview['viewer'];
}

/**
 * Preview: GET /invoices/{id}/download?redirect=true for the signed 5-minute
 * link (api/invoices.ts), shown in the shared in-app viewer. Nothing is
 * cached, because the link expires; every tap asks for a fresh one. A failure
 * (a 404 outside the scope included) shows inline through ActionError, as the
 * billing screens show every action error.
 */
export function useInvoicePreview(): InvoicePreview {
  const [error, setError] = useState<unknown>(null);
  const preview = useAdminDocumentPreview({ onFailed: setError, isNotFound: () => false });
  const { open, openingKey, viewer } = preview;
  const run = useCallback(
    (invoiceId: string, invoiceNumber: string) => {
      setError(null);
      open({ key: invoiceId, contentType: 'application/pdf', source: { getUrl: () => getInvoiceDownloadUrl(invoiceId) }, title: invoiceNumber });
    },
    [open],
  );
  const reset = useCallback(() => setError(null), []);
  return { run, openingId: openingKey, error, reset, viewer };
}

/**
 * The completed sales the Generate Invoice picker offers (GET /admin/sales,
 * PICKED_UP only), newest first. The server scopes the caller (a Sub admin
 * sees its own warehouse's sales). `enabled` is false when a host passes its
 * own list or the caller may not generate invoices: nothing is fetched then.
 */
export function useInvoiceableSales(warehouseId: string | undefined, enabled: boolean): CursorList<InvoiceTransactionRecord> {
  return useCursorList<SaleListItemDto, InvoiceTransactionRecord>(
    adminKeys.scoped('sales', warehouseId, { resource: 'invoiceable' }),
    (cursor, signal) => listSales({ status: 'PICKED_UP', cursor }, signal),
    toInvoiceTransaction,
    { enabled },
  );
}

export interface LiveWizardSale {
  sale: WizardSaleView | undefined;
  isLoading: boolean;
  error: unknown;
  refresh: () => void;
}

/** The sale the wizard shows before it generates; `saleId` undefined (post-sale entry, no steps) fetches nothing. */
export function useWizardSale(warehouseId: string | undefined, saleId: string | undefined): LiveWizardSale {
  const query = useAdminQuery<SaleDto>(
    adminKeys.scoped('sales', warehouseId, { resource: 'sale', saleId: saleId ?? null }),
    (signal) => getSale(saleId ?? '', signal),
    { enabled: saleId !== undefined },
  );
  const sale = useMemo(() => (query.data === undefined ? undefined : toWizardSale(query.data)), [query.data]);
  return {
    sale,
    isLoading: saleId !== undefined && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

export interface InvoiceGeneration {
  /** Creates the invoice; ignored while one is being created. */
  run: (body: CreateInvoiceBody, onCreated: (invoice: InvoiceDetailDto) => void) => void;
  isPending: boolean;
  /** The last failure, for adminErrorKey. */
  error: unknown;
  reset: () => void;
}

/**
 * POST /admin/invoices. One Idempotency-Key per body for the screen's lifetime
 * (useIdempotencyKey), so Retry after a dropped response replays the same key
 * and the server returns the invoice it already made instead of a second one.
 * A new invoice makes the invoice and sales caches stale.
 */
export function useInvoiceGeneration(): InvoiceGeneration {
  const keys = useIdempotencyKey();
  const mutation = useAdminMutation<CreateInvoiceBody, InvoiceDetailDto>({
    mutationFn: (body) => createInvoice(body, keys.keyFor(body)),
    invalidates: [adminKeys.module(INVOICES), adminKeys.module('sales')],
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (body, onCreated) => {
        if (isPending) return;
        mutate(body, {
          onSuccess: (invoice) => {
            keys.reset();
            onCreated(invoice);
          },
        });
      },
      isPending,
      error,
      reset,
    }),
    [mutate, isPending, error, reset, keys],
  );
}
