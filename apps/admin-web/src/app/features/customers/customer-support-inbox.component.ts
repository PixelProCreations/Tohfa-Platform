/**
 * Customer Support inbox (view `support_inbox`), ported from the Super Admin mobile screen (Dev:
 * apps/mobile/src/roles/admin/screens/warehouse/customers/CustomerSupportInboxScreen.tsx, BR-328 /
 * BR-329). Every support ticket of every customer the caller can see, newest first, in one list,
 * so an admin does not have to open each customer's Support tab.
 *
 *   GET /admin/customers/support-tickets?status&assignee=me|unassigned&cursor&limit
 *                                                    customer.support_history.view
 *
 * Who sees what is the server's (BR-91). The status and assignee chips are the server's filters;
 * the search box narrows the rows already loaded. A row opens Support Detail for that ticket's
 * customer (origin `inbox`, so its Back returns here). Rows carry no contact field (BR-92).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, type OnInit, Output, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DETAIL_STRINGS, ERROR_STRINGS, SUPPORT_INBOX_STRINGS } from './customers.strings';
import {
  SUPPORT_INBOX_ASSIGNEE_FILTERS,
  SUPPORT_INBOX_STATUS_FILTERS,
  canOpenSupportInbox,
  filterInboxRows,
  supportInboxParams,
  toSupportInboxRow,
  type AdminCustomerSupportInboxItemDto,
  type SupportInboxAssigneeFilter,
  type SupportInboxFilter,
  type SupportInboxRow,
} from './support-inbox.logic';

@Component({
  selector: 'tohfa-customer-support-inbox',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .filter-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-12) var(--space-14);
        margin-bottom: var(--space-16);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }

      .filter-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
      }

      .ticket-code {
        font-family: monospace;
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header
      [title]="s.TITLE"
      [subtitle]="s.SUBTITLE"
      icon="support_agent"
      backText="Back to Customers"
      (back)="back.emit()"
    >
      <button type="button" class="btn btn-outline" (click)="list.load()">
        <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
        <span>Refresh</span>
      </button>
    </tohfa-customer-page-header>

    <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>

    <ng-container *ngIf="canView">
      <div class="cm-kpi-grid" *ngIf="!list.loading() && list.error() === null">
        <div class="cm-kpi tone-amber">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">support_agent</span></span>
          <span>
            <span class="cm-kpi-label">Loaded Tickets</span>
            <span class="cm-kpi-val">{{ rows().length }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-warn">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">mark_email_unread</span></span>
          <span>
            <span class="cm-kpi-label">Open</span>
            <span class="cm-kpi-val">{{ countTone('danger') + countTone('warning') }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-info">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">pending</span></span>
          <span>
            <span class="cm-kpi-label">In Progress</span>
            <span class="cm-kpi-val">{{ countTone('info') }}</span>
          </span>
        </div>
        <div class="cm-kpi tone-ok">
          <span class="cm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">task_alt</span></span>
          <span>
            <span class="cm-kpi-label">Resolved / Closed</span>
            <span class="cm-kpi-val">{{ countTone('success') + countTone('neutral') }}</span>
          </span>
        </div>
      </div>

      <div class="filter-bar">
        <div class="chip-row" role="group" [attr.aria-label]="statusGroupLabel">
          <button
            *ngFor="let f of statusFilters"
            type="button"
            class="chip"
            [class.selected]="filter() === f.value"
            [attr.aria-pressed]="filter() === f.value"
            (click)="setFilter(f.value)"
          >
            {{ f.label }}
          </button>
        </div>

        <div class="filter-controls">
          <select
            class="cm-select"
            [attr.aria-label]="assigneeGroupLabel"
            [value]="assignee()"
            (change)="setAssignee($any($event.target).value)"
          >
            <option *ngFor="let f of assigneeFilters" [value]="f.value">Assignee: {{ f.label }}</option>
          </select>

          <label class="search-box" style="min-width: 240px;">
            <span class="sr-only">{{ s.SEARCH_PLACEHOLDER }}</span>
            <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
            <input
              type="search"
              class="search-input"
              [placeholder]="s.SEARCH_PLACEHOLDER"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              autocomplete="off"
            />
          </label>
        </div>
      </div>

      <tohfa-customer-state *ngIf="list.loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!list.loading() && list.error() !== null" kind="error" [message]="list.error()" (retry)="list.load()"></tohfa-customer-state>

      <ng-container *ngIf="!list.loading() && list.error() === null">
        <tohfa-customer-state
          *ngIf="rows().length === 0"
          kind="empty"
          icon="support_agent"
          [title]="list.items().length === 0 ? s.EMPTY : s.EMPTY_FILTERED"
        ></tohfa-customer-state>

        <div *ngIf="rows().length > 0" class="cm-table-card">
          <div class="cm-table-scroll">
            <table class="cm-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Customer</th>
                  <th>Subject</th>
                  <th>Assignee</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th style="text-align: right;">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let r of rows(); trackBy: trackById">
                  <td><span class="ticket-code">{{ r.ticketNumber }}</span></td>
                  <td style="font-weight: var(--fw-bold);">{{ r.customerName }}</td>
                  <td>{{ r.subjectLine }}</td>
                  <td style="color: var(--tohfa-slate);">{{ r.assigneeLine }}</td>
                  <td style="color: var(--tohfa-slate); white-space: nowrap;">{{ r.createdLabel }} · {{ r.messageCountLabel }}</td>
                  <td><span class="badge" [ngClass]="'tone-' + r.tone">{{ r.statusLabel }}</span></td>
                  <td style="text-align: right;">
                    <button type="button" class="cm-action-btn" (click)="select.emit(r)">
                      <span>Open</span>
                      <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">arrow_forward</span>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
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
export class CustomerSupportInboxComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly rbac = inject(RbacService);

  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly select = new EventEmitter<SupportInboxRow>();

  readonly s = SUPPORT_INBOX_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly statusFilters = SUPPORT_INBOX_STATUS_FILTERS;
  readonly assigneeFilters = SUPPORT_INBOX_ASSIGNEE_FILTERS;
  readonly statusGroupLabel = SUPPORT_INBOX_STATUS_FILTERS.map((f) => f.label).join(' / ');
  readonly assigneeGroupLabel = SUPPORT_INBOX_ASSIGNEE_FILTERS.map((f) => f.label).join(' / ');
  readonly canView = canOpenSupportInbox((code) => this.rbac.can(code));

  readonly query = signal('');
  readonly filter = signal<SupportInboxFilter>('all');
  readonly assignee = signal<SupportInboxAssigneeFilter>('any');

  readonly list = new PagedList<AdminCustomerSupportInboxItemDto, SupportInboxRow>(
    (cursor) => this.customers.supportInbox(supportInboxParams(this.filter(), this.assignee(), cursor)),
    (dto) => toSupportInboxRow(dto, new Date()),
    (r) => r.id,
    inject(DestroyRef),
  );
  readonly rows = computed(() => filterInboxRows(this.list.items(), this.query()));

  ngOnInit(): void {
    if (this.canView) this.list.load();
  }

  setFilter(next: SupportInboxFilter): void {
    if (next === this.filter()) return;
    this.filter.set(next);
    this.list.load();
  }

  setAssignee(next: SupportInboxAssigneeFilter): void {
    if (next === this.assignee()) return;
    this.assignee.set(next);
    this.list.load();
  }

  countTone(tone: SupportInboxRow['tone']): number {
    return this.rows().filter((r) => r.tone === tone).length;
  }

  trackById(_: number, r: SupportInboxRow): string {
    return r.id;
  }
}
