/**
 * Farmers Management → Verification & Compliance (list). Live: GET /admin/certifications (all
 * pages), verify / unverify and the signed document URL (farmer-compliance.service.ts). KPIs and the
 * status filter are computed from the loaded records.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { expand, reduce, EMPTY } from 'rxjs';
import { Router, RouterLink } from '@angular/router';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { errorMessage } from '../customers/customers.logic';
import {
  appendCertifications,
  complianceKpis,
  csvCell,
  toCertificationRow,
  type CertificationDto,
  type CertificationRow,
  type CertificationStatus,
} from './farmer-compliance.logic';
import { FarmerComplianceService } from './farmer-compliance.service';
import { FARMER_COMPLIANCE_STRINGS as S } from './farmer-compliance.strings';

type BadgeTone = 'success' | 'warning' | 'danger' | 'info';

/** API page size ceiling (docs/openapi.yaml LimitParam), a transport limit, not a business threshold. */
const COMPLIANCE_PAGE_LIMIT = 100;
/** docs/openapi.yaml unverify `reason` minLength. */
const UNVERIFY_REASON_MIN = 5;

const STATUS_BADGE: Record<CertificationStatus, { label: string; tone: BadgeTone }> = {
  EXPIRED: { label: S.STATUS_EXPIRED, tone: 'danger' },
  VERIFIED: { label: S.STATUS_VERIFIED, tone: 'success' },
  PENDING: { label: S.STATUS_PENDING, tone: 'info' },
  REJECTED: { label: S.STATUS_REJECTED, tone: 'danger' },
};

/** The one contextual action per status (design: Mark Verified / Mark Unverified / Block Listings). */
const PRIMARY_ACTION: Record<CertificationStatus, string> = {
  EXPIRED: S.ACTION_BLOCK_LISTINGS,
  VERIFIED: S.ACTION_MARK_UNVERIFIED,
  PENDING: S.ACTION_MARK_VERIFIED,
  REJECTED: S.ACTION_MARK_VERIFIED,
};

@Component({
  selector: 'tohfa-farmer-compliance',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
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
        align-self: flex-start;
        gap: var(--space-6);
        min-height: 36px;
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
      .page-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-16);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .export-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
        cursor: pointer;
      }

      .kpis {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(calc(var(--space-32) * 6), 1fr));
        gap: var(--space-16);
      }
      .kpi {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        text-align: left;
        cursor: pointer;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .kpi.active {
        border-color: var(--tohfa-amber);
        box-shadow: 0 0 0 2px var(--tohfa-amber-tint);
      }
      .kpi-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
      }
      .kpi-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .kpi-chip.success {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .kpi-chip.warning {
        background: var(--warn-bg);
        color: var(--warn);
      }
      .kpi-chip.danger {
        background: var(--err-bg);
        color: var(--err);
      }
      .kpi-label {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .kpi-value {
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
      }
      .kpi-value.success {
        color: var(--tohfa-success);
      }
      .kpi-value.warning {
        color: var(--tohfa-warning);
      }
      .kpi-value.danger {
        color: var(--tohfa-error);
      }

      .farmer-link {
        color: var(--tohfa-ink);
        font-weight: var(--fw-bold);
        text-decoration: none;
      }
      .farmer-link:hover {
        color: var(--tohfa-amber);
        text-decoration: underline;
      }
      .status-dot {
        display: inline-block;
        width: var(--space-6);
        height: var(--space-6);
        margin-right: var(--space-4);
        border-radius: var(--r-circle);
        background: currentColor;
      }
      .row-actions {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--space-12);
        white-space: nowrap;
      }
      .portal-link {
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--info);
        text-decoration: none;
      }
      .portal-link:hover {
        text-decoration: underline;
      }
      .row-actions button {
        padding: 0;
        border: none;
        background: none;
        font: inherit;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-amber);
        cursor: pointer;
      }
      .notice-banner.error {
        border-color: var(--err-bd);
        background: var(--err-bg);
        color: var(--err);
      }
      .row-actions button.danger {
        color: var(--err);
      }
      .row-actions button.kebab {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        color: var(--tohfa-slate);
        border-radius: var(--r-xs);
      }
      .row-actions button.kebab:hover {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .row-menu {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 30;
        display: flex;
        flex-direction: column;
        min-width: 190px;
        margin-top: 4px;
        padding: 6px;
        border: var(--border-card);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        box-shadow: var(--shadow-dialog);
      }
      .row-menu button {
        padding: 8px 10px;
        border-radius: var(--r-xs);
        color: var(--tohfa-ink);
        text-align: left;
      }
      .row-menu button:hover {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .notice-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-10) var(--space-14);
        border: 1px solid var(--ok-bd);
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--ok);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .notice-close {
        padding: 0;
        border: none;
        background: none;
        color: inherit;
        cursor: pointer;
      }
      .row-actions button:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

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
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-16);
        border-top: var(--border-divider);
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
    `,
  ],
  template: `
    <a class="back-link" routerLink="/farmers">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back
    </a>

    <header class="page-header">
      <h1 class="page-title">{{ S.TITLE }}</h1>
      <button
        type="button"
        class="tohfa-btn tohfa-btn-outline-amber export-btn"
        (click)="exportCsv()"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">download</span
        >{{ S.BTN_EXPORT }}
      </button>
    </header>

    <div class="notice-banner" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="notice-close" aria-label="Dismiss" (click)="notice.set('')">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </div>

    <div class="notice-banner error" *ngIf="loadError() as e" role="alert">
      <span>{{ e }}</span>
      <button type="button" class="notice-close" (click)="load()">{{ S.RETRY }}</button>
    </div>

    <section class="kpis">
      <button type="button" class="tohfa-card kpi" [class.active]="statusFilter() === 'ALL'" (click)="statusFilter.set('ALL')">
        <div class="kpi-top">
          <span class="kpi-label">{{ S.KPI_TOTAL }}</span>
          <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">workspace_premium</span></span>
        </div>
        <span class="kpi-value">{{ kpis().total }}</span>
      </button>
      <button type="button" class="tohfa-card kpi" [class.active]="statusFilter() === 'VERIFIED'" (click)="statusFilter.set('VERIFIED')">
        <div class="kpi-top">
          <span class="kpi-label">{{ S.KPI_VERIFIED }}</span>
          <span class="kpi-chip success" aria-hidden="true"><span class="material-symbols-outlined icon">verified</span></span>
        </div>
        <span class="kpi-value success">{{ kpis().verified }}</span>
      </button>
      <button type="button" class="tohfa-card kpi" [class.active]="statusFilter() === 'PENDING'" (click)="statusFilter.set('PENDING')">
        <div class="kpi-top">
          <span class="kpi-label">{{ S.KPI_PENDING }}</span>
          <span class="kpi-chip warning" aria-hidden="true"><span class="material-symbols-outlined icon">pending_actions</span></span>
        </div>
        <span class="kpi-value warning">{{ kpis().pending }}</span>
      </button>
      <button type="button" class="tohfa-card kpi" [class.active]="statusFilter() === 'EXPIRED'" (click)="statusFilter.set('EXPIRED')">
        <div class="kpi-top">
          <span class="kpi-label">{{ S.KPI_EXPIRED }}</span>
          <span class="kpi-chip danger" aria-hidden="true"><span class="material-symbols-outlined icon">error</span></span>
        </div>
        <span class="kpi-value danger">{{ kpis().expired }}</span>
      </button>
    </section>

    <div class="table-wrap">
      <tohfa-data-table
        [columns]="columns"
        [rows]="visibleRows()"
        [total]="visibleRows().length"
        [page]="1"
        [pageSize]="visibleRows().length || 1"
        [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      >
        <ng-template tohfaCell="farmerName" let-row>
          <a class="farmer-link" [routerLink]="['/farmers', farmerRouteId(row)]" [queryParams]="{ tab: 'verification' }">
            {{ row['farmerName'] }}
          </a>
        </ng-template>
        <ng-template tohfaCell="status" let-row>
          <span class="tohfa-badge tohfa-badge-{{ badge(row).tone }}">
            <span class="status-dot" aria-hidden="true"></span>{{ badge(row).label }}
          </span>
        </ng-template>
        <ng-template tohfaCell="actions" let-row>
          <span class="row-actions">
            <button type="button" *ngIf="hasDocument(row)" (click)="viewDocument(row)">
              {{ S.ACTION_VIEW_DOCUMENT }}
            </button>
            <button
              type="button"
              [disabled]="busyId() === rowId(row)"
              [class.danger]="certStatus(row) === 'EXPIRED'"
              (click)="runPrimaryAction(row)"
            >
              {{ primaryAction(row) }}
            </button>
            <button
              type="button"
              class="kebab"
              [title]="S.ACTION_MORE"
              [attr.aria-label]="S.ACTION_MORE"
              (click)="toggleMenu(row)"
            >
              <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
            </button>
            <div class="row-menu" *ngIf="openMenuId() === rowId(row)">
              <button type="button" (click)="openFarmerVerification(row)">View Farmer Verification</button>
              <button type="button" (click)="runPrimaryAction(row)">{{ primaryAction(row) }}</button>
            </div>
          </span>
        </ng-template>
      </tohfa-data-table>

      <div class="footer">
        <span class="range">{{ S.showing(visibleRows().length ? 1 : 0, visibleRows().length, visibleRows().length) }}</span>
        <div class="pager">
          <button type="button" disabled>{{ S.PREV }}</button>
          <button type="button" class="active" aria-current="page">1</button>
          <button type="button" disabled>{{ S.NEXT }}</button>
        </div>
      </div>
    </div>
  `,
})
export class FarmerComplianceComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly service = inject(FarmerComplianceService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statusFilter = signal<'ALL' | CertificationStatus>('ALL');
  private readonly dtos = signal<readonly CertificationDto[]>([]);
  readonly records = computed<readonly CertificationRow[]>(() => {
    const now = new Date();
    return this.dtos().map((d) => toCertificationRow(d, now));
  });
  readonly kpis = computed(() => complianceKpis(this.records()));
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly busyId = signal<string | null>(null);
  readonly openMenuId = signal<string | null>(null);
  readonly notice = signal('');

  readonly columns: readonly Column[] = [
    { key: 'farmerName', header: S.COL_FARMER },
    { key: 'certType', header: S.COL_TYPE },
    { key: 'certNumber', header: S.COL_NUMBER },
    { key: 'authority', header: S.COL_AUTHORITY },
    { key: 'issuedDate', header: S.COL_ISSUED },
    { key: 'expiryDate', header: S.COL_EXPIRY },
    { key: 'status', header: S.COL_STATUS },
    { key: 'actions', header: S.COL_ACTIONS },
  ];

  readonly visibleRows = computed<readonly Row[]>(() => {
    const filter = this.statusFilter();
    return this.records()
      .filter((r) => filter === 'ALL' || r.status === filter)
      .map((r) => ({ ...r, actions: null }));
  });

  ngOnInit(): void {
    this.load();
  }

  /** Reads every cursor page (mobile loadMore until exhausted) so KPIs cover the whole record set. */
  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.service
      .list({ limit: COMPLIANCE_PAGE_LIMIT })
      .pipe(
        expand((page) =>
          page.page.hasMore && page.page.nextCursor !== null
            ? this.service.list({ limit: COMPLIANCE_PAGE_LIMIT, cursor: page.page.nextCursor })
            : EMPTY,
        ),
        reduce((all: CertificationDto[], page) => appendCertifications(all, page.items), [] as CertificationDto[]),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (all) => {
          this.dtos.set(all);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.dtos.set([]);
          this.loadError.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  rowId(row: Row): string {
    return (row as unknown as CertificationRow).id;
  }

  certStatus(row: Row): CertificationStatus {
    return (row as unknown as CertificationRow).status;
  }

  hasDocument(row: Row): boolean {
    return (row as unknown as CertificationRow).hasDocument;
  }

  badge(row: Row): { label: string; tone: BadgeTone } {
    return STATUS_BADGE[(row as unknown as CertificationRow).status];
  }

  primaryAction(row: Row): string {
    return PRIMARY_ACTION[(row as unknown as CertificationRow).status];
  }

  farmerRouteId(row: Row): string {
    return (row as unknown as CertificationRow).farmerId;
  }

  toggleMenu(row: Row): void {
    const id = this.rowId(row);
    this.openMenuId.update((cur) => (cur === id ? null : id));
  }

  openFarmerVerification(row: Row): void {
    this.openMenuId.set(null);
    void this.router.navigate(['/farmers', this.farmerRouteId(row)], { queryParams: { tab: 'verification' } });
  }

  /** GET .../document: a signed URL valid for a short time, opened in a new tab. */
  viewDocument(row: Row): void {
    this.openMenuId.set(null);
    this.service.documentUrl(this.rowId(row)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => window.open(res.readUrl, '_blank', 'noopener,noreferrer'),
      error: (err: unknown) => this.notice.set(errorMessage(err)),
    });
  }

  runPrimaryAction(row: Row): void {
    const r = row as unknown as CertificationRow;
    this.openMenuId.set(null);
    if (r.status === 'EXPIRED') {
      this.openFarmerVerification(row);
      return;
    }
    let call;
    if (r.status === 'VERIFIED') {
      const reason = window.prompt(S.PROMPT_UNVERIFY_REASON)?.trim() ?? '';
      if (reason.length < UNVERIFY_REASON_MIN) {
        if (reason !== '') this.notice.set(S.UNVERIFY_REASON_SHORT);
        return;
      }
      call = this.service.unverify(r.id, reason);
    } else {
      call = this.service.verify(r.id);
    }
    this.busyId.set(r.id);
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (updated) => {
        this.dtos.update((list) => list.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)));
        this.busyId.set(null);
        this.notice.set(S.markedNotice(r.farmerName, r.certNumber, r.status === 'VERIFIED' ? S.STATUS_PENDING : S.STATUS_VERIFIED));
      },
      error: (err: unknown) => {
        this.busyId.set(null);
        this.notice.set(errorMessage(err));
      },
    });
  }

  exportCsv(): void {
    const header = [S.COL_FARMER, S.COL_TYPE, S.COL_NUMBER, S.COL_AUTHORITY, S.COL_ISSUED, S.COL_EXPIRY, S.COL_STATUS];
    const rows = this.records().map((r) => [r.farmerName, r.certType, r.certNumber, r.authority, r.issuedDate, r.expiryDate, STATUS_BADGE[r.status].label]);
    const csv = [header, ...rows].map((cols) => cols.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'verification-compliance.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}
