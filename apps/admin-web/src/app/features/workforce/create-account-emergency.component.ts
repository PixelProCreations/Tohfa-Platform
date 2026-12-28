/**
 * Card 8 "Emergency Contact" of Create account (mobile CreateStaffAccountScreen numbers it 8; there
 * is no card 7). A staff record takes the full BR-295 contact; a login keeps one optional emergency
 * number (BR-297).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { editEmergency, editLogin, fieldErrorText, type FormEdit } from './create-account.logic';
import { CreateAccountCardComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import { STAFF_EMERGENCY_RELATIONSHIPS, STAFF_PROFILE_LIMITS } from './workforce-staff.api';
import { optionRows, type AccountForm } from './workforce-staff-account.logic';
import { optionLabel, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-emergency',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountTextComponent, CreateAccountSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card
      step="8"
      [title]="t('staffAccess.create.emergency')"
      [subtitle]="isRecord() ? t('staffAccess.create.emergencySub') : t('staffAccountCreate.emergencyLoginSub')"
    >
      <div class="ca-fields">
        <ng-container *ngIf="isRecord(); else loginPhone">
          <tohfa-ca-text
            [label]="t('staffAccess.create.contactName')"
            mark="optional"
            autoCapitalize="words"
            [maxLength]="L.emergencyName"
            [value]="contact().name"
            [error]="err('emergency.name')"
            (valueChange)="edit.emit(e({ name: $event }, 'emergency.name'))"
          />
          <tohfa-ca-select
            [label]="t('staffAccess.create.relationship')"
            mark="optional"
            [clearable]="true"
            [rows]="relationshipRows()"
            [error]="err('emergency.relationship')"
            (picked)="setRelationship($event)"
            (cleared)="edit.emit(e({ relationship: null }, 'emergency.relationship'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.contactPhone')"
            mark="optional"
            type="tel"
            inputMode="tel"
            [value]="contact().phone"
            [error]="err('emergency.phone')"
            (valueChange)="edit.emit(e({ phone: $event }, 'emergency.phone'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.contactAltPhone')"
            mark="optional"
            type="tel"
            inputMode="tel"
            [value]="contact().altPhone"
            [error]="err('emergency.altPhone')"
            (valueChange)="edit.emit(e({ altPhone: $event }, 'emergency.altPhone'))"
          />
          <tohfa-ca-text
            class="ca-wide"
            [label]="t('staffAccess.create.contactAddress')"
            mark="optional"
            [multiline]="true"
            [maxLength]="L.emergencyAddress"
            [value]="contact().address"
            [error]="err('emergency.address')"
            (valueChange)="edit.emit(e({ address: $event }, 'emergency.address'))"
          />
        </ng-container>
        <ng-template #loginPhone>
          <tohfa-ca-text
            [label]="t('staffAccountCreate.emergencyPhone')"
            mark="optional"
            type="tel"
            inputMode="tel"
            [value]="form().login.emergencyPhone"
            [error]="err('login.emergencyPhone')"
            (valueChange)="edit.emit(l({ emergencyPhone: $event }, 'login.emergencyPhone'))"
          />
        </ng-template>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountEmergencyComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly edit = output<FormEdit>();

  readonly L = STAFF_PROFILE_LIMITS;
  readonly e = editEmergency;
  readonly l = editLogin;
  readonly isRecord = computed(() => this.form().access === 'no_login');
  readonly contact = computed(() => this.form().details.emergency);
  readonly relationshipRows = computed(() =>
    optionRows(STAFF_EMERGENCY_RELATIONSHIPS, this.contact().relationship, (v) => optionLabel('relationship', v)),
  );

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  setRelationship(value: string): void {
    const relationship = STAFF_EMERGENCY_RELATIONSHIPS.find((o) => o === value);
    if (relationship !== undefined) this.edit.emit(editEmergency({ relationship }, 'emergency.relationship'));
  }
}
