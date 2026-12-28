/**
 * The action panel of the sales order detail (`/purchases?view=order_detail`): next step, stock check,
 * issue, cancel and warehouse assignment, as on the Super Admin mobile order detail (Dev:
 * apps/mobile/src/roles/admin/screens/warehouse/orders). The parent owns the order: after every
 * attempt this asks it to re-read the order from the server, and no status is ever set here.
 * Buttons are gated on docs/rbac.json for convenience; the API re-checks each write.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, HostListener, Input, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { firstValueFrom, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import {
  ASSIGN_REASON_MAX,
  INITIAL_ACTION_STATE,
  ISSUE_DESCRIPTION_MAX,
  ORDER_CANCEL_PERMISSION,
  ORDER_ISSUE_PERMISSION,
  PICKUP_OTP_LENGTH,
  assignWarehouseBody,
  canAssignWarehouse,
  cancelOrderBody,
  createActionKeyRing,
  issueBody,
  nextOrderAction,
  orderActionError,
  packOrderBody,
  performOrderAction,
  verifyOtpBody,
  type ActionState,
  type NextOrderAction,
  type OrderAction,
  type OrderIssueResponse,
  type StockCheckView,
} from './purchase-sales-actions.logic';
import type { SalesOrderDetail } from './purchase-sales.logic';
import { PurchaseSalesService } from './purchase-sales.service';
import { PS_STRINGS } from './purchase-sales.strings';

const NEXT_ICON: Readonly<Record<NextOrderAction, string>> = {
  pack: 'inventory_2',
  markReady: 'check_circle',
  verifyOtp: 'pin',
};

@Component({
  selector: 'tohfa-order-actions',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" [attr.aria-label]="s.HEADING">
      <div class="bar">
        <button *ngIf="next() as n" type="button" class="btn primary" [disabled]="locked()" (click)="open(n)">
          <span class="material-symbols-outlined" aria-hidden="true">{{ icon(n) }}</span>{{ s.NEXT[n] }}
        </button>
        <button type="button" class="btn" [disabled]="stockLoading()" (click)="checkStock()">
          <span class="material-symbols-outlined" aria-hidden="true">inventory</span>{{ stockLoading() ? common.LOADING : s.CHECK_STOCK }}
        </button>
        <button *ngIf="canAssign()" type="button" class="btn" [disabled]="locked()" (click)="open('assign')">
          <span class="material-symbols-outlined" aria-hidden="true">warehouse</span>{{ s.ASSIGN }}
        </button>
        <button *ngIf="canReport()" type="button" class="btn" [disabled]="locked()" (click)="open('reportIssue')">
          <span class="material-symbols-outlined" aria-hidden="true">report</span>{{ s.REPORT_ISSUE }}
        </button>
        <button *ngIf="canCancel()" type="button" class="btn danger" [disabled]="locked()" (click)="open('cancel')">
          <span class="material-symbols-outlined" aria-hidden="true">cancel</span>{{ s.CANCEL_ORDER }}
        </button>
      </div>
      <p *ngIf="deliveryStops()" class="note">{{ s.DELIVERY_NOTE }}</p>
      <p *ngIf="notice()" class="ok" role="status">{{ notice() }}</p>

      <p *ngIf="stockError()" class="error" role="alert">{{ stockError() }}</p>
      <div *ngIf="stock() as st" class="stock">
        <div class="stock-head">
          <h3>{{ s.STOCK.TITLE }}</h3>
          <button type="button" class="link" (click)="stock.set(null)">{{ s.CLOSE }}</button>
        </div>
        <p *ngIf="st.lines.length === 0" class="note">{{ s.STOCK.EMPTY }}</p>
        <ng-container *ngIf="st.lines.length > 0">
          <p [class.error]="st.insufficient" [class.ok]="!st.insufficient" role="status">
            {{ st.insufficient ? s.STOCK.INSUFFICIENT : s.STOCK.ALL_IN_STOCK }}
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{{ s.STOCK.ITEM }}</th>
                  <th>{{ s.STOCK.ORDERED }}</th>
                  <th>{{ s.STOCK.ON_SHELF }}</th>
                  <th>{{ s.STOCK.RESERVED }}</th>
                  <th>{{ s.STOCK.AVAILABLE }}</th>
                  <th>{{ s.STOCK.SHORTAGE }}</th>
                  <th>{{ common.COL.STATUS }}</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let line of st.lines">
                  <td>{{ line.name }}</td>
                  <td>{{ line.ordered }}</td>
                  <td>{{ line.onShelf }}</td>
                  <td>{{ line.reserved }}</td>
                  <td>{{ line.available }}</td>
                  <td>{{ line.shortage }}</td>
                  <td [class.error]="line.short" [class.ok]="!line.short">{{ line.short ? s.STOCK.SHORTAGE : s.STOCK.IN_STOCK }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </ng-container>
      </div>
    </section>

    <div *ngIf="dialog() as d" class="backdrop" (click)="close()">
      <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="oa-title" (click)="$event.stopPropagation()" (ngSubmit)="submit()">
        <header>
          <h2 id="oa-title">{{ title(d) }}</h2>
          <span class="note">{{ current().orderNumber }}</span>
        </header>

        <div class="body" [ngSwitch]="d">
          <ng-container *ngSwitchCase="'pack'">
            <p>{{ s.PACK.TEXT }}</p>
            <ul>
              <li *ngFor="let line of current().lines">{{ line.name }} · {{ line.grade }} · {{ line.quantityLabel }}</li>
            </ul>
          </ng-container>

          <p *ngSwitchCase="'markReady'">{{ s.READY.TEXT }}</p>

          <ng-container *ngSwitchCase="'verifyOtp'">
            <ng-container *ngIf="!otpStep()">
              <p>{{ s.OTP.HINT }}</p>
              <p><strong>{{ current().orderNumber }}</strong> · {{ current().buyerName }} · {{ current().totalLabel }} · {{ current().paymentStatusLabel }}</p>
              <label class="check"><input type="checkbox" name="identified" [ngModel]="identified()" (ngModelChange)="identified.set($event)" />{{ s.OTP.IDENTIFIED }}</label>
            </ng-container>
            <label *ngIf="otpStep()">
              {{ s.OTP.LABEL }}
              <input
                class="otp"
                name="otp"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                aria-describedby="oa-otp-hint"
                [maxlength]="otpLength"
                [ngModel]="otp()"
                (ngModelChange)="otp.set($event)"
                [disabled]="busy()"
              />
              <span id="oa-otp-hint" class="note">{{ s.OTP.CODE_HINT }}</span>
            </label>
          </ng-container>

          <ng-container *ngSwitchCase="'reportIssue'">
            <label>
              {{ s.ISSUE.TYPE }}
              <select name="issueType" [ngModel]="issueType()" (ngModelChange)="issueType.set($event)" [disabled]="busy()">
                <option *ngFor="let t of s.ISSUE.TYPES" [value]="t.code">{{ t.label }}</option>
              </select>
            </label>
            <label>
              {{ s.ISSUE.ITEM }}
              <select name="issueItem" [ngModel]="issueItem()" (ngModelChange)="issueItem.set($event)" [disabled]="busy()">
                <option value="">{{ s.ISSUE.ITEM_NONE }}</option>
                <option *ngFor="let item of issueItems()" [value]="item">{{ item }}</option>
                <option [value]="s.ISSUE.WHOLE_ORDER">{{ s.ISSUE.WHOLE_ORDER }}</option>
              </select>
            </label>
            <label>
              {{ s.ISSUE.QTY }}
              <input name="issueQty" type="text" [placeholder]="s.ISSUE.QTY_PLACEHOLDER" [ngModel]="issueQty()" (ngModelChange)="issueQty.set($event)" [disabled]="busy()" />
            </label>
            <label>
              {{ s.ISSUE.DESCRIPTION }}
              <textarea name="issueText" rows="4" [maxlength]="descriptionMax" [placeholder]="s.ISSUE.DESCRIPTION_PLACEHOLDER" [ngModel]="text()" (ngModelChange)="text.set($event)" [disabled]="busy()"></textarea>
            </label>
            <p *ngIf="issueTooLong()" class="error" role="alert">{{ s.ISSUE.TOO_LONG }}</p>
          </ng-container>

          <ng-container *ngSwitchCase="'cancel'">
            <p class="error">{{ s.CANCEL.WARNING }}</p>
            <label>
              {{ s.CANCEL.REASON }}
              <select name="cancelReason" [ngModel]="cancelReason()" (ngModelChange)="cancelReason.set($event)" [disabled]="busy()">
                <option value="" disabled>{{ s.CANCEL.PLACEHOLDER }}</option>
                <option *ngFor="let r of s.CANCEL.REASONS" [value]="r">{{ r }}</option>
              </select>
            </label>
          </ng-container>

          <ng-container *ngSwitchCase="'assign'">
            <p *ngIf="warehousesFailed" class="error" role="alert">{{ s.ASSIGNING.NO_WAREHOUSES }}</p>
            <label>
              {{ s.ASSIGNING.WAREHOUSE }}
              <select name="warehouse" [ngModel]="warehouseId()" (ngModelChange)="warehouseId.set($event)" [disabled]="busy() || warehousesFailed">
                <option value="" disabled>{{ s.ASSIGNING.PLACEHOLDER }}</option>
                <ng-container *ngFor="let w of warehouses">
                  <option *ngIf="w.id !== current().warehouseId" [value]="w.id">{{ w.name }}</option>
                </ng-container>
              </select>
            </label>
            <label>
              {{ s.ASSIGNING.REASON }}
              <input name="assignReason" type="text" [maxlength]="assignReasonMax" [ngModel]="text()" (ngModelChange)="text.set($event)" [disabled]="busy()" />
            </label>
          </ng-container>

          <p *ngIf="error()" class="error" role="alert">{{ error() }}</p>
        </div>

        <footer>
          <button type="button" class="btn" [disabled]="busy()" (click)="close()">{{ d === 'cancel' ? s.CANCEL.KEEP : s.BACK }}</button>
          <button type="submit" class="btn" [class.primary]="d !== 'cancel'" [class.danger]="d === 'cancel'" [disabled]="!canSubmit()">
            {{ busy() ? s.SAVING : submitLabel(d) }}
          </button>
        </footer>
      </form>
    </div>
  `,
  styles: [
    `
      .panel {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
        margin-bottom: var(--space-16);
        padding: var(--space-16);
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-card);
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
      }
      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-6);
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-8) var(--space-16);
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--tohfa-radius-button);
        color: var(--tohfa-ink);
        font: inherit;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }
      .btn.primary {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-surface);
      }
      .btn.primary:hover:not(:disabled) {
        background: var(--tohfa-amber-hover);
      }
      .btn.danger {
        border-color: var(--err-bd);
        color: var(--err);
      }
      .btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .btn:focus-visible,
      .link:focus-visible {
        outline: 2px solid var(--tohfa-amber);
        outline-offset: 2px;
      }
      .link {
        background: none;
        border: none;
        color: var(--tohfa-amber);
        font: inherit;
        cursor: pointer;
      }
      p,
      h2,
      h3 {
        margin: 0;
      }
      .note {
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
        font-weight: var(--fw-regular);
      }
      .ok {
        color: var(--ok);
      }
      .error {
        color: var(--err);
      }
      .stock {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
      }
      .stock-head {
        display: flex;
        justify-content: space-between;
      }
      h3 {
        font-size: var(--fs-card);
      }
      .table-wrap {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--fs-dense);
      }
      th,
      td {
        padding: var(--space-8);
        border-bottom: 1px solid var(--tohfa-divider);
        text-align: left;
        white-space: nowrap;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-16);
        background: color-mix(in srgb, var(--tohfa-ink) 50%, transparent);
      }
      .dialog {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        width: 100%;
        max-width: 480px;
        max-height: 100%;
        overflow-y: auto;
        padding: var(--space-24);
        background: var(--tohfa-surface);
        border-radius: var(--r-dialog);
        box-shadow: var(--shadow-dialog);
      }
      .dialog h2 {
        font-size: var(--fs-title-dialog);
      }
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
        font-size: var(--fs-body);
      }
      .body label {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
      }
      .body label.check {
        flex-direction: row;
        align-items: center;
      }
      .body input:not([type='checkbox']),
      .body select,
      .body textarea {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-8) var(--space-12);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--tohfa-radius-input);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font: inherit;
        font-size: var(--fs-input);
      }
      .body .otp {
        font-size: var(--fs-kpi);
        letter-spacing: 0.5em;
        text-align: center;
      }
      footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-8);
      }
    `,
  ],
})
export class OrderActionsComponent {
  private readonly rbac = inject(RbacService);
  private readonly api = inject(PurchaseSalesService);
  private readonly destroyRef = inject(DestroyRef);

  /** Always one order's id for the life of this component: the parent drops it while another loads. */
  @Input({ required: true }) set order(value: SalesOrderDetail) {
    this.current.set(value);
  }
  /** The parent is re-reading the order, so its status may be old: no action is offered from it. */
  @Input() set refreshing(value: boolean) {
    this.stale.set(value);
  }
  @Input() warehouses: readonly { id: string; name: string }[] = [];
  @Input() warehousesFailed = false;
  /** Emitted after every attempt; the parent re-reads the order. */
  @Output() readonly attempted = new EventEmitter<void>();

  readonly s = PS_STRINGS.ACT;
  readonly common = PS_STRINGS;
  readonly otpLength = PICKUP_OTP_LENGTH;
  readonly descriptionMax = ISSUE_DESCRIPTION_MAX;
  readonly assignReasonMax = ASSIGN_REASON_MAX;

  readonly current = signal<SalesOrderDetail>(undefined as unknown as SalesOrderDetail);
  private readonly stale = signal(false);
  private readonly can = (code: string): boolean => this.rbac.can(code);

  readonly next = computed(() => nextOrderAction(this.current(), this.can));
  readonly canAssign = computed(() => canAssignWarehouse(this.current(), this.can));
  readonly canReport = computed(() => this.can(ORDER_ISSUE_PERMISSION));
  readonly canCancel = computed(() => this.can(ORDER_CANCEL_PERMISSION));
  readonly deliveryStops = computed(() => this.current().status === 'PACKED' && this.current().fulfilment === 'delivery');
  readonly issueItems = computed(() => [...new Set(this.current().lines.map((l) => `${l.name} - ${l.grade} (${l.quantityLabel})`))]);

  readonly dialog = signal<OrderAction | null>(null);
  readonly busy = signal(false);
  readonly locked = computed(() => this.busy() || this.stale());
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly identified = signal(false);
  readonly otpStep = signal(false);
  readonly otp = signal('');
  readonly issueType = signal<string>(PS_STRINGS.ACT.ISSUE.TYPES[0].code);
  readonly issueItem = signal('');
  readonly issueQty = signal('');
  readonly text = signal('');
  readonly cancelReason = signal('');
  readonly warehouseId = signal('');

  readonly stock = signal<StockCheckView | null>(null);
  readonly stockLoading = signal(false);
  readonly stockError = signal<string | null>(null);

  private readonly keys = createActionKeyRing(() => crypto.randomUUID());
  private readonly states = new Map<OrderAction, ActionState>();

  private readonly issue = computed(() =>
    issueBody({ issueType: this.issueType(), description: this.text(), item: this.issueItem(), qty: this.issueQty() }),
  );
  readonly issueTooLong = computed(() => this.text().trim() !== '' && this.issue() === null);

  readonly canSubmit = computed(() => {
    if (this.locked()) return false;
    switch (this.dialog()) {
      case 'pack':
      case 'markReady':
        return true;
      case 'verifyOtp':
        return this.otpStep() ? verifyOtpBody(this.otp()) !== null : this.identified();
      case 'reportIssue':
        return this.issue() !== null;
      case 'cancel':
        return cancelOrderBody(this.cancelReason()) !== null;
      case 'assign':
        return assignWarehouseBody(this.warehouseId(), this.text()) !== null;
      default:
        return false;
    }
  });

  icon(action: NextOrderAction): string {
    return NEXT_ICON[action];
  }

  title(action: OrderAction): string {
    switch (action) {
      case 'pack':
        return this.s.PACK.TITLE;
      case 'markReady':
        return this.s.READY.TITLE;
      case 'verifyOtp':
        return this.s.OTP.TITLE;
      case 'reportIssue':
        return this.s.ISSUE.TITLE;
      case 'cancel':
        return this.s.CANCEL.TITLE;
      case 'assign':
        return this.s.ASSIGNING.TITLE;
    }
  }

  submitLabel(action: OrderAction): string {
    switch (action) {
      case 'pack':
        return this.s.PACK.SUBMIT;
      case 'markReady':
        return this.s.READY.SUBMIT;
      case 'verifyOtp':
        return this.otpStep() ? this.s.OTP.SUBMIT : this.s.OTP.CONTINUE;
      case 'reportIssue':
        return this.s.ISSUE.SUBMIT;
      case 'cancel':
        return this.s.CANCEL.SUBMIT;
      case 'assign':
        return this.s.ASSIGNING.SUBMIT;
    }
  }

  open(action: OrderAction): void {
    this.error.set(null);
    this.notice.set(null);
    this.identified.set(false);
    this.otpStep.set(false);
    this.otp.set('');
    // An issue whose outcome is unknown keeps its text: only the same text is a safe retry.
    if (action !== 'reportIssue' || this.states.get('reportIssue')?.unknown !== true) {
      this.issueType.set(this.s.ISSUE.TYPES[0].code);
      this.issueItem.set('');
      this.issueQty.set('');
      this.text.set('');
    }
    this.cancelReason.set('');
    this.warehouseId.set('');
    this.dialog.set(action);
  }

  @HostListener('document:keydown.escape')
  close(): void {
    if (!this.busy()) this.dialog.set(null);
  }

  submit(): void {
    const action = this.dialog();
    if (action === null || !this.canSubmit()) return;
    const id = this.current().id;
    switch (action) {
      case 'pack':
        void this.run(action, packOrderBody(), (body, key) => this.api.packOrder(id, body, key));
        return;
      case 'markReady':
        void this.run(action, {}, (_, key) => this.api.markReadyForPickup(id, key));
        return;
      case 'verifyOtp': {
        if (!this.otpStep()) {
          this.otpStep.set(true);
          return;
        }
        const body = verifyOtpBody(this.otp());
        if (body !== null) void this.run(action, body, (b, key) => this.api.verifyPickupOtp(id, b, key));
        return;
      }
      case 'reportIssue': {
        const body = this.issue();
        if (body !== null) void this.run(action, body, (b, key) => this.api.createIssue(id, b, key));
        return;
      }
      case 'cancel': {
        const body = cancelOrderBody(this.cancelReason());
        if (body !== null) void this.run(action, body, (b, key) => this.api.cancelOrder(id, b, key));
        return;
      }
      case 'assign': {
        const body = assignWarehouseBody(this.warehouseId(), this.text());
        if (body !== null) void this.run(action, body, (b, key) => this.api.assignWarehouse(id, b, key), body.warehouseId);
        return;
      }
    }
  }

  private async run<B, T>(action: OrderAction, body: B, write: (body: B, key: string) => Observable<T>, targetWarehouseId?: string): Promise<void> {
    const id = this.current().id;
    const key = this.keys.keyFor(id, action, body);
    this.busy.set(true);
    this.error.set(null);
    const outcome = await performOrderAction<T>(
      this.states.get(action) ?? INITIAL_ACTION_STATE,
      action,
      { post: () => firstValueFrom(write(body, key)), current: () => firstValueFrom(this.api.getSalesOrder(id)) },
      targetWarehouseId,
    );
    this.states.set(action, outcome.state);
    this.busy.set(false);
    if (outcome.kind === 'done') {
      this.keys.reset(id, action);
      this.dialog.set(null);
      this.stock.set(null);
      this.notice.set(this.doneText(action, outcome.response));
    } else {
      this.error.set(orderActionError(action, outcome));
      // A refused code is cleared so that pressing Confirm again cannot spend another attempt on it.
      if (action === 'verifyOtp' && !outcome.state.unknown) this.otp.set('');
    }
    this.attempted.emit();
  }

  private doneText(action: OrderAction, response: unknown): string {
    if (action === 'reportIssue') {
      const ref = (response as OrderIssueResponse | null)?.issueNumber;
      if (typeof ref === 'string' && ref !== '') return this.s.ISSUE_DONE(ref);
    }
    return this.s.DONE[action];
  }

  checkStock(): void {
    this.stock.set(null);
    this.stockError.set(null);
    this.stockLoading.set(true);
    this.api
      .getStockCheck(this.current().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (view) => {
          this.stock.set(view);
          this.stockLoading.set(false);
        },
        error: (err: unknown) => {
          this.stockError.set(errorMessage(err));
          this.stockLoading.set(false);
        },
      });
  }
}
