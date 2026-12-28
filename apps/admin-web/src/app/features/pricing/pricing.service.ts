/**
 * Every Market & Pricing request, one method each (docs/openapi.yaml). Every write that moves a price or decides a
 * listing takes the Idempotency-Key of the user's action; the server refuses one without it.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CatalogCategoryDto, CropMasterListDto } from '../produce/produce.types';
import { fairPriceQuery, idempotencyHeaders, LIST_LIMIT, listingPath, type PriceListParams } from './pricing-api.logic';
import {
  QUEUE_STATUS,
  type AdminListingPage,
  type ApproveListingBody,
  type CounterOfferBody,
  type RejectListingBody,
  type WarehouseLite,
} from './pricing-listings.logic';
import type {
  BulkFairPriceResult,
  BulkFairPriceUpsertPayload,
  BulkPreviewRequest,
  BulkPreviewResponseDto,
  CreateRetailPriceBody,
  FairPricePage,
  RetailPriceDto,
  RetailPricePage,
} from './pricing.types';

export interface WarehousePage {
  items: WarehouseLite[];
  total: number;
}

@Injectable({ providedIn: 'root' })
export class PricingService {
  private readonly http = inject(HttpClient);

  /** pricing.fair_price.view: the ceilings in force on `effectiveOn` (default today). */
  fairPrices(params: PriceListParams): Observable<FairPricePage> {
    return this.http.get<FairPricePage>('/v1/fair-prices', { params: fairPriceQuery({ limit: LIST_LIMIT, ...params }) });
  }

  /** pricing.fair_price.view: every ceiling window of one crop, newest first. */
  fairPriceHistory(params: PriceListParams & { cropId: string }): Observable<FairPricePage> {
    return this.http.get<FairPricePage>('/v1/fair-prices/history', { params: fairPriceQuery({ limit: LIST_LIMIT, ...params }) });
  }

  /** pricing.retail_price.view */
  retailPrices(params: PriceListParams): Observable<RetailPricePage> {
    return this.http.get<RetailPricePage>('/v1/retail-prices', { params: fairPriceQuery({ limit: LIST_LIMIT, ...params }) });
  }

  /** pricing.fair_price.bulk_update: a calculation, nothing is stored, so there is no Idempotency-Key. */
  previewCeilings(body: BulkPreviewRequest): Observable<BulkPreviewResponseDto> {
    return this.http.post<BulkPreviewResponseDto>('/v1/fair-prices/bulk/preview', body);
  }

  /** pricing.fair_price.bulk_update (BR-281): all-or-nothing. */
  saveCeilings(body: BulkFairPriceUpsertPayload, key: string): Observable<BulkFairPriceResult> {
    return this.http.post<BulkFairPriceResult>('/v1/fair-prices/bulk', body, { headers: idempotencyHeaders(key) });
  }

  /** pricing.retail_price.set (BR-09): one crop and grade. */
  saveRetailPrice(body: CreateRetailPriceBody, key: string): Observable<RetailPriceDto> {
    return this.http.post<RetailPriceDto>('/v1/retail-prices', body, { headers: idempotencyHeaders(key) });
  }

  /** listing.queue.view_pending: the listings awaiting a decision, newest first. */
  pendingListings(cursor?: string, limit = LIST_LIMIT): Observable<AdminListingPage> {
    return this.http.get<AdminListingPage>('/v1/admin/listings', { params: { status: QUEUE_STATUS, ...fairPriceQuery({ cursor, limit }) } });
  }

  approveListing(id: string, body: ApproveListingBody, key: string): Observable<unknown> {
    return this.http.post<unknown>(listingPath(id, 'approve'), body, { headers: idempotencyHeaders(key) });
  }

  rejectListing(id: string, body: RejectListingBody, key: string): Observable<unknown> {
    return this.http.post<unknown>(listingPath(id, 'reject'), body, { headers: idempotencyHeaders(key) });
  }

  sendCounterOffer(id: string, body: CounterOfferBody, key: string): Observable<unknown> {
    return this.http.post<unknown>(listingPath(id, 'counter-offers'), body, { headers: idempotencyHeaders(key) });
  }

  // ── Pickers ─────────────────────────────────────────────────────────────

  categories(): Observable<{ items: CatalogCategoryDto[] }> {
    return this.http.get<{ items: CatalogCategoryDto[] }>('/v1/catalog/categories');
  }

  /** admin.crop_taxonomy.manage */
  crops(): Observable<CropMasterListDto> {
    return this.http.get<CropMasterListDto>('/v1/admin/crop-master');
  }

  /** warehouse.all.view */
  warehouses(page: number): Observable<WarehousePage> {
    return this.http.get<WarehousePage>('/v1/warehouses', { params: { page, pageSize: LIST_LIMIT } });
  }
}
