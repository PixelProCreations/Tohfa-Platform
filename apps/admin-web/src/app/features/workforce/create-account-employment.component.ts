/**
 * Card 5 "Employment Details" of Create account (mobile CreateStaffAccountScreen): the Staff ID
 * (generated on save), and for a staff record the BR-295 employee id, joining date, employment
 * type, department, designation and status; then the Work Location for both kinds (a Sub Warehouse
 * Admin login and a staff record need one).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CREATE_STATUS_OPTIONS, editDetails, editForm, fieldErrorText, type FormEdit, type WarehouseFieldState } from './create-account.logic';
import { CreateAccountCardComponent, CreateAccountFieldComponent } from './create-account-field.component';
import { CreateAccountSelectComponent, CreateAccountTextComponent } from './create-account-inputs.component';
import { STAFF_EMPLOYMENT_TYPES, STAFF_PROFILE_LIMITS } from './workforce-staff.api';
import { optionRows, type AccountForm } from './workforce-staff-account.logic';
import { optionLabel, type AccountFormField, type FieldErrors } from './workforce-staff-details.logic';
import { staffStatusLabel } from './workforce-staff.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-ca-employment',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountFieldComponent, CreateAccountTextComponent, CreateAccountSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="5" [title]="t('staffAccess.create.employment')" [subtitle]="t('staffAccess.create.employmentSub')">
      <div class="ca-fields">
        <tohfa-ca-field [label]="t('staffAccess.create.staffId')" forId="ca-staff-id">
          <input id="ca-staff-id" class="input" type="text" disabled [value]="t('staffAccess.create.generatedOnSave')" />
        </tohfa-ca-field>

        <ng-container *ngIf="isRecord()">
          <tohfa-ca-text
            [label]="t('staffAccess.create.employeeId')"
            mark="optional"
            autoCapitalize="characters"
            [maxLength]="L.employeeId"
            [value]="form().details.employeeId"
            [error]="err('employeeId')"
            (valueChange)="edit.emit(d({ employeeId: $event }, 'employeeId'))"
          />
          <tohfa-ca-field [label]="t('staffAccess.create.joiningDate')" mark="required" forId="ca-joined-on" [error]="err('joinedOn')">
            <input
              id="ca-joined-on"
              class="input"
              type="date"
              [class.ca-input-error]="!!err('joinedOn')"
              [value]="form().joinedOn"
              (change)="edit.emit(f({ joinedOn: $any($event.target).value }, 'joinedOn'))"
            />
          </tohfa-ca-field>
          <tohfa-ca-select
            [label]="t('staffAccess.create.employmentType')"
            mark="optional"
            [clearable]="true"
            [rows]="employmentRows()"
            [error]="err('employmentType')"
            (picked)="setEmploymentType($event)"
            (cleared)="edit.emit(d({ employmentType: null }, 'employmentType'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.department')"
            mark="optional"
            autoCapitalize="words"
            [maxLength]="L.department"
            [value]="form().details.department"
            [error]="err('department')"
            (valueChange)="edit.emit(d({ department: $event }, 'department'))"
          />
          <tohfa-ca-text
            [label]="t('staffAccess.create.designation')"
            mark="required"
            autoCapitalize="words"
            [value]="form().designation"
            [error]="err('designation')"
            (valueChange)="edit.emit(f({ designation: $event }, 'designation'))"
          />
          <tohfa-ca-select
            [label]="t('staffAccess.create.employmentStatus')"
            mark="optional"
            [rows]="statusRows()"
            (picked)="setStatus($event)"
          />
        </ng-container>

        <ng-container [ngSwitch]="warehouse().kind">
          <tohfa-ca-field *ngSwitchCase="'confined'" [label]="t('staffAccess.create.workLocation')" forId="ca-wh" [error]="err('warehouse')">
            <input id="ca-wh" class="input" type="text" disabled [value]="confinedName()" />
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'unavailable'" [label]="t('staffAccess.create.workLocation')" forId="ca-wh" [error]="err('warehouse')">
            <input id="ca-wh" class="input" type="text" disabled [value]="dash" />
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'loading'" [label]="t('staffAccess.create.workLocation')" [error]="err('warehouse')">
            <p class="ca-note-row" aria-live="polite">{{ t('web.staff.loading') }}</p>
          </tohfa-ca-field>
          <tohfa-ca-field *ngSwitchCase="'error'" [label]="t('staffAccess.create.workLocation')" [error]="err('warehouse')">
            <p class="error-text" role="alert">{{ errorText() }}</p>
            <button type="button" class="btn btn-outline btn-sm" (click)="retryWarehouses.emit()">{{ t('web.staff.retry') }}</button>
          </tohfa-ca-field>
          <tohfa-ca-select
            *ngSwitchCase="'picker'"
            [label]="t('staffAccess.create.workLocation')"
            [rows]="warehouseRows()"
            [error]="err('warehouse')"
            (picked)="pickWarehouse.emit($event)"
          />
        </ng-container>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountEmploymentComponent {
  readonly form = input.required<AccountForm>();
  readonly errors = input.required<FieldErrors>();
  readonly warehouse = input.required<WarehouseFieldState>();
  readonly edit = output<FormEdit>();
  readonly pickWarehouse = output<string>();
  readonly retryWarehouses = output<void>();

  readonly L = STAFF_PROFILE_LIMITS;
  readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly f = editForm;
  readonly d = editDetails;
  readonly isRecord = computed(() => this.form().access === 'no_login');
  readonly employmentRows = computed(() =>
    optionRows(STAFF_EMPLOYMENT_TYPES, this.form().details.employmentType, (v) => optionLabel('employmentType', v)),
  );
  readonly statusRows = computed(() => optionRows(CREATE_STATUS_OPTIONS, this.form().status, staffStatusLabel));
  readonly confinedName = computed(() => {
    const w = this.warehouse();
    return w.kind === 'confined' ? w.name : this.dash;
  });
  readonly errorText = computed(() => {
    const w = this.warehouse();
    return w.kind === 'error' ? w.message : '';
  });
  readonly warehouseRows = computed(() => {
    const w = this.warehouse();
    return w.kind === 'picker' ? w.rows : [];
  });

  t(key: StaffStringKey): string {
    return st(key);
  }

  err(field: AccountFormField): string | undefined {
    return fieldErrorText(this.errors(), field);
  }

  setEmploymentType(value: string): void {
    const employmentType = STAFF_EMPLOYMENT_TYPES.find((o) => o === value);
    if (employmentType !== undefined) this.edit.emit(editDetails({ employmentType }, 'employmentType'));
  }

  setStatus(value: string): void {
    const status = CREATE_STATUS_OPTIONS.find((o) => o === value);
    if (status !== undefined) this.edit.emit(editForm({ status }));
  }
}
