/**
 * Card 6 "Role & Access Management" of Create account (mobile CreateStaffAccountScreen): Account
 * Access (Application login / No application access, each enabled only with a code that can create
 * it), Application Role (every design option, those the viewer may not create drawn disabled; Driver
 * always disabled), the Farmer Admin zone (BR-112, zone.view), the required login email (BR-297) and
 * the read-only Account Status box.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ADMIN_EMAIL_MAX } from '../admin-accounts/admin-accounts.api';
import { accountStatusBox, editLogin, fieldErrorText, type FormEdit, type ZoneFieldState } from './create-account.logic';
import { CreateAccountCardComponent, CreateAccountFieldComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import type { AccountAccess, AccountForm, OptionRow } from './workforce-staff-account.logic';
import type { AccountFormField, FieldErrors } from './workforce-staff-details.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-access',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountFieldComponent, CreateAccountTextComponent, CreateAccountSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="6" [title]="t('staffAccess.create.roleAccess')" [subtitle]="t('staffAccess.create.roleAccessSub')">
      <tohfa-ca-field [label]="t('staffAccess.create.accountAccess')" mark="required">
        <div class="wf-radio-grid" role="radiogroup" [attr.aria-label]="t('staffAccess.create.accountAccess')">
          <button
            type="button"
            role="radio"
            class="wf-radio-card ca-wf-radio"
            [class.selected]="form().access === 'login'"
            [attr.aria-checked]="form().access === 'login'"
            [disabled]="!loginAllowed()"
            (click)="access.emit('login')"
          >
            <span class="material-symbols-outlined ca-radio-dot" aria-hidden="true">{{ dot('login') }}</span>
            <span>
              <span class="ca-radio-title">{{ t('staffAccess.create.accessLogin') }}</span>
              <span class="ca-radio-sub">{{ t('staffAccess.create.accessLoginSub') }}</span>
            </span>
          </button>
          <button
            type="button"
            role="radio"
            class="wf-radio-card ca-wf-radio"
            [class.selected]="form().access === 'no_login'"
            [attr.aria-checked]="form().access === 'no_login'"
            [disabled]="!recordAllowed()"
            (click)="access.emit('no_login')"
          >
            <span class="material-symbols-outlined ca-radio-dot" aria-hidden="true">{{ dot('no_login') }}</span>
            <span>
              <span class="ca-radio-title">{{ t('staffAccess.create.accessNone') }}</span>
              <span class="ca-radio-sub">{{ t('staffAccess.create.accessNoneSub') }}</span>
            </span>
          </button>
        </div>
      </tohfa-ca-field>

      <div class="ca-fields">
        <tohfa-ca-select
          [label]="t('staffAccess.create.appRole')"
          mark="required"
          [helper]="t('staffAccess.create.appRoleHelp')"
          [rows]="roleRows()"
          (picked)="role.emit($event)"
        />

        <ng-container [ngSwitch]="zone().kind">
          <tohfa-ca-field *ngSwitchCase="'noPermission'" [label]="t('adminAccountCreate.field.zone')">
            <p class="ca-note-row">{{ t('staffAccountCreate.zoneNoPermission') }}</p>
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'empty'" [label]="t('adminAccountCreate.field.zone')">
            <p class="ca-note-row">{{ t('staffAccountCreate.zoneEmpty') }}</p>
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'loading'" [label]="t('adminAccountCreate.field.zone')" mark="required">
            <p class="ca-note-row" aria-live="polite">{{ t('web.staff.loading') }}</p>
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'error'" [label]="t('adminAccountCreate.field.zone')" mark="required">
            <p class="error-text" role="alert">{{ zoneError() }}</p>
            <button type="button" class="btn btn-outline btn-sm" (click)="retryZones.emit()">{{ t('web.staff.retry') }}</button>
          </tohfa-ca-field>
          <tohfa-ca-select
            *ngSwitchCase="'picker'"
            [label]="t('adminAccountCreate.field.zone')"
            mark="required"
            [rows]="zoneRows()"
            [error]="err('zone')"
            (picked)="pickZone.emit($event)"
          />
        </ng-container>

        <tohfa-ca-text
          *ngIf="form().access === 'login'"
          [label]="t('staffAccountCreate.loginEmail')"
          mark="required"
          type="email"
          autoCapitalize="none"
          autoComplete="off"
          [maxLength]="emailMax"
          [value]="form().login.email"
          [error]="err('login.email')"
          (valueChange)="edit.emit(l({ email: $event }, 'login.email'))"
        />
      </div>

      <tohfa-ca-field [label]="t('staffAccess.create.accountStatus')">
        <div class="note warn ca-status-box">
          <strong>{{ statusBox().text }}</strong>
          <span>{{ statusBox().helper }}</span>
        </div>
      </tohfa-ca-field>
    </tohfa-ca-card>
  `,
})
export class CreateAccountAccessComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly loginAllowed = input.required<boolean>();
  readonly recordAllowed = input.required<boolean>();
  readonly roleRows = input.required<readonly OptionRow<string>[]>();
  readonly zone = input.required<ZoneFieldState>();
  readonly edit = output<FormEdit>();
  readonly access = output<AccountAccess>();
  readonly role = output<string>();
  readonly pickZone = output<string>();
  readonly retryZones = output<void>();

  readonly emailMax = ADMIN_EMAIL_MAX;
  readonly l = editLogin;
  readonly statusBox = computed(() => accountStatusBox(this.form().access, this.form().status));
  readonly zoneRows = computed(() => {
    const z = this.zone();
    return z.kind === 'picker' ? z.rows : [];
  });
  readonly zoneError = computed(() => {
    const z = this.zone();
    return z.kind === 'error' ? z.message : '';
  });

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  dot(access: AccountAccess): string {
    return this.form().access === access ? 'radio_button_checked' : 'radio_button_unchecked';
  }
}
