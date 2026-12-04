/**
 * Accounts & Finance → Payout Batch Details (design 58). MOCK DATA via PayoutBatchesService
 * (no batch endpoint exists — spec gap 1 there). Opened from the Payout list's eye icon and the
 * bulk row of Purchase Dues & Payouts.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  detailSummary,
  duesMeta,
  farmerRoute,
  filterFarmers,
  formatDateTime,
  formatPaise,
  formatRupees,
  type BatchDetail,
  type BatchFarmer,
  type FarmerPayoutStatus,
} from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { FARMER_BADGE, batchReportCsv, downloadCsv } from './payout-batches.ui';

interface Pair {
  label: string;
  value: string;
  strong?: boolean;
}

@Component({
  selector: 'tohfa-batch-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .id-banner {
        display: flex; flex-wrap: wrap; gap: var(--space-24); padding: var(--space-14) var(--space-18);
        background: var(--ok-bg); border: 1px solid var(--ok-bd); border-radius: var(--r-card);
      }
      .id-item { display: flex; align-items: center; gap: var(--space-8); }
      .id-item + .id-item { padding-left: var(--space-24); border-left: 1px solid var(--ok-bd); }
      .id-item > .icon { color: var(--tohfa-amber); }
      .id-item small { display: block; font-size: var(--fs-badge); color: var(--tohfa-slate); }
      .id-item strong { display: inline-flex; align-items: center; gap: var(--space-4); font-size: var(--fs-cell); }
      .summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--space-32); }
      .card-head.plain .title { color: var(--tohfa-brown); }
      .farmer-cell { display: inline-flex; align-items: center; gap: var(--space-10); }
      .farmer-cell .name { display: block; font-weight: var(--fw-bold); }
      .footer-note { display: flex; align-items: center; gap: var(--space-12); }
      .footer-note .tohfa-banner { flex: 1 1 auto; margin: 0; background: var(--tohfa-amber-tint); color: var(--tohfa-brown); border-color: var(--tohfa-amber-border); }
      .back { display: inline-flex; align-items: center; gap: var(--space-4); color: var(--tohfa-brown); font-size: var(--fs-dense); }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.DETAIL_TITLE }}</h1>
        <p class="page-subtitle">{{ S.DETAIL_SUBTITLE }}</p>
      </div>
    </header>

    <ng-container *ngIf="detail() as d; else missing">
      <section class="id-banner">
        <div class="id-item">
          <span class="material-symbols-outlined icon" aria-hidden="true">payments</span>
          <span>
            <small>{{ S.SUM_BATCH_ID }}</small>
            <strong>{{ d.batchNumber }}
              <button type="button" class="copy" [attr.aria-label]="S.COPY" (click)="copy(d.batchNumber)">
                <span class="material-symbols-outlined icon" aria-hidden="true">content_copy</span>
              </button>
            </strong>
          </span>
        </div>
        <div class="id-item">
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
          <span><small>{{ S.SUBMITTED_ON }}</small><strong>{{ date(d.submittedAt) }}</strong></span>
        </div>
      </section>

      <section class="card">
        <h2 class="card-head plain">
          <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ S.BATCH_SUMMARY }}</span>
        </h2>
        <div class="summary-grid">
          <dl class="kv" *ngFor="let col of summaryCols()">
            <div class="kv-row" *ngFor="let p of col" [class.strong]="p.strong">
              <dt>{{ p.label }}</dt>
              <dd>{{ p.value }}</dd>
            </div>
          </dl>
        </div>
      </section>

      <div class="toolbar">
        <div class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <label class="visually-hidden" for="pb-detail-search">{{ S.SEARCH_FARMERS_LABEL }}</label>
          <input id="pb-detail-search" type="search" class="tohfa-input" [placeholder]="S.DETAIL_SEARCH" [ngModel]="query()" (ngModelChange)="query.set($event ?? '')" />
        </div>
        <div class="popover-wrap">
          <button type="button" class="chip-btn square" [attr.aria-label]="S.FILTERS" [attr.aria-expanded]="filterOpen()" (click)="toggleFilter($event)">
            <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
          </button>
          <div class="popover" *ngIf="filterOpen()" (click)="$event.stopPropagation()">
            <label>
              {{ S.STATUS_LABEL }}
              <select class="tohfa-input" [ngModel]="status()" (ngModelChange)="status.set($event)">
                <option value="">{{ S.ALL_STATUSES }}</option>
                <option *ngFor="let s of statuses" [value]="s">{{ S.FARMER_STATUS[s] }}</option>
              </select>
            </label>
          </div>
        </div>
        <span class="meta">{{ meta() }}</span>
      </div>

      <tohfa-data-table [columns]="columns" [headerTint]="true" [rows]="rows()" [total]="rows().length" [pageSize]="rows().length || 1" [emptyMessage]="S.FARMERS_EMPTY">
        <ng-template tohfaCell="farmerName" let-row>
          <span class="farmer-cell">
            <span class="avatar" aria-hidden="true"><span class="material-symbols-outlined icon">person</span></span>
            <span><span class="name">{{ row.farmerName }}</span><span class="sub">{{ S.codeAndPo(text(row.farmerCode), text(row.purchaseOrder)) }}</span></span>
          </span>
        </ng-template>
        <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row) }}</span></ng-template>
        <ng-template tohfaCell="status" let-row>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row).cls">
            <span *ngIf="badge(row).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ statusLabel(row) }}
          </span>
        </ng-template>
        <ng-template tohfaCell="payoutId" let-row>
          <a class="row-btn" [routerLink]="link(row)" [attr.aria-label]="S.openFarmer(text(row.farmerName))">
            <span class="material-symbols-outlined icon" aria-hidden="true">chevron_right</span>
          </a>
        </ng-template>
      </tohfa-data-table>

      <div class="footer-note">
        <p class="tohfa-banner" role="status">
          <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ note() }}
        </p>
        <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download(d)">
          <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.DOWNLOAD_REPORT }}
        </button>
      </div>
    </ng-container>

    <ng-template #missing>
      <p class="tohfa-banner tohfa-banner-warning" role="alert">{{ S.NOT_FOUND }}</p>
      <a class="back" routerLink="/payouts/batches"><span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_LIST }}</a>
    </ng-template>
  `,
})
export class BatchDetailComponent implements OnInit {
  private readonly store = inject(PayoutBatchesService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statuses: readonly FarmerPayoutStatus[] = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'];
  readonly detail = signal<BatchDetail | null>(null);
  readonly query = signal('');
  readonly status = signal<FarmerPayoutStatus | ''>('');
  readonly filterOpen = signal(false);
  readonly meta = signal('');

  readonly rows = computed<Row[]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const s = this.status();
    return filterFarmers(d.farmers, this.query()).filter((f) => s === '' || f.status === s);
  });

  readonly summaryCols = computed<Pair[][]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const s = detailSummary(d);
    return [
      [
        { label: S.SUM_BATCH_ID, value: d.batchNumber },
        { label: S.SUM_SUBMITTED, value: formatDateTime(d.submittedAt) },
        { label: S.SUM_SELECTED, value: String(s.selectedFarmers) },
        { label: S.SUM_TOTAL, value: formatPaise(s.totalPaise), strong: true },
      ],
      [
        { label: S.SUM_REQUIRES_SA, value: String(s.requiresSa) },
        { label: S.SUM_DIRECT, value: String(s.direct) },
        { label: S.SUM_COMPLETED, value: String(s.completed) },
        { label: S.SUM_FAILED, value: String(s.failed) },
      ],
    ];
  });

  readonly note = computed(() => {
    const d = this.detail();
    if (d === null) return '';
    const s = detailSummary(d);
    return S.detailNote(d.status, s.completed, s.selectedFarmers, s.failed);
  });

  readonly columns: readonly Column[] = [
    { key: 'farmerName', header: S.COL_FARMER_DETAILS },
    { key: 'amount', header: S.COL_PAYOUT_AMOUNT },
    { key: 'purchaseOrder', header: S.COL_PO },
    { key: 'status', header: S.COL_STATUS_CAP },
    { key: 'payoutId', header: S.COL_ACTION_CAP },
  ];

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.store
        .batch(params.get('id') ?? '')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((d) => this.detail.set(d));
    });
    this.store
      .dues()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const m = duesMeta(rows);
        this.meta.set(S.duesMeta(m.payouts, m.unrequested));
      });
  }

  @HostListener('document:click')
  closePopover(): void {
    this.filterOpen.set(false);
  }

  toggleFilter(event: Event): void {
    event.stopPropagation();
    this.filterOpen.update((o) => !o);
  }

  copy(value: string): void {
    void navigator.clipboard?.writeText(value);
  }

  date(iso: string): string {
    return formatDateTime(iso);
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private farmer(row: Row): BatchFarmer {
    return row as BatchFarmer;
  }

  money(row: Row): string {
    return formatRupees(this.farmer(row).amount);
  }

  badge(row: Row): { cls: string; icon: string | null } {
    return FARMER_BADGE[this.farmer(row).status];
  }

  statusLabel(row: Row): string {
    return S.FARMER_STATUS[this.farmer(row).status];
  }

  link(row: Row): string[] {
    return [...farmerRoute(this.farmer(row))];
  }

  download(d: BatchDetail): void {
    downloadCsv(S.batchReportFile(d.batchNumber), batchReportCsv(d.farmers));
  }
}
