/**
 * Card 3 "ID Proof & Verification" of Create account (mobile CreateStaffAccountScreen). One ID type
 * select and the ID number: a staff record keeps its BR-295/298 values and uploads the ID_PROOF
 * document here (BR-299); a login keeps its own BR-297 values and has no upload. The full number is
 * sent once; the server keeps only its last 4 characters and nothing here ever echoes it back.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { editDetails, editLogin, fieldErrorText, type FormEdit, type UploadPick } from './create-account.logic';
import { CreateAccountCardComponent, CreateAccountFieldComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import { CreateAccountUploadRowComponent } from './create-account-upload-row.component';
import { ADMIN_ID_PROOF_NUMBER_INPUT_MAX } from '../admin-accounts/admin-accounts.api';
import { STAFF_ID_PROOF_TYPES, type StaffIdProofType } from './workforce-staff.api';
import { optionRows, type AccountForm } from './workforce-staff-account.logic';
import { optionLabel, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import type { StaffUploadSlot } from './workforce-staff-uploads.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-id-proof',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountFieldComponent, CreateAccountTextComponent, CreateAccountSelectComponent, CreateAccountUploadRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="3" [title]="t('staffAccess.create.idProofSection')" [subtitle]="t('staffAccess.create.idProofSectionSub')">
      <div class="ca-fields">
        <tohfa-ca-select
          [label]="t('staffAccess.create.idProofType')"
          mark="optional"
          [clearable]="true"
          [helper]="t('staffAccess.create.idProofTypeHelp')"
          [rows]="typeRows()"
          [error]="err(typeField())"
          (picked)="setType($event)"
          (cleared)="setType(null)"
        />
        <tohfa-ca-text
          [label]="t('staffAccountCreate.idProofNumber')"
          mark="optional"
          autoCapitalize="characters"
          autoComplete="off"
          [maxLength]="numberMax"
          [helper]="t('staffAccountCreate.idProofNumberLast4Note')"
          [value]="isRecord() ? form().details.idProofNumber : form().login.idProofNumber"
          [error]="err(numberField())"
          (valueChange)="setNumber($event)"
        />
        <tohfa-ca-field
          *ngIf="isRecord()"
          class="ca-wide"
          [label]="t('staffAccountCreate.upload.idProofDocument')"
          mark="optional"
          [helper]="t('staffAccountCreate.upload.documentHelp')"
        >
          <tohfa-ca-upload
            slot="ID_PROOF"
            [label]="t('staffAccountCreate.upload.idProofDocument')"
            [state]="form().uploads.ID_PROOF"
            (picked)="picked.emit({ slot: 'ID_PROOF', file: $event })"
            (removed)="removed.emit('ID_PROOF')"
          />
        </tohfa-ca-field>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountIdProofComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly edit = output<FormEdit>();
  readonly picked = output<UploadPick>();
  readonly removed = output<StaffUploadSlot>();

  readonly numberMax = ADMIN_ID_PROOF_NUMBER_INPUT_MAX;
  readonly isRecord = computed(() => this.form().access === 'no_login');
  readonly typeField = computed<AccountFormField>(() => (this.isRecord() ? 'idProofType' : 'login.idProofType'));
  readonly numberField = computed<AccountFormField>(() => (this.isRecord() ? 'idProofNumber' : 'login.idProofNumber'));
  readonly typeRows = computed(() => {
    const form = this.form();
    const selected = this.isRecord() ? form.details.idProofType : form.login.idProofType;
    return optionRows(STAFF_ID_PROOF_TYPES, selected, (v) => optionLabel('idProofType', v));
  });

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  setType(value: string | null): void {
    const idProofType: StaffIdProofType | null = value === null ? null : (STAFF_ID_PROOF_TYPES.find((o) => o === value) ?? null);
    this.edit.emit(this.isRecord() ? editDetails({ idProofType }, 'idProofType') : editLogin({ idProofType }, 'login.idProofType'));
  }

  setNumber(idProofNumber: string): void {
    this.edit.emit(this.isRecord() ? editDetails({ idProofNumber }, 'idProofNumber') : editLogin({ idProofNumber }, 'login.idProofNumber'));
  }
}
