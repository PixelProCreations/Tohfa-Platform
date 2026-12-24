/**
 * Customer Details (view `customer_details`, `?id=<uuid>&tab=<tab>`), aligned with the Super Admin
 * mobile screen (Dev: screens/warehouse/customers/CustomerDetailsScreen.tsx, opened through
 * CustomersFlow from CustomersManagementFlow).
 *
 * The profile is GET /admin/customers/{id} (customer.detail.view), fetched by the host so it
 * survives a reload and every drill-down can show the customer's name. The mobile shown is the
 * masked one unless the server sent the full one (BR-92); the e-mail appears only then.
 *
 * Stat tiles open the drill-downs, exactly as mobile wires them (its flow passes onNavigateTo*),
 * not the tabs. Each tab's recent card is the first row of that list (`limit=1`), fetched only
 * when the tab opens. Issues tile, Completed, Cancelled and Open Issues are the dash: the API has
 * no such figure.
 *
 * Quick actions: "New Sale" only with invoice.generate, drawn like the other tiles but with no
 * click handler (mobile does the same: its tile is not wired in the Super Admin flow, see
 * CustomersManagementFlow.tsx ~32-40, because which warehouse a Super Admin sells from is an open
 * product question);
 * "Cash Top-Up" only with wallet.cash_topup.process; "View Issues". No edit / suspend control
 * exists anywhere (customer.profile.edit is not used by mobile).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  type OnChanges,
  Output,
  type SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import type { CursorPage } from '../approvals/approvals.logic';
import { CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent } from './customers-parts.component';
import {
  CASH_TOPUP_PERMISSION,
  CUSTOMER_ISSUES_PERMISSION,
  CUSTOMER_PURCHASES_PERMISSION,
  CUSTOMER_SUPPORT_PERMISSION,
  DETAIL_TABS,
  NEW_SALE_PERMISSION,
  activityRows,
  basicInfoRows,
  errorMessage,
  toCustomerIssueRow,
  toCustomerOrderRow,
  toPurchaseRow,
  toSupportTicketRow,
  type CustomerProfileView,
  type DetailTab,
  type Tone,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { DASH, DETAIL_STRINGS, ERROR_STRINGS, ISSUES_STRINGS, ORDERS_STRINGS, PURCHASES_STRINGS, SUPPORT_STRINGS } from './customers.strings';

/** What the host knows about the profile request. */
export type ProfileState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'notFound' }
  | { kind: 'ready'; profile: CustomerProfileView };

/** The drill-downs this screen opens (host views). */
export type CustomerDrillDown = 'customer_orders' | 'purchase_history' | 'customer_wallet' | 'customer_issues' | 'support_history' | 'cash_topup';

type PreviewTab = 'Orders' | 'Purchases' | 'Issues' | 'Support';

interface PreviewCard {
  code: string;
  badge: { label: string; tone: Tone } | null;
  lines: string[];
}

type PreviewState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'empty' } | { kind: 'ready'; card: PreviewCard };

const PREVIEW_PERMISSION: Readonly<Record<PreviewTab, string>> = {
  Orders: CUSTOMER_PURCHASES_PERMISSION,
  Purchases: CUSTOMER_PURCHASES_PERMISSION,
  Issues: CUSTOMER_ISSUES_PERMISSION,
  Support: CUSTOMER_SUPPORT_PERMISSION,
};

function isPreviewTab(tab: DetailTab): tab is PreviewTab {
  return tab === 'Orders' || tab === 'Purchases' || tab === 'Issues' || tab === 'Support';
}

@Component({
  selector: 'tohfa-customer-detail',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .hero {
        display: flex;
        align-items: center;
        gap: var(--space-16);
        margin-bottom: var(--space-16);
      }

      .avatar {
        width: 54px;
        height: 54px;
        border-radius: var(--r-pill);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-brown);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: var(--fs-section);
        font-weight: var(--fw-xbold);
        flex-shrink: 0;
      }

      .hero-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1 1 auto;
      }

      .hero-name {
        font-size: var(--fs-section);
        font-weight: var(--fw-xbold);
        margin: 0;
      }

      .hero-meta-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .kpi-tile-btn {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: 15px 16px;
        border-radius: var(--r-card);
        border: 1px solid transparent;
        text-align: left;
        font-family: var(--font);
        cursor: pointer;
        transition: transform 0.12s ease, border-color 0.15s ease;
      }

      .kpi-tile-btn:hover {
        transform: translateY(-1px);
      }

      .kpi-tile-btn .cm-kpi-icon {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.8);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .kpi-tile-btn.tone-info { background: #eaf3fd; border-color: #c5defa; }
      .kpi-tile-btn.tone-info .cm-kpi-icon, .kpi-tile-btn.tone-info .cm-kpi-val { color: #1d5fb8; }
      .kpi-tile-btn.tone-ok { background: #e9f8ef; border-color: #c5ebd4; }
      .kpi-tile-btn.tone-ok .cm-kpi-icon, .kpi-tile-btn.tone-ok .cm-kpi-val { color: #167a4b; }
      .kpi-tile-btn.tone-amber { background: #fdf6e9; border-color: #f3dfb8; }
      .kpi-tile-btn.tone-amber .cm-kpi-icon, .kpi-tile-btn.tone-amber .cm-kpi-val { color: #c97420; }
      .kpi-tile-btn.tone-warn { background: #fdeeee; border-color: #f6cbcb; }
      .kpi-tile-btn.tone-warn .cm-kpi-icon, .kpi-tile-btn.tone-warn .cm-kpi-val { color: #b3261e; }

      .tabs-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-10) var(--space-14);
        margin-bottom: var(--space-16);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }

      .detail-body {
        display: grid;
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }

      .detail-side {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
      }

      .section-panel {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }

      .section-panel-head {
        padding: 13px 18px;
        background: #faf6ef;
        border-bottom: var(--border-divider);
      }

      .section-panel-head h2 {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .section-panel ::ng-deep .info-grid {
        border: none;
        border-radius: 0;
      }

      .qa-wrap {
        padding: var(--space-14);
      }

      .qa-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
        gap: var(--space-10);
      }

      .qa-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-6);
        padding: var(--space-14) var(--space-10);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .qa-card .material-symbols-outlined {
        color: var(--tohfa-amber);
        font-size: 22px;
      }

      .qa-card:hover {
        border-color: var(--tohfa-amber);
        background: #fdfaf5;
      }

      .qa-card:focus-visible {
        outline: none;
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      .preview {
        width: 100%;
        max-width: none;
      }

      @media (max-width: 1000px) {
        .detail-body {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="readyProfile()?.name" icon="person" (back)="back.emit()"></tohfa-customer-page-header>

    <ng-container [ngSwitch]="profile.kind">
      <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state
        *ngSwitchCase="'error'"
        kind="error"
        [message]="profileError()"
        (retry)="retryProfile.emit()"
      ></tohfa-customer-state>
      <tohfa-customer-state *ngSwitchCase="'notFound'" kind="empty" icon="person_search" [title]="s.NOT_FOUND"></tohfa-customer-state>

      <ng-container *ngSwitchCase="'ready'">
        <ng-container *ngIf="readyProfile() as c">
          <section class="card hero" [attr.aria-label]="c.name">
            <span class="avatar" aria-hidden="true">{{ c.initials }}</span>
            <div class="hero-text">
              <p class="hero-name">{{ c.name }}</p>
              <div class="hero-meta-row">
                <span>{{ c.code }} · {{ c.mobileText }}</span>
                <span *ngIf="c.email">· {{ c.email }}</span>
              </div>
            </div>
            <span class="badge" [ngClass]="'tone-' + c.statusTone">{{ c.statusLabel }}</span>
          </section>

          <div class="cm-kpi-grid">
            <button type="button" class="kpi-tile-btn tone-info" (click)="open.emit('customer_orders')">
              <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">shopping_bag</span></span>
              <span>
                <span class="cm-kpi-label">{{ s.TILE.orders }}</span>
                <span class="cm-kpi-val">{{ c.ordersText }}</span>
              </span>
            </button>
            <button type="button" class="kpi-tile-btn tone-ok" (click)="open.emit('purchase_history')">
              <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">payments</span></span>
              <span>
                <span class="cm-kpi-label">{{ s.TILE.purchases }}</span>
                <span class="cm-kpi-val">{{ c.lifetimeValueLabel }}</span>
              </span>
            </button>
            <button type="button" class="kpi-tile-btn tone-amber" (click)="open.emit('customer_wallet')">
              <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">account_balance_wallet</span></span>
              <span>
                <span class="cm-kpi-label">{{ s.TILE.wallet }}</span>
                <span class="cm-kpi-val">{{ c.walletBalanceLabel }}</span>
              </span>
            </button>
            <!-- No issue count on the profile (no summary endpoint): the tile stays, with a dash. -->
            <button type="button" class="kpi-tile-btn tone-warn" (click)="open.emit('customer_issues')">
              <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">report_problem</span></span>
              <span>
                <span class="cm-kpi-label">{{ s.TILE.issues }}</span>
                <span class="cm-kpi-val">{{ dash }}</span>
              </span>
            </button>
          </div>

          <div class="tabs-bar" role="tablist" [attr.aria-label]="s.TITLE">
            <button
              *ngFor="let t of tabs"
              type="button"
              role="tab"
              class="chip"
              [class.selected]="tab === t"
              [attr.aria-selected]="tab === t"
              (click)="tabChange.emit(t)"
            >
              {{ s.TAB[t] }}
            </button>
          </div>

          <div *ngIf="tab === 'Overview'" class="detail-body" role="tabpanel">
            <section class="section-panel">
              <div class="section-panel-head">
                <h2>{{ s.BASIC_INFO }}</h2>
              </div>
              <tohfa-info-grid [rows]="basicRows(c)"></tohfa-info-grid>
            </section>

            <div class="detail-side">
              <section class="section-panel">
                <div class="section-panel-head">
                  <h2>{{ s.ACTIVITY }}</h2>
                </div>
                <tohfa-info-grid [rows]="activity(c)"></tohfa-info-grid>
              </section>

              <section class="section-panel">
                <div class="section-panel-head">
                  <h2>{{ s.QUICK_ACTIONS }}</h2>
                </div>
                <div class="qa-wrap">
                  <div class="qa-grid">
                    <!-- Mirrors mobile CustomerDetailsScreen.tsx (~172, ~259): shown with invoice.generate and
                         styled like its siblings, but onNavigateToNewSale is deliberately not wired in the Super
                         Admin flow (CustomersManagementFlow.tsx ~32-40): which warehouse a Super Admin sells
                         from is an open product question. So a tap does nothing, on purpose. -->
                    <button *ngIf="canNewSale" type="button" class="qa-card">
                      <span class="material-symbols-outlined" aria-hidden="true">add_shopping_cart</span>
                      <span>{{ s.NEW_SALE }}</span>
                    </button>
                    <button *ngIf="canCashTopUp" type="button" class="qa-card" (click)="open.emit('cash_topup')">
                      <span class="material-symbols-outlined" aria-hidden="true">payments</span>
                      <span>{{ s.CASH_TOP_UP }}</span>
                    </button>
                    <button type="button" class="qa-card" (click)="open.emit('customer_issues')">
                      <span class="material-symbols-outlined" aria-hidden="true">error</span>
                      <span>{{ s.VIEW_ISSUES }}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <section *ngIf="tab !== 'Overview'" class="preview" role="tabpanel">
            <h2 class="section-heading">{{ previewHeading() }}</h2>

            <ng-container *ngIf="tab === 'Wallet'">
              <button type="button" class="row-card" (click)="open.emit('customer_wallet')">
                <span class="row-meta">{{ s.AVAILABLE_BALANCE }}</span>
                <span class="row-amount">{{ c.walletBalanceLabel }}</span>
              </button>
              <button type="button" class="link-btn" (click)="open.emit('customer_wallet')">{{ s.VIEW_WALLET_SUMMARY }}</button>
            </ng-container>

            <ng-container *ngIf="tab !== 'Wallet'" [ngSwitch]="preview().kind">
              <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
              <tohfa-customer-state
                *ngSwitchCase="'error'"
                kind="error"
                [message]="previewError()"
                (retry)="loadPreview()"
              ></tohfa-customer-state>
              <tohfa-customer-state *ngSwitchCase="'empty'" kind="empty" [title]="previewEmpty()"></tohfa-customer-state>
              <ng-container *ngSwitchCase="'ready'">
                <ng-container *ngIf="previewCard() as card">
                  <button type="button" class="row-card" (click)="openPreviewList()">
                    <span class="row-top">
                      <span class="row-title">{{ card.code }}</span>
                      <span *ngIf="card.badge" class="badge" [ngClass]="'tone-' + card.badge.tone">{{ card.badge.label }}</span>
                    </span>
                    <span *ngFor="let line of card.lines" class="row-meta">{{ line }}</span>
                  </button>
                  <button type="button" class="link-btn" (click)="openPreviewList()">{{ previewLink() }}</button>
                </ng-container>
              </ng-container>
            </ng-container>
          </section>
        </ng-container>
      </ng-container>
    </ng-container>
  `,
})
export class CustomerDetailComponent implements OnChanges {
  private readonly rbac = inject(RbacService);
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  @Input({ required: true }) customerId = '';
  @Input({ required: true }) profile: ProfileState = { kind: 'loading' };
  @Input() tab: DetailTab = 'Overview';
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly retryProfile = new EventEmitter<void>();
  @Output() readonly tabChange = new EventEmitter<DetailTab>();
  @Output() readonly open = new EventEmitter<CustomerDrillDown>();

  readonly s = DETAIL_STRINGS;
  readonly dash = DASH;
  readonly tabs = DETAIL_TABS;
  readonly canNewSale = this.rbac.can(NEW_SALE_PERMISSION);
  readonly canCashTopUp = this.rbac.can(CASH_TOPUP_PERMISSION);

  readonly preview = signal<PreviewState>({ kind: 'loading' });
  private previewKey = '';

  readonly basicRows = basicInfoRows;
  readonly activity = activityRows;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['tab'] !== undefined || changes['customerId'] !== undefined) {
      const key = `${this.customerId}:${this.tab}`;
      if (key !== this.previewKey) {
        this.previewKey = key;
        this.loadPreview();
      }
    }
  }

  readyProfile(): CustomerProfileView | null {
    return this.profile.kind === 'ready' ? this.profile.profile : null;
  }

  profileError(): string {
    return this.profile.kind === 'error' ? this.profile.message : '';
  }

  previewCard(): PreviewCard | null {
    const p = this.preview();
    return p.kind === 'ready' ? p.card : null;
  }

  previewError(): string {
    const p = this.preview();
    return p.kind === 'error' ? p.message : '';
  }

  previewHeading(): string {
    const headings: Record<Exclude<DetailTab, 'Overview'>, string> = {
      Orders: this.s.RECENT_ORDERS,
      Purchases: this.s.RECENT_PURCHASES,
      Wallet: this.s.WALLET,
      Issues: this.s.RECENT_ISSUES,
      Support: this.s.RECENT_SUPPORT,
    };
    return this.tab === 'Overview' ? '' : headings[this.tab];
  }

  previewEmpty(): string {
    const empty: Record<PreviewTab, string> = {
      Orders: ORDERS_STRINGS.EMPTY,
      Purchases: PURCHASES_STRINGS.EMPTY,
      Issues: ISSUES_STRINGS.EMPTY,
      Support: SUPPORT_STRINGS.EMPTY,
    };
    return isPreviewTab(this.tab) ? empty[this.tab] : '';
  }

  previewLink(): string {
    const links: Record<PreviewTab, string> = {
      Orders: this.s.VIEW_ALL_ORDERS,
      Purchases: this.s.VIEW_PURCHASE_HISTORY,
      Issues: this.s.VIEW_ALL_ISSUES,
      Support: this.s.VIEW_ALL_TICKETS,
    };
    return isPreviewTab(this.tab) ? links[this.tab] : '';
  }

  openPreviewList(): void {
    const targets: Record<PreviewTab, CustomerDrillDown> = {
      Orders: 'customer_orders',
      Purchases: 'purchase_history',
      Issues: 'customer_issues',
      Support: 'support_history',
    };
    if (isPreviewTab(this.tab)) this.open.emit(targets[this.tab]);
  }

  /** The first row of the tab's list, as mobile's RecentCard draws it. */
  loadPreview(): void {
    const tab = this.tab;
    const id = this.customerId;
    if (!isPreviewTab(tab) || id === '') return;
    if (!this.rbac.can(PREVIEW_PERMISSION[tab])) {
      // Fail closed: no request without the code; the server would answer 403 anyway.
      this.preview.set({ kind: 'error', message: ERROR_STRINGS['FORBIDDEN']! });
      return;
    }
    this.preview.set({ kind: 'loading' });
    const now = new Date();
    const first = { limit: 1 };
    const card$: Observable<PreviewCard | null> =
      tab === 'Orders'
        ? this.firstOf(this.customers.orders(id, first), (d) => {
            const r = toCustomerOrderRow(d, now);
            return { code: r.orderNumber, badge: { label: r.statusLabel, tone: r.tone }, lines: [r.itemsLabel, r.amountLabel] };
          })
        : tab === 'Purchases'
          ? this.firstOf(this.customers.purchases(id, first), (d) => {
              const r = toPurchaseRow(d, now);
              return { code: r.orderNumber, badge: null, lines: [r.lineLabel, r.qtyDetail, r.amountLabel] };
            })
          : tab === 'Issues'
            ? this.firstOf(this.customers.issues(id, first), (d) => {
                const r = toCustomerIssueRow(d, now);
                return { code: r.reference, badge: { label: r.statusLabel, tone: r.tone }, lines: [r.reason ?? DASH, r.createdLabel] };
              })
            : this.firstOf(this.customers.supportTickets(id, first), (d) => {
                const r = toSupportTicketRow(d, now);
                return { code: r.ticketNumber, badge: { label: r.statusLabel, tone: r.tone }, lines: [r.subject, r.createdLabel] };
              });
    card$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (card) => {
        if (`${id}:${tab}` !== this.previewKey) return;
        this.preview.set(card === null ? { kind: 'empty' } : { kind: 'ready', card });
      },
      error: (err: unknown) => {
        if (`${id}:${tab}` !== this.previewKey) return;
        this.preview.set({ kind: 'error', message: errorMessage(err) });
      },
    });
  }

  private firstOf<D>(page$: Observable<CursorPage<D>>, toCard: (d: D) => PreviewCard): Observable<PreviewCard | null> {
    return page$.pipe(map((page) => (page.items[0] === undefined ? null : toCard(page.items[0]))));
  }
}
