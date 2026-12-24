/**
 * Customers Management API, wired exactly as the Super Admin mobile module does (Dev:
 * apps/mobile/src/roles/admin/api/customers.ts and api/warehouseList.ts). Every path and query is
 * declared in docs/openapi.yaml:
 *
 *   GET  /admin/customers   q, sort, segment, gstRecord, cursor, limit   customer.list.view (BR-91, BR-92, BR-98, BR-323)
 *   GET  /admin/customers/dashboard   period                 customer.list.view     (hub cards and trend)
 *   POST /admin/customers   CreateAdminCustomerRequest      customer.record.create (BR-160)
 *   PATCH /admin/customers/{id}   changed GST/business keys  customer.profile.edit (+ customer.gst_details.manage
 *                                                           for gstin / registeredBusinessName / gstRegisteredAddress, BR-323)
 *   GET  /warehouses        isActive=true, page, pageSize    warehouse.all.view     (Add form, top-up picker)
 *
 * Customer detail flow (mobile api/customers.ts, every route read-only):
 *   GET  /admin/customers/{id}                             customer.detail.view           (BR-91, BR-92)
 *   GET  /admin/customers/{id}/orders      cursor, limit   customer.purchase_history.view (BR-91g, BR-90)
 *   GET  /admin/customers/{id}/purchases   cursor, limit   customer.purchase_history.view (BR-91g, BR-90)
 *   GET  /admin/customers/{id}/wallet                      customer.wallet.view           (BR-93)
 *   GET  /admin/customers/{id}/wallet/transactions         customer.wallet.view           (BR-93)
 *   GET  /admin/customers/{id}/wallet/transactions/{txnId} customer.wallet.view           (BR-93d)
 *   GET  /admin/customers/{id}/issues      cursor, limit   customer.issues.view           (BR-91h)
 *   GET  /admin/customers/{id}/support-tickets             customer.support_history.view  (BR-97)
 *   GET  /admin/customers/{id}/support-tickets/{ticketId}  customer.support_history.view  (BR-97)
 *
 * Support inbox, reply and assignment (mobile api/customers.ts, BR-328 / BR-97 / BR-329):
 *   GET   /admin/customers/support-tickets   status, assignee, cursor, limit   customer.support_history.view
 *   POST  /admin/customers/{id}/support-tickets/{ticketId}/replies  {message}
 *                                            customer.support_history.view AND support.ticket.respond
 *   PATCH /admin/customers/{id}/support-tickets/{ticketId}/assign   {assignedToUserId}
 *                                            support.ticket.manage_any
 *   GET   /admin/accounts   role, status=ACTIVE, limit=100 (once per eligible role)   admin.staff.list_view
 * None of these moves money, so none carries an Idempotency-Key; the screens disable the button
 * while a write is in flight so a double click cannot send it twice.
 *
 * Money (mobile api/wallet.ts):
 *   POST /admin/wallets/{id}/cash-topup  Idempotency-Key   wallet.cash_topup.process + .fiscal_tag (BR-18, BR-19, BR-30)
 *
 * No warehouseId is ever sent to the customer list: scope is the server's (BR-91, BR-30).
 *
 * POST carries no Idempotency-Key: the spec defines none for this route (it moves no money), and
 * a replay is answered 409 because the mobile number is unique, which is the correct outcome.
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor. Mapping lives in
 * customers.logic.ts so it is unit-tested without Angular.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, type Observable } from 'rxjs';
import {
  WAREHOUSE_LIST_MAX_PAGE_SIZE,
  listAllWarehouses,
  type CursorPage,
  type OffsetPage,
  type WarehouseDto,
} from '../approvals/approvals.logic';
import { parseCustomerDashboard, parseCustomerListPage, type AdminCustomerDashboardDto, type PeriodKey } from './customers.logic';
import {
  assignableAdminsParams,
  toAssignableAdmins,
  type AdminAccountListItemDto,
  type AdminCustomerSupportInboxItemDto,
  type AssignableAdmin,
  type SupportInboxParams,
} from './support-inbox.logic';
import type {
  AdminCustomerDetailDto,
  AdminCustomerIssueDto,
  AdminCustomerOrderDto,
  AdminCustomerPurchaseDto,
  AdminCustomerSupportTicketDetailDto,
  AdminCustomerSupportTicketDto,
  AdminCustomerWalletSummaryDto,
  CashTopupBody,
  CustomerPageParams,
  WalletTransactionDto,
  CreateAdminCustomerBody,
  CreateAdminCustomerResponseDto,
  CustomerListPage,
  ListCustomersParams,
  AdminCustomerSupportMessageDto,
  UpdateAdminCustomerBody,
} from './customers.logic';

const BASE = '/v1/admin/customers';

function customerPath(customerId: string): string {
  return `${BASE}/${encodeURIComponent(customerId)}`;
}

/** Only cursor and limit: a sub-resource takes nothing else (no warehouseId, BR-30). */
function pageParams(params: CustomerPageParams): HttpParams {
  let p = new HttpParams();
  if (params.cursor !== undefined) p = p.set('cursor', params.cursor);
  if (params.limit !== undefined) p = p.set('limit', String(params.limit));
  return p;
}

@Injectable({ providedIn: 'root' })
export class CustomersService {
  private readonly http = inject(HttpClient);

  /**
   * A cursor page of the visible customers plus the summary of the whole visible set (BR-91e).
   * A body that is not that shape errors (hub/directory show Retry), never an empty "0" page.
   */
  list(params: ListCustomersParams = {}): Observable<CustomerListPage> {
    let p = new HttpParams();
    if (params.q !== undefined) p = p.set('q', params.q);
    if (params.cursor !== undefined) p = p.set('cursor', params.cursor);
    if (params.limit !== undefined) p = p.set('limit', String(params.limit));
    if (params.sort !== undefined) p = p.set('sort', params.sort);
    if (params.segment !== undefined) p = p.set('segment', params.segment);
    if (params.gstRecord !== undefined) p = p.set('gstRecord', params.gstRecord);
    return this.http.get<unknown>(BASE, { params: p }).pipe(
      map((body) => {
        const page = parseCustomerListPage(body);
        if (page === undefined) throw new Error('Malformed customer list response');
        return page;
      }),
    );
  }

  /** The hub's six cards and the registrations trend for a period; a malformed body errors (Retry). */
  dashboard(period: PeriodKey): Observable<AdminCustomerDashboardDto> {
    return this.http.get<unknown>(`${BASE}/dashboard`, { params: new HttpParams().set('period', period) }).pipe(
      map((body) => {
        const dto = parseCustomerDashboard(body);
        if (dto === undefined) throw new Error('Malformed customer dashboard response');
        return dto;
      }),
    );
  }

  /** BR-323: only the changed GST & business keys (gst-business.logic buildPatchBody); 200 with the detail. */
  update(customerId: string, body: UpdateAdminCustomerBody): Observable<AdminCustomerDetailDto> {
    return this.http.patch<AdminCustomerDetailDto>(customerPath(customerId), body);
  }

  /** 201 with the new customer; 409 when the mobile already belongs to a customer or admin. */
  create(body: CreateAdminCustomerBody): Observable<CreateAdminCustomerResponseDto> {
    return this.http.post<CreateAdminCustomerResponseDto>(BASE, body);
  }

  /** Every active warehouse for the preferred-warehouse picker (mobile useWarehouseOptions activeOnly). */
  listActiveWarehouses(): Observable<WarehouseDto[]> {
    return listAllWarehouses((page) =>
      this.http.get<OffsetPage<WarehouseDto>>('/v1/warehouses', {
        params: new HttpParams()
          .set('isActive', 'true')
          .set('page', String(page))
          .set('pageSize', String(WAREHOUSE_LIST_MAX_PAGE_SIZE)),
      }),
    );
  }

  /** One customer; 404 outside the caller's scope (BR-91c). */
  get(customerId: string): Observable<AdminCustomerDetailDto> {
    return this.http.get<AdminCustomerDetailDto>(customerPath(customerId));
  }

  orders(customerId: string, params: CustomerPageParams = {}): Observable<CursorPage<AdminCustomerOrderDto>> {
    return this.http.get<CursorPage<AdminCustomerOrderDto>>(`${customerPath(customerId)}/orders`, { params: pageParams(params) });
  }

  purchases(customerId: string, params: CustomerPageParams = {}): Observable<CursorPage<AdminCustomerPurchaseDto>> {
    return this.http.get<CursorPage<AdminCustomerPurchaseDto>>(`${customerPath(customerId)}/purchases`, { params: pageParams(params) });
  }

  wallet(customerId: string): Observable<AdminCustomerWalletSummaryDto> {
    return this.http.get<AdminCustomerWalletSummaryDto>(`${customerPath(customerId)}/wallet`);
  }

  walletTransactions(customerId: string, params: CustomerPageParams = {}): Observable<CursorPage<WalletTransactionDto>> {
    return this.http.get<CursorPage<WalletTransactionDto>>(`${customerPath(customerId)}/wallet/transactions`, {
      params: pageParams(params),
    });
  }

  /** 404 when the row belongs to another customer's wallet (BR-93d). */
  walletTransaction(customerId: string, txnId: string): Observable<WalletTransactionDto> {
    return this.http.get<WalletTransactionDto>(`${customerPath(customerId)}/wallet/transactions/${encodeURIComponent(txnId)}`);
  }

  issues(customerId: string, params: CustomerPageParams = {}): Observable<CursorPage<AdminCustomerIssueDto>> {
    return this.http.get<CursorPage<AdminCustomerIssueDto>>(`${customerPath(customerId)}/issues`, { params: pageParams(params) });
  }

  supportTickets(customerId: string, params: CustomerPageParams = {}): Observable<CursorPage<AdminCustomerSupportTicketDto>> {
    return this.http.get<CursorPage<AdminCustomerSupportTicketDto>>(`${customerPath(customerId)}/support-tickets`, {
      params: pageParams(params),
    });
  }

  /** The ticket and its thread, oldest first. */
  supportTicket(customerId: string, ticketId: string): Observable<AdminCustomerSupportTicketDetailDto> {
    return this.http.get<AdminCustomerSupportTicketDetailDto>(
      `${customerPath(customerId)}/support-tickets/${encodeURIComponent(ticketId)}`,
    );
  }

  /** BR-328: every support ticket of every customer the caller can see, newest first. */
  supportInbox(params: SupportInboxParams): Observable<CursorPage<AdminCustomerSupportInboxItemDto>> {
    let p = new HttpParams();
    if (params.status !== undefined) p = p.set('status', params.status);
    if (params.assignee !== undefined) p = p.set('assignee', params.assignee);
    if (params.cursor !== undefined) p = p.set('cursor', params.cursor);
    if (params.limit !== undefined) p = p.set('limit', String(params.limit));
    return this.http.get<CursorPage<AdminCustomerSupportInboxItemDto>>(`${BASE}/support-tickets`, { params: p });
  }

  /** BR-97: a staff reply; the body is the trimmed message only (support-inbox.logic supportReplyBody). */
  replyToTicket(customerId: string, ticketId: string, body: { message: string }): Observable<AdminCustomerSupportMessageDto> {
    return this.http.post<AdminCustomerSupportMessageDto>(
      `${customerPath(customerId)}/support-tickets/${encodeURIComponent(ticketId)}/replies`,
      { message: body.message },
    );
  }

  /** BR-329: assign to an admin's user id, or un-assign with null; 200 with the ticket detail. */
  assignTicket(customerId: string, ticketId: string, assignedToUserId: string | null): Observable<AdminCustomerSupportTicketDetailDto> {
    return this.http.patch<AdminCustomerSupportTicketDetailDto>(
      `${customerPath(customerId)}/support-tickets/${encodeURIComponent(ticketId)}/assign`,
      { assignedToUserId },
    );
  }

  /** BR-329: the picker list, ACTIVE SUPER_ADMIN and TOHFA_ADMIN accounts merged and sorted by name. */
  assignableAdmins(): Observable<AssignableAdmin[]> {
    const queries = assignableAdminsParams();
    return forkJoin(
      queries.map((q) =>
        this.http.get<{ items: AdminAccountListItemDto[] }>('/v1/admin/accounts', {
          params: new HttpParams().set('role', q.role).set('status', q.status).set('limit', String(q.limit)),
        }),
      ),
    ).pipe(
      // A row answered for `role=X` holds X even when its `roleCode` names another of its roles.
      map((pages) => toAssignableAdmins(pages.flatMap((page, i) => (page.items ?? []).map((a) => ({ ...a, roles: [...(a.roles ?? []), queries[i]!.role] }))))),
    );
  }

  /**
   * Credit the wallet with cash taken at the counter; resolves to the server's ledger row (201).
   * Moves money, so it never leaves without an Idempotency-Key (root CLAUDE.md §2.4, BR-18d); the
   * caller reuses one key for every retry of the same body (customers.logic createIdempotencyKeys).
   */
  cashTopup(customerId: string, body: CashTopupBody, idempotencyKey: string): Observable<WalletTransactionDto> {
    if (idempotencyKey.trim() === '') throw new Error('A cash top-up must carry an Idempotency-Key');
    const payload: CashTopupBody = { amount: body.amount, warehouseId: body.warehouseId, fiscalCashTag: body.fiscalCashTag };
    return this.http.post<WalletTransactionDto>(`/v1/admin/wallets/${encodeURIComponent(customerId)}/cash-topup`, payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }
}
