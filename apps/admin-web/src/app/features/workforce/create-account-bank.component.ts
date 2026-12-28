/**
 * Card 4 "Bank Account Details" of Create account (mobile CreateStaffAccountScreen), drawn for a
 * staff record only (a login stores no bank details, BR-297). The account number and its
 * confirmation are masked inputs, as mobile's secure fields; the number is sent once and only its
 * last 4 digits are ever shown afterwards (BR-295). The bank proof upload IS the BANK_PROOF document
 * slot (BR-299).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { editBank, fieldErrorText, type FormEdit, type UploadPick } from './create-account.logic';
import { CreateAccountCardComponent, CreateAccountFieldComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import { CreateAccountUploadRowComponent } from './create-account-upload-row.component';
import { STAFF_BANK_ACCOUNT_TYPES, STAFF_PROFILE_LIMITS } from './workforce-staff.api';
import { optionRows, type AccountForm } from './workforce-staff-account.logic';
import { optionLabel, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import type { StaffUploadSlot } from './workforce-staff-uploads.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-bank',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountFieldComponent, CreateAccountTextComponent, CreateAccountSelectComponent, CreateAccountUploadRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="4" [title]="t('staffAccess.create.bank')" [subtitle]="t('staffAccess.create.bankSub')">
      <div class="ca-fields">
        <tohfa-ca-text
          [label]="t('staffAccess.create.accountHolder')"
          mark="optional"
          autoCapitalize="words"
          [maxLength]="L.bankText"
          [value]="bank().accountHolderName"
          [error]="err('bank.accountHolderName')"
          (valueChange)="edit.emit(b({ accountHolderName: $event }, 'bank.accountHolderName'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.bankName')"
          mark="optional"
          autoCapitalize="words"
          [maxLength]="L.bankText"
          [value]="bank().bankName"
          [error]="err('bank.bankName')"
          (valueChange)="edit.emit(b({ bankName: $event }, 'bank.bankName'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.accountNumber')"
          mark="optional"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          [value]="bank().accountNumber"
          [error]="err('bank.accountNumber')"
          (valueChange)="edit.emit(b({ accountNumber: $event }, 'bank.accountNumber'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.confirmAccount')"
          mark="optional"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          [value]="bank().confirmAccountNumber"
          [error]="err('bank.confirmAccountNumber')"
          (valueChange)="edit.emit(b({ confirmAccountNumber: $event }, 'bank.confirmAccountNumber'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.ifsc')"
          mark="optional"
          autoCapitalize="characters"
          [maxLength]="L.ifsc"
          [helper]="t('staffAccess.create.ifscHelp')"
          [value]="bank().ifsc"
          [error]="err('bank.ifsc')"
          (valueChange)="edit.emit(b({ ifsc: $event }, 'bank.ifsc'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.branch')"
          mark="optional"
          autoCapitalize="words"
          [maxLength]="L.bankText"
          [value]="bank().branchName"
          [error]="err('bank.branchName')"
          (valueChange)="edit.emit(b({ branchName: $event }, 'bank.branchName'))"
        />
        <tohfa-ca-select
          [label]="t('staffAccess.create.accountType')"
          mark="optional"
          [clearable]="true"
          [rows]="typeRows()"
          [error]="err('bank.accountType')"
          (picked)="setType($event)"
          (cleared)="edit.emit(b({ accountType: null }, 'bank.accountType'))"
        />
        <tohfa-ca-field
          class="ca-wide"
          [label]="t('staffAccess.create.bankProofUpload')"
          mark="optional"
          [helper]="t('staffAccountCreate.upload.documentHelp')"
        >
          <tohfa-ca-upload
            slot="BANK_PROOF"
            [label]="t('staffAccess.create.bankProofUpload')"
            [state]="form().uploads.BANK_PROOF"
            (picked)="picked.emit({ slot: 'BANK_PROOF', file: $event })"
            (removed)="removed.emit('BANK_PROOF')"
          />
        </tohfa-ca-field>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountBankComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly edit = output<FormEdit>();
  readonly picked = output<UploadPick>();
  readonly removed = output<StaffUploadSlot>();

  readonly L = STAFF_PROFILE_LIMITS;
  readonly b = editBank;
  readonly bank = computed(() => this.form().details.bank);
  readonly typeRows = computed(() => optionRows(STAFF_BANK_ACCOUNT_TYPES, this.bank().accountType, (v) => optionLabel('accountType', v)));

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  setType(value: string): void {
    const accountType = STAFF_BANK_ACCOUNT_TYPES.find((o) => o === value);
    if (accountType !== undefined) this.edit.emit(editBank({ accountType }, 'bank.accountType'));
  }
}
