/**
 * Accounts & Finance → Deduct Money from a customer's wallet (design 63.png, SA-M11-S04).
 *
 * The amount is held as typed and parsed to integer paise for every check; the Balance Preview
 * follows it live. "Review Deduction" stays disabled until `validateDeduction` passes (positive,
 * at most 2 decimals, never above the balance; reason, fiscal tag, description and confirmation
 * present). Changing the amount clears the confirmation, because the confirmation names the amount.
 * Review opens an in-page confirmation; confirming sends the deduction (one Idempotency-Key per
 * review, so a double click moves money once) and returns to the customer wallet with a banner.
 * Data: CustomerWalletService (MOCK DATA).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type ElementRef, ViewChild, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Paise } from '@tohfa/shared-types';
import {
  DESCRIPTION_MAX,
  REASON_CATEGORIES,
  balancePreview,
  formatRupees,
  parseRupeesToPaise,
  validateDeduction,
  type CustomerWallet,
  type DeductionDraft,
  type DeductionError,
  type ReasonCategory,
} from './customer-wallet.logic';
import { MOCK_DEFAULT_AMOUNT } from './customer-wallet.mock';
import { CustomerWalletService } from './customer-wallet.service';
import { WALLET_STRINGS as S } from './customer-wallet.strings';
import { WALLET_SHARED_STYLES } from './customer-wallet.styles';

type Field = 'amount' | 'reason' | 'tag' | 'description';

const FIELD_ERRORS: Readonly<Record<Field, readonly DeductionError[]>> = {
  amount: ['AMOUNT_REQUIRED', 'AMOUNT_INVALID', 'AMOUNT_NOT_POSITIVE', 'AMOUNT_EXCEEDS_BALANCE'],
  reason: ['REASON_REQUIRED'],
  tag: ['FISCAL_TAG_REQUIRED'],
  description: ['DESCRIPTION_REQUIRED', 'DESCRIPTION_TOO_LONG'],
};

@Component({
  selector: 'tohfa-customer-wallet-deduct',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WALLET_SHARED_STYLES,
    `
      .head-chip .icon {
        color: var(--tohfa-amber);
      }
      .cust-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .cur {
        text-align: right;
      }
      .cur-label {
        display: block;
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .cur-value {
        display: block;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
      }
      .grid {
        display: grid;
        grid-template-columns: 1.6fr 1fr;
        gap: var(--space-14);
        align-items: start;
      }
      .form {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .form .card-title {
        margin: 0;
      }
      .amount-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-24) var(--space-16);
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-amber);
        border-radius: var(--r-card);
      }
      .amount-box:focus-within {
        box-shadow: var(--tohfa-focus-ring);
      }
      .amount-box.invalid {
        border-color: var(--err);
      }
      .rupee {
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .amount-input {
        width: 100%;
        border: none;
        outline: none;
        background: transparent;
        text-align: center;
        font-family: var(--font);
        font-size: var(--fs-hero);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }
      .amount-input:focus-visible {
        box-shadow: none;
      }
      .presets-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: var(--space-7);
      }
      .presets-head .tohfa-label {
        margin: 0;
        font-size: var(--fs-badge);
      }
      .config-tag {
        font-size: var(--fs-badge-s);
        color: var(--tohfa-slate);
      }
      .presets {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-10);
      }
      .chip {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-10) var(--space-12);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .chip:hover {
        background: var(--tohfa-page);
      }
      .chip.selected {
        background: var(--tohfa-amber-tint);
        border: 1px dashed var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .chip.custom {
        grid-column: 1 / -1;
        border-style: dashed;
        color: var(--tohfa-slate);
      }
      .chip.custom.selected {
        color: var(--tohfa-brown);
      }
      .select-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }
      .select-wrap select.tohfa-input {
        appearance: none;
        padding-right: var(--space-32);
        cursor: pointer;
      }
      .select-chevron {
        position: absolute;
        right: var(--space-12);
        color: var(--tohfa-slate);
        font-size: var(--icon-btn);
        pointer-events: none;
      }
      .field .tohfa-label {
        font-size: var(--fs-badge);
      }
      .field .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-weight: var(--fw-semi);
      }
      textarea.tohfa-input {
        min-height: calc(var(--space-32) * 3);
        resize: vertical;
      }
      .counter {
        display: block;
        margin-top: var(--space-4);
        text-align: right;
        font-size: var(--fs-badge-s);
        color: var(--tohfa-muted);
      }
      .err {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        color: var(--err);
      }
      .confirm {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }
      .confirm input {
        flex: none;
      }

      .pv-row {
        display: flex;
        justify-content: space-between;
        padding: var(--space-14) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .pv-row strong {
        font-weight: var(--fw-xbold);
      }
      .pv-new {
        display: flex;
        justify-content: space-between;
        margin-top: var(--space-14);
        padding: var(--space-14) var(--space-12);
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--ok);
        font-weight: var(--fw-xbold);
      }
      .pv-new strong {
        font-size: var(--fs-card);
      }
      .pv-new.negative {
        background: var(--err-bg);
        color: var(--err);
      }

      .footer {
        position: sticky;
        bottom: 0;
        z-index: 4;
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-14) var(--space-18);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
      }
      .btn-cancel {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: var(--border-card);
        padding: var(--space-10) var(--space-24);
        font-size: var(--fs-cell);
        text-decoration: none;
      }
      .btn-cancel:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
        text-decoration: none;
      }

      /* ---------- Review dialog ---------- */
      .dialog {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        padding: var(--space-24);
      }
      .dialog-close {
        position: absolute;
        top: var(--space-16);
        right: var(--space-16);
        width: 32px;
        height: 32px;
        padding: 0;
        border: var(--border-card);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .dialog-close:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
      }
      .dialog-close .icon {
        font-size: 18px;
      }
      .dialog h2 {
        margin: 0;
        font-size: var(--fs-title-dialog);
      }
      .dialog p {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .review {
        margin: 0;
        border: var(--border-card);
        border-radius: var(--r-md);
      }
      .review div {
        display: flex;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-10) var(--space-12);
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .review div:last-child {
        border-bottom: none;
      }
      .review dt {
        color: var(--tohfa-slate);
      }
      .review dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
        overflow-wrap: anywhere;
      }
      .dialog-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-12);
      }

      @media (max-width: 1100px) {
        .grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">do_not_disturb_on</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.DEDUCT_TITLE }}</h1>
        <p class="page-subtitle">{{ S.DEDUCT_SUBTITLE }}</p>
      </div>
      <a
        class="tohfa-btn tohfa-btn-secondary"
        style="margin-left: auto; text-decoration: none;"
        [routerLink]="wallet() ? ['/wallet/customers', wallet()!.customerId] : ['/wallet/customers']"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Customer Wallet
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="error() as e" role="alert">{{ e }}</p>

    <ng-container *ngIf="wallet() as w">
      <section class="card cust-card">
        <div class="who">
          <span class="avatar" aria-hidden="true"><span class="material-symbols-outlined icon">person</span></span>
          <div>
            <p class="who-name">{{ w.name }}</p>
            <p class="who-meta">{{ S.customerId(w.code) }}</p>
          </div>
        </div>
        <div class="cur">
          <span class="cur-label">{{ S.CURRENT_WALLET_BALANCE }}</span>
          <span class="cur-value">{{ compact(w.balancePaise) }}</span>
        </div>
      </section>

      <div class="grid">
        <form class="card form" (ngSubmit)="openReview()" novalidate>
          <h2 class="card-title">{{ S.DEDUCT_AMOUNT }}</h2>

          <div>
            <label class="amount-box" [class.invalid]="show('amount')" for="ded-amount">
              <span class="rupee" aria-hidden="true">{{ S.RUPEE }}</span>
              <span class="visually-hidden">{{ S.AMOUNT_LABEL }}</span>
              <input
                #amountInput
                id="ded-amount"
                name="amount"
                class="amount-input"
                inputmode="decimal"
                autocomplete="off"
                [placeholder]="S.AMOUNT_PLACEHOLDER"
                [ngModel]="amount()"
                (ngModelChange)="setAmount($event ?? '')"
                (blur)="touch('amount')"
                [attr.aria-invalid]="show('amount')"
                aria-describedby="ded-amount-err"
              />
            </label>
            <span class="err" id="ded-amount-err" *ngIf="show('amount')">{{ firstError('amount') }}</span>
          </div>

          <div>
            <div class="presets-head">
              <span class="tohfa-label">{{ S.PRESETS }}</span>
              <span class="config-tag">{{ S.CONFIG_DRIVEN }}</span>
            </div>
            <div class="presets" role="group" [attr.aria-label]="S.PRESETS">
              <button
                type="button"
                class="chip"
                *ngFor="let p of presets()"
                [class.selected]="!custom() && amountPaise() === p"
                [attr.aria-pressed]="!custom() && amountPaise() === p"
                (click)="pickPreset(p)"
              >
                {{ compact(p) }}
              </button>
              <button type="button" class="chip custom" [class.selected]="custom()" [attr.aria-pressed]="custom()" (click)="pickCustom()">
                {{ S.CUSTOM }}
              </button>
            </div>
          </div>

          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="ded-reason">{{ S.REASON_CATEGORY }}</label>
            <div class="select-wrap">
              <select id="ded-reason" name="reason" class="tohfa-input" [ngModel]="reason()" (ngModelChange)="reason.set($event)" (blur)="touch('reason')">
                <option value="" disabled>{{ S.REASON_PLACEHOLDER }}</option>
                <option *ngFor="let r of reasons" [value]="r">{{ S.REASON[r] }}</option>
              </select>
              <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
            </div>
            <span class="err" *ngIf="show('reason')">{{ firstError('reason') }}</span>
          </div>

          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="ded-tag">{{ S.FISCAL_TAG }}</label>
            <input
              id="ded-tag"
              name="tag"
              class="tohfa-input"
              autocomplete="off"
              [placeholder]="S.FISCAL_TAG_PLACEHOLDER"
              [ngModel]="tag()"
              (ngModelChange)="tag.set($event ?? '')"
              (blur)="touch('tag')"
            />
            <span class="err" *ngIf="show('tag')">{{ firstError('tag') }}</span>
          </div>

          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="ded-desc">{{ S.DESCRIPTION }}</label>
            <textarea
              id="ded-desc"
              name="description"
              class="tohfa-input"
              [attr.maxlength]="descriptionMax"
              [placeholder]="S.DESCRIPTION_PLACEHOLDER"
              [ngModel]="description()"
              (ngModelChange)="description.set($event ?? '')"
              (blur)="touch('description')"
            ></textarea>
            <span class="counter" aria-live="polite">{{ S.counter(description().length, descriptionMax) }}</span>
            <span class="err" *ngIf="show('description')">{{ firstError('description') }}</span>
          </div>

          <label class="confirm">
            <input type="checkbox" class="tohfa-checkbox" name="confirmed" [ngModel]="confirmed()" (ngModelChange)="confirmed.set($event === true)" />
            {{ S.confirmDeduct(fixed(amountPaise() ?? 0)) }}
          </label>
        </form>

        <aside class="card">
          <h2 class="card-title">{{ S.PREVIEW_TITLE }}</h2>
          <div class="pv-row"><span>{{ S.CURRENT_BALANCE }}</span><strong>{{ compact(preview().currentPaise) }}</strong></div>
          <div class="pv-row"><span>{{ S.DEDUCTION }}</span><strong class="debit">{{ fixed(-preview().deductionPaise) }}</strong></div>
          <div class="pv-new" [class.negative]="preview().newBalancePaise < 0">
            <span>{{ S.NEW_BALANCE }}</span><strong>{{ compact(preview().newBalancePaise) }}</strong>
          </div>
        </aside>
      </div>

      <footer class="footer">
        <a class="tohfa-btn btn-cancel" [routerLink]="['/wallet/customers', w.customerId]">{{ S.CANCEL }}</a>
        <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!valid()" (click)="openReview()">{{ S.REVIEW }}</button>
      </footer>

      <div class="tohfa-dialog-scrim" *ngIf="reviewing()" (click)="closeReview()">
        <div class="tohfa-dialog dialog" role="dialog" aria-modal="true" aria-labelledby="ded-review-title" (click)="$event.stopPropagation()" (keydown.escape)="closeReview()">
          <button type="button" class="dialog-close" [attr.aria-label]="S.CLOSE" [disabled]="submitting()" (click)="closeReview()">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
          <h2 id="ded-review-title">{{ S.REVIEW_TITLE }}</h2>
          <p>{{ S.REVIEW_SUB }}</p>
          <dl class="review">
            <div><dt>{{ S.REVIEW_CUSTOMER }}</dt><dd>{{ w.name }} · {{ w.code }}</dd></div>
            <div><dt>{{ S.REVIEW_AMOUNT }}</dt><dd class="debit">{{ fixed(-preview().deductionPaise) }}</dd></div>
            <div><dt>{{ S.NEW_BALANCE }}</dt><dd>{{ fixed(preview().newBalancePaise) }}</dd></div>
            <div><dt>{{ S.REVIEW_REASON }}</dt><dd>{{ reasonLabel() }}</dd></div>
            <div><dt>{{ S.REVIEW_TAG }}</dt><dd>{{ tag().trim() }}</dd></div>
            <div><dt>{{ S.REVIEW_DESCRIPTION }}</dt><dd>{{ description().trim() }}</dd></div>
          </dl>
          <div class="dialog-actions">
            <button type="button" class="tohfa-btn btn-cancel" [disabled]="submitting()" (click)="closeReview()">{{ S.BACK_TO_EDIT }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="submitting()" (click)="confirm()">{{ S.CONFIRM }}</button>
          </div>
        </div>
      </div>
    </ng-container>
  `,
})
export class CustomerWalletDeductComponent implements OnInit {
  private readonly service = inject(CustomerWalletService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('amountInput') private amountInput?: ElementRef<HTMLInputElement>;

  readonly S = S;
  readonly reasons = REASON_CATEGORIES;
  readonly descriptionMax = DESCRIPTION_MAX;

  readonly wallet = signal<CustomerWallet | null>(null);
  readonly presets = signal<readonly Paise[]>([]);
  readonly amount = signal(MOCK_DEFAULT_AMOUNT);
  readonly custom = signal(false);
  readonly reason = signal<ReasonCategory | ''>('WALLET_CORRECTION');
  readonly tag = signal('');
  readonly description = signal('');
  readonly confirmed = signal(false);
  readonly touched = signal<ReadonlySet<Field>>(new Set());
  readonly reviewing = signal(false);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  /** One key per review, so a repeated confirm replays instead of deducting twice. */
  private idempotencyKey = '';

  readonly amountPaise = computed(() => parseRupeesToPaise(this.amount()));
  readonly balance = computed(() => this.wallet()?.balancePaise ?? 0);
  readonly preview = computed(() => balancePreview(this.balance(), this.amountPaise()));

  readonly draft = computed<DeductionDraft>(() => ({
    amount: this.amount(),
    reasonCategory: this.reason(),
    fiscalTag: this.tag(),
    description: this.description(),
    confirmed: this.confirmed(),
  }));
  readonly errors = computed(() => validateDeduction(this.draft(), this.balance()));
  readonly valid = computed(() => this.wallet() !== null && this.errors().length === 0);
  readonly reasonLabel = computed(() => {
    const r = this.reason();
    return r === '' ? '' : S.REASON[r];
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.service
      .wallet(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((w) => this.wallet.set(w));
    this.service
      .presets()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((p) => this.presets.set(p));
  }

  setAmount(value: string): void {
    if (value !== this.amount()) this.confirmed.set(false);
    this.amount.set(value);
    this.touch('amount');
  }

  pickPreset(paise: Paise): void {
    this.custom.set(false);
    this.setAmount(this.service.toMoney(paise));
  }

  pickCustom(): void {
    this.custom.set(true);
    this.amountInput?.nativeElement.focus();
    this.amountInput?.nativeElement.select();
  }

  touch(field: Field): void {
    if (this.touched().has(field)) return;
    this.touched.update((t) => new Set([...t, field]));
  }

  /** Field errors appear once the field has been touched; the amount's also while typing. */
  show(field: Field): boolean {
    return this.touched().has(field) && this.firstError(field) !== '';
  }

  firstError(field: Field): string {
    const found = this.errors().find((e) => FIELD_ERRORS[field].includes(e));
    return found === undefined ? '' : S.ERROR[found];
  }

  openReview(): void {
    if (!this.valid()) {
      this.touched.set(new Set<Field>(['amount', 'reason', 'tag', 'description']));
      return;
    }
    this.error.set(null);
    this.idempotencyKey = crypto.randomUUID();
    this.reviewing.set(true);
  }

  closeReview(): void {
    if (this.submitting()) return;
    this.reviewing.set(false);
  }

  confirm(): void {
    const w = this.wallet();
    const paise = this.amountPaise();
    const reason = this.reason();
    if (w === null || paise === null || reason === '' || !this.valid()) return;
    this.submitting.set(true);
    this.service
      .deduct(
        w.customerId,
        {
          amount: this.service.toMoney(paise),
          reasonCategory: reason,
          fiscalTag: this.tag().trim(),
          description: this.description().trim(),
          reason: S.apiReason(S.REASON[reason], this.tag().trim(), this.description().trim()),
        },
        this.idempotencyKey,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.submitting.set(false);
          this.reviewing.set(false);
          void this.router.navigate(['/wallet/customers', res.wallet.customerId], { queryParams: { deducted: res.transactionId } });
        },
        error: () => {
          this.submitting.set(false);
          this.reviewing.set(false);
          this.error.set(S.DEDUCT_FAILED);
        },
      });
  }

  compact(paise: number): string {
    return formatRupees(paise, 'compact');
  }

  fixed(paise: number): string {
    return formatRupees(paise);
  }
}
