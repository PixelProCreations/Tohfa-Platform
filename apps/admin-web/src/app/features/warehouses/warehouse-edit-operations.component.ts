/**
 * Edit Warehouse → Operations tab (design 19): Operating Schedule, Goods Receiving and Holidays /
 * Closure Schedule cards.
 *
 * Prefilled from the mock (warehouse-edit.mock.ts). For reconnection: operating days with one
 * opening / closing time become the API's `operatingHours` (BR-80b: all seven weekdays, each
 * closed or open/close). SPEC GAP: goods receiving (enabled, hours), the quality-check area and
 * holidays / closures have no API field.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_ADD_STRINGS as A } from './warehouse-add.strings';
import { DAY_KEYS, LIMITS, type DayKey, type OperationsDraft } from './warehouse-draft';
import { WarehouseEditStore } from './warehouse-edit.store';
import { WAREHOUSE_EDIT_STRINGS as S } from './warehouse-edit.strings';
import { WAREHOUSE_EDIT_STYLES } from './warehouse-edit.styles';

type TimeKey = 'openingTime' | 'closingTime' | 'receivingStart' | 'receivingEnd';
type ToggleKey = 'receivingEnabled' | 'qualityCheckArea';

@Component({
  selector: 'tohfa-warehouse-edit-operations',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ...WAREHOUSE_EDIT_STYLES,
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
      }
      .chip {
        min-width: var(--tohfa-min-touch-target);
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-12);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .chip:hover {
        background: var(--tohfa-page);
      }
      .chip:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .chip[aria-pressed='true'],
      .chip[aria-pressed='true']:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .label-row {
        margin-bottom: var(--space-8);
      }
      .sub-label {
        display: block;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .holiday-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .holiday-empty {
        margin: 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .holidays {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .holiday {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        padding: var(--space-4) var(--space-12);
        border: var(--border-card);
        border-radius: var(--r-sm);
        font-size: var(--fs-dense);
      }
      .holiday strong {
        margin-right: var(--space-8);
      }
      .remove {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--tohfa-min-touch-target);
        min-height: var(--tohfa-min-touch-target);
        padding: 0;
        border: none;
        background: none;
        color: var(--err);
        cursor: pointer;
      }
      .remove:hover {
        background: var(--err-bg);
      }
      .holiday-form {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto auto;
        align-items: end;
        gap: var(--space-10);
      }
      .holiday-form .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
    `,
  ],
  template: `
    <div class="cols">
      <section class="ecard" aria-labelledby="whe-schedule-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="whe-schedule-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ A.SCHEDULE }}
          </h2>
        </div>
        <div class="ecard-body">
          <div class="field">
            <span class="tohfa-label tohfa-label-required label-row" id="whe-days-label">{{ A.OPERATING_DAYS }}</span>
            <div class="chips" role="group" aria-labelledby="whe-days-label" [attr.aria-describedby]="e()['days'] ? 'whe-days-err' : null">
              <button *ngFor="let day of days" type="button" class="chip" [attr.aria-pressed]="isDay(day)"
                [attr.aria-label]="A.DAYS_LONG[day]" (click)="toggleDay(day)">{{ A.DAYS[day] }}</button>
            </div>
            <p class="field-error" id="whe-days-err" *ngIf="e()['days'] as k">{{ A.ERRORS[k] }}</p>
          </div>
          <div class="grid">
            <ng-container *ngTemplateOutlet="timeField; context: { key: 'openingTime', id: 'whe-opening', label: A.OPENING, required: true }"></ng-container>
            <ng-container *ngTemplateOutlet="timeField; context: { key: 'closingTime', id: 'whe-closing', label: A.CLOSING, required: true }"></ng-container>
          </div>
          <p class="field-server-error" role="alert" *ngIf="store.serverErrors()['operations.openingTime'] as msg">{{ msg }}</p>
        </div>
      </section>

      <section class="ecard" aria-labelledby="whe-receiving-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="whe-receiving-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">local_shipping</span>{{ A.RECEIVING }}
          </h2>
        </div>
        <div class="ecard-body">
          <div class="switch-row">
            <span class="switch-title" id="whe-receiving-enabled">{{ A.RECEIVING_ENABLED }}</span>
            <button type="button" role="switch" class="switch" aria-labelledby="whe-receiving-enabled"
              [attr.aria-checked]="o.receivingEnabled" (click)="toggle('receivingEnabled')"></button>
          </div>
          <span class="sub-label">{{ A.RECEIVING_HOURS }}</span>
          <div class="grid">
            <ng-container *ngTemplateOutlet="timeField; context: { key: 'receivingStart', id: 'whe-receiving-start', label: A.START, required: false, disabled: !o.receivingEnabled }"></ng-container>
            <ng-container *ngTemplateOutlet="timeField; context: { key: 'receivingEnd', id: 'whe-receiving-end', label: A.END, required: false, disabled: !o.receivingEnabled }"></ng-container>
          </div>
          <div class="switch-row">
            <span class="switch-title" id="whe-quality">{{ A.QUALITY }}</span>
            <button type="button" role="switch" class="switch" aria-labelledby="whe-quality"
              [attr.aria-checked]="o.qualityCheckArea" (click)="toggle('qualityCheckArea')"></button>
          </div>
        </div>
      </section>
    </div>

    <section class="ecard" aria-labelledby="whe-holidays-title">
      <div class="ecard-head">
        <h2 class="ecard-title" id="whe-holidays-title">
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span>{{ A.HOLIDAYS }}
        </h2>
      </div>
      <div class="ecard-body">
        <div class="holiday-row">
          <p class="holiday-empty" *ngIf="o.holidays.length === 0">{{ S.NO_HOLIDAYS }}</p>
          <ul class="holidays" *ngIf="o.holidays.length > 0">
            <li class="holiday" *ngFor="let h of o.holidays">
              <span><strong>{{ h.date }}</strong>{{ h.reason }}</span>
              <button type="button" class="remove" [attr.aria-label]="A.removeHoliday(h.date)" (click)="removeHoliday(h.id)">
                <span class="material-symbols-outlined icon" aria-hidden="true">delete</span>
              </button>
            </li>
          </ul>
          <button type="button" class="tohfa-btn tohfa-btn-outline-amber outline-btn" *ngIf="!addingHoliday()" (click)="addingHoliday.set(true)">
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_add_on</span>{{ A.ADD_HOLIDAY }}
          </button>
        </div>

        <div class="holiday-form" *ngIf="addingHoliday()">
          <div class="field">
            <label class="tohfa-label" for="whe-holiday-date">{{ A.HOLIDAY_DATE }}</label>
            <input id="whe-holiday-date" type="date" class="tohfa-input" [class.invalid]="holidayError()" [(ngModel)]="holidayDate" />
          </div>
          <div class="field">
            <label class="tohfa-label" for="whe-holiday-reason">{{ A.HOLIDAY_REASON }}</label>
            <input id="whe-holiday-reason" class="tohfa-input" [maxLength]="limits.placeMax" [placeholder]="A.HOLIDAY_REASON_PLACEHOLDER"
              [(ngModel)]="holidayReason" />
          </div>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="addHoliday()">{{ A.HOLIDAY_ADD_CONFIRM }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="cancelHoliday()">{{ A.HOLIDAY_CANCEL }}</button>
          <p class="field-error full-row" role="alert" *ngIf="holidayError() as msg">{{ msg }}</p>
        </div>
      </div>
    </section>

    <ng-template #timeField let-key="key" let-id="id" let-label="label" let-required="required" let-disabled="disabled">
      <div class="field">
        <label class="tohfa-label" [class.tohfa-label-required]="required" [attr.for]="id">{{ label }}</label>
        <div class="group" [class.invalid]="e()[key]">
          <span class="affix" aria-hidden="true"><span class="material-symbols-outlined icon">schedule</span></span>
          <input [id]="id" [name]="key" type="time" class="tohfa-input" [disabled]="!!disabled" [attr.aria-invalid]="!!e()[key]"
            [ngModel]="time(key)" (ngModelChange)="setTime(key, $event)" />
        </div>
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseEditOperationsComponent {
  readonly store = inject(WarehouseEditStore);
  readonly A = A;
  readonly S = S;
  readonly limits = LIMITS;
  readonly days = DAY_KEYS;

  readonly e = computed(() => this.store.errors().operations);
  readonly addingHoliday = signal(false);
  readonly holidayError = signal<string | null>(null);
  holidayDate = '';
  holidayReason = '';
  private holidaySeq = 0;

  get o(): OperationsDraft {
    return this.store.draft.operations;
  }

  isDay(day: DayKey): boolean {
    return this.o.days.includes(day);
  }

  /** Keeps the days in week order, whatever order they were toggled in. */
  toggleDay(day: DayKey): void {
    const set = new Set(this.o.days);
    if (set.has(day)) set.delete(day);
    else set.add(day);
    this.o.days = DAY_KEYS.filter((d) => set.has(d));
    this.store.touch();
  }

  toggle(key: ToggleKey): void {
    this.o[key] = !this.o[key];
    this.store.touch();
  }

  time(key: TimeKey): string {
    return this.o[key];
  }

  setTime(key: TimeKey, value: string): void {
    this.o[key] = value ?? '';
    this.store.touch();
  }

  errorText(key: TimeKey): string | null {
    const k = this.e()[key];
    return k === undefined ? null : A.ERRORS[k];
  }

  addHoliday(): void {
    const date = this.holidayDate.trim();
    if (date === '') {
      this.holidayError.set(A.HOLIDAY_DATE_REQUIRED);
      return;
    }
    if (this.o.holidays.some((h) => h.date === date)) {
      this.holidayError.set(A.HOLIDAY_DUPLICATE);
      return;
    }
    const nextId = Math.max(this.holidaySeq, ...this.o.holidays.map((h) => h.id)) + 1;
    this.holidaySeq = nextId;
    this.o.holidays = [...this.o.holidays, { id: nextId, date, reason: this.holidayReason.trim() }].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    this.store.touch();
    this.cancelHoliday();
  }

  cancelHoliday(): void {
    this.holidayDate = '';
    this.holidayReason = '';
    this.holidayError.set(null);
    this.addingHoliday.set(false);
  }

  removeHoliday(id: number): void {
    this.o.holidays = this.o.holidays.filter((h) => h.id !== id);
    this.store.touch();
  }
}
