/**
 * Cash Top-Up (view `cash_topup`), the wizard mobile's Super Admin customer flow opens from the
 * customer detail and the wallet (Dev: screens/warehouse/wallet-cashtopup/{CashTopUpScreen,
 * FiscalTagScreen, ConfirmCashTopUpScreen, TopUpSuccessScreen}.tsx through WalletFlow 'CashTopUp').
 *
 *   POST /admin/wallets/{customerId}/cash-topup   wallet.cash_topup.process (+ wallet.cash_topup.fiscal_tag, BR-18e)
 *   GET  /admin/customers/{id}/wallet             current balance for the preview (customer.wallet.view)
 *   GET  /warehouses?isActive=true                the "Collected At" picker (warehouse.all.view)
 *
 * This MOVES MONEY (root CLAUDE.md §2.4, BR-18d): every submit carries an Idempotency-Key. The key
 * is held by this component for the life of the wizard and is derived from the exact body
 * (customers.logic createIdempotencyKeys), so a retry of the same top-up after a timeout or a 5xx
 * reuses it and the server credits once; an edited amount, tag or warehouse is a new top-up with a
 * new key. After a success the key is dropped. Amounts are integer paise end to end (§2.2) and the
 * body's Money string is built from the paise. The cap check (BR-19) is UX only; the server decides.
 *
 * Steps (state, not URL, exactly as mobile keeps them on its stack): amount → fiscal tag → confirm
 * (with mobile's inline "Confirm Cash Top-Up?" step) → success. A reload restarts at the amount step.
 * The success screen shows the server's ledger row only (BR-18: the client never asserts a credit).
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
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { Paise } from '@tohfa/shared-types';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent } from './customers-parts.component';
import {
  CASH_TOPUP_CAP_PAISE,
  CASH_TOPUP_FISCAL_TAG_PERMISSION,
  CASH_TOPUP_PERMISSION,
  CUSTOMER_WALLET_PERMISSION,
  TOP_UP_PRESETS_PAISE,
  WAREHOUSE_LIST_PERMISSION,
  buildCashTopupBody,
  cashTopupError,
  createIdempotencyKeys,
  formatPaise,
  moneyToPaise,
  parseTopUpAmount,
  rupeesText,
  toTopUpReceiptRows,
  toWalletTxnRow,
  topUpCustomerFromProfile,
  validateFiscalTag,
  type CustomerProfileView,
  type InfoField,
  type TopUpCustomer,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { DASH, TOPUP_STRINGS } from './customers.strings';

type Step = 'amount' | 'fiscal' | 'confirm' | 'success';

interface Draft {
  amountPaise: Paise;
  warehouseId: string;
  warehouseName: string;
  fiscalCashTag: string;
}

@Component({
  selector: 'tohfa-customer-cash-topup',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .wizard {
        width: 100%;
        max-width: none;
      }

      .stepper {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-10);
        margin-bottom: var(--space-16);
        padding: 12px 16px;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }

      .step-item {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-muted);
      }

      .step-item.active {
        color: var(--tohfa-ink);
        font-weight: var(--fw-bold);
      }

      .step-item.done {
        color: var(--ok);
      }

      .step-num {
        width: 26px;
        height: 26px;
        border-radius: var(--r-circle);
        border: 1px solid var(--tohfa-border);
        background: var(--tohfa-page);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: var(--fw-bold);
        flex-shrink: 0;
      }

      .step-item.active .step-num {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: #ffffff;
      }

      .step-item.done .step-num {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
        color: var(--ok);
      }

      .cust-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-14);
        margin-bottom: var(--space-16);
      }

      .cust-left {
        display: flex;
        align-items: center;
        gap: var(--space-14);
      }

      .cust-avatar {
        width: 44px;
        height: 44px;
        border-radius: var(--r-circle);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .cust-bal {
        text-align: right;
      }

      .cust-bal-label {
        display: block;
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }

      .cust-bal-val {
        display: block;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }

      .topup-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }

      .topup-side {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
      }

      .panel-card {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }

      .panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 13px 18px;
        background: #faf6ef;
        border-bottom: var(--border-divider);
      }

      .panel-head h2 {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .panel-body {
        padding: var(--space-18);
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }

      .amount-box {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: 10px var(--space-16);
        border: 1.5px solid var(--tohfa-amber);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
      }

      .amount-box:focus-within {
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      .rupee-prefix {
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .amount-input {
        width: 100%;
        height: 46px;
        padding: 0;
        border: none;
        outline: none;
        background: transparent;
        font-family: var(--font);
        font-size: var(--fs-hero);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-ink);
      }

      .text-input {
        width: 100%;
        height: 44px;
        padding: 0 var(--space-12);
        border: var(--border-input);
        border-radius: var(--tohfa-radius-input);
        background: var(--tohfa-surface);
        font-family: var(--font);
        font-size: var(--fs-input);
        color: var(--tohfa-ink);
        text-transform: uppercase;
      }

      .text-input:focus {
        outline: none;
        border-color: var(--tohfa-amber);
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      .field-label {
        display: block;
        margin-bottom: var(--space-6);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .field-error {
        color: var(--err);
        font-size: var(--fs-dense);
        margin: var(--space-6) 0 0;
      }

      .note {
        margin: 0;
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-sm);
        font-size: var(--fs-dense);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-brown);
      }

      .note.warning {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
        color: var(--warn);
      }

      .note.danger {
        background: var(--err-bg);
        border-color: var(--err-bd);
        color: var(--err);
      }

      .amount-rows {
        margin: 0;
        padding: var(--space-6) var(--space-18) var(--space-16);
      }

      .amount-row {
        display: flex;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-12) 0;
        font-size: var(--fs-cell);
      }

      .amount-row + .amount-row {
        border-top: var(--border-divider);
      }

      .amount-row dt {
        color: var(--tohfa-slate);
      }

      .amount-row dd {
        margin: 0;
        font-weight: var(--fw-semi);
      }

      .amount-row.credit dd {
        color: var(--ok);
        font-weight: var(--fw-bold);
      }

      .amount-row.total {
        margin-top: var(--space-6);
        padding: var(--space-12);
        border-top: none;
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--ok);
      }

      .amount-row.total dt {
        color: var(--ok);
        font-weight: var(--fw-bold);
      }

      .amount-row.total dd {
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--ok);
      }

      .panel-card ::ng-deep .info-grid {
        border: none;
        border-radius: 0;
      }

      .section-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
      }

      .footer {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-10);
        margin-top: var(--space-16);
        padding: var(--space-14) var(--space-18);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }

      .final-confirm {
        margin-bottom: var(--space-16);
        border-color: var(--tohfa-amber);
      }

      .success-hero {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-20) 0;
        color: var(--ok);
      }

      .success-hero .material-symbols-outlined {
        font-size: 64px;
      }

      @media (max-width: 1000px) {
        .topup-grid {
          grid-template-columns: 1fr;
        }
        .stepper {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header
      [title]="title()"
      [subtitle]="customer?.name"
      icon="payments"
      [backText]="step() === 'amount' ? 'Back to Customer' : 'Previous Step'"
      (back)="goBack()"
    ></tohfa-customer-page-header>

    <div class="wizard">
      <tohfa-customer-state
        *ngIf="!canProcess"
        kind="empty"
        icon="lock"
        [title]="s.NOT_AVAILABLE_TITLE"
        [subtitle]="s.NOT_AVAILABLE_SUBTITLE"
      ></tohfa-customer-state>
      <tohfa-customer-state *ngIf="canProcess && topUpCustomer() === null" kind="empty" icon="person_search" [title]="s.START_AGAIN"></tohfa-customer-state>

      <ng-container *ngIf="canProcess && topUpCustomer() as c">
        <div *ngIf="step() !== 'success'" class="stepper" aria-label="Cash top-up steps">
          <div class="step-item" [class.active]="step() === 'amount'" [class.done]="step() === 'fiscal' || step() === 'confirm'">
            <span class="step-num">1</span>
            <span>{{ s.CASH_AMOUNT }}</span>
          </div>
          <div class="step-item" [class.active]="step() === 'fiscal'" [class.done]="step() === 'confirm'">
            <span class="step-num">2</span>
            <span>{{ s.FISCAL_TITLE }}</span>
          </div>
          <div class="step-item" [class.active]="step() === 'confirm'">
            <span class="step-num">3</span>
            <span>{{ s.CONFIRM_TITLE }}</span>
          </div>
        </div>

        <!-- ── Step 1: amount ───────────────────────────────── -->
        <ng-container *ngIf="step() === 'amount'">
          <section class="card cust-banner">
            <div class="cust-left">
              <span class="cust-avatar" aria-hidden="true"><span class="material-symbols-outlined">person</span></span>
              <div>
                <p class="row-title" style="margin: 0 0 2px;">{{ c.name }} · {{ c.code }}</p>
                <p class="row-meta" style="margin: 0;">{{ c.mobileMasked }}</p>
              </div>
            </div>
            <div class="cust-bal">
              <span class="cust-bal-label">{{ s.CURRENT_BALANCE }}</span>
              <span class="cust-bal-val">{{ paise(currentBalance()) }}</span>
            </div>
          </section>

          <div class="topup-grid">
            <section class="panel-card">
              <div class="panel-head">
                <h2><label for="topup-amount">{{ s.CASH_AMOUNT }}</label></h2>
              </div>
              <div class="panel-body">
                <div>
                  <div class="amount-box">
                    <span class="rupee-prefix" aria-hidden="true">₹</span>
                    <input
                      id="topup-amount"
                      class="amount-input"
                      inputmode="decimal"
                      autocomplete="off"
                      [placeholder]="zero"
                      [ngModel]="amountText()"
                      (ngModelChange)="amountText.set($event); showAmountError.set(false)"
                    />
                  </div>
                  <p *ngIf="showAmountError() && amountError()" class="field-error" role="alert">{{ amountError() }}</p>
                </div>

                <div>
                  <span class="field-label">{{ s.PRESETS }}</span>
                  <div class="chip-row" role="group" [attr.aria-label]="s.PRESETS">
                    <button
                      *ngFor="let p of presets"
                      type="button"
                      class="chip"
                      [class.selected]="amountPaise() === p"
                      [attr.aria-pressed]="amountPaise() === p"
                      (click)="amountText.set(rupees(p)); showAmountError.set(false)"
                    >
                      {{ paise(p) }}
                    </button>
                  </div>
                </div>

                <p class="note">{{ s.CAP_NOTE(cap) }}</p>

                <div>
                  <span class="field-label">{{ s.COLLECTED_AT }}</span>
                  <p *ngIf="warehouses().length === 0" class="note warning">{{ s.NO_WAREHOUSE }}</p>
                  <div *ngIf="warehouses().length > 0" class="chip-row" role="radiogroup" [attr.aria-label]="s.COLLECTED_AT">
                    <button
                      *ngFor="let w of warehouses()"
                      type="button"
                      role="radio"
                      class="chip"
                      [class.selected]="warehouseId() === w.id"
                      [attr.aria-checked]="warehouseId() === w.id"
                      (click)="collectedAt.set(w.id)"
                    >
                      {{ w.name }}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <div class="topup-side">
              <section class="panel-card">
                <div class="panel-head">
                  <h2>{{ s.BALANCE_PREVIEW }}</h2>
                </div>
                <dl class="amount-rows">
                  <div class="amount-row"><dt>{{ s.PREVIEW_CURRENT }}</dt><dd>{{ paise(currentBalance()) }}</dd></div>
                  <div class="amount-row credit">
                    <dt>{{ s.PREVIEW_TOP_UP }}</dt>
                    <dd>{{ amountPaise() === null ? dash : '+' + paise(amountPaise()) }}</dd>
                  </div>
                  <div class="amount-row total"><dt>{{ s.PREVIEW_NEW }}</dt><dd>{{ paise(newBalance()) }}</dd></div>
                </dl>
              </section>

              <section class="panel-card">
                <div class="panel-head">
                  <h2>{{ s.TRANSACTION_INFO }}</h2>
                </div>
                <tohfa-info-grid [rows]="[[{ label: s.WAREHOUSE, value: warehouseName() }, { label: s.CHANNEL, value: s.CHANNEL_CASH }]]"></tohfa-info-grid>
              </section>
            </div>
          </div>

          <div class="footer">
            <button type="button" class="btn btn-outline" (click)="goBack()">Cancel</button>
            <button type="button" class="btn btn-primary" [disabled]="amountText().trim() === '' || warehouseId() === null" (click)="continueFromAmount()">
              <span>{{ s.CONTINUE }}</span>
              <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </button>
          </div>
        </ng-container>

        <!-- ── Step 2: fiscal cash tag ──────────────────────── -->
        <ng-container *ngIf="step() === 'fiscal' && draft() as d">
          <div class="topup-grid">
            <section class="panel-card">
              <div class="panel-head">
                <h2><label for="fiscal-tag">{{ s.FISCAL_TITLE }}</label></h2>
                <span class="row-meta">{{ s.FISCAL_REQUIRED }}</span>
              </div>
              <div class="panel-body">
                <div>
                  <input
                    id="fiscal-tag"
                    class="text-input"
                    autocomplete="off"
                    [placeholder]="s.FISCAL_PLACEHOLDER"
                    [disabled]="!canTag"
                    [ngModel]="tagText()"
                    (ngModelChange)="tagText.set($event); showTagError.set(false)"
                  />
                  <p *ngIf="showTagError() && tagError()" class="field-error" role="alert">{{ tagError() }}</p>
                </div>
                <p *ngIf="!canTag" class="note warning">{{ s.FISCAL_PERMISSION }}</p>
              </div>
            </section>

            <section class="panel-card">
              <div class="panel-head">
                <h2>{{ s.FISCAL_SUMMARY }}</h2>
              </div>
              <tohfa-info-grid
                [rows]="[
                  [{ label: s.CUSTOMER, value: c.name }, { label: s.CUSTOMER_ID, value: c.code }],
                  [{ label: s.PREVIEW_CURRENT, value: paise(currentBalance()) }, { label: s.AMOUNT, value: paise(d.amountPaise) }],
                  [{ label: s.PREVIEW_NEW, value: paise(expected(d)) }]
                ]"
              ></tohfa-info-grid>
            </section>
          </div>
          <div class="footer">
            <button type="button" class="btn btn-outline" (click)="goBack()">Back</button>
            <button type="button" class="btn btn-primary" [disabled]="!canTag" (click)="continueFromFiscal()">
              <span>{{ s.FISCAL_REVIEW }}</span>
              <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </button>
          </div>
        </ng-container>

        <!-- ── Step 3: confirm ──────────────────────────────── -->
        <ng-container *ngIf="step() === 'confirm' && draft() as d">
          <p *ngIf="submitError() && !submitting()" class="note" style="margin-bottom: var(--space-14);" [class.warning]="outcomeUnknown()" [class.danger]="!outcomeUnknown()" role="alert">
            {{ submitError() }}
          </p>

          <section *ngIf="askFinal() && canConfirm" class="card final-confirm" role="alertdialog" aria-labelledby="final-q">
            <p id="final-q" class="row-title">{{ s.CONFIRM_QUESTION }}</p>
            <p class="row-body">{{ s.CONFIRM_BODY(paise(d.amountPaise), c.name) }}</p>
            <div class="footer" style="border: none; padding: var(--space-10) 0 0; margin-top: var(--space-8);">
              <button type="button" class="btn btn-outline" (click)="askFinal.set(false)">{{ s.CONFIRM_CANCEL }}</button>
              <button type="button" class="btn btn-primary" (click)="submit()">{{ s.CONFIRM_BUTTON }}</button>
            </div>
          </section>

          <div class="topup-grid">
            <div class="topup-side">
              <section class="panel-card">
                <div class="panel-head">
                  <h2>{{ s.CUSTOMER }}</h2>
                </div>
                <tohfa-info-grid [rows]="[[{ label: c.name, value: c.code + ' · ' + c.mobileMasked }]]"></tohfa-info-grid>
              </section>

              <section class="panel-card">
                <div class="panel-head">
                  <h2>{{ s.CONFIRM_CASH_INFO }}</h2>
                </div>
                <tohfa-info-grid
                  [rows]="[
                    [{ label: s.CONFIRM_PAYMENT_METHOD, value: s.CHANNEL_CASH }, { label: s.FISCAL_TITLE, value: d.fiscalCashTag }],
                    [{ label: s.WAREHOUSE, value: d.warehouseName }]
                  ]"
                ></tohfa-info-grid>
              </section>
            </div>

            <section class="panel-card">
              <div class="panel-head">
                <h2>{{ s.CONFIRM_WALLET }}</h2>
              </div>
              <dl class="amount-rows">
                <div class="amount-row"><dt>{{ s.PREVIEW_CURRENT }}</dt><dd>{{ paise(currentBalance()) }}</dd></div>
                <div class="amount-row credit"><dt>{{ s.AMOUNT }}</dt><dd>{{ paise(d.amountPaise) }}</dd></div>
                <div class="amount-row total"><dt>{{ s.PREVIEW_NEW }}</dt><dd>{{ paise(expected(d)) }}</dd></div>
              </dl>
            </section>
          </div>

          <div class="footer">
            <button type="button" class="btn btn-outline" [disabled]="submitting()" (click)="goBack()">{{ s.CONFIRM_BACK }}</button>
            <button *ngIf="outcomeUnknown()" type="button" class="btn btn-outline" [disabled]="submitting()" (click)="checkWallet.emit()">
              {{ s.CHECK_WALLET }}
            </button>
            <button *ngIf="canConfirm" type="button" class="btn btn-primary" [disabled]="submitting() || askFinal()" (click)="askFinal.set(true)">
              <span class="material-symbols-outlined" aria-hidden="true">check</span>
              <span>{{ submitting() ? s.CONFIRM_SENDING : submitError() === null ? s.CONFIRM_BUTTON : s.CONFIRM_RETRY }}</span>
            </button>
            <p *ngIf="!canConfirm" class="note warning">{{ s.CONFIRM_PERMISSION }}</p>
          </div>
        </ng-container>

        <!-- ── Step 4: success (the server's ledger row) ────── -->
        <ng-container *ngIf="step() === 'success'">
          <section class="panel-card">
            <div class="success-hero" role="status">
              <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
            </div>
            <tohfa-info-grid [rows]="receipt()"></tohfa-info-grid>
          </section>
          <div class="footer">
            <button type="button" class="btn btn-outline" (click)="done.emit()">{{ s.SUCCESS_DONE }}</button>
            <button type="button" class="btn btn-primary" (click)="viewTransaction.emit(receiptTxnId())">
              <span class="material-symbols-outlined" aria-hidden="true">receipt</span>
              <span>{{ s.SUCCESS_VIEW }}</span>
            </button>
          </div>
        </ng-container>
      </ng-container>
    </div>
  `,
})
export class CustomerCashTopupComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly rbac = inject(RbacService);

  @Input({ required: true }) customerId = '';
  @Input() set customer(value: CustomerProfileView | null) {
    this.profile.set(value);
  }
  get customer(): CustomerProfileView | null {
    return this.profile();
  }
  /** Leave the wizard (back on the first step). */
  @Output() readonly exit = new EventEmitter<void>();
  @Output() readonly checkWallet = new EventEmitter<void>();
  @Output() readonly viewTransaction = new EventEmitter<string>();
  @Output() readonly done = new EventEmitter<void>();

  readonly s = TOPUP_STRINGS;
  readonly dash = DASH;
  readonly presets = TOP_UP_PRESETS_PAISE;
  readonly cap = formatPaise(CASH_TOPUP_CAP_PAISE);
  readonly zero = rupeesText(0);
  readonly canProcess = this.rbac.can(CASH_TOPUP_PERMISSION);
  readonly canTag = this.rbac.can(CASH_TOPUP_FISCAL_TAG_PERMISSION);
  readonly canConfirm = this.canProcess && this.canTag;

  private readonly profile = signal<CustomerProfileView | null>(null);
  /** The live wallet read (preview only); null until read or without customer.wallet.view. */
  private readonly liveBalance = signal<Paise | null>(null);
  readonly warehouses = signal<WarehouseDto[]>([]);

  readonly step = signal<Step>('amount');
  readonly amountText = signal('');
  readonly showAmountError = signal(false);
  readonly collectedAt = signal<string | null>(null);
  readonly tagText = signal('');
  readonly showTagError = signal(false);
  readonly draft = signal<Draft | null>(null);
  readonly askFinal = signal(false);
  readonly submitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly outcomeUnknown = signal(false);
  readonly receipt = signal<InfoField[][]>([]);
  readonly receiptTxnId = signal('');

  /** One key per top-up, reused on every retry of the same body (root CLAUDE.md §2.4). */
  private readonly keys = createIdempotencyKeys(() => crypto.randomUUID());

  readonly topUpCustomer = computed<TopUpCustomer | null>(() => {
    const p = this.profile();
    return p === null ? null : topUpCustomerFromProfile(p);
  });
  readonly currentBalance = computed<Paise | null>(() => this.liveBalance() ?? this.topUpCustomer()?.balancePaise ?? null);
  private readonly amountCheck = computed(() => parseTopUpAmount(this.amountText()));
  readonly amountPaise = computed<Paise | null>(() => {
    const a = this.amountCheck();
    return a.ok ? a.paise : null;
  });
  readonly amountError = computed(() => {
    const a = this.amountCheck();
    return a.ok ? null : a.error;
  });
  readonly newBalance = computed<Paise | null>(() => {
    const cur = this.currentBalance();
    const amt = this.amountPaise();
    return cur === null || amt === null ? null : cur + amt;
  });
  /** The picked warehouse, else the first one once the list loads (mobile does the same). */
  readonly warehouseId = computed<string | null>(() => this.collectedAt() ?? this.warehouses()[0]?.id ?? null);
  readonly warehouseName = computed(() => this.warehouses().find((w) => w.id === this.warehouseId())?.name ?? DASH);
  private readonly tagCheck = computed(() => validateFiscalTag(this.tagText()));
  readonly tagError = computed(() => {
    const t = this.tagCheck();
    return t.ok ? null : t.error;
  });

  readonly title = computed(() => {
    const step = this.step();
    if (step === 'fiscal') return this.s.FISCAL_TITLE;
    if (step === 'confirm') return this.s.CONFIRM_TITLE;
    if (step === 'success') return this.s.SUCCESS_TITLE;
    return this.s.TITLE;
  });

  ngOnInit(): void {
    if (!this.canProcess) return;
    if (this.rbac.can(CUSTOMER_WALLET_PERMISSION)) {
      this.customers
        .wallet(this.customerId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (w) => this.liveBalance.set(moneyToPaise(w.balance)), error: () => undefined });
    }
    // An all-warehouse admin picks where the cash was collected (BR-30); without the list it cannot continue.
    if (this.rbac.can(WAREHOUSE_LIST_PERMISSION)) {
      this.customers
        .listActiveWarehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => this.warehouses.set([]) });
    }
  }

  paise(value: Paise | null): string {
    return value === null ? DASH : formatPaise(value);
  }

  rupees = rupeesText;

  expected(d: Draft): Paise | null {
    const cur = this.currentBalance();
    return cur === null ? null : cur + d.amountPaise;
  }

  continueFromAmount(): void {
    const amount = this.amountCheck();
    const warehouseId = this.warehouseId();
    if (!amount.ok || warehouseId === null) {
      this.showAmountError.set(true);
      return;
    }
    this.draft.set({
      amountPaise: amount.paise,
      warehouseId,
      warehouseName: this.warehouseName(),
      fiscalCashTag: this.draft()?.fiscalCashTag ?? '',
    });
    this.step.set('fiscal');
  }

  continueFromFiscal(): void {
    const d = this.draft();
    const tag = this.tagCheck();
    if (!this.canTag || d === null) return;
    if (!tag.ok) {
      this.showTagError.set(true);
      return;
    }
    this.draft.set({ ...d, fiscalCashTag: tag.tag });
    this.resetSubmit();
    this.step.set('confirm');
  }

  submit(): void {
    const c = this.topUpCustomer();
    const d = this.draft();
    if (!this.canConfirm || this.submitting() || c === null || d === null) return;
    this.askFinal.set(false);
    const body = buildCashTopupBody({ amountPaise: d.amountPaise, warehouseId: d.warehouseId, fiscalCashTag: d.fiscalCashTag });
    const key = this.keys.keyFor(c.customerUuid, body);
    this.submitting.set(true);
    this.submitError.set(null);
    this.customers
      .cashTopup(c.customerUuid, body, key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.keys.reset();
          this.submitting.set(false);
          this.receipt.set(toTopUpReceiptRows(toWalletTxnRow(row, new Date()), row, { name: c.name, warehouseName: d.warehouseName }));
          this.receiptTxnId.set(row.id);
          this.step.set('success');
        },
        error: (err: unknown) => {
          const e = cashTopupError(err);
          this.submitting.set(false);
          this.submitError.set(e.message);
          this.outcomeUnknown.set(e.outcomeUnknown);
        },
      });
  }

  /** One step back; the typed amount, warehouse and tag are kept (and so is the key for an unchanged body). */
  goBack(): void {
    if (this.submitting()) return;
    const step = this.step();
    if (step === 'confirm') this.step.set('fiscal');
    else if (step === 'fiscal') this.step.set('amount');
    else if (step === 'success') this.done.emit();
    else this.exit.emit();
  }

  private resetSubmit(): void {
    this.askFinal.set(false);
    this.submitError.set(null);
    this.outcomeUnknown.set(false);
  }
}
