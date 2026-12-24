/**
 * Support History (view `support_history`) and Support Detail (view `support_detail`), aligned with
 * mobile SupportHistoryScreen / CustomerSupportDetailScreen.
 *
 *   GET /admin/customers/{id}/support-tickets?cursor&limit   customer.support_history.view (BR-97)
 *   GET /admin/customers/{id}/support-tickets/{ticketId}     customer.support_history.view (BR-97)
 *
 * Support Detail also carries mobile's BR-329 "Assigned to" row and Assignment card, and its BR-97
 * reply composer (Dev: CustomerSupportDetailScreen.tsx):
 *   PATCH /admin/customers/{id}/support-tickets/{ticketId}/assign   support.ticket.manage_any
 *   GET   /admin/accounts?role&status=ACTIVE&limit=100               (the picker; SA + TA accounts)
 *   POST  /admin/customers/{id}/support-tickets/{ticketId}/replies  customer.support_history.view
 *                                                                   AND support.ticket.respond
 * Neither write moves money (no Idempotency-Key); each button is disabled while its request is in
 * flight so a double click cannot send it twice. No status change exists, as on mobile.
 * Farmer-identifying text arrives already redacted by the server (BR-97, BR-16).
 *
 * The TOTAL / OPEN / RESOLVED tiles are the dash (no ticket summary endpoint); search narrows what
 * is loaded. The Activity section draws mobile's four pending steps above the real thread.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  type OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import {
  CUSTOMER_SUPPORT_PERMISSION,
  SUPPORT_ACTIVITY_STEPS,
  errorMessage,
  filterTickets,
  supportInfoRows,
  supportResolutionRows,
  toSupportTicketDetail,
  toSupportTicketRow,
  type AdminCustomerSupportTicketDto,
  type SupportTicketDetailView,
  type SupportTicketRow,
} from './customers.logic';
import { CustomersService } from './customers.service';
import {
  ASYNC_STRINGS,
  DASH,
  DETAIL_STRINGS,
  ERROR_STRINGS,
  SUPPORT_ASSIGN_STRINGS,
  SUPPORT_INBOX_STRINGS,
  SUPPORT_STRINGS,
} from './customers.strings';
import {
  REPLY_MAX_LENGTH,
  SUPPORT_ASSIGN_PERMISSION,
  canAssignTicket,
  canReplyToTicket,
  supportActionError,
  supportReplyBody,
  type AssignableAdmin,
} from './support-inbox.logic';

@Component({
  selector: 'tohfa-customer-support-history',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="customerName" icon="support_agent" backText="Back to Customer" (back)="back.emit()"></tohfa-customer-page-header>

    <div class="stat-tiles">
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.total }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.open }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.resolved }}</span></div>
    </div>
    <div class="toolbar">
      <label class="search-box">
        <span class="sr-only">{{ s.SEARCH_PLACEHOLDER }}</span>
        <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
        <input type="search" class="search-input" [placeholder]="s.SEARCH_PLACEHOLDER" [value]="query()" (input)="query.set($any($event.target).value)" autocomplete="off" />
      </label>
    </div>

    <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
    <ng-container *ngIf="canView">
      <tohfa-customer-state *ngIf="list.loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!list.loading() && list.error() !== null" kind="error" [message]="list.error()" (retry)="list.load()"></tohfa-customer-state>
      <ng-container *ngIf="!list.loading() && list.error() === null">
        <tohfa-customer-state
          *ngIf="rows().length === 0"
          kind="empty"
          icon="support_agent"
          [title]="list.items().length === 0 ? s.EMPTY : d.EMPTY_FILTERED"
        ></tohfa-customer-state>
        <div *ngIf="rows().length > 0" class="row-list">
          <button *ngFor="let t of rows(); trackBy: trackById" type="button" class="row-card" (click)="select.emit(t.id)">
            <span class="row-title">{{ t.ticketNumber }}</span>
            <span class="row-body">{{ t.subjectLine }}</span>
            <span class="row-top">
              <span class="row-meta">{{ t.createdLabel }}</span>
              <span class="badge" [ngClass]="'tone-' + t.tone">{{ t.statusLabel }}</span>
            </span>
          </button>
        </div>
        <div *ngIf="list.hasMore()" class="load-more">
          <button type="button" class="btn btn-outline" [disabled]="list.loadingMore()" (click)="list.loadMore()">
            {{ list.loadingMore() ? a.LOADING : d.LOAD_MORE }}
          </button>
        </div>
        <p *ngIf="list.loadMoreError() !== null" class="inline-error" role="alert">{{ list.loadMoreError() }}</p>
      </ng-container>
    </ng-container>
  `,
})
export class CustomerSupportHistoryComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  readonly canView = inject(RbacService).can(CUSTOMER_SUPPORT_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly select = new EventEmitter<string>();

  readonly s = SUPPORT_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly dash = DASH;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly query = signal('');

  readonly list = new PagedList<AdminCustomerSupportTicketDto, SupportTicketRow>(
    (cursor) => this.customers.supportTickets(this.customerId, { cursor }),
    (dto) => toSupportTicketRow(dto, new Date()),
    (r) => r.id,
    inject(DestroyRef),
  );
  readonly rows = computed(() => filterTickets(this.list.items(), this.query()));

  ngOnInit(): void {
    if (this.canView) this.list.load();
  }

  trackById(_: number, r: SupportTicketRow): string {
    return r.id;
  }
}

type TicketState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; detail: SupportTicketDetailView };

@Component({
  selector: 'tohfa-customer-support-detail',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .timeline {
        list-style: none;
        margin: 0 0 var(--space-12);
        padding: var(--space-14) var(--space-16);
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
      }

      .timeline li {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .step-dot {
        width: 12px;
        height: 12px;
        border-radius: var(--r-pill);
        border: 2px solid var(--tohfa-muted);
        flex-shrink: 0;
      }

      .thread {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }

      .message.staff {
        border-left: 3px solid var(--tohfa-amber);
      }

      .message-body {
        margin: var(--space-4) 0 0;
        white-space: pre-wrap;
      }

      .marker {
        display: flex;
        align-items: center;
        gap: var(--space-4);
      }

      .marker .material-symbols-outlined {
        font-size: 16px;
      }

      .action-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        margin-bottom: var(--space-12);
      }

      .action-buttons {
        display: flex;
        gap: var(--space-10);
      }

      .action-buttons .btn {
        flex: 1 1 0;
        min-height: 44px;
      }

      .picker {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }

      .picker-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
        min-height: 44px;
        padding: var(--space-8) var(--space-4);
        background: none;
        border: 0;
        border-bottom: 1px solid var(--tohfa-divider);
        font-family: var(--font);
        font-size: var(--fs-cell);
        color: var(--tohfa-ink);
        text-align: left;
        cursor: pointer;
      }

      .picker-row:disabled {
        cursor: default;
        color: var(--tohfa-slate);
      }

      .picker-row:not(:disabled):hover,
      .picker-row:focus-visible {
        background: var(--tohfa-page);
      }

      .reply-input {
        min-height: 96px;
        padding: var(--space-10) var(--space-12);
        border: var(--border-input);
        border-radius: var(--tohfa-radius-input);
        font-family: var(--font);
        font-size: var(--fs-input);
        color: var(--tohfa-ink);
        resize: vertical;
      }

      .reply-input:focus {
        outline: none;
        border-color: var(--tohfa-amber);
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      .result {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .result.failed {
        color: var(--err);
        font-weight: var(--fw-semi);
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header [title]="s.DETAIL_TITLE" [subtitle]="customerName" icon="support_agent" backText="Back" (back)="back.emit()"></tohfa-customer-page-header>
    <div class="content-narrow">
      <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
      <ng-container *ngIf="canView" [ngSwitch]="state().kind">
        <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="errorText()" (retry)="load()"></tohfa-customer-state>
        <ng-container *ngSwitchCase="'ready'">
          <ng-container *ngIf="detail() as t">
            <tohfa-info-grid [rows]="infoRows(t)"></tohfa-info-grid>

            <ng-container *ngIf="canManageAssignment">
              <h2 class="section-heading">{{ asg.HEADING }}</h2>
              <div *ngIf="canAssign(t)" class="card action-card">
                <div class="action-buttons">
                  <button
                    type="button"
                    class="btn btn-primary"
                    [disabled]="assignPending()"
                    [attr.aria-expanded]="picking()"
                    (click)="togglePicker()"
                  >
                    {{ picking() ? asg.CANCEL : t.assignee === null ? asg.ASSIGN : asg.REASSIGN }}
                  </button>
                  <button *ngIf="t.assignee !== null" type="button" class="btn btn-outline" [disabled]="assignPending()" (click)="assign(null)">
                    {{ asg.UNASSIGN }}
                  </button>
                </div>

                <div *ngIf="picking()">
                  <p class="row-title">{{ asg.PICK_TITLE }}</p>
                  <p *ngIf="adminsState() === 'loading'" class="result" role="status">{{ asg.LOADING_ADMINS }}</p>
                  <p *ngIf="adminsState() === 'error'" class="result failed" role="alert">{{ adminsError() }}</p>
                  <p *ngIf="adminsState() === 'ready' && admins().length === 0" class="result">{{ asg.NO_ADMINS }}</p>
                  <ul *ngIf="adminsState() === 'ready' && admins().length > 0" class="picker">
                    <li *ngFor="let admin of admins(); trackBy: trackAdmin">
                      <button
                        type="button"
                        class="picker-row"
                        [disabled]="assignPending() || admin.id === t.assignee?.id"
                        [attr.aria-current]="admin.id === t.assignee?.id ? 'true' : null"
                        (click)="assign(admin.id)"
                      >
                        <span>{{ admin.name }}</span>
                        <span *ngIf="admin.id === t.assignee?.id" class="row-meta">{{ asg.CURRENT }}</span>
                      </button>
                    </li>
                  </ul>
                </div>

                <p *ngIf="assignPending()" class="result" role="status">{{ asg.SAVING }}</p>
                <p *ngIf="assignSaved() && assignError() === null && !assignPending()" class="result" role="status">{{ asg.SAVED }}</p>
                <p *ngIf="assignError() !== null && !assignPending()" class="result failed" role="alert">{{ assignError() }}</p>
              </div>
              <p *ngIf="!canAssign(t)" class="result">{{ asg.CLOSED }}</p>
            </ng-container>

            <h2 class="section-heading">{{ s.DESCRIPTION }}</h2>
            <div class="card"><p class="row-body message-body">{{ t.description === '' ? dash : t.description }}</p></div>

            <h2 class="section-heading">{{ s.ACTIVITY }}</h2>
            <ol class="card timeline">
              <li *ngFor="let step of steps"><span class="step-dot" aria-hidden="true"></span>{{ step }}</li>
            </ol>
            <tohfa-customer-state *ngIf="t.messages.length === 0" kind="empty" icon="forum" [title]="s.NO_MESSAGES"></tohfa-customer-state>
            <div *ngIf="t.messages.length > 0" class="thread">
              <article *ngFor="let m of t.messages" class="card message" [class.staff]="!m.fromCustomer">
                <span class="row-top">
                  <span class="row-title">{{ m.senderLabel }}</span>
                  <span class="row-meta">{{ m.atLabel }}</span>
                </span>
                <p class="row-body message-body">{{ m.body }}</p>
                <span *ngIf="m.isInternal" class="row-meta marker">
                  <span class="material-symbols-outlined" aria-hidden="true">lock</span>{{ s.INTERNAL_NOTE }}
                </span>
                <span *ngIf="m.redacted" class="row-meta marker">
                  <span class="material-symbols-outlined" aria-hidden="true">visibility_off</span>{{ s.REDACTED }}
                </span>
                <span *ngIf="m.hasAttachment" class="row-meta marker">
                  <span class="material-symbols-outlined" aria-hidden="true">attach_file</span>{{ s.ATTACHMENT }}
                </span>
              </article>
            </div>

            <ng-container *ngIf="canRespond">
              <h2 class="section-heading">{{ inbox.REPLY_HEADING }}</h2>
              <div *ngIf="canReply(t)" class="card action-card">
                <label class="sr-only" for="support-reply">{{ inbox.REPLY_HEADING }}</label>
                <textarea
                  id="support-reply"
                  class="reply-input"
                  [placeholder]="inbox.REPLY_PLACEHOLDER"
                  [value]="replyText()"
                  [attr.maxlength]="replyMax"
                  (input)="onReplyInput($any($event.target).value)"
                ></textarea>
                <div class="action-buttons">
                  <button type="button" class="btn btn-primary" [disabled]="!replyEnabled()" (click)="sendReply()">
                    {{ replyPending() ? inbox.REPLY_SENDING : inbox.REPLY_SEND }}
                  </button>
                </div>
                <p *ngIf="replySent() && replyError() === null" class="result" role="status">{{ inbox.REPLY_SENT }}</p>
                <p *ngIf="replyError() !== null && !replyPending()" class="result failed" role="alert">{{ replyError() }}</p>
              </div>
              <p *ngIf="!canReply(t)" class="result">{{ inbox.REPLY_CLOSED }}</p>
            </ng-container>

            <h2 class="section-heading">{{ s.RESOLUTION }}</h2>
            <tohfa-info-grid [rows]="resolutionRows(t)"></tohfa-info-grid>
          </ng-container>
        </ng-container>
      </ng-container>
    </div>
  `,
})
export class CustomerSupportDetailComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly rbac = inject(RbacService);
  readonly canView = this.rbac.can(CUSTOMER_SUPPORT_PERMISSION);
  /** BR-329: the Assignment section (mobile canAssignTicket(can, 'open')). */
  readonly canManageAssignment = this.rbac.can(SUPPORT_ASSIGN_PERMISSION);
  /** BR-97d: the reply section (mobile canReplyToTicket(can, true)). */
  readonly canRespond = canReplyToTicket((code) => this.rbac.can(code), true);

  @Input({ required: true }) customerId = '';
  @Input({ required: true }) ticketId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly s = SUPPORT_STRINGS;
  readonly asg = SUPPORT_ASSIGN_STRINGS;
  readonly inbox = SUPPORT_INBOX_STRINGS;
  readonly dash = DASH;
  readonly steps = SUPPORT_ACTIVITY_STEPS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly replyMax = REPLY_MAX_LENGTH;
  readonly state = signal<TicketState>({ kind: 'loading' });

  readonly picking = signal(false);
  readonly adminsState = signal<'idle' | 'loading' | 'error' | 'ready'>('idle');
  readonly admins = signal<AssignableAdmin[]>([]);
  readonly adminsError = signal('');
  readonly assignPending = signal(false);
  readonly assignSaved = signal(false);
  readonly assignError = signal<string | null>(null);

  readonly replyText = signal('');
  readonly replyPending = signal(false);
  readonly replySent = signal(false);
  readonly replyError = signal<string | null>(null);
  readonly replyEnabled = computed(() => !this.replyPending() && supportReplyBody(this.replyText()) !== null);

  private loadSub: Subscription | undefined;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.loadSub?.unsubscribe());
    if (this.canView) this.load();
  }

  canAssign(t: SupportTicketDetailView): boolean {
    return canAssignTicket((code) => this.rbac.can(code), t.status);
  }

  canReply(t: SupportTicketDetailView): boolean {
    return canReplyToTicket((code) => this.rbac.can(code), t.canReply);
  }

  togglePicker(): void {
    const open = !this.picking();
    this.picking.set(open);
    // The picker list is loaded once, on first open (mobile loads it only for an assigner).
    if (open && (this.adminsState() === 'idle' || this.adminsState() === 'error')) this.loadAdmins();
  }

  private loadAdmins(): void {
    this.adminsState.set('loading');
    this.customers
      .assignableAdmins()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (admins) => {
          this.admins.set(admins);
          this.adminsState.set('ready');
        },
        error: (err: unknown) => {
          this.adminsError.set(supportActionError(this.asg.ADMINS_FAILED, err));
          this.adminsState.set('error');
        },
      });
  }

  /** Assign to an admin, or un-assign with null; the thread is re-read so every field is current. */
  assign(assignedToUserId: string | null): void {
    if (this.assignPending()) return;
    this.assignPending.set(true);
    this.assignSaved.set(false);
    this.assignError.set(null);
    this.customers
      .assignTicket(this.customerId, this.ticketId, assignedToUserId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.assignPending.set(false);
          this.picking.set(false);
          this.assignSaved.set(true);
          this.state.set({ kind: 'ready', detail: toSupportTicketDetail(dto, new Date()) });
        },
        error: (err: unknown) => {
          this.assignPending.set(false);
          this.assignError.set(supportActionError(this.asg.FAILED, err));
        },
      });
  }

  onReplyInput(value: string): void {
    this.replyText.set(value);
    this.replySent.set(false);
  }

  /** Sends the trimmed text only; on success the box clears and the thread is re-read. */
  sendReply(): void {
    const body = supportReplyBody(this.replyText());
    if (body === null || this.replyPending()) return;
    this.replyPending.set(true);
    this.replyError.set(null);
    this.customers
      .replyToTicket(this.customerId, this.ticketId, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.replyPending.set(false);
          this.replyText.set('');
          this.replySent.set(true);
          this.load(false);
        },
        error: (err: unknown) => {
          this.replyPending.set(false);
          this.replyError.set(supportActionError(this.inbox.REPLY_FAILED, err));
        },
      });
  }

  trackAdmin(_: number, a: AssignableAdmin): string {
    return a.id;
  }

  /** With `showLoading` false the current thread stays on screen while it is re-read after a reply. */
  load(showLoading = true): void {
    if (showLoading) this.state.set({ kind: 'loading' });
    this.loadSub?.unsubscribe();
    this.loadSub = this.customers
      .supportTicket(this.customerId, this.ticketId)
      .subscribe({
        next: (dto) => this.state.set({ kind: 'ready', detail: toSupportTicketDetail(dto, new Date()) }),
        error: (err: unknown) => this.state.set({ kind: 'error', message: errorMessage(err) }),
      });
  }

  detail(): SupportTicketDetailView | null {
    const st = this.state();
    return st.kind === 'ready' ? st.detail : null;
  }

  errorText(): string {
    const st = this.state();
    return st.kind === 'error' ? st.message : '';
  }

  infoRows(t: SupportTicketDetailView) {
    return supportInfoRows(t, this.customerName ?? DASH);
  }

  readonly resolutionRows = supportResolutionRows;
}
