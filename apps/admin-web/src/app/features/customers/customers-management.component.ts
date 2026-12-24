/**
 * Customers Management host (`/customers?view=…`). The Super Admin mobile module is the source of
 * truth (Dev: apps/mobile/src/roles/admin/screens/customers-management/CustomersManagementFlow.tsx
 * plus the shared customer flow screens/warehouse/customers/CustomersFlow.tsx it opens): hub ->
 * Customer Directory -> Add Customer; hub -> GST & Business -> GST & Business Details; hub ->
 * Support Tickets (central inbox) -> Support Detail; and the customer detail with its drill-downs,
 * wallet and cash top-up.
 *
 * This component only maps the URL to a screen and owns the one profile read every customer screen
 * shares (GET /admin/customers/{id}, customer.detail.view), so any customer screen survives a reload.
 * Query parameters:
 *   view     the screen (CustomersView)
 *   id       the customer uuid (customer screens and `gst_detail`)
 *   tab      the detail tab, carried so "back" returns to it
 *   origin   where the customer was opened from: hub | directory | inbox. `inbox` means the central
 *            support inbox opened Support Detail directly; its back goes there.
 *   issue / ticket / txn   the issue, support ticket or wallet transaction uuid
 *   src      `wallet` when the cash top-up was opened from the wallet (its exit returns there)
 *
 * Support paths (both mobile's): hub -> Support Tickets (`support_inbox`) -> support_detail
 * (origin=inbox), and detail -> Support tab -> "View All Support Tickets" -> support_history ->
 * support_detail. Each Back is one step. GST: hub -> `gst_business` -> `gst_detail` (id); a GST card
 * opens GST & Business Details, never the customer profile, as on mobile.
 *
 * History: a forward step pushes a browser history entry that records where it came from; every
 * in-page back arrow pops the history when its target is that entry, else replaces the current
 * entry (customers.logic "Browser history"). So the arrow and the browser's Back always agree and
 * never push duplicate entries or loop. Detail tab switches replace the entry (mobile tabs are not
 * a stack step).
 *
 * Mobile's order detail and RMA links are not wired: the web has no order detail screen and its
 * return detail is mock data (see customer-orders / customer-issues). New Sale is unchanged (a later phase).
 */
import { CommonModule, Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type Params } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerAddComponent } from './customer-add.component';
import { CustomerCashTopupComponent } from './customer-cash-topup.component';
import { CustomerDetailComponent, type CustomerDrillDown, type ProfileState } from './customer-detail.component';
import { CustomerDirectoryComponent } from './customer-directory.component';
import { CustomerGstBusinessComponent } from './customer-gst-business.component';
import { CustomerGstDetailComponent } from './customer-gst-detail.component';
import { CustomerIssueDetailComponent, CustomerIssuesComponent } from './customer-issues.component';
import { CustomerOrdersComponent } from './customer-orders.component';
import { CustomerPurchasesComponent } from './customer-purchases.component';
import { CustomerSupportDetailComponent, CustomerSupportHistoryComponent } from './customer-support.component';
import { CustomerSupportInboxComponent } from './customer-support-inbox.component';
import { CustomerWalletComponent, CustomerWalletTxnComponent } from './customer-wallet.component';
import { CustomersHubComponent, type HubNavigation } from './customers-hub.component';
import { CustomerStateComponent } from './customers-parts.component';
import {
  CUSTOMER_DETAIL_PERMISSION,
  customerDetailBack,
  errorMessage,
  forwardHistoryState,
  isPreviousEntry,
  parseOrigin,
  replaceHistoryState,
  parseDetailTab,
  supportDetailBack,
  toCustomerProfile,
  uuidParam,
  type AdminCustomerListItemDto,
  type CreateAdminCustomerResponseDto,
  type CustomerOrigin,
  type CustomerProfileView,
  type DetailTab,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { DETAIL_STRINGS, ERROR_STRINGS } from './customers.strings';
import { gstDetailBack } from './gst-business.logic';
import type { SupportInboxRow } from './support-inbox.logic';

export type CustomersView =
  | 'dashboard'
  | 'customer_list'
  | 'add_customer'
  /** GST & Business list (mobile GstBusinessScreen). */
  | 'gst_business'
  /** GST & Business Details (mobile GstBusinessDetailScreen); `id` is the customer uuid. */
  | 'gst_detail'
  /** Separate Edit screen for GST & Business Details (`id` is the customer uuid). */
  | 'gst_edit'
  /** Central customer support inbox (mobile CustomerSupportInboxScreen, BR-328). */
  | 'support_inbox'
  | 'customer_details'
  | 'customer_orders'
  | 'purchase_history'
  | 'customer_issues'
  | 'issue_detail'
  | 'support_history'
  | 'support_detail'
  | 'customer_wallet'
  | 'wallet_txn'
  | 'cash_topup';

const LIST_VIEWS: readonly CustomersView[] = ['dashboard', 'customer_list', 'add_customer', 'gst_business', 'gst_detail', 'gst_edit', 'support_inbox'];
const CUSTOMER_VIEWS: readonly CustomersView[] = [
  'customer_details',
  'customer_orders',
  'purchase_history',
  'customer_issues',
  'issue_detail',
  'support_history',
  'support_detail',
  'customer_wallet',
  'wallet_txn',
  'cash_topup',
];

@Component({
  selector: 'tohfa-customers-management',
  standalone: true,
  imports: [
    CommonModule,
    CustomersHubComponent,
    CustomerDirectoryComponent,
    CustomerGstBusinessComponent,
    CustomerGstDetailComponent,
    CustomerSupportInboxComponent,
    CustomerAddComponent,
    CustomerDetailComponent,
    CustomerOrdersComponent,
    CustomerPurchasesComponent,
    CustomerIssuesComponent,
    CustomerIssueDetailComponent,
    CustomerSupportHistoryComponent,
    CustomerSupportDetailComponent,
    CustomerWalletComponent,
    CustomerWalletTxnComponent,
    CustomerCashTopupComponent,
    CustomerStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: block; width: 100%; }'],
  template: `
    <ng-container [ngSwitch]="view()">
      <tohfa-customers-hub
        *ngSwitchCase="'dashboard'"
        [fromDashboard]="fromDashboard()"
        (navigate)="onHubNavigate($event)"
        (backToDashboard)="backToDashboard()"
        (selectCustomer)="openCustomer($event.id, 'hub')"
      ></tohfa-customers-hub>

      <tohfa-customer-directory
        *ngSwitchCase="'customer_list'"
        (back)="goBack({ view: 'dashboard' })"
        (addCustomer)="go({ view: 'add_customer', origin: 'directory' })"
        (selectCustomer)="onDirectorySelect($event)"
      ></tohfa-customer-directory>

      <tohfa-customer-gst-business
        *ngSwitchCase="'gst_business'"
        (back)="goBack({ view: 'dashboard' })"
        (selectBusiness)="go({ view: 'gst_detail', id: $event })"
      ></tohfa-customer-gst-business>

      <tohfa-customer-gst-detail
        *ngSwitchCase="'gst_detail'"
        [customerId]="gstCustomerId()"
        mode="view"
        [justSaved]="gstJustSaved()"
        (edit)="go({ view: 'gst_edit', id: gstCustomerId() })"
        (back)="goBack(gstBack)"
      ></tohfa-customer-gst-detail>

      <tohfa-customer-gst-detail
        *ngSwitchCase="'gst_edit'"
        [customerId]="gstCustomerId()"
        mode="edit"
        (savedDone)="onGstSaved()"
        (back)="goBack({ view: 'gst_detail', id: gstCustomerId() })"
      ></tohfa-customer-gst-detail>

      <tohfa-customer-support-inbox
        *ngSwitchCase="'support_inbox'"
        (back)="goBack({ view: 'dashboard' })"
        (select)="openInboxTicket($event)"
      ></tohfa-customer-support-inbox>

      <tohfa-customer-add
        *ngSwitchCase="'add_customer'"
        (cancel)="leaveAddCustomer()"
        (created)="onCreated($event)"
      ></tohfa-customer-add>

      <tohfa-customer-detail
        *ngSwitchCase="'customer_details'"
        [customerId]="id()"
        [profile]="profile()"
        [tab]="tab()"
        (back)="leaveDetail()"
        (retryProfile)="loadProfile(id())"
        (tabChange)="switchTab($event)"
        (open)="onDrillDown($event)"
      ></tohfa-customer-detail>

      <tohfa-customer-orders
        *ngSwitchCase="'customer_orders'"
        [customerId]="id()"
        [customerName]="customerName()"
        (back)="backToCustomer('customer_details')"
      ></tohfa-customer-orders>

      <tohfa-customer-purchases
        *ngSwitchCase="'purchase_history'"
        [customerId]="id()"
        [customerName]="customerName()"
        (back)="backToCustomer('customer_details')"
      ></tohfa-customer-purchases>

      <tohfa-customer-issues
        *ngSwitchCase="'customer_issues'"
        [customerId]="id()"
        [customerName]="customerName()"
        (back)="backToCustomer('customer_details')"
        (select)="toCustomer('issue_detail', { issue: $event })"
      ></tohfa-customer-issues>

      <ng-container *ngSwitchCase="'issue_detail'">
        <tohfa-customer-issue-detail
          *ngIf="param('issue') as issueId; else missing"
          [customerId]="id()"
          [issueId]="issueId"
          [customerName]="customerName()"
          (back)="backToCustomer('customer_issues')"
        ></tohfa-customer-issue-detail>
      </ng-container>

      <tohfa-customer-support-history
        *ngSwitchCase="'support_history'"
        [customerId]="id()"
        [customerName]="customerName()"
        (back)="leaveSupportHistory()"
        (select)="toCustomer('support_detail', { ticket: $event })"
      ></tohfa-customer-support-history>

      <ng-container *ngSwitchCase="'support_detail'">
        <tohfa-customer-support-detail
          *ngIf="param('ticket') as ticketId; else missing"
          [customerId]="id()"
          [ticketId]="ticketId"
          [customerName]="customerName()"
          (back)="leaveSupportDetail()"
        ></tohfa-customer-support-detail>
      </ng-container>

      <tohfa-customer-wallet
        *ngSwitchCase="'customer_wallet'"
        [customerId]="id()"
        [customer]="readyProfile()"
        (back)="backToCustomer('customer_details')"
        (cashTopUp)="toCustomer('cash_topup', { src: 'wallet' })"
        (openTransaction)="toCustomer('wallet_txn', { txn: $event })"
      ></tohfa-customer-wallet>

      <ng-container *ngSwitchCase="'wallet_txn'">
        <tohfa-customer-wallet-txn
          *ngIf="param('txn') as txnId; else missing"
          [customerId]="id()"
          [txnId]="txnId"
          [customerName]="customerName()"
          (back)="backToCustomer('customer_wallet')"
        ></tohfa-customer-wallet-txn>
      </ng-container>

      <tohfa-customer-cash-topup
        *ngSwitchCase="'cash_topup'"
        [customerId]="id()"
        [customer]="readyProfile()"
        (exit)="leaveTopUp()"
        (done)="leaveTopUp()"
        (checkWallet)="toCustomer('customer_wallet')"
        (viewTransaction)="toCustomer('wallet_txn', { txn: $event })"
      ></tohfa-customer-cash-topup>
    </ng-container>

    <ng-template #missing>
      <tohfa-customer-state kind="empty" icon="search_off" [title]="notFound"></tohfa-customer-state>
    </ng-template>
  `,
})
export class CustomersManagementComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly customers = inject(CustomersService);
  private readonly canViewDetail = inject(RbacService).can(CUSTOMER_DETAIL_PERMISSION);

  readonly notFound = DETAIL_STRINGS.NOT_FOUND;
  readonly view = signal<CustomersView>('dashboard');
  readonly fromDashboard = signal(false);
  readonly gstBack = gstDetailBack();
  readonly id = signal('');
  readonly tab = signal<DetailTab>('Overview');
  readonly profile = signal<ProfileState>({ kind: 'loading' });
  private params: Params = {};
  private profileFor: string | null = null;
  private profileSub: Subscription | undefined;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.profileSub?.unsubscribe());
    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.params = params;
      this.fromDashboard.set(params['from'] === 'dashboard');
      const requested = params['view'] as CustomersView | undefined;
      const view = requested !== undefined && [...LIST_VIEWS, ...CUSTOMER_VIEWS].includes(requested) ? requested : 'dashboard';
      this.view.set(view);
      this.tab.set(parseDetailTab(params['tab']));
      if (CUSTOMER_VIEWS.includes(view)) {
        const id = uuidParam(params['id']);
        this.id.set(id ?? '');
        if (id === undefined) {
          // A missing or non-uuid id is "Customer not found", never a request (mobile customerIdParam).
          this.profileFor = null;
          this.profile.set({ kind: 'notFound' });
          if (view !== 'customer_details') this.go({ view: 'customer_details', id: params['id'] }, true);
        } else if (id !== this.profileFor) {
          this.loadProfile(id);
        }
      }
    });
  }

  /** GET /admin/customers/{id}, shared by every customer screen. */
  loadProfile(id: string): void {
    this.profileFor = id;
    this.profileSub?.unsubscribe();
    if (!this.canViewDetail) {
      // Fail closed: without the code nothing is requested (the server would answer 403).
      this.profile.set({ kind: 'error', message: ERROR_STRINGS['FORBIDDEN']! });
      return;
    }
    this.profile.set({ kind: 'loading' });
    this.profileSub = this.customers.get(id).subscribe({
      next: (dto) => this.profile.set({ kind: 'ready', profile: toCustomerProfile(dto, new Date()) }),
      error: (err: unknown) => {
        const notFound = (err as { problem?: { code?: unknown } } | null)?.problem?.code === 'NOT_FOUND';
        this.profile.set(notFound ? { kind: 'notFound' } : { kind: 'error', message: errorMessage(err) });
      },
    });
  }

  readyProfile(): CustomerProfileView | null {
    const p = this.profile();
    return p.kind === 'ready' ? p.profile : null;
  }

  customerName(): string | null {
    return this.readyProfile()?.name ?? null;
  }

  param(key: string): string | undefined {
    return uuidParam(this.params[key]);
  }

  /** The GST detail's customer: a uuid, else '' (the screen says "Customer not found", no request). */
  gstCustomerId(): string {
    return uuidParam(this.params['id']) ?? '';
  }

  gstJustSaved(): boolean {
    return this.params['saved'] === '1';
  }

  onGstSaved(): void {
    this.go({ view: 'gst_detail', id: this.gstCustomerId(), saved: '1' }, true);
  }

  // ─── Navigation ────────────────────────────────────────────────────────────

  /**
   * The full query of a screen: `from=dashboard` is carried everywhere it was set; the hub keeps an
   * explicit `view=dashboard` so the sidebar can highlight it (a bare /customers is the hub too).
   */
  private target(queryParams: Params): Params {
    const keepDashboard = this.fromDashboard() ? { from: 'dashboard' } : {};
    return queryParams['view'] === 'dashboard' ? { view: 'dashboard', ...keepDashboard } : { ...queryParams, ...keepDashboard };
  }

  /** A forward step: pushes a history entry that records the screen it was taken from. */
  go(queryParams: Params, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.target(queryParams),
      replaceUrl,
      state: replaceUrl ? replaceHistoryState(this.location.getState()) : forwardHistoryState(this.params),
    });
  }

  /**
   * An in-page back arrow. When the previous history entry is exactly the target this IS the
   * browser's Back (pop); otherwise (a reload, a deep link) the current entry is replaced, so the
   * browser's Back never walks into the screen just left and no duplicate entry is pushed.
   */
  goBack(queryParams: Params): void {
    if (isPreviousEntry(this.location.getState(), this.target(queryParams))) this.location.back();
    else this.go(queryParams, true);
  }

  private customerParams(view: CustomersView, extra: Params): Params {
    const origin = parseOrigin(this.params['origin']);
    return { view, id: this.id(), tab: this.tab(), ...(origin === undefined ? {} : { origin }), ...extra };
  }

  /** A customer screen for the customer in focus, keeping its origin and detail tab. */
  toCustomer(view: CustomersView, extra: Params = {}): void {
    this.go(this.customerParams(view, extra));
  }

  /** Back to a customer screen for the customer in focus. */
  backToCustomer(view: CustomersView, extra: Params = {}): void {
    this.goBack(this.customerParams(view, extra));
  }

  /** Mobile's detail tabs are not stack steps: switching one replaces the entry. */
  switchTab(tab: DetailTab): void {
    this.go(this.customerParams('customer_details', { tab }), true);
  }

  backToDashboard(): void {
    void this.router.navigate(['/dashboard']);
  }

  onHubNavigate(target: HubNavigation): void {
    if (target === 'add_customer') {
      this.go({ view: 'add_customer', origin: 'hub' });
      return;
    }
    this.go({ view: target });
  }

  leaveAddCustomer(): void {
    const origin = parseOrigin(this.params['origin']);
    this.goBack(origin === 'hub' ? { view: 'dashboard' } : { view: 'customer_list' });
  }

  openCustomer(id: string, origin: CustomerOrigin, tab: DetailTab = 'Overview'): void {
    this.go({ view: 'customer_details', id, origin, tab });
  }

  onDirectorySelect(row: AdminCustomerListItemDto): void {
    this.openCustomer(row.id, 'directory');
  }

  /** BR-328: an inbox row opens Support Detail for that ticket's customer; its Back returns to the inbox. */
  openInboxTicket(row: SupportInboxRow): void {
    this.go({ view: 'support_detail', id: row.customerId, ticket: row.id, origin: 'inbox', tab: 'Support' });
  }

  /**
   * Mobile opens the new customer's detail; its own GET supplies the profile. The detail replaces the
   * finished Add form in the history, so Back never returns to a form that was already submitted.
   */
  onCreated(res: CreateAdminCustomerResponseDto): void {
    this.go({ view: 'customer_details', id: res.id, origin: 'directory', tab: 'Overview' }, true);
  }

  /** Back from the detail returns to where it was opened from (mobile detailOrigin). */
  leaveDetail(): void {
    this.goBack(customerDetailBack(parseOrigin(this.params['origin'])));
  }

  /** Support History is reached only from the detail's Support tab, so its Back returns there. */
  leaveSupportHistory(): void {
    this.backToCustomer('customer_details');
  }

  /** Support Detail goes back to the inbox it was opened from, otherwise to the customer's Support History. */
  leaveSupportDetail(): void {
    const target = supportDetailBack(parseOrigin(this.params['origin']));
    if (target.view === 'support_inbox') this.goBack(target);
    else this.backToCustomer('support_history');
  }

  onDrillDown(target: CustomerDrillDown): void {
    this.toCustomer(target);
  }

  leaveTopUp(): void {
    this.backToCustomer(this.params['src'] === 'wallet' ? 'customer_wallet' : 'customer_details');
  }
}
