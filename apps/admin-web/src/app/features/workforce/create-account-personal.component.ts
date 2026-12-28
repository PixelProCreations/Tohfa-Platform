/**
 * Card 1 "Personal Details" of Create account (mobile CreateStaffAccountScreen). A staff record adds
 * the photo upload (BR-299), date of birth, gender, preferred language and blood group (BR-295); a
 * login shows only first and last name (BR-297). The date of birth is a date input bounded like
 * mobile's calendar sheet (1900-01-01 .. today).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { editDetails, editForm, fieldErrorText, type FormEdit, type UploadPick } from './create-account.logic';
import { CreateAccountCardComponent, CreateAccountFieldComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import { CreateAccountUploadRowComponent } from './create-account-upload-row.component';
import { STAFF_BLOOD_GROUPS, STAFF_GENDERS, STAFF_LANGUAGES, STAFF_MIN_DATE_OF_BIRTH } from './workforce-staff.api';
import { optionRows, type AccountForm } from './workforce-staff-account.logic';
import { optionLabel, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import type { StaffUploadSlot } from './workforce-staff-uploads.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-ca-personal',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountFieldComponent, CreateAccountTextComponent, CreateAccountSelectComponent, CreateAccountUploadRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="1" [title]="t('staffAccess.create.personal')" [subtitle]="t('staffAccess.create.personalSub')">
      <div class="ca-fields">
        <tohfa-ca-field
          *ngIf="isRecord()"
          class="ca-wide"
          [label]="t('staffAccess.create.photo')"
          mark="optional"
          [helper]="t('staffAccountCreate.upload.photoHelp')"
        >
          <div class="ca-photo-row">
            <span class="ca-photo" aria-hidden="true">{{ dash }}</span>
            <div class="ca-grow">
              <tohfa-ca-upload
                slot="photo"
                [label]="t('staffAccess.create.photo')"
                [state]="form().uploads.photo"
                (picked)="pick('photo', $event)"
                (removed)="removed.emit('photo')"
              />
            </div>
          </div>
        </tohfa-ca-field>

        <tohfa-ca-text
          [label]="t('staffAccess.create.firstName')"
          mark="required"
          autoCapitalize="words"
          autoComplete="given-name"
          [value]="form().firstName"
          [error]="err('firstName')"
          (valueChange)="edit.emit(f({ firstName: $event }, 'firstName'))"
        />
        <tohfa-ca-text
          [label]="t('staffAccess.create.lastName')"
          mark="required"
          autoCapitalize="words"
          autoComplete="family-name"
          [value]="form().lastName"
          [error]="err('lastName')"
          (valueChange)="edit.emit(f({ lastName: $event }, 'lastName'))"
        />

        <ng-container *ngIf="isRecord()">
          <tohfa-ca-field
            [label]="t('staffAccess.create.dob')"
            mark="optional"
            forId="ca-dob"
            [error]="err('dateOfBirth')"
            [clearable]="form().details.dateOfBirth !== ''"
            (cleared)="edit.emit(d({ dateOfBirth: '' }, 'dateOfBirth'))"
          >
            <input
              id="ca-dob"
              class="input"
              type="date"
              [min]="minDob"
              [max]="today()"
              [class.ca-input-error]="!!err('dateOfBirth')"
              [value]="form().details.dateOfBirth"
              (change)="edit.emit(d({ dateOfBirth: $any($event.target).value }, 'dateOfBirth'))"
            />
          </tohfa-ca-field>
          <tohfa-ca-select
            [label]="t('staffAccess.create.gender')"
            mark="optional"
            [clearable]="true"
            [rows]="genderRows()"
            [error]="err('gender')"
            (picked)="edit.emit(d({ gender: pickOf(genders, $event) }, 'gender'))"
            (cleared)="edit.emit(d({ gender: null }, 'gender'))"
          />
          <tohfa-ca-select
            [label]="t('staffAccess.create.language')"
            mark="optional"
            [clearable]="true"
            [rows]="languageRows()"
            [error]="err('preferredLanguage')"
            (picked)="edit.emit(d({ preferredLanguage: pickOf(languages, $event) }, 'preferredLanguage'))"
            (cleared)="edit.emit(d({ preferredLanguage: null }, 'preferredLanguage'))"
          />
          <tohfa-ca-select
            [label]="t('staffAccess.create.bloodGroup')"
            mark="optional"
            [clearable]="true"
            [rows]="bloodRows()"
            [error]="err('bloodGroup')"
            (picked)="edit.emit(d({ bloodGroup: pickOf(bloodGroups, $event) }, 'bloodGroup'))"
            (cleared)="edit.emit(d({ bloodGroup: null }, 'bloodGroup'))"
          />
        </ng-container>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountPersonalComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly today = input.required<string>();
  readonly edit = output<FormEdit>();
  readonly picked = output<UploadPick>();
  readonly removed = output<StaffUploadSlot>();

  readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly minDob = STAFF_MIN_DATE_OF_BIRTH;
  readonly genders = STAFF_GENDERS;
  readonly languages = STAFF_LANGUAGES;
  readonly bloodGroups = STAFF_BLOOD_GROUPS;
  readonly f = editForm;
  readonly d = editDetails;

  readonly isRecord = computed(() => this.form().access === 'no_login');
  readonly genderRows = computed(() => optionRows(STAFF_GENDERS, this.form().details.gender, (v) => optionLabel('gender', v)));
  readonly languageRows = computed(() =>
    optionRows(STAFF_LANGUAGES, this.form().details.preferredLanguage, (v) => optionLabel('preferredLanguage', v)),
  );
  readonly bloodRows = computed(() => optionRows(STAFF_BLOOD_GROUPS, this.form().details.bloodGroup, (v) => optionLabel('bloodGroup', v)));

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  /** Only a real option reaches the form (mobile sheetFor looks the value up). */
  pickOf<T extends string>(options: readonly T[], value: string): T | null {
    return options.find((o) => o === value) ?? null;
  }

  pick(slot: StaffUploadSlot, file: File): void {
    this.picked.emit({ slot, file });
  }
}
