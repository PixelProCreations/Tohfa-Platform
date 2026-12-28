/**
 * Card 2 "Contact Details" of Create account (mobile CreateStaffAccountScreen). Both kinds take the
 * primary mobile; a staff record adds the BR-295 alternate mobile, email and address fields, a login
 * only its BR-297 alternate mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { editDetails, editForm, editLogin, fieldErrorText, type FormEdit } from './create-account.logic';
import { CreateAccountCardComponent } from './create-account-field.component';
import { CreateAccountTextComponent } from './create-account-inputs.component';
import { STAFF_PROFILE_LIMITS } from './workforce-staff.api';
import type { AccountForm } from './workforce-staff-account.logic';
import type { AccountFormField, FieldErrors } from './workforce-staff-details.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-contact',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountTextComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="2" [title]="t('staffAccess.create.contact')" [subtitle]="t('staffAccess.create.contactSub')">
      <div class="ca-fields">
        <tohfa-ca-text
          [label]="t('staffAccess.create.mobile')"
          mark="required"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          [helper]="t('staffAccess.create.mobileHelp')"
          [value]="form().mobile"
          [error]="err('mobile')"
          (valueChange)="edit.emit(f({ mobile: $event }, 'mobile'))"
        />

        <ng-container *ngIf="isRecord(); else loginAlt">
          <tohfa-ca-text
            [label]="t('staffAccess.create.altMobile')"
            mark="optional"
            type="tel"
            inputMode="tel"
            [value]="form().details.altPhone"
            [error]="err('altPhone')"
            (valueChange)="edit.emit(d({ altPhone: $event }, 'altPhone'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.email')"
            mark="optional"
            type="email"
            autoCapitalize="none"
            [maxLength]="L.email"
            [helper]="t('staffAccess.create.emailHelp')"
            [value]="form().details.email"
            [error]="err('email')"
            (valueChange)="edit.emit(d({ email: $event }, 'email'))"
          />
          <tohfa-ca-text
            class="ca-wide"
            [label]="t('staffAccess.create.address')"
            mark="optional"
            [multiline]="true"
            [maxLength]="L.addressLine"
            [value]="form().details.addressLine"
            [error]="err('addressLine')"
            (valueChange)="edit.emit(d({ addressLine: $event }, 'addressLine'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.state')"
            mark="optional"
            autoCapitalize="words"
            [maxLength]="L.state"
            [value]="form().details.state"
            [error]="err('state')"
            (valueChange)="edit.emit(d({ state: $event }, 'state'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.district')"
            mark="optional"
            autoCapitalize="words"
            [maxLength]="L.district"
            [value]="form().details.district"
            [error]="err('district')"
            (valueChange)="edit.emit(d({ district: $event }, 'district'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.city')"
            mark="optional"
            autoCapitalize="words"
            [maxLength]="L.city"
            [value]="form().details.city"
            [error]="err('city')"
            (valueChange)="edit.emit(d({ city: $event }, 'city'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.pin')"
            mark="optional"
            inputMode="numeric"
            [maxLength]="L.pinCode"
            [value]="form().details.pinCode"
            [error]="err('pinCode')"
            (valueChange)="edit.emit(d({ pinCode: $event }, 'pinCode'))"
          />
        </ng-container>
        <ng-template #loginAlt>
          <tohfa-ca-text
            [label]="t('staffAccess.create.altMobile')"
            mark="optional"
            type="tel"
            inputMode="tel"
            [value]="form().login.altMobile"
            [error]="err('login.altMobile')"
            (valueChange)="edit.emit(l({ altMobile: $event }, 'login.altMobile'))"
          />
        </ng-template>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountContactComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly edit = output<FormEdit>();

  readonly L = STAFF_PROFILE_LIMITS;
  readonly f = editForm;
  readonly d = editDetails;
  readonly l = editLogin;
  readonly isRecord = computed(() => this.form().access === 'no_login');

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }
}
