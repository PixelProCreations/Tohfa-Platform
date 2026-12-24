/**
 * Customer Issues (view `customer_issues`) and Issue Detail (view `issue_detail`), aligned with
 * mobile CustomerIssuesScreen / CustomerIssueDetailScreen.
 *
 * GET /admin/customers/{id}/issues (customer.issues.view), cursor paged. An issue is a return
 * request; `reference` is a display label and the id is the key (BR-91h). The three stat tiles are
 * the dash and the category chips are inert ("All" selected), both as on mobile: no API behind them.
 *
 * Issue Detail: mobile draws it from the list row it was opened with, because the API has no
 * single-issue route. The web keeps the issue id in the URL so a reload works, and finds the row by
 * walking the same list's pages. Mobile's "View Return / RMA" button is not drawn: the web's return
 * detail (finance/returns/:id) is still mock data and shows a sample return for unknown ids.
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
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, expand, map, takeWhile, toArray } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import {
  CUSTOMER_ISSUES_PERMISSION,
  errorMessage,
  issueDetailRows,
  toCustomerIssueRow,
  type AdminCustomerIssueDto,
  type CustomerIssueRow,
  type InfoField,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DASH, DETAIL_STRINGS, ERROR_STRINGS, ISSUES_STRINGS } from './customers.strings';

@Component({
  selector: 'tohfa-customer-issues',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="customerName" icon="report" backText="Back to Customer" (back)="back.emit()"></tohfa-customer-page-header>

    <div class="stat-tiles">
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.open }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.inReview }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.resolved }}</span></div>
    </div>
    <!-- Inert, as on mobile: the API has no issue category to filter by. -->
    <div class="chip-row" role="group">
      <button
        *ngFor="let c of s.CATEGORY_TABS; let first = first"
        type="button"
        class="chip"
        [class.selected]="first"
        [attr.aria-pressed]="first"
        [disabled]="!first"
      >
        {{ c }}
      </button>
    </div>

    <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
    <ng-container *ngIf="canView">
      <tohfa-customer-state *ngIf="list.loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!list.loading() && list.error() !== null" kind="error" [message]="list.error()" (retry)="list.load()"></tohfa-customer-state>
      <ng-container *ngIf="!list.loading() && list.error() === null">
        <tohfa-customer-state *ngIf="list.items().length === 0" kind="empty" icon="task_alt" [title]="s.EMPTY"></tohfa-customer-state>
        <div *ngIf="list.items().length > 0" class="row-list">
          <button *ngFor="let i of list.items(); trackBy: trackById" type="button" class="row-card" (click)="select.emit(i.id)">
            <span class="row-top">
              <span class="row-title">{{ i.reference }}</span>
              <span class="badge" [ngClass]="'tone-' + i.tone">{{ i.statusLabel }}</span>
            </span>
            <span *ngIf="i.orderLabel" class="row-meta">{{ i.orderLabel }}</span>
            <span *ngIf="i.reason" class="row-body">{{ i.reason }}</span>
            <span class="row-meta">{{ i.createdLabel }}</span>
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
export class CustomerIssuesComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  readonly canView = inject(RbacService).can(CUSTOMER_ISSUES_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly select = new EventEmitter<string>();

  readonly s = ISSUES_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly dash = DASH;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;

  readonly list = new PagedList<AdminCustomerIssueDto, CustomerIssueRow>(
    (cursor) => this.customers.issues(this.customerId, { cursor }),
    (dto) => toCustomerIssueRow(dto, new Date()),
    (r) => r.id,
    inject(DestroyRef),
  );

  ngOnInit(): void {
    if (this.canView) this.list.load();
  }

  trackById(_: number, r: CustomerIssueRow): string {
    return r.id;
  }
}

type IssueState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'notFound' } | { kind: 'ready'; issue: CustomerIssueRow };

@Component({
  selector: 'tohfa-customer-issue-detail',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.DETAIL_TITLE" [subtitle]="customerName" icon="report" backText="Back to Issues" (back)="back.emit()"></tohfa-customer-page-header>
    <div class="content-narrow">
      <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
      <ng-container *ngIf="canView" [ngSwitch]="state().kind">
        <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="errorText()" (retry)="load()"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'notFound'" kind="empty" icon="search_off" [title]="d.NOT_FOUND"></tohfa-customer-state>
        <ng-container *ngSwitchCase="'ready'">
          <tohfa-info-grid [rows]="rows()"></tohfa-info-grid>
          <h2 class="section-heading">{{ s.DESCRIPTION }}</h2>
          <div class="card"><p class="row-body">{{ reason() }}</p></div>
        </ng-container>
      </ng-container>
    </div>
  `,
})
export class CustomerIssueDetailComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  readonly canView = inject(RbacService).can(CUSTOMER_ISSUES_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input({ required: true }) issueId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly s = ISSUES_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly state = signal<IssueState>({ kind: 'loading' });

  ngOnInit(): void {
    if (this.canView) this.load();
  }

  /** Walks the issue list's pages until the row is found or the list ends (no single-issue route). */
  load(): void {
    this.state.set({ kind: 'loading' });
    const now = new Date();
    this.customers
      .issues(this.customerId)
      .pipe(
        expand((page) =>
          page.page.hasMore && page.page.nextCursor !== null && !page.items.some((i) => i.id === this.issueId)
            ? this.customers.issues(this.customerId, { cursor: page.page.nextCursor })
            : EMPTY,
        ),
        takeWhile((page) => !page.items.some((i) => i.id === this.issueId), true),
        map((page) => page.items.find((i) => i.id === this.issueId)),
        toArray(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (found) => {
          const dto = found.find((f) => f !== undefined);
          this.state.set(dto === undefined ? { kind: 'notFound' } : { kind: 'ready', issue: toCustomerIssueRow(dto, now) });
        },
        error: (err: unknown) => this.state.set({ kind: 'error', message: errorMessage(err) }),
      });
  }

  rows(): InfoField[][] {
    const st = this.state();
    return st.kind === 'ready' ? issueDetailRows(st.issue, this.customerName ?? DASH) : [];
  }

  reason(): string {
    const st = this.state();
    return st.kind === 'ready' ? st.issue.reason ?? DASH : DASH;
  }

  errorText(): string {
    const st = this.state();
    return st.kind === 'error' ? st.message : '';
  }
}
