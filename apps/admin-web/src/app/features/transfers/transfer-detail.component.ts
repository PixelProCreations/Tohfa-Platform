/**
 * Inventory & Warehouse -> Transfer detail.
 *
 * Reads one transfer from GET /warehouse-transfers/{id} through TransfersService and offers the three
 * actions the API has, each behind its own permission (transfers.logic.ts `transferActions`):
 * approve (`transfer.high_value.approve`, PENDING_APPROVAL), cancel (`transfer.inter_warehouse.initiate`,
 * PENDING_APPROVAL, reason required) and receive (`transfer.inter_warehouse.receive`, IN_TRANSIT, one
 * received quantity per line, receipt note when short). The server enforces every one again, including
 * the destination-only rule for receive and the no-self-approval rule.
 *
 * Idempotency-Key: one per user attempt, kept across a retry of the same request. The API gives no
 * actor names beyond the initiator and no dispatch reference, "missing" or "excess" quantities, so
 * those mock rows are gone; the timeline lists only the steps the API stamped.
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
import { switchMap, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { formatKg } from '../inventory/inventory-dashboard.logic';
import {
  STATUS_BADGE,
  STATUS_ICON,
  buildReceiveBody,
  cancelReasonOf,
  formatDateTime24,
  makeWarehouseNameOf,
  nextAttemptKey,
  problemCode,
  toTransferDetail,
  transferActions,
  type Attempt,
  type TimelineEvent,
  type TransferDetail,
  type TransferDto,
} from './transfers.logic';
import { TransfersService } from './transfers.service';
import { TRANSFERS_STRINGS as S } from './transfers.strings';

interface DetailRow {
  label: string;
  value: string;
}

type ActionName = 'approve' | 'cancel' | 'receive';

@Component({
  selector: 'tohfa-transfer-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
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

      .actions-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
      }
      .btn-outline {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: var(--border-card);
        padding: 0 var(--space-14);
        font-size: var(--fs-dense);
      }
      .btn-danger {
        color: var(--err);
        border-color: var(--err);
      }
      .hint {
        margin: 0;
        padding: var(--space-12) var(--space-16) 0;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .lines {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--fs-badge);
      }
      .lines th,
      .lines td {
        padding: var(--space-8) var(--space-16);
        text-align: left;
        border-bottom: var(--border-divider);
      }
      .lines th {
        color: var(--tohfa-brown);
        font-weight: var(--fw-bold);
      }
      .lines .num {
        text-align: right;
      }
      .lines .tohfa-input {
        width: calc(var(--space-32) * 3);
        min-height: var(--tohfa-min-touch-target);
      }
      .form-field {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        padding: var(--space-12) var(--space-16) 0;
      }
      .form-actions {
        display: flex;
        gap: var(--space-8);
        padding: var(--space-12) var(--space-16) var(--space-16);
      }
      .muted {
        color: var(--tohfa-slate);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .banner-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }

      @media (max-width: 1000px) {
        .layout {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <p class="muted" *ngIf="loading()" role="status">{{ S.DETAIL_LOADING }}</p>
    <p class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="loadError() as e" role="alert">
      <span>{{ e }}</span>
      <button type="button" class="tohfa-btn btn-outline" (click)="reload()">{{ S.RETRY }}</button>
    </p>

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

      <p class="tohfa-banner tohfa-banner-success" *ngIf="notice() as n" role="status">{{ n }}</p>
      <p class="tohfa-banner tohfa-banner-danger" *ngIf="actionError() as e" role="alert">{{ e }}</p>

      <div class="actions-bar" *ngIf="actions().approve || actions().cancel || actions().receive">
        <button *ngIf="actions().approve" type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="busy()" [title]="S.APPROVE_HINT" (click)="approve(d)">
          <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.APPROVE }}
        </button>
        <button *ngIf="actions().cancel" type="button" class="tohfa-btn btn-outline btn-danger" [disabled]="busy()" (click)="cancelOpen.set(!cancelOpen())">
          <span class="material-symbols-outlined icon" aria-hidden="true">cancel</span>{{ S.CANCEL_TRANSFER }}
        </button>
      </div>

      <section class="tohfa-card panel" *ngIf="actions().cancel && cancelOpen()" aria-labelledby="trf-cancel-title">
        <h2 class="panel-head" id="trf-cancel-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">cancel</span>{{ S.CANCEL_TRANSFER }}
        </h2>
        <div class="form-field">
          <label class="tohfa-label" for="trf-cancel-reason">{{ S.CANCEL_REASON_LABEL }} <span aria-hidden="true">*</span></label>
          <textarea id="trf-cancel-reason" class="tohfa-input" rows="2" [ngModel]="cancelReason()" (ngModelChange)="cancelReason.set($event ?? '')"></textarea>
        </div>
        <div class="form-actions">
          <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="busy() || cancelValid() === null" (click)="cancel(d)">{{ S.CONFIRM_CANCEL }}</button>
        </div>
      </section>

      <div class="layout">
        <div style="display: flex; flex-direction: column; gap: var(--space-16);">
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

          <section class="tohfa-card panel" aria-labelledby="trf-lines-title">
            <h2 class="panel-head" id="trf-lines-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.LINES_TITLE }}
            </h2>
            <table class="lines">
              <thead>
                <tr>
                  <th>{{ S.COL_BATCH }}</th>
                  <th>{{ S.COL_GRADE }}</th>
                  <th class="num">{{ S.COL_SENT }}</th>
                  <th class="num">{{ S.COL_RECEIVED }}</th>
                  <th class="num">{{ S.COL_VARIANCE }}</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let l of d.lines">
                  <td>{{ l.batchCode }}</td>
                  <td>{{ S.grade(l.grade) }}</td>
                  <td class="num">{{ S.kg(kg(l.sentGrams)) }}</td>
                  <td class="num">{{ l.receivedGrams === null ? S.NOT_AVAILABLE : S.kg(kg(l.receivedGrams)) }}</td>
                  <td class="num">{{ l.varianceGrams === null ? S.NOT_AVAILABLE : S.kg(kg(l.varianceGrams)) }}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section class="tohfa-card panel" *ngIf="actions().receive" aria-labelledby="trf-receive-title">
            <h2 class="panel-head" id="trf-receive-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.RECEIVE_TITLE }}
            </h2>
            <p class="hint">{{ S.RECEIVE_HINT }}</p>
            <table class="lines">
              <tbody>
                <tr *ngFor="let l of d.lines">
                  <td>{{ l.batchCode }} · {{ S.kg(kg(l.sentGrams)) }}</td>
                  <td class="num">
                    <label class="visually-hidden" [for]="'trf-recv-' + l.id">{{ S.RECEIVED_QTY }} {{ l.batchCode }}</label>
                    <input
                      class="tohfa-input"
                      inputmode="decimal"
                      autocomplete="off"
                      [id]="'trf-recv-' + l.id"
                      [placeholder]="S.RECEIVED_QTY"
                      [ngModel]="entered()[l.id] ?? ''"
                      (ngModelChange)="setEntered(l.id, $event ?? '')"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
            <div class="form-field">
              <label class="tohfa-label" for="trf-receipt-note">{{ S.RECEIPT_NOTE }}</label>
              <textarea id="trf-receipt-note" class="tohfa-input" rows="2" [ngModel]="receiptNote()" (ngModelChange)="receiptNote.set($event ?? '')"></textarea>
            </div>
            <p class="hint" role="alert" *ngIf="receiveBlocker() as b">{{ b }}</p>
            <div class="form-actions">
              <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="busy() || receiveBlocker() !== null" (click)="receive(d)">{{ S.CONFIRM_RECEIVE }}</button>
            </div>
          </section>
        </div>

        <section class="tohfa-card panel" aria-labelledby="trf-timeline-title">
          <h2 class="panel-head" id="trf-timeline-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.TIMELINE_TITLE }}
          </h2>
          <ol class="timeline">
            <li class="step" *ngFor="let e of d.timeline">
              <span class="circle filled" aria-hidden="true">
                <span class="material-symbols-outlined icon">check</span>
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
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly detail = signal<TransferDetail | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly busy = signal(false);

  readonly cancelOpen = signal(false);
  readonly cancelReason = signal('');
  readonly entered = signal<Readonly<Record<string, string>>>({});
  readonly receiptNote = signal('');

  private names = makeWarehouseNameOf([], S.OTHER_WAREHOUSE);
  /** Per action, the key of the current attempt: kept across a retry of the same request. */
  private readonly attempts: Partial<Record<ActionName, Attempt>> = {};
  private id = '';

  /** UI gating only; the API re-checks each code, the destination scope and self-approval. */
  readonly actions = computed(() => {
    const d = this.detail();
    return d === null
      ? { approve: false, cancel: false, receive: false }
      : transferActions(d.status, (code) => this.rbac.canMutate(code));
  });

  readonly cancelValid = computed(() => cancelReasonOf(this.cancelReason()));

  readonly receiveBlocker = computed(() => {
    const d = this.detail();
    if (d === null) return null;
    const r = buildReceiveBody(d.lines, this.entered(), this.receiptNote());
    return r.ok ? null : S.RECEIVE_ERRORS[r.error];
  });

  readonly rows = computed<DetailRow[]>(() => {
    const d = this.detail();
    if (d === null) return [];
    const dash = S.NOT_AVAILABLE;
    const rows: DetailRow[] = [
      { label: S.ROW_TRANSFER, value: S.statusPill(d.transferNumber, S.STATUS[d.status]) },
      { label: S.ROW_FROM_TO, value: S.fromTo(d.fromWarehouseName, d.toWarehouseName) },
      { label: S.ROW_VALUE, value: d.totalValue || dash },
      { label: S.ROW_INITIATED_BY, value: d.initiatedByName ?? dash },
      { label: S.ROW_VEHICLE, value: d.vehicleNumber ?? dash },
      { label: S.ROW_SENT, value: S.kg(this.kg(d.sentGrams)) },
      { label: S.ROW_RECEIVED, value: d.receivedGrams === null ? dash : S.kg(this.kg(d.receivedGrams)) },
      { label: S.ROW_NOTES, value: d.notes ?? dash },
    ];
    if (d.receiptNumber !== null) rows.push({ label: S.ROW_RECEIPT_NUMBER, value: d.receiptNumber });
    if (d.receiptNote !== null) rows.push({ label: S.ROW_RECEIPT_NOTE, value: d.receiptNote });
    if (d.cancelReason !== null) rows.push({ label: S.ROW_CANCEL_REASON, value: d.cancelReason });
    const flags = [d.hasUnvaluedLines ? S.FLAG_UNVALUED : null, d.hasDiscrepancy ? S.FLAG_DISCREPANCY : null].filter(
      (f): f is string => f !== null,
    );
    if (flags.length > 0) rows.push({ label: S.ROW_FLAGS, value: flags.join(' · ') });
    return rows;
  });

  ngOnInit(): void {
    // Names: `warehouse.all.view` is not held by a Sub Warehouse Admin; a failure falls back to a generic name.
    this.transfers
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (w) => {
          this.names = makeWarehouseNameOf(w, S.OTHER_WAREHOUSE);
          this.refreshNames();
        },
        error: () => undefined,
      });
    this.route.paramMap
      .pipe(
        switchMap((params) => {
          this.id = params.get('id') ?? '';
          this.loading.set(true);
          this.loadError.set(null);
          return this.transfers.get(this.id);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (dto) => this.show(dto),
        error: (err: unknown) => this.failLoad(err),
      });
  }

  reload(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.transfers
      .get(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (dto) => this.show(dto), error: (err: unknown) => this.failLoad(err) });
  }

  approve(d: TransferDetail): void {
    const attempt = this.attemptFor('approve', d.id);
    this.run(this.transfers.approve(d.id, attempt.key), 'approve', S.approved(d.transferNumber));
  }

  receive(d: TransferDetail): void {
    const r = buildReceiveBody(d.lines, this.entered(), this.receiptNote());
    if (!r.ok) return;
    const attempt = this.attemptFor('receive', `${d.id}:${JSON.stringify(r.body)}`);
    this.run(this.transfers.receive(d.id, r.body, attempt.key), 'receive', S.received(d.transferNumber));
  }

  cancel(d: TransferDetail): void {
    const reason = this.cancelValid();
    if (reason === null) return;
    this.run(this.transfers.cancel(d.id, reason), 'cancel', S.cancelled(d.transferNumber));
  }

  setEntered(lineId: string, value: string): void {
    this.entered.update((e) => ({ ...e, [lineId]: value }));
  }

  badge(d: TransferDetail): string {
    return STATUS_BADGE[d.status];
  }

  icon(d: TransferDetail): string {
    return STATUS_ICON[d.status];
  }

  kg(grams: number): string {
    return formatKg(grams);
  }

  when(e: TimelineEvent): string {
    return formatDateTime24(e.at);
  }

  what(e: TimelineEvent): string {
    return S.TIMELINE[e.kind](formatKg(e.qtyGrams ?? 0));
  }

  private attemptFor(action: ActionName, fingerprint: string): Attempt {
    const next = nextAttemptKey(this.attempts[action] ?? null, fingerprint, () => crypto.randomUUID());
    this.attempts[action] = next;
    return next;
  }

  private run(call: Observable<TransferDto>, action: ActionName, success: string): void {
    this.busy.set(true);
    this.actionError.set(null);
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (dto) => {
        this.busy.set(false);
        delete this.attempts[action];
        this.cancelOpen.set(false);
        this.cancelReason.set('');
        this.entered.set({});
        this.receiptNote.set('');
        this.show(dto);
        this.notice.set(success);
      },
      // The attempt key is kept, so a retry of the same request replays instead of moving stock twice.
      error: (err: unknown) => {
        this.busy.set(false);
        this.actionError.set(S.problem(problemCode(err), S.ACTION_FAILED));
      },
    });
  }

  private rawDto: TransferDto | null = null;

  private show(dto: TransferDto): void {
    this.rawDto = dto;
    this.loading.set(false);
    this.detail.set(toTransferDetail(dto, this.names));
    // Receive quantities start empty: a count must be typed, never confirmed by default (it moves stock).
    this.entered.set({});
  }

  private refreshNames(): void {
    if (this.rawDto !== null) this.detail.set(toTransferDetail(this.rawDto, this.names));
  }

  private failLoad(err: unknown): void {
    this.loading.set(false);
    this.detail.set(null);
    this.loadError.set(S.problem(problemCode(err) === 'NOT_FOUND' ? 'NOT_FOUND' : null, S.DETAIL_FAILED));
  }
}
