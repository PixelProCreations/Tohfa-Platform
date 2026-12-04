/**
 * Accounts & Finance → Expense Detail (design 70, SA-M11-S27a), opened from the Expenses list.
 *
 * Any id shows the matching in-memory expense, else design 70's EXP-001245. Edit reopens the
 * Add Expense modal prefilled; Cancel marks the expense cancelled after a confirm. Both are
 * mock-only: BR-62 §5 defines no edit or cancel workflow (see expenses.service.ts, spec gap 1).
 * The receipt View shows the voucher details and Download saves them as a text voucher; the file
 * itself is never stored (spec gap 3).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import { formatDay, formatInr } from '../finance-reports/finance-reports.logic';
import { FINANCE_STYLES, downloadText } from '../finance-reports/finance.styles';
import { AddExpenseModalComponent } from './add-expense-modal.component';
import { EXPENSE_STATUS_BADGE, type Expense } from './expenses.logic';
import { ExpensesService } from './expenses.service';
import { EXPENSES_STRINGS as S } from './expenses.strings';

@Component({
  selector: 'tohfa-expense-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, AddExpenseModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      .back { display: inline-flex; align-items: center; color: var(--tohfa-ink); text-decoration: none; padding: var(--space-4); border-radius: var(--r-sm); }
      .back:hover { background: var(--tohfa-amber-tint); }
      .back:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .head-left { align-items: center; }
      .id-line { display: flex; align-items: center; gap: var(--space-6); font-size: var(--fs-badge); color: var(--tohfa-slate); font-weight: var(--fw-semi); }
      .grid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: var(--space-14); align-items: start; }
      .col { display: flex; flex-direction: column; gap: var(--space-14); }
      .panel { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-14); padding: var(--space-14) var(--space-16); background: var(--tohfa-page); border-radius: var(--r-md); }
      .panel .full { grid-column: 1 / -1; padding-bottom: var(--space-12); border-bottom: var(--border-card); }
      .panel .rule { padding-bottom: var(--space-12); border-bottom: var(--border-card); }
      .lbl { display: block; font-size: var(--fs-badge-s); font-weight: var(--fw-semi); color: var(--tohfa-muted); }
      .val { display: block; margin-top: var(--space-4); font-size: var(--fs-cell); font-weight: var(--fw-xbold); }
      .receipt { display: flex; align-items: center; gap: var(--space-12); }
      .receipt .tohfa-kpi-chip { width: auto; height: auto; padding: var(--space-12); background: var(--tohfa-amber-tint); color: var(--tohfa-amber); }
      .receipt-links { display: flex; gap: var(--space-12); margin-top: var(--space-4); }
      .timeline { display: flex; flex-direction: column; gap: var(--space-14); margin: 0; padding: 0; list-style: none; }
      .timeline li { display: flex; align-items: center; gap: var(--space-10); font-size: var(--fs-dense); font-weight: var(--fw-bold); }
      .dot { width: var(--space-10); height: var(--space-10); border-radius: var(--r-circle); background: var(--ok); }
      .dot.err { background: var(--err); }
      .dot.info { background: var(--info); }
      .action-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-10); }
      .action {
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-6);
        min-height: calc(var(--tohfa-min-touch-target) * 1.5);
        border: var(--border-card); border-radius: var(--r-md); background: var(--tohfa-surface);
        color: var(--tohfa-ink); font-family: var(--font); font-size: var(--fs-badge); font-weight: var(--fw-bold); cursor: pointer;
      }
      .action:hover:not(:disabled) { background: var(--tohfa-page); }
      .action:disabled { opacity: 0.5; cursor: not-allowed; }
      .action:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .action .icon { font-size: var(--icon-btn); }
      .a-edit .icon { color: var(--tohfa-amber); }
      .a-cancel .icon { color: var(--err); }
      .a-view .icon { color: var(--tohfa-amber); }
      .note { margin: 0; font-size: var(--fs-cap); color: var(--tohfa-muted); }
      @media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <ng-container *ngIf="expense() as e">
      <header class="page-head">
        <div class="head-left">
          <a class="back" routerLink="/finance/expenses" [attr.aria-label]="S.BACK"><span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span></a>
          <span class="tohfa-kpi-chip head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">description</span></span>
          <div>
            <h1 class="page-title">{{ S.DETAIL_TITLE }}</h1>
            <span class="id-line">{{ e.id }} ·
              <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(e)">{{ S.STATUS[e.status] }}</span>
            </span>
          </div>
        </div>
      </header>

      <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
        <span>{{ n }}</span>
        <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
      </p>
      <p class="tohfa-banner tohfa-banner-danger" *ngIf="error() as err" role="alert">{{ err }}</p>

      <div class="grid">
        <div class="col">
          <section class="tohfa-card card">
            <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">account_balance</span>{{ S.SUMMARY_TITLE }}</h2>
            <div class="panel">
              <div><span class="lbl">{{ S.LBL_ID }}</span><span class="val">{{ e.id }}</span></div>
              <div><span class="lbl">{{ S.LBL_AMOUNT }}</span><span class="val">{{ money(e.amount) }}</span></div>
              <div><span class="lbl">{{ S.LBL_CATEGORY }}</span><span class="val">{{ S.CATEGORY[e.category] }}</span></div>
              <div><span class="lbl">{{ S.LBL_DATE }}</span><span class="val">{{ day(e.at) }}</span></div>
            </div>
          </section>

          <section class="tohfa-card card">
            <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.DETAILS_TITLE }}</h2>
            <div class="panel">
              <div class="full"><span class="lbl">{{ S.LBL_DESCRIPTION }}</span><span class="val">{{ e.description }}</span></div>
              <div class="rule"><span class="lbl">{{ S.LBL_METHOD }}</span><span class="val">{{ methodLabel(e) }}</span></div>
              <div class="rule"><span class="lbl">{{ S.LBL_VENDOR }}</span><span class="val">{{ e.vendor || S.NOT_AVAILABLE }}</span></div>
              <div><span class="lbl">{{ S.LBL_WAREHOUSE }}</span><span class="val">{{ e.warehouseShort }}</span></div>
              <div><span class="lbl">{{ S.LBL_CREATED_BY }}</span><span class="val">{{ e.createdBy }}</span></div>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card card">
            <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">receipt</span>{{ S.RECEIPT_TITLE }}</h2>
            <div class="receipt">
              <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">receipt_long</span></span>
              <div>
                <span class="val">{{ S.SUPPORTING_DOCUMENT }}</span>
                <span class="lbl" *ngIf="!e.receiptName">{{ S.NO_DOCUMENT }}</span>
                <span class="receipt-links">
                  <button type="button" class="link-btn" (click)="receiptOpen.set(true)">{{ S.VIEW }}</button>
                  <button type="button" class="link-btn" (click)="download(e)">{{ S.DOWNLOAD }}</button>
                </span>
              </div>
            </div>
          </section>

          <section class="tohfa-card card">
            <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">share</span>{{ S.TIMELINE_TITLE }}</h2>
            <ol class="timeline">
              <li *ngFor="let t of e.timeline"><span class="dot" [class.err]="t.kind === 'CANCELLED'" [class.info]="t.kind === 'EDITED'" aria-hidden="true"></span>{{ S.TIMELINE[t.kind] }}</li>
            </ol>
          </section>

          <section class="tohfa-card card">
            <h2 class="card-title"><span class="material-symbols-outlined icon" aria-hidden="true">bolt</span>{{ S.ACTIONS_TITLE }}</h2>
            <div class="action-grid">
              <button type="button" class="action a-edit" [disabled]="!canLog || e.status === 'CANCELLED'" (click)="editOpen.set(true)">
                <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.ACTION_EDIT }}
              </button>
              <button type="button" class="action a-cancel" [disabled]="!canLog || e.status === 'CANCELLED'" (click)="cancel(e)">
                <span class="material-symbols-outlined icon" aria-hidden="true">cancel</span>{{ S.ACTION_CANCEL }}
              </button>
              <button type="button" class="action a-view" (click)="receiptOpen.set(true)">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.ACTION_VIEW_RECEIPT }}
              </button>
            </div>
            <p class="note" *ngIf="canLog">{{ S.MOCK_NOTE }}</p>
          </section>
        </div>
      </div>

      <tohfa-add-expense-modal *ngIf="editOpen()" [expense]="e" (saved)="onSaved($event)" (closed)="editOpen.set(false)" />

      <div class="tohfa-dialog-scrim scrim" *ngIf="receiptOpen()" (click)="receiptOpen.set(false)">
        <div class="tohfa-dialog dialog" role="dialog" aria-modal="true" [attr.aria-label]="S.RECEIPT_DIALOG" (click)="$event.stopPropagation()">
          <div class="dialog-head">
            <h2><span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span>{{ S.RECEIPT_DIALOG }} · {{ e.id }}</h2>
            <button type="button" class="dialog-close" [attr.aria-label]="S.CLOSE" (click)="receiptOpen.set(false)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
          </div>
          <div class="dialog-body">
            <p class="tohfa-banner tohfa-banner-info">{{ S.RECEIPT_PREVIEW_NOTE }}</p>
            <dl class="dl">
              <div *ngFor="let line of voucherLines(e)"><dt>{{ line[0] }}</dt><dd>{{ line[1] }}</dd></div>
            </dl>
          </div>
          <div class="dialog-foot">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="receiptOpen.set(false)">{{ S.CLOSE }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download(e)"><span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.DOWNLOAD }}</button>
          </div>
        </div>
      </div>
    </ng-container>
  `,
})
export class ExpenseDetailComponent implements OnInit {
  private readonly service = inject(ExpensesService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  // UI gating only (and mock-only actions: no edit / cancel endpoint exists, BR-62 §5).
  readonly canLog = this.rbac.canMutate('finance.expense.log');

  readonly expense = signal<Expense | null>(null);
  readonly editOpen = signal(false);
  readonly receiptOpen = signal(false);
  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        switchMap((p) => this.service.get(p.get('id') ?? '')),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((e) => this.expense.set(e));
  }

  @HostListener('document:keydown.escape')
  closeReceipt(): void {
    this.receiptOpen.set(false);
  }

  onSaved(e: Expense): void {
    this.editOpen.set(false);
    this.expense.set(e);
    this.error.set(null);
    this.notice.set(S.updated(e.id));
  }

  cancel(e: Expense): void {
    if (!window.confirm(S.confirmCancel(e.id))) return;
    this.service
      .cancel(e.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (c) => {
          this.expense.set(c);
          this.notice.set(S.cancelled(c.id));
        },
        error: () => this.error.set(S.SAVE_FAILED),
      });
  }

  voucherLines(e: Expense): Array<readonly [string, string]> {
    return [
      [S.LBL_ID, e.id],
      [S.LBL_DATE, formatDay(e.at)],
      [S.LBL_CATEGORY, S.CATEGORY[e.category]],
      [S.LBL_AMOUNT, formatInr(e.amount)],
      [S.LBL_METHOD, S.METHOD[e.paymentMethod]],
      [S.LBL_VENDOR, e.vendor || S.NOT_AVAILABLE],
      [S.LBL_DESCRIPTION, e.description],
      [S.LBL_WAREHOUSE, e.warehouseName],
      [S.LBL_CREATED_BY, e.createdBy],
      [S.RECEIPT_FILE, e.receiptName ?? S.NO_DOCUMENT],
    ];
  }

  download(e: Expense): void {
    downloadText(S.voucherFile(e.id), S.voucherText(this.voucherLines(e)), 'text/plain;charset=utf-8');
  }

  money(p: number): string {
    return formatInr(p);
  }

  day(at: string): string {
    return formatDay(at);
  }

  methodLabel(e: Expense): string {
    // 70 prints "Cash"; bank transfers read as in the list.
    return S.METHOD[e.paymentMethod];
  }

  badge(e: Expense): string {
    return EXPENSE_STATUS_BADGE[e.status];
  }
}
