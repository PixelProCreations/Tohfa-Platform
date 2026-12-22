/**
 * Accounts & Finance → Payment methods (design 62.png, SA-M11-S05) with the Save Changes
 * confirmation modal (61.png, SA-M11-S05a).
 *
 * The switches and the default-method pills edit a draft; the stat tiles count the draft live.
 * Cancel reverts to the saved settings; Save Changes opens the modal, whose Changes summary is
 * derived from the draft (payment-methods.logic.ts), and its Save Changes stores the draft.
 * The pills do not filter the rows — 62.png lists all four methods with "Cash" selected — they pick
 * the checkout's default method (see payment-methods.logic.ts). Data: PaymentMethodsService (MOCK).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import {
  METHOD_ICON,
  METHOD_ORDER,
  TAB_ICON,
  TAB_ORDER,
  channelSummary,
  countMethods,
  isDirty,
  selectTab,
  toggleMethod,
  type MethodId,
  type MethodTab,
  type PaymentSettings,
} from './payment-methods.logic';
import { PaymentMethodsService } from './payment-methods.service';
import { PAYMENT_METHODS_STRINGS as S } from './payment-methods.strings';

@Component({
  selector: 'tohfa-payment-methods',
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
      .page-head {
        display: flex;
        align-items: flex-start;
        gap: var(--space-12);
      }
      .head-chip {
        flex: none;
        width: auto;
        height: auto;
        padding: var(--space-10);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .page-title {
        margin: 0 0 var(--space-4);
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .page-subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .stats {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .stat {
        gap: var(--space-8);
        padding: var(--space-18);
      }
      .stat.warn {
        border-color: var(--err);
      }
      .stat-value {
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1;
      }
      .stat-label {
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .section-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .tabs {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
      }
      .tab {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-8);
        min-height: var(--tohfa-min-touch-target);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .tab:hover:not(:disabled) {
        background: var(--tohfa-page);
      }
      .tab.active,
      .tab.active:hover:not(:disabled) {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .tab:disabled {
        cursor: default;
      }
      .methods {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .method {
        display: flex;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-14) var(--space-18);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }
      .m-icon {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-20) * 2);
        height: calc(var(--space-20) * 2);
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--ok);
      }
      .m-icon.off {
        background: var(--tohfa-neutral-chip-alt);
        color: var(--tohfa-slate);
      }
      .m-text {
        flex: 1 1 auto;
      }
      .m-name {
        display: block;
        font-size: var(--fs-cell);
        font-weight: var(--fw-xbold);
      }
      .m-desc {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .m-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-6);
      }

      /* ---------- Switch (amber when on, as drawn) ---------- */
      .switch {
        position: relative;
        flex: none;
        width: calc(var(--space-20) * 2);
        height: var(--space-20);
        padding: 0;
        border: none;
        border-radius: var(--r-pill);
        background: var(--tohfa-neutral-chip-alt);
        cursor: pointer;
      }
      .switch::after {
        content: '';
        position: absolute;
        top: calc(var(--space-4) / 2);
        left: calc(var(--space-4) / 2);
        width: var(--space-16);
        height: var(--space-16);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
        transition: transform 0.15s ease;
      }
      .switch[aria-checked='true'],
      .switch.on {
        background: var(--tohfa-amber);
      }
      .switch[aria-checked='true']::after,
      .switch.on::after {
        transform: translateX(var(--space-20));
      }
      .switch:hover {
        background: var(--tohfa-strong-border);
      }
      .switch[aria-checked='true']:hover {
        background: var(--tohfa-amber-hover);
      }
      .switch:disabled {
        cursor: default;
        opacity: 1;
      }
      .switch.static {
        pointer-events: none;
      }

      .footer {
        position: sticky;
        bottom: 0;
        z-index: 4;
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-14) var(--space-18);
        border-top: var(--border-card);
        background: var(--tohfa-surface);
      }
      .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .btn-cancel {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: var(--border-card);
        padding: var(--space-10) var(--space-24);
        font-size: var(--fs-cell);
      }
      .btn-cancel:hover:not(:disabled) {
        background: var(--tohfa-page);
      }
      .banner-row {
        justify-content: space-between;
      }
      .banner-close {
        padding: 0;
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .banner-close:hover {
        background: transparent;
      }

      /* ---------- Modal (61.png) ---------- */
      .modal {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-10);
        max-width: calc(var(--space-32) * 15);
        padding: var(--space-28) var(--space-24) var(--space-24);
        text-align: center;
      }
      .modal-close {
        position: absolute;
        top: var(--space-14);
        right: var(--space-14);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
        border: var(--border-card);
        border-radius: var(--r-circle);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
      }
      .modal-close:hover {
        background: var(--tohfa-page);
      }
      .modal-hero {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-24) * 2);
        height: calc(var(--space-24) * 2);
        border-radius: var(--r-circle);
        background: var(--ok-bg);
        color: var(--ok);
      }
      .modal h2 {
        margin: 0;
        font-size: var(--fs-title-dialog);
      }
      .modal p {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .summary {
        width: 100%;
        margin-top: var(--space-6);
        border: var(--border-card);
        border-radius: var(--r-md);
        overflow: hidden;
        text-align: left;
      }
      .summary-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-10) var(--space-12);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-dense);
        font-weight: var(--fw-xbold);
      }
      .summary ul {
        margin: 0;
        padding: var(--space-8) var(--space-12);
        list-style: none;
      }
      .summary li {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-4) 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .summary li .tohfa-badge {
        margin-left: auto;
      }
      .modal-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-12);
        width: 100%;
        margin-top: var(--space-8);
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">account_balance_wallet</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.TITLE }}</h1>
        <p class="page-subtitle">{{ S.SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </p>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="!canEdit">{{ S.READ_ONLY }}</p>

    <ul class="stats" [attr.aria-label]="S.STATS_REGION">
      <li class="tohfa-kpi-card stat">
        <span class="stat-value">{{ counts().active }}</span>
        <span class="stat-label">{{ S.ACTIVE_METHODS }}</span>
      </li>
      <li class="tohfa-kpi-card stat" [class.warn]="counts().disabled > 0">
        <span class="stat-value">{{ counts().disabled }}</span>
        <span class="stat-label">{{ S.DISABLED }}</span>
      </li>
    </ul>

    <h2 class="section-title">{{ S.AVAILABLE }}</h2>
    <div class="tabs" role="radiogroup" [attr.aria-label]="S.TABS_LABEL">
      <button
        type="button"
        class="tab"
        role="radio"
        *ngFor="let t of tabs"
        [class.active]="draft().defaultTab === t"
        [attr.aria-checked]="draft().defaultTab === t"
        [title]="S.tabHint(S.TAB[t])"
        [disabled]="!canEdit"
        (click)="pickTab(t)"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">{{ tabIcon[t] }}</span>{{ S.TAB[t] }}
      </button>
    </div>

    <ul class="methods">
      <li class="method" *ngFor="let m of methods">
        <span class="m-icon" [class.off]="!draft().active[m]" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ methodIcon[m] }}</span>
        </span>
        <span class="m-text">
          <span class="m-name" [id]="'pm-' + m">{{ S.METHOD[m].name }}</span>
          <span class="m-desc">{{ S.METHOD[m].description }}</span>
        </span>
        <span class="m-state">
          <button
            type="button"
            class="switch"
            role="switch"
            [attr.aria-checked]="draft().active[m]"
            [attr.aria-labelledby]="'pm-' + m"
            [title]="S.toggle(S.METHOD[m].name)"
            [disabled]="!canEdit"
            (click)="toggle(m)"
          ></button>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="draft().active[m] ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
            {{ draft().active[m] ? S.ACTIVE : S.DISABLED }}
          </span>
        </span>
      </li>
    </ul>

    <footer class="footer" *ngIf="canEdit">
      <button type="button" class="tohfa-btn btn-cancel" [disabled]="!dirty()" (click)="revert()">{{ S.CANCEL }}</button>
      <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="confirmOpen.set(true)">{{ S.SAVE }}</button>
    </footer>

    <div class="tohfa-dialog-scrim" *ngIf="confirmOpen()" (click)="confirmOpen.set(false)">
      <div
        class="tohfa-dialog modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pm-modal-title"
        aria-describedby="pm-modal-sub"
        (click)="$event.stopPropagation()"
        (keydown.escape)="confirmOpen.set(false)"
      >
        <button type="button" class="modal-close" [attr.aria-label]="S.CLOSE" (click)="confirmOpen.set(false)">
          <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
        </button>
        <span class="modal-hero" aria-hidden="true"><span class="material-symbols-outlined icon">check_circle</span></span>
        <h2 id="pm-modal-title">{{ S.MODAL_TITLE }}</h2>
        <p id="pm-modal-sub">{{ S.MODAL_SUB }}</p>
        <div class="summary">
          <div class="summary-head">
            <span class="material-symbols-outlined icon" aria-hidden="true">layers</span>{{ S.SUMMARY }}
          </div>
          <ul>
            <li *ngFor="let c of summary()">
              <span class="switch static" [class.on]="c.enabled" aria-hidden="true"></span>
              {{ S.CHANNEL[c.channel] }}
              <span class="tohfa-badge tohfa-badge-sm" [ngClass]="c.enabled ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
                {{ c.enabled ? S.ENABLED : S.DISABLED }}
              </span>
            </li>
          </ul>
        </div>
        <div class="modal-actions">
          <button type="button" class="tohfa-btn btn-cancel" (click)="confirmOpen.set(false)">{{ S.CANCEL }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="save()">{{ S.SAVE }}</button>
        </div>
      </div>
    </div>
  `,
})
export class PaymentMethodsComponent implements OnInit {
  private readonly service = inject(PaymentMethodsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly tabs = TAB_ORDER;
  readonly methods = METHOD_ORDER;
  readonly tabIcon = TAB_ICON;
  readonly methodIcon = METHOD_ICON;

  // UI gating only; the API re-checks `payment.method.configure`.
  readonly canEdit = this.rbac.canMutate('payment.method.configure');

  private readonly saved = signal<PaymentSettings | null>(null);
  readonly draft = signal<PaymentSettings>({ defaultTab: 'CASH', active: { UPI: false, CARD: false, NET_BANKING: false, CASH: false } });
  readonly confirmOpen = signal(false);
  readonly notice = signal<string | null>(null);

  readonly counts = computed(() => countMethods(this.draft().active));
  readonly summary = computed(() => channelSummary(this.draft().active));
  readonly dirty = computed(() => {
    const saved = this.saved();
    return saved !== null && isDirty(saved, this.draft());
  });

  ngOnInit(): void {
    this.service
      .settings()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => {
        this.saved.set(s);
        this.draft.set(s);
      });
  }

  toggle(id: MethodId): void {
    this.draft.update((d) => toggleMethod(d, id));
  }

  pickTab(tab: MethodTab): void {
    this.draft.update((d) => selectTab(d, tab));
  }

  revert(): void {
    const saved = this.saved();
    if (saved === null) return;
    this.draft.set(saved);
    this.notice.set(S.REVERTED);
  }

  save(): void {
    this.service
      .save(this.draft())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => {
        this.saved.set(s);
        this.draft.set(s);
        this.confirmOpen.set(false);
        this.notice.set(S.SAVED);
      });
  }
}
