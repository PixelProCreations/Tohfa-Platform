/**
 * The two control kinds of the Create account form, each inside its labelled field:
 *   tohfa-ca-text    mobile textField(): a text input (or textarea) with its inline error.
 *   tohfa-ca-select  mobile select() + OptionSheetModal: a native select over optionRows; options
 *                    the viewer may not pick are drawn disabled (mobile's greyed sheet rows), a
 *                    Clear link resets an optional value once set (mobile detailSelect()).
 * Static attributes carry the input kind (`type="password"` for the bank account numbers, which
 * mobile draws as secure fields).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { FieldMark } from './create-account.logic';
import { CreateAccountFieldComponent } from './create-account-field.component';
import type { OptionRow } from './workforce-staff-account.logic';
import { st } from './workforce-staff.strings';
import { WORKFORCE_STRINGS } from './workforce.strings';

let nextId = 0;

@Component({
  selector: 'tohfa-ca-text',
  standalone: true,
  imports: [CommonModule, CreateAccountFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-field [label]="label()" [mark]="mark()" [helper]="helper()" [error]="error()" [forId]="id">
      <textarea
        *ngIf="multiline(); else single"
        class="input"
        rows="3"
        [id]="id"
        [class.ca-input-error]="!!error()"
        [attr.maxlength]="maxLength() ?? null"
        [attr.aria-invalid]="!!error()"
        [value]="value()"
        (input)="valueChange.emit($any($event.target).value)"
      ></textarea>
      <ng-template #single>
        <input
          class="input"
          [id]="id"
          [type]="type()"
          [class.ca-input-error]="!!error()"
          [attr.maxlength]="maxLength() ?? null"
          [attr.inputmode]="inputMode() || null"
          [attr.autocapitalize]="autoCapitalize() || null"
          [attr.autocomplete]="autoComplete() || null"
          [attr.aria-invalid]="!!error()"
          [value]="value()"
          (input)="valueChange.emit($any($event.target).value)"
        />
      </ng-template>
    </tohfa-ca-field>
  `,
})
export class CreateAccountTextComponent {
  readonly label = input.required<string>();
  readonly mark = input<FieldMark>('none');
  readonly value = input.required<string>();
  readonly error = input<string | undefined>(undefined);
  readonly helper = input<string | undefined>(undefined);
  readonly type = input<'text' | 'tel' | 'email' | 'password'>('text');
  readonly inputMode = input<'' | 'numeric' | 'tel' | 'email'>('');
  readonly autoCapitalize = input<'' | 'none' | 'words' | 'characters'>('');
  readonly autoComplete = input<string>('');
  readonly maxLength = input<number | undefined>(undefined);
  readonly multiline = input(false);
  readonly valueChange = output<string>();

  readonly id = `ca-text-${++nextId}`;
}

@Component({
  selector: 'tohfa-ca-select',
  standalone: true,
  imports: [CommonModule, CreateAccountFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-field
      [label]="label()"
      [mark]="mark()"
      [helper]="helper()"
      [error]="error()"
      [forId]="id"
      [clearable]="clearable() && hasValue()"
      (cleared)="cleared.emit()"
    >
      <select
        class="select"
        [id]="id"
        [class.ca-input-error]="!!error()"
        [attr.aria-label]="selectTitle()"
        [attr.aria-invalid]="!!error()"
        (change)="onChange($any($event.target).value)"
      >
        <option value="" disabled [selected]="!hasValue()">{{ dash }}</option>
        <option
          *ngFor="let row of rows(); trackBy: trackRow"
          [value]="row.value"
          [disabled]="row.disabled"
          [attr.title]="row.disabled ? unavailable : null"
          [selected]="row.selected"
        >
          {{ row.label }}
        </option>
      </select>
    </tohfa-ca-field>
  `,
})
export class CreateAccountSelectComponent {
  readonly label = input.required<string>();
  readonly mark = input<FieldMark>('none');
  readonly rows = input.required<readonly OptionRow<string>[]>();
  readonly error = input<string | undefined>(undefined);
  readonly helper = input<string | undefined>(undefined);
  readonly clearable = input(false);
  readonly picked = output<string>();
  readonly cleared = output<void>();

  readonly id = `ca-select-${++nextId}`;
  readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly unavailable = st('staffAccountCreate.optionUnavailable');

  hasValue(): boolean {
    return this.rows().some((r) => r.selected);
  }

  selectTitle(): string {
    return st('staffAccountCreate.selectTitle', { field: this.label() });
  }

  /** Looked up rather than cast, so only a real, enabled option reaches the form (mobile sheetFor). */
  onChange(value: string): void {
    const row = this.rows().find((r) => r.value === value);
    if (row !== undefined && !row.disabled) this.picked.emit(row.value);
  }

  trackRow(_: number, row: OptionRow<string>): string {
    return row.value;
  }
}
