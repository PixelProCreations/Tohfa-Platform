/**
 * Farmers Management → Farmer Details → Subscription tab.
 *
 * Wired to the API as the Super Admin mobile module does (see farmer-subscription.service.ts):
 * GET /v1/admin/farmers/{id}/subscription, POST .../subscription/extend {days, reason} and POST
 * .../subscription/waive {reason}. The server returns the tier, status, period and the free-tier
 * listing limit only; a value it does not send (price, storage days, reset date) is not shown rather
 * than invented (BR-14). Authorization is the server's; the cards are hidden without the
 * permission as a courtesy.
 *
 * Dates are ISO calendar strings (yyyy-mm-dd) and the arithmetic is done in UTC so a timezone
 * offset can never move the expiry by a day.
 */
import { CommonModule, formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, LOCALE_ID, ViewChild, computed, inject, signal, type ElementRef, type OnChanges } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../core/rbac.service';
import { DialogFocusDirective } from './dialog-focus.directive';
import {
  SUBSCRIPTION_VIEW_PERMISSION,
  SUBSCRIPTION_WRITE_PERMISSION,
  addDays,
  daysBetween,
  type FarmerSubscriptionView,
} from './farmer-subscription.logic';
import { FarmerSubscriptionService } from './farmer-subscription.service';
import { FARMER_SUBSCRIPTION_STRINGS as S } from './farmer-subscription-tab.strings';

type ExtendDays = 30 | 90 | 365;

interface SuccessRow {
  icon: string;
  label: string;
  value: string;
}

interface SuccessDialog {
  kind: 'extend' | 'waive';
  title: string;
  subtitle: string;
  rows: SuccessRow[];
}

const EXTEND_OPTIONS: ReadonlyArray<{ days: ExtendDays; label: string }> = [
  { days: 30, label: S.DURATION_30 },
  { days: 90, label: S.DURATION_90 },
  { days: 365, label: S.DURATION_365 },
];

let nextId = 0;

@Component({
  selector: 'tohfa-farmer-subscription-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogFocusDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Tab heading ---------- */
      .tab-head {
        display: flex;
        align-items: flex-start;
        gap: var(--space-12);
        margin-bottom: var(--space-16);
      }
      .tab-head > .icon {
        margin-top: var(--space-4);
        font-size: var(--icon-nav);
        color: var(--tohfa-amber);
      }
      .tab-title {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .tab-sub {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Grid of cards ---------- */
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-16);
      }
      .card-title {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0 0 var(--space-14);
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .card-title .icon {
        font-size: var(--icon-nav);
        color: var(--tohfa-brown);
      }

      dl {
        margin: 0;
      }
      .kv {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-10) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .kv:last-child {
        border-bottom: none;
      }
      .kv dt {
        color: var(--tohfa-slate);
      }
      .kv dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
        overflow-wrap: anywhere;
      }

      /* ---------- Forms ---------- */
      .group-label {
        display: block;
        margin: 0 0 var(--space-8);
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
      }
      .req {
        color: var(--err);
      }
      .segments {
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
        gap: var(--space-8);
        margin-bottom: var(--space-16);
      }
      .segment {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-8) var(--space-12);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .segment:hover {
        background: var(--tohfa-page);
      }
      .segment[aria-pressed='true'] {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .segment:focus-visible,
      .close:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .field {
        margin-bottom: var(--space-16);
      }
      .control {
        position: relative;
        display: flex;
        align-items: center;
      }
      .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--r-md);
      }
      .with-trail {
        padding-right: var(--space-32);
      }
      .trail {
        position: absolute;
        right: var(--space-12);
        font-size: var(--icon-input);
        color: var(--tohfa-slate);
        pointer-events: none;
      }
      input[type='date']::-webkit-calendar-picker-indicator {
        opacity: 0;
        cursor: pointer;
      }
      input[type='date']::-webkit-calendar-picker-indicator {
        position: absolute;
        right: var(--space-10);
        opacity: 0;
        cursor: pointer;
      }
      textarea.tohfa-input {
        min-height: calc(var(--space-28) * 3);
        resize: vertical;
      }
      .action {
        width: 100%;
        min-height: calc(var(--tohfa-min-touch-target) + var(--space-4));
        font-size: var(--fs-button-l);
      }
      .btn-waive {
        border: 1px solid var(--err);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        color: var(--err);
      }
      .btn-waive:hover:not(:disabled) {
        background: var(--err-bg);
      }

      /* ---------- Success dialog ---------- */
      .dialog {
        position: relative;
        max-width: calc(var(--space-32) * 20);
        width: calc(100vw - var(--space-32) * 2);
        text-align: center;
      }
      .close {
        position: absolute;
        top: var(--space-20);
        right: var(--space-20);
        display: inline-flex;
        padding: var(--space-4);
        border: none;
        border-radius: var(--r-xs);
        background: none;
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .close .icon {
        font-size: var(--icon-dialog-close);
      }
      .hero {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-32) * 2);
        height: calc(var(--space-32) * 2);
        margin-bottom: var(--space-16);
        border-radius: var(--r-circle);
        background: var(--ok-bg);
        color: var(--ok);
      }
      .hero .icon {
        font-size: var(--icon-dialog-hero);
      }
      .dlg-title {
        margin: 0 0 var(--space-8);
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
        line-height: 1.2;
      }
      .dlg-sub {
        margin: 0 0 var(--space-20);
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
      }
      .summary {
        margin-bottom: var(--space-20);
        padding: var(--space-10) var(--space-20);
        border: var(--border-card);
        border-radius: var(--r-card);
        text-align: left;
      }
      .summary .kv {
        align-items: flex-start;
        border-bottom: none;
        padding: var(--space-6) 0;
      }
      .summary dt {
        display: inline-flex;
        flex: none;
        align-items: center;
        gap: var(--space-8);
        font-weight: var(--fw-semi);
      }
      .summary dt .icon {
        color: var(--tohfa-brown);
      }
      .summary dd {
        max-width: 60%;
      }

      @media (max-width: 900px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="tab-head">
      <span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>
      <div>
        <h2 class="tab-title">{{ S.TITLE }}</h2>
        <p class="tab-sub">{{ S.SUBTITLE }}</p>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="!canView()" role="alert">{{ S.NO_ACCESS }}</p>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="state() === 'loading'" role="status">{{ S.LOADING }}</p>
    <ng-container *ngIf="state() === 'error'">
      <p class="tohfa-banner tohfa-banner-danger" role="alert">{{ S.LOAD_ERROR }}</p>
      <div><button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="load()">{{ S.RETRY }}</button></div>
    </ng-container>
    <p class="tohfa-banner tohfa-banner-danger" *ngIf="actionError() as e" role="alert">{{ e }}</p>

    <div class="grid" *ngIf="state() === 'ready'">
      <!-- ================= Current Plan ================= -->
      <section class="tohfa-card" [attr.aria-labelledby]="ids.plan">
        <h3 class="card-title" [id]="ids.plan">
          <span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span>{{ S.CURRENT_PLAN_TITLE }}
        </h3>
        <dl>
          <div class="kv">
            <dt>{{ S.PLAN }}</dt>
            <dd>{{ planName() }}</dd>
          </div>
          <div class="kv">
            <dt>{{ S.STATUS }}</dt>
            <dd>
              <span *ngIf="plan().status as st; else noStatus" class="tohfa-badge tohfa-badge-sm" [ngClass]="st === 'ACTIVE' || st === 'WAIVED' ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
                {{ S.STATUS_LABEL[st] }}
              </span>
              <ng-template #noStatus>{{ S.EMPTY_VALUE }}</ng-template>
            </dd>
          </div>
          <div class="kv">
            <dt>{{ S.PERIOD }}</dt>
            <dd>{{ periodText() }}</dd>
          </div>
        </dl>
      </section>

      <!-- ================= Free-tier Limits ================= -->
      <section class="tohfa-card" [attr.aria-labelledby]="ids.free">
        <h3 class="card-title" [id]="ids.free">
          <span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.FREE_TIER_TITLE }}
        </h3>
        <dl>
          <div class="kv">
            <dt>{{ S.LIMITS_ENFORCED }}</dt>
            <dd>{{ limitsEnforced() ? S.YES : S.NO }}</dd>
          </div>
          <div class="kv">
            <dt>{{ S.FREE_LISTINGS }}</dt>
            <dd>{{ listingLimitText() }}</dd>
          </div>
        </dl>
      </section>

      <!-- ================= Extend Subscription ================= -->
      <section class="tohfa-card" *ngIf="canWrite()" [attr.aria-labelledby]="ids.extend">
        <h3 class="card-title" [id]="ids.extend">
          <span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.EXTEND_TITLE }}
        </h3>

        <span class="group-label" [id]="ids.extendBy">{{ S.EXTEND_BY }}</span>
        <div class="segments" role="group" [attr.aria-labelledby]="ids.extendBy">
          <button
            *ngFor="let o of extendOptions"
            type="button"
            class="segment"
            [attr.aria-pressed]="extendDays() === o.days"
            (click)="selectDuration(o.days)"
          >
            {{ o.label }}
          </button>
        </div>

        <div class="field">
          <label class="group-label" [for]="ids.expiry">{{ S.NEW_EXPIRY }} <span class="req">{{ S.REQUIRED_PAREN }}</span></label>
          <div class="control">
            <input
              [id]="ids.expiry"
              type="date"
              class="tohfa-input with-trail"
              required
              aria-required="true"
              [min]="minExpiry()"
              [ngModel]="newExpiry()"
              (ngModelChange)="newExpiry.set($event)"
            />
            <span class="material-symbols-outlined trail" aria-hidden="true">calendar_today</span>
          </div>
        </div>

        <div class="field">
          <label class="group-label" [for]="ids.extendReason">{{ S.REASON }} <span class="req" aria-hidden="true">*</span></label>
          <textarea
            #extendReasonInput
            [id]="ids.extendReason"
            class="tohfa-input"
            rows="3"
            required
            aria-required="true"
            [ngModel]="extendReason()"
            (ngModelChange)="extendReason.set($event)"
          ></textarea>
        </div>

        <button type="button" class="tohfa-btn tohfa-btn-primary action" [disabled]="!canExtend() || saving()" (click)="extend()">
          {{ S.BTN_EXTEND }}
        </button>
      </section>

      <!-- ================= Waive Fee ================= -->
      <section class="tohfa-card" *ngIf="canWrite()" [attr.aria-labelledby]="ids.waive">
        <h3 class="card-title" [id]="ids.waive">
          <span class="material-symbols-outlined icon" aria-hidden="true">shield</span>{{ S.WAIVE_TITLE }}
        </h3>

        <div class="field">
          <label class="group-label" [for]="ids.waiveReason">{{ S.REASON }} <span class="req" aria-hidden="true">*</span></label>
          <textarea
            #waiveReasonInput
            [id]="ids.waiveReason"
            class="tohfa-input"
            rows="3"
            required
            aria-required="true"
            [ngModel]="waiveReason()"
            (ngModelChange)="waiveReason.set($event)"
          ></textarea>
        </div>

        <button type="button" class="tohfa-btn btn-waive action" [disabled]="!canWaive() || saving()" (click)="waive()">
          {{ S.BTN_WAIVE }}
        </button>
      </section>
    </div>

    <!-- ================= Success dialog (Extend / Waive) ================= -->
    <div class="tohfa-dialog-scrim" *ngIf="dialog() as d" (click)="closeDialog()">
      <div
        class="tohfa-dialog dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="ids.dlgTitle"
        [attr.aria-describedby]="ids.dlgSub"
        tohfaDialogFocus
        (dialogClose)="closeDialog()"
        (click)="$event.stopPropagation()"
      >
        <button type="button" class="close" [attr.aria-label]="S.BTN_CLOSE" [title]="S.BTN_CLOSE" (click)="closeDialog()">
          <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
        </button>
        <span class="hero" aria-hidden="true"><span class="material-symbols-outlined icon">check_circle</span></span>
        <h2 class="dlg-title" [id]="ids.dlgTitle">{{ d.title }}</h2>
        <p class="dlg-sub" [id]="ids.dlgSub">{{ d.subtitle }}</p>
        <dl class="summary">
          <div class="kv" *ngFor="let r of d.rows">
            <dt><span class="material-symbols-outlined icon" aria-hidden="true">{{ r.icon }}</span>{{ r.label }}</dt>
            <dd>{{ r.value }}</dd>
          </div>
        </dl>
        <button type="button" class="tohfa-btn tohfa-btn-primary action" data-autofocus (click)="closeDialog()">
          <span class="material-symbols-outlined icon" aria-hidden="true">check</span>{{ S.BTN_OKAY }}
        </button>
      </div>
    </div>
  `,
})
export class FarmerSubscriptionTabComponent implements OnChanges {
  private readonly locale = inject(LOCALE_ID);
  private readonly service = inject(FarmerSubscriptionService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('extendReasonInput') private extendReasonInput?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('waiveReasonInput') private waiveReasonInput?: ElementRef<HTMLTextAreaElement>;

  /** The farmer whose subscription is shown (`AdminFarmerDetail.id`). */
  @Input({ required: true }) farmerId = '';
  /** Display name used in the success dialog subtitle. */
  @Input() farmerName = 'the farmer';

  readonly S = S;
  readonly extendOptions = EXTEND_OPTIONS;

  private readonly uid = nextId++;
  readonly ids = {
    plan: `sub-plan-${this.uid}`,
    free: `sub-free-${this.uid}`,
    extend: `sub-extend-${this.uid}`,
    extendBy: `sub-extend-by-${this.uid}`,
    expiry: `sub-expiry-${this.uid}`,
    extendReason: `sub-extend-reason-${this.uid}`,
    waive: `sub-waive-${this.uid}`,
    waiveReason: `sub-waive-reason-${this.uid}`,
    dlgTitle: `sub-dlg-title-${this.uid}`,
    dlgSub: `sub-dlg-sub-${this.uid}`,
  };

  // UI courtesy only; the API re-checks both codes.
  readonly canView = computed(() => this.rbac.can(SUBSCRIPTION_VIEW_PERMISSION));
  readonly canWrite = computed(() => this.rbac.can(SUBSCRIPTION_WRITE_PERMISSION));

  // ---------- State ----------
  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly saving = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly plan = signal<FarmerSubscriptionView>({
    hasSubscription: false,
    tier: null,
    status: null,
    periodStart: null,
    periodEnd: null,
    limitsEnforced: false,
    listingLimit: null,
  });
  readonly extendDays = signal<ExtendDays>(30);
  readonly newExpiry = signal<string>('');
  readonly extendReason = signal('');
  readonly waiveReason = signal('');
  readonly dialog = signal<SuccessDialog | null>(null);

  // ---------- Derived ----------
  readonly planName = computed(() => {
    const t = this.plan().tier;
    return t === null ? S.NO_SUBSCRIPTION : S.TIER_LABEL[t];
  });
  readonly periodText = computed(() => {
    const { periodStart, periodEnd } = this.plan();
    return periodStart === null || periodEnd === null ? S.EMPTY_VALUE : S.period(this.date(periodStart), this.date(periodEnd));
  });
  readonly limitsEnforced = computed(() => this.plan().limitsEnforced);
  /** BR-14: null while the gate is off means "not configured", never a number. */
  readonly listingLimitText = computed(() => {
    const limit = this.plan().listingLimit;
    return limit === null ? S.NOT_CONFIGURED : String(limit);
  });
  readonly minExpiry = computed(() => {
    const end = this.plan().periodEnd;
    return end === null ? '' : addDays(end, 1);
  });
  readonly canExtend = computed(() => {
    const end = this.plan().periodEnd;
    const expiry = this.newExpiry();
    return end !== null && expiry !== '' && expiry > end && this.extendReason().trim() !== '';
  });
  readonly canWaive = computed(() => this.plan().hasSubscription && this.waiveReason().trim() !== '');

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    if (!this.canView() || this.farmerId === '') {
      this.state.set('idle');
      return;
    }
    this.state.set('loading');
    this.service
      .get(this.farmerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (v) => {
          this.apply(v);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }

  private apply(v: FarmerSubscriptionView): void {
    this.plan.set(v);
    this.newExpiry.set(v.periodEnd === null ? '' : addDays(v.periodEnd, this.extendDays()));
  }

  date(isoDate: string): string {
    return formatDate(isoDate, 'd MMM y', this.locale);
  }

  selectDuration(days: ExtendDays): void {
    this.extendDays.set(days);
    const end = this.plan().periodEnd;
    if (end !== null) this.newExpiry.set(addDays(end, days));
  }

  extend(): void {
    const end = this.plan().periodEnd;
    if (!this.canExtend() || this.saving() || end === null) return;
    const expiry = this.newExpiry();
    const reason = this.extendReason().trim();
    this.saving.set(true);
    this.actionError.set(null);
    this.service
      .extend(this.farmerId, end, expiry, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (v) => {
          this.saving.set(false);
          // The date stays editable, so report the real gap rather than the selected button.
          const gap = daysBetween(end, expiry);
          this.dialog.set({
            kind: 'extend',
            title: S.EXTEND_SUCCESS_TITLE,
            subtitle: S.extendSuccessSubtitle(this.farmerName),
            rows: [
              { icon: 'calendar_today', label: S.PLAN, value: this.planName() },
              { icon: 'schedule', label: S.EXTENDED_BY, value: gap === 365 ? S.DURATION_365 : S.days(gap) },
              { icon: 'event', label: S.NEW_EXPIRY_DATE, value: this.date(v.periodEnd ?? expiry) },
              { icon: 'description', label: S.REASON, value: reason },
            ],
          });
          this.apply(v);
        },
        error: () => {
          this.saving.set(false);
          this.actionError.set(S.EXTEND_ERROR);
        },
      });
  }

  waive(): void {
    if (!this.canWaive() || this.saving()) return;
    const reason = this.waiveReason().trim();
    this.saving.set(true);
    this.actionError.set(null);
    this.service
      .waive(this.farmerId, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (v) => {
          this.saving.set(false);
          this.dialog.set({
            kind: 'waive',
            title: S.WAIVE_SUCCESS_TITLE,
            subtitle: S.waiveSuccessSubtitle(this.farmerName),
            rows: [
              { icon: 'calendar_today', label: S.PLAN, value: this.planName() },
              { icon: 'shield', label: S.WAIVED, value: v.status === null ? S.EMPTY_VALUE : S.STATUS_LABEL[v.status] },
              { icon: 'description', label: S.REASON, value: reason },
            ],
          });
          this.apply(v);
        },
        error: () => {
          this.saving.set(false);
          this.actionError.set(S.WAIVE_ERROR);
        },
      });
  }

  closeDialog(): void {
    const d = this.dialog();
    if (!d) return;
    this.dialog.set(null);
    if (d.kind === 'extend') this.extendReason.set('');
    else this.waiveReason.set('');
    // Clearing the reason disables the button that opened the dialog, so the focus the dialog
    // directive returns to it would be lost; move it to the (now empty) reason field instead.
    const target = d.kind === 'extend' ? this.extendReasonInput : this.waiveReasonInput;
    setTimeout(() => target?.nativeElement.focus());
  }
}
