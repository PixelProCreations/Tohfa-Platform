import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, computed, inject, signal, type OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CustomerPageHeaderComponent, CustomerStateComponent } from '../../customers/customers-parts.component';
import { SettingsConfirmComponent, SettingsNoticeComponent } from '../settings-parts.component';
import {
  FORM_ACCOUNT_TYPES,
  MAKE_PRIMARY_BODY,
  POPULAR_BANKS,
  REMOVE_BODY,
  accountTypeLabel,
  bankCounts,
  bankErrorMessage,
  bankFormError,
  buildCreateBody,
  canMakePrimary,
  checkIfsc,
  emptyBankForm,
  maskAccount,
  primaryAccountOf,
  removeBlocked,
  shortMaskAccount,
  visibleAccounts,
  type BankAccountView,
  type BankForm,
  type PlatformBankAccountListDto,
} from './bank-accounts.logic';
import { BankAccountsService } from './bank-accounts.service';
import { bt } from './bank-accounts.strings';

/** Mobile's screens: hub (M16-S10), add / edit form (M16-S11), details (M16-S13). */
type BankView = 'hub' | 'add' | 'edit' | 'details';

interface Notice {
  title: string;
  body: string;
  /** Where the dismiss button goes (mobile: the success popup returns to the hub). */
  then?: BankView;
}

/**
 * TOHFA Bank Account Management (Settings, Super Admin; BR-331). Same flow as the mobile screen:
 * GET /admin/platform-accounts for the hub, POST for Add, PATCH { isPrimary: true } for Make
 * Primary and PATCH { isActive: false } for Remove. Bank details cannot be edited (the PATCH body
 * has no such fields), so "Edit" shows mobile's explanation instead of saving. On web the mobile
 * action sheet is a row of buttons on each account card.
 */
@Component({
  selector: 'tohfa-bank-accounts',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerPageHeaderComponent, CustomerStateComponent, SettingsConfirmComponent, SettingsNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [
    `
      .kpi-value { font-size: var(--fs-section); font-weight: var(--fw-bold); margin: 0; }
      .kpi-value.ok { color: var(--ok); }
      .kpi-value.warn { color: var(--warn); }
      .radio-row { display: flex; gap: var(--space-12); flex-wrap: wrap; }
      .radio-row label { display: flex; align-items: center; gap: var(--space-8); }
      .acct { display: flex; gap: var(--space-12); align-items: flex-start; }
      .acct-logo {
        width: 40px; height: 40px; border-radius: var(--r-circle); flex: none;
        display: inline-flex; align-items: center; justify-content: center;
        background: var(--tohfa-primary-tint, var(--tohfa-page)); color: var(--tohfa-primary);
      }
      .acct-body { flex: 1; min-width: 0; }
      .acct-title { font-weight: var(--fw-bold); margin: 0; }
      .acct-line { margin: var(--space-4) 0 0; color: var(--tohfa-slate); font-size: var(--fs-cell); }
      .acct-actions { display: flex; flex-wrap: wrap; gap: var(--space-8); margin-top: var(--space-10); }
      .primary-card { width: 100%; text-align: left; font: inherit; color: inherit; cursor: pointer; }
      .badges { display: flex; gap: var(--space-8); flex-wrap: wrap; margin-top: var(--space-6); }
      .icon-btn { background: none; border: 0; cursor: pointer; color: var(--tohfa-primary); padding: var(--space-4); }
      .block { display: block; }
      .mono { font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
    `,
  ],
  template: `
    <!-- ─── Details (M16-S13) ─── -->
      <ng-container *ngIf="view() === 'details'">
        <tohfa-customer-page-header
          [title]="s('bank.details.title')"
          [subtitle]="s('bank.details.subtitle')"
          icon="account_balance"
          (back)="view.set('hub')"
        >
          <button *ngIf="selected() as a" type="button" class="btn btn-outline" (click)="openEdit(a)">
            <span class="material-symbols-outlined" aria-hidden="true">edit</span>
            {{ s('bank.details.edit') }}
          </button>
        </tohfa-customer-page-header>
        <div class="stack" *ngIf="selected() as a">
          <div class="st-hero">
            <div class="acct" style="align-items: center;">
              <span class="acct-logo material-symbols-outlined" aria-hidden="true">account_balance</span>
              <div class="acct-body">
                <p class="acct-title">{{ a.bankName }}</p>
                <p class="acct-line">{{ a.accountHolderName }}</p>
              </div>
            </div>
            <div class="badges" style="margin-top: 0;">
              <span *ngIf="a.isPrimary" class="badge badge-info">{{ s('bank.primary.badge') }}</span>
              <span class="badge" [class.badge-ok]="a.status === 'verified'" [class.badge-warn]="a.status === 'pending'">
                {{ a.status === 'verified' ? s('bank.status.verified') : s('bank.status.pending') }}
              </span>
            </div>
          </div>

          <div class="grid-2">
            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">account_balance</span>{{ s('bank.details.info') }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="kv"><span class="kv-label">{{ s('bank.details.holder') }}</span><span class="kv-value">{{ a.accountHolderName }}</span></div>
                <div class="kv">
                  <span class="kv-label">{{ s('bank.details.number') }}</span>
                  <span class="kv-value mono">
                    {{ unmask() ? a.accountNumber : shortMask(a.accountNumber) }}
                    <button type="button" class="icon-btn" (click)="unmask.set(!unmask())"
                      [attr.aria-label]="unmask() ? s('bank.details.hide') : s('bank.details.show')">
                      <span class="material-symbols-outlined" aria-hidden="true">{{ unmask() ? 'visibility_off' : 'visibility' }}</span>
                    </button>
                  </span>
                </div>
                <div class="kv">
                  <span class="kv-label">{{ s('bank.details.ifsc') }}</span>
                  <span class="kv-value">
                    {{ a.ifscCode }}
                    <button type="button" class="icon-btn" (click)="copyIfsc(a.ifscCode)" [attr.aria-label]="s('bank.details.copyIfsc')">
                      <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
                    </button>
                  </span>
                </div>
                <div class="kv"><span class="kv-label">{{ s('bank.details.branch') }}</span><span class="kv-value">{{ a.branch || dash }}</span></div>
                <div class="kv"><span class="kv-label">{{ s('bank.details.type') }}</span><span class="kv-value">{{ typeLabel(a.accountType) }}</span></div>
              </div>
            </section>

            <section class="st-panel" style="align-self: start;">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">verified_user</span>{{ s('bank.details.addedOn') }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="kv"><span class="kv-label">{{ s('bank.details.addedOn') }}</span><span class="kv-value">{{ a.addedOn }}</span></div>
                <div class="kv">
                  <span class="kv-label">{{ s('bank.details.verifiedOn') }}</span>
                  <span class="kv-value">{{ a.status === 'verified' ? dash : s('bank.details.underReview') }}</span>
                </div>
                <div class="note" [class.ok]="a.status === 'verified'" [class.warn]="a.status === 'pending'" role="status">
                  <strong>{{ a.status === 'verified' ? s('bank.details.verifiedTitle') : s('bank.details.pendingTitle') }}</strong> —
                  {{ a.status === 'verified' ? s('bank.details.verifiedBody') : s('bank.details.pendingBody') }}
                </div>
              </div>
            </section>
          </div>
        </div>
      </ng-container>

      <!-- ─── Add / Edit (M16-S11) ─── -->
      <ng-container *ngIf="view() === 'add' || view() === 'edit'">
        <tohfa-customer-page-header
          [title]="view() === 'edit' ? s('bank.form.editTitle') : s('bank.form.addTitle')"
          [subtitle]="s('bank.form.subtitle')"
          icon="account_balance"
          (back)="view.set('hub')"
        ></tohfa-customer-page-header>
        <form (ngSubmit)="submit()">
          <div class="grid-2">
            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">account_balance</span>{{ s('bank.details.info') }}</h2>
              </div>
              <div class="st-panel-body">
                <label class="field">
                  <span class="label">{{ s('bank.form.bankName') }}</span>
                  <select class="select" name="bankName" [ngModel]="form().bankName" (ngModelChange)="patch({ bankName: $event })" [disabled]="view() === 'edit'">
                    <option value="">{{ s('bank.form.bankNamePlaceholder') }}</option>
                    <option *ngIf="form().bankName && !banks.includes(form().bankName)" [value]="form().bankName">{{ form().bankName }}</option>
                    <option *ngFor="let b of banks" [value]="b">{{ b }}</option>
                  </select>
                </label>
                <label class="field">
                  <span class="label">{{ s('bank.form.holder') }}</span>
                  <input class="input" type="text" name="holder" maxlength="160" [readonly]="view() === 'edit'"
                    [ngModel]="form().accountHolder" (ngModelChange)="patch({ accountHolder: $event })" [placeholder]="s('bank.form.holderPlaceholder')" />
                </label>
                <label class="field">
                  <span class="label">{{ s('bank.form.number') }}</span>
                  <input class="input mono" type="text" inputmode="numeric" autocomplete="off" name="number" maxlength="22" [readonly]="view() === 'edit'"
                    [ngModel]="form().accountNumber" (ngModelChange)="patch({ accountNumber: $event })" [placeholder]="s('bank.form.numberPlaceholder')" />
                </label>
                <label class="field" style="margin-bottom: 0;">
                  <span class="label">{{ s('bank.form.confirmNumber') }}</span>
                  <input class="input mono" type="text" inputmode="numeric" autocomplete="off" name="confirm" maxlength="22" [readonly]="view() === 'edit'"
                    [ngModel]="form().confirmAccountNumber" (ngModelChange)="patch({ confirmAccountNumber: $event })" [placeholder]="s('bank.form.confirmNumberPlaceholder')" />
                </label>
              </div>
            </section>

            <section class="st-panel" style="align-self: start;">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">pin_drop</span>{{ s('bank.form.ifsc') }} &amp; {{ s('bank.form.branch') }}</h2>
              </div>
              <div class="st-panel-body">
                <div class="field">
                  <label class="label" for="bank-ifsc">{{ s('bank.form.ifsc') }}</label>
                  <div class="row">
                    <input id="bank-ifsc" class="input spacer" type="text" name="ifsc" maxlength="11" [readonly]="view() === 'edit'"
                      [ngModel]="form().ifscCode" (ngModelChange)="patch({ ifscCode: $event.toUpperCase() })" [placeholder]="s('bank.form.ifscPlaceholder')" />
                    <button type="button" class="btn btn-outline" (click)="findIfsc()" [disabled]="view() === 'edit'">{{ s('bank.form.findIfsc') }}</button>
                  </div>
                </div>
                <label class="field">
                  <span class="label">{{ s('bank.form.branch') }}</span>
                  <input class="input" type="text" name="branch" maxlength="160" [readonly]="view() === 'edit'"
                    [ngModel]="form().branch" (ngModelChange)="patch({ branch: $event })" [placeholder]="s('bank.form.branchPlaceholder')" />
                </label>
                <div class="field" style="margin-bottom: 0;">
                  <span class="label">{{ s('bank.form.accountType') }}</span>
                  <div class="radio-row">
                    <label *ngFor="let t of types">
                      <input type="radio" name="bank-type" [value]="t" [checked]="form().accountType === t" [disabled]="view() === 'edit'"
                        (change)="patch({ accountType: t })" />
                      {{ typeLabel(t) }}
                    </label>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <div class="st-footer-bar end">
            <button type="button" class="btn btn-outline" (click)="view.set('hub')">{{ s('bank.cancel') }}</button>
            <button type="submit" class="btn btn-primary" [disabled]="busy()">
              <span class="material-symbols-outlined" aria-hidden="true">check</span>
              {{ busy() ? s('bank.form.saving') : view() === 'edit' ? s('bank.form.save') : s('bank.form.submit') }}
            </button>
          </div>
        </form>
      </ng-container>

      <!-- ─── Hub (M16-S10) ─── -->
      <ng-container *ngIf="view() === 'hub'">
        <tohfa-customer-page-header
          [title]="s('bank.hub.title')"
          [subtitle]="s('bank.hub.subtitle')"
          icon="account_balance"
          (back)="exit.emit()"
        >
          <button *ngIf="!loading() && !loadError()" type="button" class="btn btn-primary" (click)="openAdd()">
            <span class="material-symbols-outlined" aria-hidden="true">add</span>
            {{ s('bank.action.add') }}
          </button>
        </tohfa-customer-page-header>
        <div class="stack">
          <tohfa-customer-state *ngIf="loading()" kind="loading"></tohfa-customer-state>
          <tohfa-customer-state *ngIf="!loading() && loadError() as err" kind="error" [title]="s('bank.load.error')" [message]="err" (retry)="load()"></tohfa-customer-state>
          <ng-container *ngIf="!loading() && !loadError()">
            <div class="st-kpi-grid cols-3">
              <div class="st-kpi kpi-tone-0">
                <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">account_balance</span></span>
                <div><p class="st-kpi-val">{{ counts().total }}</p><p class="st-kpi-lbl">{{ s('bank.kpi.total') }}</p></div>
              </div>
              <div class="st-kpi kpi-tone-1">
                <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">verified</span></span>
                <div><p class="st-kpi-val">{{ counts().verified }}</p><p class="st-kpi-lbl">{{ s('bank.kpi.verified') }}</p></div>
              </div>
              <div class="st-kpi kpi-tone-2">
                <span class="st-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">pending</span></span>
                <div><p class="st-kpi-val">{{ counts().pending }}</p><p class="st-kpi-lbl">{{ s('bank.kpi.pending') }}</p></div>
              </div>
            </div>

            <button *ngIf="primary() as p" type="button" class="card primary-card acct" (click)="openDetails(p)">
              <span class="acct-logo material-symbols-outlined" aria-hidden="true">account_balance</span>
              <span class="acct-body">
                <span class="acct-title">{{ s('bank.primary.cardTitle', { bank: p.bankName }) }}</span>
                <span class="acct-line mono block">{{ s('bank.row.accountNo', { number: shortMask(p.accountNumber) }) }}</span>
              </span>
              <span class="badge badge-info">{{ s('bank.primary.badge') }}</span>
              <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>

            <section class="st-panel">
              <div class="st-panel-head">
                <h2><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>{{ s('bank.section.accounts') }}</h2>
                <span class="badge badge-muted">{{ accounts().length }}</span>
              </div>
              <div class="st-panel-body">
                <tohfa-customer-state *ngIf="accounts().length === 0" kind="empty" icon="account_balance"
                  [title]="s('bank.empty.title')" [subtitle]="s('bank.empty.subtitle')"></tohfa-customer-state>
                <div *ngIf="accounts().length > 0" class="list-grid">
                  <div *ngFor="let a of accounts(); trackBy: byId" class="card acct">
                    <span class="acct-logo material-symbols-outlined" aria-hidden="true">account_balance</span>
                    <div class="acct-body">
                      <div class="row-between">
                        <p class="acct-title">{{ a.bankName }}</p>
                        <span *ngIf="a.isPrimary" class="badge badge-info">{{ s('bank.primary.badge') }}</span>
                      </div>
                      <p class="acct-line mono">{{ s('bank.row.accountNo', { number: mask(a.accountNumber) }) }}</p>
                      <div class="row-between">
                        <p class="acct-line">{{ s('bank.row.ifsc', { ifsc: a.ifscCode }) }}</p>
                        <span class="badge" [class.badge-ok]="a.status === 'verified'" [class.badge-warn]="a.status === 'pending'">
                          {{ a.status === 'verified' ? s('bank.status.verified') : s('bank.status.pending') }}
                        </span>
                      </div>
                      <div class="acct-actions" role="group" [attr.aria-label]="s('bank.menu.label', { bank: a.bankName })">
                        <button type="button" class="btn btn-outline btn-sm" (click)="openDetails(a)">
                          <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ s('bank.menu.view') }}
                        </button>
                        <button type="button" class="btn btn-outline btn-sm" (click)="openEdit(a)">
                          <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ s('bank.menu.edit') }}
                        </button>
                        <button *ngIf="canMakePrimary(a)" type="button" class="btn btn-outline btn-sm" (click)="ask('primary', a)">
                          <span class="material-symbols-outlined" aria-hidden="true">star</span>{{ s('bank.menu.makePrimary') }}
                        </button>
                        <button type="button" class="btn btn-danger btn-sm" (click)="ask('remove', a)">
                          <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ s('bank.menu.remove') }}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </ng-container>
        </div>
      </ng-container>

    <!-- M16-S14 -->
    <tohfa-settings-confirm
      *ngIf="confirm() === 'primary' && selected() as a"
      icon="star"
      [title]="s('bank.primaryDialog.title')"
      [message]="s('bank.primaryDialog.body') + '\\n\\n' + preview(a)"
      [confirmLabel]="s('bank.primaryDialog.confirm')"
      (cancelled)="confirm.set(null)"
      (confirmed)="makePrimary(a)"
    ></tohfa-settings-confirm>

    <!-- M16-S15 -->
    <tohfa-settings-confirm
      *ngIf="confirm() === 'remove' && selected() as a"
      icon="delete"
      [destructive]="true"
      [title]="s('bank.removeDialog.title')"
      [message]="s('bank.removeDialog.body') + '\\n\\n' + preview(a) + (a.isPrimary ? '\\n\\n' + s('bank.removeDialog.warning') : '')"
      [confirmLabel]="s('bank.removeDialog.confirm')"
      (cancelled)="confirm.set(null)"
      (confirmed)="remove(a)"
    ></tohfa-settings-confirm>

    <tohfa-settings-notice *ngIf="notice() as n" [title]="n.title" [body]="n.body" (dismissed)="dismissNotice(n)"></tohfa-settings-notice>
  `,
})
export class BankAccountsComponent implements OnInit {
  @Output() readonly exit = new EventEmitter<void>();

  private readonly api = inject(BankAccountsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = bt;
  readonly dash = '—';
  readonly banks = POPULAR_BANKS;
  readonly types = FORM_ACCOUNT_TYPES;
  readonly mask = maskAccount;
  readonly shortMask = shortMaskAccount;
  readonly typeLabel = accountTypeLabel;
  readonly canMakePrimary = canMakePrimary;

  readonly view = signal<BankView>('hub');
  readonly list = signal<PlatformBankAccountListDto | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly unmask = signal(false);
  readonly form = signal<BankForm>(emptyBankForm());
  readonly confirm = signal<'primary' | 'remove' | null>(null);
  readonly notice = signal<Notice | null>(null);

  readonly accounts = computed(() => visibleAccounts(this.list()));
  readonly counts = computed(() => bankCounts(this.accounts()));
  readonly primary = computed(() => primaryAccountOf(this.accounts()));
  readonly selected = computed<BankAccountView | null>(() => {
    const id = this.selectedId();
    return this.accounts().find((a) => a.id === id) ?? null;
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.list.set(list);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loadError.set(bankErrorMessage(err));
          this.loading.set(false);
        },
      });
  }

  byId(_: number, a: BankAccountView): string {
    return a.id;
  }

  patch(change: Partial<BankForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  preview(a: BankAccountView): string {
    return `${a.bankName}\n${bt('bank.row.accountNo', { number: maskAccount(a.accountNumber) })}\n${bt('bank.row.ifsc', { ifsc: a.ifscCode })}`;
  }

  openDetails(a: BankAccountView): void {
    this.selectedId.set(a.id);
    this.unmask.set(false);
    this.view.set('details');
  }

  openAdd(): void {
    this.form.set(emptyBankForm());
    this.view.set('add');
  }

  /** Mobile pre-fills the form with the stored (masked) values; nothing can be saved from it. */
  openEdit(a: BankAccountView): void {
    this.selectedId.set(a.id);
    this.form.set({
      bankName: a.bankName,
      accountHolder: a.accountHolderName,
      accountNumber: a.accountNumber,
      confirmAccountNumber: a.accountNumber,
      ifscCode: a.ifscCode,
      accountType: a.accountType,
      branch: a.branch,
    });
    this.view.set('edit');
  }

  ask(kind: 'primary' | 'remove', a: BankAccountView): void {
    this.selectedId.set(a.id);
    this.confirm.set(kind);
  }

  findIfsc(): void {
    const { ifsc, result } = checkIfsc(this.form().ifscCode);
    this.patch({ ifscCode: ifsc });
    const body = result === 'empty' ? bt('bank.ifsc.empty') : bt(result === 'valid' ? 'bank.ifsc.valid' : 'bank.ifsc.invalid', { ifsc });
    this.notice.set({ title: bt('bank.ifsc.title'), body });
  }

  submit(): void {
    if (this.view() === 'edit') {
      this.notice.set({ title: bt('bank.edit.blockedTitle'), body: bt('bank.edit.blockedBody') });
      return;
    }
    if (this.busy()) return;
    const form = this.form();
    const error = bankFormError(form);
    if (error) {
      this.notice.set({ title: bt('bank.validation.title'), body: bt(error) });
      return;
    }
    this.busy.set(true);
    this.api
      .create(buildCreateBody(form, this.accounts().length))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.selectedId.set(created.id);
          this.notice.set({
            title: bt('bank.added.title'),
            body: `${bt('bank.added.body')}\n\n${form.bankName}\n${maskAccount(form.accountNumber)}`,
            then: 'hub',
          });
          this.form.set(emptyBankForm());
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.notice.set({ title: bt('bank.added.errorTitle'), body: bankErrorMessage(err) });
        },
      });
  }

  makePrimary(a: BankAccountView): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api
      .update(a.id, MAKE_PRIMARY_BODY)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.confirm.set(null);
          this.notice.set({ title: bt('bank.primaryDialog.doneTitle'), body: bt('bank.primaryDialog.doneBody', { bank: a.bankName }) });
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.confirm.set(null);
          this.notice.set({ title: bt('bank.primaryDialog.errorTitle'), body: bankErrorMessage(err) });
        },
      });
  }

  remove(a: BankAccountView): void {
    if (this.busy()) return;
    if (removeBlocked(a, this.accounts().length)) {
      this.confirm.set(null);
      this.notice.set({ title: bt('bank.removeDialog.blockedTitle'), body: bt('bank.removeDialog.blockedBody') });
      return;
    }
    this.busy.set(true);
    this.api
      .update(a.id, REMOVE_BODY)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.confirm.set(null);
          this.notice.set({
            title: bt('bank.removeDialog.doneTitle'),
            body: bt('bank.removeDialog.doneBody', { bank: a.bankName }),
            then: 'hub',
          });
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.confirm.set(null);
          this.notice.set({ title: bt('bank.removeDialog.errorTitle'), body: bankErrorMessage(err) });
        },
      });
  }

  copyIfsc(ifsc: string): void {
    void navigator.clipboard?.writeText(ifsc).catch(() => undefined);
    this.notice.set({ title: bt('bank.copy.title'), body: bt('bank.copy.body', { ifsc }) });
  }

  dismissNotice(n: Notice): void {
    this.notice.set(null);
    if (n.then) this.view.set(n.then);
  }
}
