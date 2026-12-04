/**
 * Accounts & Finance → Return Detail (design 34.png).
 *
 * Reads one return through ReturnsService (MOCK today; `GET /admin/returns/{id}` in reality). A list
 * id shows that return; any other id shows the design's RMA-2026-00125. "Approval" / "Reject" open a
 * confirm dialog that has NO design image (it reuses this screen's card and button styling), then
 * decide the return in the in-memory store, so the list reflects it. BR-61: a decided return
 * cannot be decided again, so the buttons disappear once it leaves review.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import { FINANCE_LIST_STYLES } from '../invoices/finance-list.styles';
import { formatDate, formatDateTime, formatRupees } from '../invoices/invoices.logic';
import { RETURN_STATUS_BADGE, canDecide, type ReturnDecision, type ReturnDetail } from './returns.logic';
import { ReturnsService } from './returns.service';
import { RETURNS_STRINGS as S } from './returns.strings';

const TOAST_MS = 4000;

@Component({
  selector: 'tohfa-return-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_LIST_STYLES,
    `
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
      .sub-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .layout {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-16);
        align-items: start;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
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
        padding: var(--space-10) var(--space-16);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .panel-head .icon {
        font-size: var(--icon-row-action);
      }
      .body {
        padding: var(--space-12) var(--space-16) var(--space-16);
      }
      .grid2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12) var(--space-16);
        margin: 0;
      }
      .grid2 .full {
        grid-column: 1 / -1;
      }
      dt {
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--tohfa-muted);
      }
      dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-xbold);
      }
      dd.plain {
        font-weight: var(--fw-medium);
      }
      .name {
        margin: 0;
        font-size: var(--fs-body);
        font-weight: var(--fw-xbold);
      }
      .evidence {
        display: flex;
        gap: var(--space-10);
      }
      .photo {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-4);
        width: calc(var(--space-32) * 2);
        height: calc(var(--space-32) * 2);
        border: var(--border-dropzone);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
        font-size: var(--fs-badge-s);
        color: var(--tohfa-slate);
        text-align: center;
      }
      .photo u {
        cursor: pointer;
      }
      .timeline-body {
        padding: var(--space-16);
      }
      .footer-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
      }
      .footer-actions .btn {
        min-width: calc(var(--space-32) * 4);
      }
      @media (max-width: 1100px) {
        .layout {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <a routerLink="/finance/returns" class="back">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK }}
    </a>

    <ng-container *ngIf="detail() as d">
      <header class="page-head">
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">sync_alt</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.DETAIL_TITLE }}</h1>
          <span class="sub-head">
            {{ d.rmaId }}
            <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(d)" role="status">{{ S.DETAIL_STATUS[d.status] }}</span>
          </span>
        </div>
      </header>

      <div class="layout">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ S.CARD_CUSTOMER }}</h2>
            <div class="body">
              <p class="name">{{ d.customerName }}</p>
              <span class="sub">{{ S.customerLine(d.customerId, d.maskedMobile) }}</span>
            </div>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">receipt</span>{{ S.CARD_ORDER }}</h2>
            <dl class="body grid2">
              <div><dt>{{ S.ORDER_ID }}</dt><dd>{{ d.orderId }}</dd></div>
              <div><dt>{{ S.ORDER_DATE }}</dt><dd>{{ date(d.orderDate) }}</dd></div>
              <div><dt>{{ S.WAREHOUSE }}</dt><dd>{{ d.warehouseName }}</dd></div>
              <div><dt>{{ S.SALES_CHANNEL }}</dt><dd>{{ S.ORDER_CHANNEL[d.channel] }}</dd></div>
              <div class="full"><dt>{{ S.PAYMENT_STATUS }}</dt><dd>{{ d.paymentPaid ? S.PAID : S.UNPAID }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.CARD_PRODUCT }}</h2>
            <dl class="body grid2">
              <div><dt>{{ S.PRODUCT }}</dt><dd>{{ d.product }}</dd></div>
              <div><dt>{{ S.GRADE }}</dt><dd>{{ d.grade }}</dd></div>
              <div><dt>{{ S.QTY_PURCHASED }}</dt><dd>{{ S.kgUpper(d.purchasedKg) }}</dd></div>
              <div><dt>{{ S.UNIT_PRICE }}</dt><dd>{{ S.perKg(money(d.unitPricePaise)) }}</dd></div>
              <div class="full"><dt>{{ S.LINE_TOTAL }}</dt><dd>{{ money(d.lineTotalPaise) }}</dd></div>
            </dl>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">warning</span>{{ S.CARD_ISSUE }}</h2>
            <dl class="body grid2">
              <div>
                <dt>{{ S.ISSUE_CATEGORY }}</dt>
                <dd><span class="tohfa-badge tohfa-badge-sm tohfa-badge-warning">{{ S.ISSUE[d.issueCategory] }}</span></dd>
              </div>
              <div><dt>{{ S.REPORTED_DATE }}</dt><dd>{{ date(d.reportedDate) }}</dd></div>
              <div class="full"><dt>{{ S.DESCRIPTION }}</dt><dd class="plain">{{ d.description || S.NOT_AVAILABLE }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">photo_library</span>{{ S.CARD_EVIDENCE }}</h2>
            <div class="body evidence">
              <span class="photo" *ngFor="let p of photos(d)">
                {{ S.EVIDENCE_PHOTO }}
                <span>{{ S.EVIDENCE_OR }} <u>{{ S.EVIDENCE_BROWSE }}</u></span>
              </span>
            </div>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">confirmation_number</span>{{ S.CARD_TICKET }}</h2>
            <dl class="body grid2">
              <div><dt>{{ S.ISSUE_TICKET }}</dt><dd>{{ d.ticketId }}</dd></div>
              <div><dt>{{ S.RMA_ID }}</dt><dd>{{ d.rmaId }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.CARD_RETURN_QTY }}</h2>
            <dl class="body grid2">
              <div class="full"><dt>{{ S.REQUESTED_RETURN_QTY }}</dt><dd>{{ S.kgUpper(d.returnQtyKg) }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">autorenew</span>{{ S.CARD_RESOLUTION }}</h2>
            <div class="body"><span class="strong">{{ S.RESOLUTION[d.resolution] }}</span></div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.CARD_TIMELINE }}</h2>
            <ol class="timeline timeline-body">
              <li class="step" *ngFor="let t of d.timeline">
                <span class="dot" [class.err]="t.kind === 'REJECTED'" aria-hidden="true">
                  <span class="material-symbols-outlined icon">{{ t.kind === 'REJECTED' ? 'close' : 'check' }}</span>
                </span>
                <span>
                  <span class="step-title">{{ S.TIMELINE[t.kind] }}</span>
                  <span class="step-meta">{{ dateTime(t.at) }}</span>
                </span>
              </li>
            </ol>
          </section>
        </div>
      </div>

      <div class="footer-actions" *ngIf="canApprove && open(d)">
        <button type="button" class="btn btn-approve" (click)="confirm.set('approve')">{{ S.APPROVE }}</button>
        <button type="button" class="btn btn-reject" (click)="confirm.set('reject')">{{ S.REJECT }}</button>
      </div>

      <!-- Confirm dialog: no design image. -->
      <div class="tohfa-dialog-scrim" *ngIf="confirm() as c" (click)="confirm.set(null)">
        <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="rma-confirm-title" (click)="$event.stopPropagation()">
          <h2 class="dialog-title" id="rma-confirm-title">{{ c === 'approve' ? S.approveTitle(d.rmaId) : S.rejectTitle(d.rmaId) }}</h2>
          <p class="dialog-body">{{ c === 'approve' ? S.APPROVE_BODY : S.REJECT_BODY }}</p>
          <div class="dialog-actions">
            <button type="button" class="btn btn-outline" (click)="confirm.set(null)">{{ S.CANCEL }}</button>
            <button type="button" class="btn" [ngClass]="c === 'approve' ? 'btn-approve' : 'btn-danger'" (click)="decide(d, c)">
              {{ c === 'approve' ? S.CONFIRM_APPROVE : S.CONFIRM_REJECT }}
            </button>
          </div>
        </div>
      </div>
    </ng-container>

    <p class="tohfa-banner toast" [ngClass]="toast()!.ok ? 'tohfa-banner-success' : 'tohfa-banner-warning'" *ngIf="toast()" role="status">
      <span>{{ toast()!.text }}</span>
      <button type="button" [attr.aria-label]="S.DISMISS" (click)="toast.set(null)">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </p>
  `,
})
export class ReturnDetailComponent implements OnInit {
  private readonly returns = inject(ReturnsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  // UI gating only; the API re-checks `rma.refund.approve` on approve and reject (BR-61).
  readonly canApprove = this.rbac.canMutate('rma.refund.approve');

  readonly detail = signal<ReturnDetail | null>(null);
  readonly confirm = signal<ReturnDecision | null>(null);
  readonly toast = signal<{ text: string; ok: boolean } | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        switchMap((params) => this.returns.get(params.get('id') ?? '')),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((d) => this.detail.set(d));
    this.destroyRef.onDestroy(() => {
      if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    });
  }

  @HostListener('document:keydown.escape')
  closeDialog(): void {
    this.confirm.set(null);
  }

  decide(d: ReturnDetail, decision: ReturnDecision): void {
    this.returns
      .decide(d.rmaId, decision)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (next) => {
          this.confirm.set(null);
          this.detail.set(next);
          this.show(decision === 'approve' ? S.approved(next.rmaId) : S.rejected(next.rmaId), true);
        },
        error: () => {
          this.confirm.set(null);
          this.show(S.DECISION_FAILED, false);
        },
      });
  }

  open(d: ReturnDetail): boolean {
    return canDecide(d.status);
  }

  badge(d: ReturnDetail): string {
    return RETURN_STATUS_BADGE[d.status];
  }

  photos(d: ReturnDetail): number[] {
    return Array.from({ length: d.evidenceCount }, (_, i) => i);
  }

  money(paise: number): string {
    return formatRupees(paise, { whole: true });
  }

  date(value: string): string {
    return formatDate(value, true);
  }

  dateTime(value: string): string {
    return formatDateTime(value);
  }

  private show(text: string, ok: boolean): void {
    this.toast.set({ text, ok });
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), TOAST_MS);
  }
}
