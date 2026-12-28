/** The form fields of the Inputs & Pest views. They hold no form state: the form decides what a change means. */
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { inputValue, type Resource } from '../produce/produce.resource';
import { displayDateToIso, isoToDisplayDate } from './inputs-weather.logic';
import { ipt, type InputsPestStringKey } from './inputs-pest.strings';

const STYLES = ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'];

export interface FieldOption {
  value: string;
  label: string;
}

export function plainOptions(values: readonly string[]): FieldOption[] {
  return values.map((value) => ({ value, label: value }));
}

/** The loading, failed or empty line under a picker filled from a list; null once it has rows. */
export function pickerState(
  list: Resource<unknown>,
  count: number,
  empty: InputsPestStringKey,
  loading: InputsPestStringKey = 'pestCatalog.picker.loading',
  failed: InputsPestStringKey = 'pestCatalog.picker.loadError',
): string | null {
  if (count > 0) return null;
  if (list.loading()) return ipt(loading);
  if (list.error() !== null) return ipt(failed);
  return ipt(empty);
}

@Component({
  selector: 'tohfa-ip-text',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <label class="field">
      <span class="label">{{ label() }}@if (required()) { <span class="required" aria-hidden="true">{{ t('ip.web.required') }}</span> }</span>
      @if (rows() > 1) {
        <textarea class="input" [rows]="rows()" [attr.maxlength]="max()" [attr.aria-invalid]="error() !== null" [value]="value()" (input)="changed.emit(read($event))"></textarea>
      } @else {
        <input class="input" [attr.inputmode]="mode()" [attr.maxlength]="max()" [attr.aria-invalid]="error() !== null" [value]="value()" (input)="changed.emit(read($event))" />
      }
      @if (hint()) {
        <span class="hint">{{ hint() }}</span>
      }
      @if (error()) {
        <span class="error-text" role="alert">{{ error() }}</span>
      }
    </label>
  `,
})
export class InputsPestTextComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly required = input(false);
  readonly rows = input(1);
  readonly mode = input<string | null>(null);
  readonly max = input<number | null>(null);
  readonly hint = input<string | null>(null);
  readonly error = input<string | null>(null);
  readonly changed = output<string>();
  readonly t = ipt;
  readonly read = inputValue;
}

@Component({
  selector: 'tohfa-ip-select',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <label class="field">
      <span class="label">{{ label() }}@if (required()) { <span class="required" aria-hidden="true">{{ t('ip.web.required') }}</span> }</span>
      <select class="select" [attr.aria-invalid]="error() !== null" (change)="changed.emit(read($event))">
        <option value="" [disabled]="clear() === null" [selected]="value() === ''">{{ value() === '' ? placeholder() : (clear() ?? placeholder()) }}</option>
        @for (o of shown(); track o.value) {
          <option [value]="o.value" [selected]="o.value === value()">{{ o.label }}</option>
        }
      </select>
      @if (state()) {
        <span class="hint">{{ state() }}</span>
      }
      @if (hint()) {
        <span class="hint">{{ hint() }}</span>
      }
      @if (error()) {
        <span class="error-text" role="alert">{{ error() }}</span>
      }
    </label>
  `,
})
export class InputsPestSelectComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly options = input.required<readonly FieldOption[]>();
  /** What to call the stored value when the options do not hold it. */
  readonly storedLabel = input<string | null>(null);
  readonly placeholder = input(ipt('ip.select'));
  /** The "None" row of an optional field; null: once chosen it can only be changed. */
  readonly clear = input<string | null>(null);
  readonly required = input(false);
  /** Loading, failed or empty options. */
  readonly state = input<string | null>(null);
  readonly hint = input<string | null>(null);
  readonly error = input<string | null>(null);
  readonly changed = output<string>();
  readonly t = ipt;
  readonly read = inputValue;

  /** A stored value the list no longer offers stays visible and selected. */
  readonly shown = computed<readonly FieldOption[]>(() => {
    const value = this.value();
    const options = this.options();
    if (value === '' || options.some((o) => o.value === value)) return options;
    return [{ value, label: this.storedLabel() ?? value }, ...options];
  });
}

/** Typed dd-mm-yyyy, or picked from the browser's calendar. */
@Component({
  selector: 'tohfa-ip-date',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: STYLES,
  template: `
    <div class="field">
      <span class="label">{{ label() }}</span>
      <div class="ip-date">
        <input class="input" inputmode="numeric" [attr.aria-label]="label()" [placeholder]="t('weatherNotes.form.datePlaceholder')" [value]="value()" (input)="changed.emit(read($event))" />
        <button type="button" class="btn pc-icon-btn" [attr.aria-label]="pickLabel()" (click)="native.showPicker()">
          <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
        </button>
        <input #native class="ip-date-native" type="date" tabindex="-1" aria-hidden="true" [value]="iso()" (change)="pick(native.value)" />
      </div>
    </div>
  `,
})
export class InputsPestDateComponent {
  readonly label = input.required<string>();
  readonly pickLabel = input.required<string>();
  readonly value = input.required<string>();
  readonly changed = output<string>();
  readonly t = ipt;
  readonly read = inputValue;
  readonly iso = computed(() => displayDateToIso(this.value()) ?? '');

  pick(iso: string): void {
    this.changed.emit(isoToDisplayDate(iso));
  }
}
