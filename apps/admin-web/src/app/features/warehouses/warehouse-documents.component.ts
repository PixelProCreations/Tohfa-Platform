/**
 * Warehouse Documents (route `/warehouses/:id/documents`).
 *
 * NO REFERENCE DESIGN EXISTS for this screen (BR-105 itself notes "no requirement document or
 * screen exists"). It is laid out with the same header, tinted card, pills and shared data table as
 * the Storage Information design so the four warehouse sections read as one set.
 *
 * Read-only. Guarded by the list's own `warehouse.document.view` (a Sub Warehouse Admin reads only
 * its own warehouse; any other is the API's 404, BR-30).
 *
 * DATA IS MOCKED (warehouse-view.mock.ts via WarehouseViewService), by request, with an
 * illustrative document list. The service keeps the real calls' signatures and the mock applies
 * the endpoint's filter semantics:
 * - Rows: `documents()` (GET /warehouses/{id}/documents), filtered and paged "server-side"
 *   (`status`, `docType`, `q`, `page`). The status is the API's read-time derivation (BR-105); the
 *   client only colours it. "All" excludes archived documents, as the API does.
 * - Open: `document()` (GET /warehouses/{id}/documents/{documentId}) for its signed `fileUrl`. The
 *   mock has no files behind it, so Open reports that the file is not available.
 *
 * SPEC GAPS: adding, editing and archiving documents (`warehouse.document.manage`) have endpoints
 * but no designed screen, so they are not offered here. The list carries `uploadedBy` as a user id
 * only (no name), so "Uploaded" shows the date alone.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
} from '../../shared/data-table/data-table.component';
import {
  documentStatusTone,
  formatDateOnly,
  formatTimestampDay,
  type DocumentStatus,
} from './warehouse-view.logic';
import {
  WarehouseViewService,
  type WarehouseDocType,
  type WarehouseDocument,
} from './warehouse-view.service';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';
import { pageRange } from './warehouses-list.logic';

const PAGE_SIZE = 20;
/** Typing pause before the search is sent. */
const SEARCH_DEBOUNCE_MS = 300;

const DOC_TYPES: readonly WarehouseDocType[] = ['LICENSE', 'FSSAI', 'FIRE_SAFETY', 'LEASE', 'INSURANCE', 'OTHER'];
const STATUSES: readonly DocumentStatus[] = ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'ARCHIVED'];

const TONE_CLASS = {
  success: 'tohfa-badge-success',
  warning: 'tohfa-badge-warning',
  danger: 'tohfa-badge-danger',
  neutral: 'tohfa-badge-neutral',
} as const;

@Component({
  selector: 'tohfa-warehouse-documents',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      .type-select {
        min-width: calc(var(--tohfa-min-touch-target) * 4);
      }
      .window-note {
        margin: 0;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .row-actions a.tohfa-btn,
      .row-actions button.tohfa-btn {
        background: var(--tohfa-surface);
      }
    `,
  ],
  template: `
    <a class="back" [routerLink]="['/warehouses', id]">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_PROFILE }}
    </a>

    <header class="page-head">
      <div class="head-title">
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">description</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.DOCUMENTS_TITLE }}</h1>
          <p class="page-subtitle">{{ S.DOCUMENTS_SUBTITLE }}</p>
        </div>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.DOCS_ERROR }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="openError()" role="alert">{{ openError() }}</p>

    <div class="toolbar">
      <div role="group" class="toolbar" [attr.aria-label]="S.DOC_FILTER_REGION">
        <button
          type="button"
          class="pill"
          [class.selected]="status() === ''"
          [attr.aria-pressed]="status() === ''"
          (click)="setStatus('')"
        >
          {{ S.DOC_STATUS_ALL }}
        </button>
        <button
          *ngFor="let st of statuses"
          type="button"
          class="pill"
          [class.selected]="status() === st"
          [attr.aria-pressed]="status() === st"
          (click)="setStatus(st)"
        >
          {{ S.DOC_STATUS[st] }}
        </button>
      </div>
      <label class="visually-hidden" for="doc-type">{{ S.DOC_TYPE_LABEL }}</label>
      <select id="doc-type" class="tohfa-input type-select" [ngModel]="docType()" (ngModelChange)="setDocType($event)">
        <option value="">{{ S.DOC_TYPE_ALL }}</option>
        <option *ngFor="let t of docTypes" [value]="t">{{ S.DOC_TYPE[t] }}</option>
      </select>
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="doc-search">{{ S.DOC_SEARCH_LABEL }}</label>
        <input
          id="doc-search"
          type="search"
          class="tohfa-input"
          [placeholder]="S.DOC_SEARCH_PLACEHOLDER"
          [ngModel]="query()"
          (ngModelChange)="onSearch($event)"
        />
      </div>
    </div>

    <p class="window-note" *ngIf="expiryWarningDays() as days">{{ S.expiryWindow(days) }}</p>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="loading() ? S.DOCS_LOADING : S.DOCS_EMPTY"
      (pageChange)="setPage($event)"
    >
      <ng-template tohfaCell="title" let-row>
        <span class="name-cell">
          <span class="row-chip" aria-hidden="true"><span class="material-symbols-outlined icon">description</span></span>
          <span>
            <span class="strong">{{ row.title }}</span>
            <span class="sub" *ngIf="row.documentNumber">{{ row.documentNumber }}</span>
          </span>
        </span>
      </ng-template>
      <ng-template tohfaCell="docType" let-row>
        <span class="tohfa-badge tohfa-badge-sm tohfa-badge-amber-tint">{{ typeLabel(row.docType) }}</span>
      </ng-template>
      <ng-template tohfaCell="issueDate" let-row>{{ day(row.issueDate) }}</ng-template>
      <ng-template tohfaCell="expiryDate" let-row>{{ day(row.expiryDate) }}</ng-template>
      <ng-template tohfaCell="createdAt" let-row>{{ stamp(row.createdAt) }}</ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm status" [ngClass]="toneClass(row.status)">{{ statusLabel(row.status) }}</span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <button
            type="button"
            class="tohfa-btn tohfa-btn-outline-amber"
            [disabled]="opening() === row.id"
            [attr.aria-label]="S.openDocument(asText(row.title))"
            (click)="open(asText(row.id))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">open_in_new</span>{{ S.OPEN_DOCUMENT }}
          </button>
        </span>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class WarehouseDocumentsComponent implements OnInit {
  private readonly service = inject(WarehouseViewService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  readonly docTypes = DOC_TYPES;
  readonly statuses = STATUSES;

  readonly columns: readonly Column[] = [
    { key: 'title', header: S.COL_DOCUMENT },
    { key: 'docType', header: S.COL_DOC_TYPE },
    { key: 'issueDate', header: S.COL_ISSUED },
    { key: 'expiryDate', header: S.COL_EXPIRES },
    { key: 'createdAt', header: S.COL_UPLOADED },
    { key: 'status', header: S.COL_DOC_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  readonly status = signal<DocumentStatus | ''>('');
  readonly docType = signal<WarehouseDocType | ''>('');
  readonly query = signal('');
  readonly page = signal(1);

  readonly items = signal<WarehouseDocument[]>([]);
  readonly total = signal(0);
  readonly expiryWarningDays = signal<number | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);
  readonly opening = signal<string | null>(null);
  readonly openError = signal<string | null>(null);

  readonly rows = computed(() => this.items() as unknown as Record<string, unknown>[]);

  readonly footer = computed(() => {
    const { first, last } = pageRange(this.total(), this.page(), PAGE_SIZE);
    return S.docFooter(first, last, this.total());
  });

  private readonly reload$ = new Subject<void>();
  private readonly search$ = new Subject<string>();

  ngOnInit(): void {
    this.reload$
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.loadError.set(false);
          return this.service
            .documents(this.id, {
              status: this.status() || undefined,
              docType: this.docType() || undefined,
              q: this.query().trim() || undefined,
              page: this.page(),
              pageSize: PAGE_SIZE,
            })
            // Caught per request so one failure does not end the reload stream.
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (res === null) {
          this.items.set([]);
          this.total.set(0);
          this.loadError.set(true);
          return;
        }
        this.items.set(res.items);
        this.total.set(res.total);
        this.expiryWarningDays.set(res.expiryWarningDays);
      });

    this.search$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.page.set(1);
        this.reload$.next();
      });

    this.reload$.next();
  }

  setStatus(status: DocumentStatus | ''): void {
    this.status.set(status);
    this.page.set(1);
    this.reload$.next();
  }

  setDocType(docType: WarehouseDocType | ''): void {
    this.docType.set(docType);
    this.page.set(1);
    this.reload$.next();
  }

  onSearch(value: string): void {
    this.query.set(value);
    this.search$.next(value.trim());
  }

  setPage(page: number): void {
    this.page.set(page);
    this.reload$.next();
  }

  /** Fetches the document for its short-lived signed URL and opens it in a new tab. */
  open(documentId: string): void {
    this.opening.set(documentId);
    this.openError.set(null);
    this.service
      .document(this.id, documentId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (doc) => {
          this.opening.set(null);
          if (doc.fileUrl === null) {
            this.openError.set(S.DOC_FILE_MISSING);
            return;
          }
          window.open(doc.fileUrl, '_blank', 'noopener');
        },
        error: () => {
          this.opening.set(null);
          this.openError.set(S.DOC_OPEN_ERROR);
        },
      });
  }

  // The shared table hands templates `Row` (values typed `unknown`); these narrow them back.

  typeLabel(value: unknown): string {
    return typeof value === 'string' && value in S.DOC_TYPE ? S.DOC_TYPE[value as WarehouseDocType] : S.DASH;
  }

  statusLabel(value: unknown): string {
    return typeof value === 'string' && value in S.DOC_STATUS ? S.DOC_STATUS[value as DocumentStatus] : S.DASH;
  }

  toneClass(value: unknown): string {
    return typeof value === 'string' && value in S.DOC_STATUS
      ? TONE_CLASS[documentStatusTone(value as DocumentStatus)]
      : TONE_CLASS.neutral;
  }

  day(value: unknown): string {
    return formatDateOnly(typeof value === 'string' ? value : null) ?? S.DASH;
  }

  stamp(value: unknown): string {
    return formatTimestampDay(typeof value === 'string' ? value : null) ?? S.DASH;
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
