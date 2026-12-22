/**
 * Inventory & Warehouse → Transfer detail (design 24.png).
 *
 * Reads one transfer through TransfersService (MOCK today; `GET /warehouse-transfers/{id}` in
 * reality). An id from the mock list shows that transfer; any other id shows the design's TR-0002.
 * "Still expected" and "Mismatch" are derived (transfers.logic.ts `transferBalance`), never stored.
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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import {
  STATUS_BADGE,
  STATUS_ICON,
  formatDateTime24,
  transferBalance,
  type TimelineEvent,
  type TransferDetail,
} from './transfers.logic';
import { TransfersService } from './transfers.service';
import { TRANSFERS_STRINGS as S } from './transfers.strings';

interface DetailRow {
  label: string;
  value: string;
}

@Component({
  selector: 'tohfa-transfer-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .back {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        align-self: flex-start;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-brown);
      }
      .back .icon {
        font-size: var(--icon-row-action);
      }
      .page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .head-left {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .back-tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border: var(--border-card);
        border-radius: 10px;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .head-chip {
        flex: none;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber-active);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .page-subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .status-pill {
        gap: var(--space-6);
        padding: var(--space-8) var(--space-14);
        border-radius: var(--r-md);
        font-size: var(--fs-badge);
      }
      .status-pill .icon {
        font-size: var(--icon-row-action);
      }

      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 0.7fr);
        gap: var(--space-16);
        align-items: start;
      }
      .panel {
        padding: 0;
        overflow: hidden;
      }
      .panel-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        padding: var(--space-12) var(--space-16);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-body);
        font-weight: var(--fw-bold);
      }
      .panel-head .icon {
        font-size: var(--icon-row-action);
      }
      .rows {
        margin: 0;
        padding: 0 var(--space-16) var(--space-6);
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-16);
        padding: var(--space-12) 0;
        border-bottom: var(--border-divider);
      }
      .row:last-child {
        border-bottom: none;
      }
      .row dt {
        font-size: var(--fs-badge);
        color: var(--tohfa-brown);
      }
      .row dd {
        margin: 0;
        font-size: var(--fs-badge);
        font-weight: var(--fw-xbold);
        text-align: right;
      }

      .timeline {
        position: relative;
        margin: 0;
        padding: var(--space-12) var(--space-16) var(--space-16);
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }
      .step {
        position: relative;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--space-12);
        align-items: start;
      }
      /* The connector between two circles. */
      .step:not(:last-child)::before {
        content: '';
        position: absolute;
        left: calc(var(--space-16) / 2);
        top: var(--space-20);
        bottom: calc(-1 * var(--space-10));
        border-left: 1px solid var(--tohfa-amber-border);
      }
      .circle {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-16);
        height: var(--space-16);
        margin-top: var(--space-4);
        border: 1px solid var(--tohfa-amber);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
        color: var(--tohfa-neutral-white);
      }
      .circle.filled {
        background: var(--tohfa-amber);
      }
      .circle .icon {
        font-size: var(--fs-badge-s);
      }
      .bubble {
        padding: var(--space-8) var(--space-12);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
      }
      .meta {
        display: block;
        font-size: var(--fs-badge-s);
        color: var(--tohfa-brown);
      }
      .what {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-badge);
        font-weight: var(--fw-xbold);
      }

      @media (max-width: 1000px) {
        .layout {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <ng-container *ngIf="detail() as d">
      <header class="page-head">
        <div class="head-left">
          <a routerLink="/transfers" class="back-tile" [attr.aria-label]="S.BACK" [title]="S.BACK">
            <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
          </a>
          <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
            <span class="material-symbols-outlined icon">local_shipping</span>
          </span>
          <h1 class="page-title">{{ S.transferTitle(d.transferNumber) }}</h1>
        </div>
        <span class="tohfa-badge status-pill" [ngClass]="badge(d)" role="status">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ icon(d) }}</span>{{ S.statusPill(d.transferNumber, S.STATUS[d.status]) }}
        </span>
      </header>

      <div class="layout">
        <section class="tohfa-card panel" aria-labelledby="trf-details-title">
          <h2 class="panel-head" id="trf-details-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.DETAILS_TITLE }}
          </h2>
          <dl class="rows">
            <div class="row" *ngFor="let r of rows()">
              <dt>{{ r.label }}</dt>
              <dd>{{ r.value }}</dd>
            </div>
          </dl>
        </section>

        <section class="tohfa-card panel" aria-labelledby="trf-timeline-title">
          <h2 class="panel-head" id="trf-timeline-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.TIMELINE_TITLE }}
          </h2>
          <ol class="timeline">
            <li class="step" *ngFor="let e of d.timeline">
              <span class="circle" [class.filled]="e.emphasis" aria-hidden="true">
                <span *ngIf="e.emphasis" class="material-symbols-outlined icon">check</span>
              </span>
              <span class="bubble">
                <span class="meta">{{ S.timelineMeta(when(e), e.actorName) }}</span>
                <span class="what">{{ what(e) }}</span>
              </span>
            </li>
          </ol>
        </section>
      </div>
    </ng-container>
  `,
})
export class TransferDetailComponent implements OnInit {
  private readonly transfers = inject(TransfersService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly detail = signal<TransferDetail | null>(null);

  readonly rows = computed<DetailRow[]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const kg = (value: string): string => formatKg(parseKgToGrams(value) ?? 0);
    const grams = (value: string): number => parseKgToGrams(value) ?? 0;
    const balance = transferBalance({
      status: d.status,
      dispatchedGrams: grams(d.dispatchedKg),
      receivedGrams: grams(d.receivedKg),
      damagedGrams: grams(d.damagedKg),
      missingGrams: grams(d.missingKg),
      excessGrams: grams(d.excessKg),
    });
    const dash = S.NOT_AVAILABLE;
    return [
      { label: S.ROW_TRANSFER, value: S.statusPill(d.transferNumber, S.STATUS[d.status]) },
      { label: S.ROW_FROM_TO, value: S.fromTo(d.fromLabel, d.toLabel) },
      { label: S.ROW_PRODUCT, value: S.productLine(d.productName, d.grade, d.batchCode) },
      { label: S.ROW_REQUESTED, value: S.pair(kg(d.requestedKg), kg(d.dispatchedKg)) },
      { label: S.ROW_DISPATCH_REF, value: d.dispatchReference ?? dash },
      { label: S.ROW_TRANSPORT, value: d.transport ?? dash },
      { label: S.ROW_RECEIVED, value: S.kg(kg(d.receivedKg)) },
      { label: S.ROW_DAMAGED, value: S.triple(kg(d.damagedKg), kg(d.missingKg), kg(d.excessKg)) },
      { label: S.ROW_STILL_EXPECTED, value: S.kg(formatKg(balance.stillExpectedGrams)) },
      { label: S.ROW_MISMATCH, value: S.MISMATCH[balance.mismatch.kind](formatKg(balance.mismatch.grams)) },
      { label: S.ROW_REASON, value: d.reason ?? dash },
    ];
  });

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        switchMap((params) => this.transfers.get(params.get('id') ?? '')),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((d) => this.detail.set(d));
  }

  badge(d: TransferDetail): string {
    return STATUS_BADGE[d.status];
  }

  icon(d: TransferDetail): string {
    return STATUS_ICON[d.status];
  }

  when(e: TimelineEvent): string {
    return formatDateTime24(e.at);
  }

  what(e: TimelineEvent): string {
    return S.TIMELINE[e.kind](formatKg(parseKgToGrams(e.qtyKg ?? '0') ?? 0));
  }
}
