/**
 * Farmers Management → Farmer Applications (design SA-M3-S016). Also served at `/approvals`.
 *
 * Wired to listFarmerApplications (GET /v1/admin/farmer-applications, `farmer.application.list_pending`)
 * through AdminFarmerApplicationsService.listQuery, following the final Super Admin mobile flow
 * (Dev: screens/registration/AdminPendingApplicationsScreen.tsx + applications/applicationLogic.ts).
 * Pure mapping lives in farmer-applications.logic.ts.
 *
 *   - Status / zone / search filter on the server (`status`, `zoneId`, `q`); paging is the API's
 *     cursor, so the footer offers "Load more" instead of numbered pages (there is no total).
 *   - Document status has no API parameter: it narrows only the rows already loaded, and says so.
 *   - Drafts are never listed (mobile pendingRows). AUDIT is not a filter: audit is a separate flow
 *     (owner decision 2026-11-25).
 *   - The design's KPI cards are not drawn: the API has no count/summary for applications, and a
 *     count of the loaded page would be a wrong number presented as a total.
 *
 * The client-side filtering here is for convenience only; scope is enforced by the API.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { FarmersService } from '../farmers/farmers.service';
import { FARMER_APPLICATIONS_LIST_STRINGS as S } from './farmer-applications-list.strings';
import {
  APPLICATION_PERMISSIONS,
  LIST_STATUS_FILTERS,
  appendApplications,
  applicationsCsv,
  applicationErrorMessage,
  listQuery,
  statusBadge,
  toApplicationRow,
  visibleApplications,
  type ApplicationListDto,
  type ApplicationRowVm,
  type DocumentStatus,
  type StatusBadge,
  type Tone,
} from './farmer-applications.logic';
import { AdminFarmerApplicationsService } from './farmer-applications.service';
import type { ApplicationStatus } from '@tohfa/shared-types';

interface WorkflowStep {
  label: string;
  description: string;
  icon: string;
  tone: Tone;
}

/** Search waits for the admin to stop typing before asking the server. */
const SEARCH_DEBOUNCE_MS = 300;

@Component({
  selector: 'tohfa-farmer-applications-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-18);
        text-align: center;
        color: var(--tohfa-slate);
      }
      .state.error {
        color: var(--err);
      }
      .state-title {
        margin: 0;
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }
      .doc-note {
        flex-basis: 100%;
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .inline-error {
        margin: 0;
        color: var(--err);
        font-size: var(--fs-dense);
      }
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-18);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .back-link {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        min-height: 36px;
        margin-bottom: var(--space-10);
        padding: 4px 12px;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-pill);
        background: var(--tohfa-surface);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-link:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .back-link:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      /* ---------- Page header ---------- */
      .page-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-16);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .tohfa-btn-secondary {
        color: var(--tohfa-ink);
      }

      /* ---------- KPI row ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: var(--space-14);
      }
      .kpi-top {
        display: flex;
        align-items: center;
        gap: var(--space-8);
      }
      .kpi-card .tohfa-kpi-label {
        font-size: var(--fs-dense);
        color: var(--tohfa-ink);
      }
      .kpi-card .tohfa-kpi-val {
        margin: var(--space-14) 0 var(--space-4);
      }
      .kpi-icon {
        font-size: var(--icon-kpi-chip);
      }

      /* Tone colours: text-only (KPI icons) and tinted circles (workflow). */
      .fg-success {
        color: var(--ok);
      }
      .fg-warning {
        color: var(--warn);
      }
      .fg-danger {
        color: var(--err);
      }
      .fg-info {
        color: var(--info);
      }
      .fg-purple {
        color: var(--purple);
      }
      .fg-neutral {
        color: var(--neutral-status);
      }
      .bg-success {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .bg-warning {
        background: var(--warn-bg);
        color: var(--warn);
      }
      .bg-danger {
        background: var(--err-bg);
        color: var(--err);
      }
      .bg-info {
        background: var(--info-bg);
        color: var(--info);
      }
      .bg-purple {
        background: var(--purple-bg);
        color: var(--purple);
      }
      .bg-neutral {
        background: var(--neutral-status-bg);
        color: var(--neutral-status);
      }

      /* ---------- Filters ---------- */
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
      }
      .search {
        position: relative;
        flex: 1 1 260px;
      }
      .search .icon {
        position: absolute;
        left: var(--space-14);
        top: 50%;
        transform: translateY(-50%);
        color: var(--tohfa-muted);
        font-size: var(--icon-input);
        pointer-events: none;
      }
      .search .tohfa-input {
        padding: var(--space-10) var(--space-14) var(--space-10) 38px;
        border-radius: var(--r-md);
      }
      .filter-pill {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-10) var(--space-12) var(--space-10) var(--space-14);
        background: var(--tohfa-surface);
        border: var(--border-input);
        border-radius: var(--r-md);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .filter-pill:focus-within {
        border-color: var(--tohfa-amber);
        box-shadow: var(--tohfa-focus-ring);
      }
      .filter-pill select {
        appearance: none;
        border: none;
        background: transparent;
        font: inherit;
        color: inherit;
        padding: 0;
        outline: none;
        cursor: inherit;
      }
      .filter-pill .icon {
        font-size: var(--icon-chevron);
        color: var(--tohfa-slate);
      }
      .reset {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        color: var(--tohfa-ink);
      }
      .reset .icon {
        font-size: var(--icon-chevron);
      }

      /* ---------- Table cells ---------- */
      .strong {
        font-weight: var(--fw-bold);
      }
      .pill {
        gap: var(--space-4);
      }
      .pill .icon {
        font-size: var(--fs-cell);
      }
      .review {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        color: var(--tohfa-ink);
        font-weight: var(--fw-bold);
        text-decoration: none;
        border-radius: var(--r-xs);
      }
      .review .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-slate);
      }
      .review:hover,
      .review:hover .icon {
        color: var(--tohfa-amber);
      }
      .review:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      /* One frame around the shared table (rows) plus this component's footer. */
      .table-wrap {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }
      .table-wrap ::ng-deep .table-card {
        border: none;
        border-radius: 0;
      }
      /* Footer + pager: same look as shared/data-table. */
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-16);
        border-top: var(--border-divider);
        background: var(--tohfa-surface);
      }
      .range {
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .pager {
        display: flex;
        align-items: center;
        gap: var(--space-6);
      }
      .pager .gap {
        color: var(--tohfa-muted);
        font-size: var(--fs-dense);
      }
      .pager button {
        box-sizing: border-box;
        min-width: 30px;
        height: 30px;
        padding: 0 var(--space-12);
        line-height: 1;
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-medium);
        cursor: pointer;
      }
      .pager button:hover:not([disabled]):not(.active) {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
      }
      .pager button.active {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
        font-weight: var(--fw-bold);
      }
      .pager button[disabled] {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .pager button:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      /* ---------- Workflow card ---------- */
      .wf-title {
        display: flex;
        align-items: center;
        gap: var(--space-6);
        margin: 0 0 var(--space-18);
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .wf-title .icon {
        font-size: var(--icon-chevron);
        color: var(--tohfa-slate);
      }
      .workflow {
        display: flex;
        align-items: flex-start;
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .wf-step {
        flex: 1 1 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-6);
        text-align: center;
        min-width: 0;
      }
      .wf-circle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: var(--r-circle);
        margin-bottom: var(--space-4);
      }
      .wf-circle .icon {
        font-size: var(--icon-nav);
      }
      .wf-label {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .wf-desc {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .wf-arrow {
        flex: 0 0 auto;
        padding-top: var(--space-8);
        color: var(--tohfa-muted);
      }
      .wf-arrow .icon {
        font-size: var(--icon-chevron);
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .workflow {
          flex-wrap: wrap;
          row-gap: var(--space-18);
        }
        .wf-step {
          flex: 0 0 22%;
        }
        .wf-arrow {
          display: none;
        }
      }
      @media (max-width: 640px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .page-header {
          flex-direction: column;
        }
        .wf-step {
          flex: 0 0 45%;
        }
      }
    `,
  ],
  template: `
    <!-- Page header -->
    <header class="page-header">
      <div>
        <a class="back-link" routerLink="/farmers">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK }}
        </a>
        <h1 class="page-title">{{ S.TITLE }}</h1>
      </div>
      <button type="button" class="tohfa-btn tohfa-btn-secondary" [disabled]="rows().length === 0" (click)="exportCsv()">
        <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.BTN_EXPORT }}
      </button>
    </header>

    <section class="tohfa-card state error" role="alert" *ngIf="!canList">
      <p class="state-title">{{ S.DENIED }}</p>
    </section>

    <ng-container *ngIf="canList">
      <!-- Filters -->
      <section class="tohfa-card filters">
        <label class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <input
            class="tohfa-input"
            type="search"
            maxlength="100"
            [placeholder]="S.SEARCH_PLACEHOLDER"
            [attr.aria-label]="S.SEARCH_PLACEHOLDER"
            [ngModel]="search()"
            (ngModelChange)="onSearch($event)"
          />
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_APPLICATION_STATUS }}</span>
          <select [ngModel]="status()" (ngModelChange)="setStatus($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option *ngFor="let s of statusOptions" [value]="s.value">{{ s.label }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_DOCUMENT_STATUS }}</span>
          <select [ngModel]="docStatus()" (ngModelChange)="setDocStatus($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option value="COMPLETE">{{ S.DOC_COMPLETE }}</option>
            <option value="INCOMPLETE">{{ S.DOC_INCOMPLETE }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <label class="filter-pill">
          <span>{{ S.FILTER_ZONE }}</span>
          <select [ngModel]="zoneId()" (ngModelChange)="setZone($event)">
            <option value="">{{ S.FILTER_ALL }}</option>
            <option *ngFor="let z of zones()" [value]="z.id">{{ z.name }}</option>
          </select>
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </label>

        <button type="button" class="tohfa-btn tohfa-btn-secondary reset" (click)="resetFilters()">
          <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.BTN_RESET }}
        </button>
        <p class="doc-note" *ngIf="docStatus() !== ''">{{ S.DOC_FILTER_NOTE }}</p>
      </section>

      <div class="tohfa-card state" role="status" *ngIf="loading()">{{ S.LOADING }}</div>

      <div class="tohfa-card state error" role="alert" *ngIf="!loading() && error() !== null">
        <p class="state-title">{{ S.ERROR_TITLE }}</p>
        <p>{{ error() }}</p>
        <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="reload()">{{ S.RETRY }}</button>
      </div>

      <!-- Applications table. The shared table renders the loaded rows; the footer below pages by cursor. -->
      <div class="table-wrap" *ngIf="!loading() && error() === null">
        <tohfa-data-table
          [columns]="columns"
          [rows]="rows()"
          [total]="rows().length"
          [page]="1"
          [pageSize]="rows().length || 1"
          [emptyMessage]="emptyMessage()"
        >
          <ng-template tohfaCell="applicationCode" let-row>
            <span class="strong">{{ row.applicationCode }}</span>
          </ng-template>
          <ng-template tohfaCell="submittedAt" let-row>{{ row.submittedAt ? (row.submittedAt | date: 'dd MMM yyyy' : 'UTC') : S.DASH }}</ng-template>
          <ng-template tohfaCell="documentStatus" let-row>
            <span *ngIf="row.documentStatus === null">{{ S.DASH }}</span>
            <span
              *ngIf="row.documentStatus !== null"
              class="tohfa-badge pill"
              [class.tohfa-badge-success]="row.documentStatus === 'COMPLETE'"
              [class.tohfa-badge-danger]="row.documentStatus !== 'COMPLETE'"
            >
              <span class="material-symbols-outlined icon" aria-hidden="true">{{
                row.documentStatus === 'COMPLETE' ? 'check_circle' : 'cancel'
              }}</span
              >{{ row.documentStatus === 'COMPLETE' ? S.DOC_COMPLETE : S.DOC_INCOMPLETE }}
            </span>
          </ng-template>
          <ng-template tohfaCell="status" let-row>
            <span class="tohfa-badge tohfa-badge-{{ badge(row).tone }} pill">
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ badge(row).icon }}</span
              >{{ badge(row).label }}
            </span>
          </ng-template>
          <ng-template tohfaCell="actions" let-row>
            <a class="review" *ngIf="canView" [routerLink]="['/farmer-applications', row.id]">
              <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.ACTION_REVIEW }}
            </a>
          </ng-template>
        </tohfa-data-table>

        <div class="footer" *ngIf="rows().length > 0 || hasMore()">
          <span class="range">{{ S.showingLoaded(rows().length, hasMore()) }}</span>
          <div class="pager">
            <p class="inline-error" role="alert" *ngIf="loadMoreError() !== null">{{ loadMoreError() }}</p>
            <button type="button" *ngIf="hasMore()" [disabled]="loadingMore()" (click)="loadMore()">
              {{ loadingMore() ? S.LOADING_MORE : S.LOAD_MORE }}
            </button>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- Workflow (static, informational): the BR-214 timeline. -->
    <section class="tohfa-card">
      <h2 class="wf-title">
        {{ S.WORKFLOW_TITLE }}
        <span class="material-symbols-outlined icon" [title]="S.WORKFLOW_INFO" [attr.aria-label]="S.WORKFLOW_INFO">info</span>
      </h2>
      <ol class="workflow">
        <ng-container *ngFor="let step of workflow; let last = last">
          <li class="wf-step">
            <span class="wf-circle bg-{{ step.tone }}">
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ step.icon }}</span>
            </span>
            <span class="wf-label">{{ step.label }}</span>
            <span class="wf-desc">{{ step.description }}</span>
          </li>
          <li class="wf-arrow" *ngIf="!last" aria-hidden="true">
            <span class="material-symbols-outlined icon">arrow_forward</span>
          </li>
        </ng-container>
      </ol>
    </section>
  `,
})
export class FarmerApplicationsListComponent implements OnInit {
  readonly S = S;

  private readonly api = inject(AdminFarmerApplicationsService);
  private readonly farmers = inject(FarmersService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly canList = this.rbac.can(APPLICATION_PERMISSIONS.listPending);
  readonly canView = this.rbac.can(APPLICATION_PERMISSIONS.view);

  readonly workflow: readonly WorkflowStep[] = [
    { label: S.WF_SUBMITTED, description: S.WF_SUBMITTED_DESC, icon: 'hourglass_empty', tone: 'warning' },
    { label: S.WF_DOCS_REVIEW, description: S.WF_DOCS_REVIEW_DESC, icon: 'description', tone: 'warning' },
    { label: S.WF_INFO_REQUESTED, description: S.WF_INFO_REQUESTED_DESC, icon: 'upload_file', tone: 'info' },
    { label: S.WF_FARM_VERIFICATION, description: S.WF_FARM_VERIFICATION_DESC, icon: 'travel_explore', tone: 'warning' },
    { label: S.WF_APPROVED, description: S.WF_APPROVED_DESC, icon: 'check', tone: 'success' },
    { label: S.WF_REJECTED, description: S.WF_REJECTED_DESC, icon: 'cancel', tone: 'danger' },
  ];

  readonly columns: readonly Column[] = [
    { key: 'applicationCode', header: S.COL_APPLICATION_ID },
    { key: 'name', header: S.COL_APPLICANT_NAME },
    { key: 'mobile', header: S.COL_MOBILE },
    { key: 'zone', header: S.COL_ZONE },
    { key: 'farmingMethod', header: S.COL_FARMING_METHOD },
    { key: 'submittedAt', header: S.COL_SUBMITTED },
    { key: 'documentStatus', header: S.COL_DOCUMENT_STATUS },
    { key: 'status', header: S.COL_APPLICATION_STATUS },
    { key: 'actions', header: S.COL_ACTIONS },
  ];

  readonly statusOptions = LIST_STATUS_FILTERS.map((value) => ({ value, label: statusBadge(value).label }));

  readonly search = signal('');
  readonly status = signal<ApplicationStatus | ''>('');
  readonly docStatus = signal<DocumentStatus | ''>('');
  readonly zoneId = signal('');

  readonly zones = signal<ReadonlyArray<{ id: string; name: string }>>([]);
  private readonly loaded = signal<ApplicationListDto[]>([]);
  private readonly cursor = signal<string | null>(null);
  readonly hasMore = signal(false);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal<string | null>(null);
  readonly loadMoreError = signal<string | null>(null);

  private readonly search$ = new Subject<string>();
  /** Bumped per request so a slow, superseded response never overwrites a newer one. */
  private requestSeq = 0;

  private readonly zoneNames = computed(() => new Map(this.zones().map((z) => [z.id, z.name])));

  readonly rows = computed<ApplicationRowVm[]>(() =>
    visibleApplications(this.loaded(), this.docStatus()).map((dto) => toApplicationRow(dto, this.zoneNames())),
  );

  readonly emptyMessage = computed(() =>
    this.search().trim() !== '' || this.status() !== '' || this.docStatus() !== '' || this.zoneId() !== '' ? S.EMPTY : S.EMPTY_ALL,
  );

  ngOnInit(): void {
    if (!this.canList) {
      this.loading.set(false);
      return;
    }
    // Zone names for the column and the filter. A failure leaves the zone as the dash; it never
    // blocks the list.
    this.farmers
      .zones()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => this.zones.set(zones.map((z) => ({ id: z.id, name: z.name }))),
        error: () => this.zones.set([]),
      });
    this.search$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reload());
    this.reload();
  }

  reload(): void {
    const seq = ++this.requestSeq;
    this.loading.set(true);
    this.error.set(null);
    this.loadMoreError.set(null);
    this.api
      .listQueue(listQuery(this.filters()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq !== this.requestSeq) return;
          this.loaded.set(res.items as ApplicationListDto[]);
          this.cursor.set(res.page?.nextCursor ?? null);
          this.hasMore.set(res.page?.hasMore === true && !!res.page?.nextCursor);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          if (seq !== this.requestSeq) return;
          this.loaded.set([]);
          this.hasMore.set(false);
          this.error.set(applicationErrorMessage(err));
          this.loading.set(false);
        },
      });
  }

  loadMore(): void {
    const cursor = this.cursor();
    if (cursor === null || this.loadingMore()) return;
    const seq = this.requestSeq;
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.api
      .listQueue(listQuery(this.filters(), cursor))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.loadingMore.set(false);
          if (seq !== this.requestSeq) return;
          this.loaded.update((rows) => appendApplications(rows, res.items as ApplicationListDto[]));
          this.cursor.set(res.page?.nextCursor ?? null);
          this.hasMore.set(res.page?.hasMore === true && !!res.page?.nextCursor);
        },
        error: (err: unknown) => {
          this.loadingMore.set(false);
          this.loadMoreError.set(applicationErrorMessage(err));
        },
      });
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.search$.next(value);
  }

  setStatus(value: ApplicationStatus | ''): void {
    this.status.set(value);
    this.reload();
  }

  /** Client-side only (no API parameter): no request. */
  setDocStatus(value: DocumentStatus | ''): void {
    this.docStatus.set(value);
  }

  setZone(value: string): void {
    this.zoneId.set(value);
    this.reload();
  }

  resetFilters(): void {
    this.search.set('');
    this.status.set('');
    this.docStatus.set('');
    this.zoneId.set('');
    this.reload();
  }

  exportCsv(): void {
    const blob = new Blob([applicationsCsv(this.rows())], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = S.CSV_FILE;
    a.click();
    URL.revokeObjectURL(url);
  }

  badge(row: Row): StatusBadge {
    return statusBadge((row as unknown as ApplicationRowVm).status);
  }

  private filters(): { status: ApplicationStatus | ''; zoneId: string; search: string } {
    return { status: this.status(), zoneId: this.zoneId(), search: this.search() };
  }
}
