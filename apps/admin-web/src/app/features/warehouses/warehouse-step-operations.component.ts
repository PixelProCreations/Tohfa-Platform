/**
 * Add Warehouse → step 4, Operations (design 5.png). Days and opening/closing times map to the
 * API's `OperatingHours` (BR-80) through `toOperatingHours`; receiving hours, the quality-check
 * area, closures and notes have no API field (spec gap, kept in the draft).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_FORM_STYLES } from './warehouse-add.styles';
import { WAREHOUSE_ADD_STRINGS as S } from './warehouse-add.strings';
import { DAY_KEYS, LIMITS, type DayKey, type OperationsDraft } from './warehouse-draft';
import { WarehouseDraftService } from './warehouse-draft.service';

type TimeKey = 'openingTime' | 'closingTime' | 'receivingStart' | 'receivingEnd';

@Component({
  selector: 'tohfa-warehouse-step-operations',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_FORM_STYLES,
    `
      .ops-wrap {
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
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-14);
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
      .chip[aria-pressed='true'],
      .chip[aria-pressed='true']:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .chip .icon {
        font-size: var(--icon-row-action);
      }
      .label-row {
        margin-bottom: var(--space-8);
      }
      .sub-label {
        display: block;
        margin: var(--space-4) 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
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
        padding: var(--space-8) var(--space-12);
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
      .add-holiday {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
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
    <div class="ops-wrap" [attr.aria-label]="S.STEP.operations">
      <div class="cols">
        <section class="ecard" aria-labelledby="wh-ops-schedule-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="wh-ops-schedule-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.SCHEDULE }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="field">
              <span class="tohfa-label tohfa-label-required label-row" id="wh-days-label">{{ S.OPERATING_DAYS }}</span>
              <div class="chips" role="group" aria-labelledby="wh-days-label" [attr.aria-describedby]="e()['days'] ? 'wh-days-err' : null">
                <button *ngFor="let day of days" type="button" class="chip" [attr.aria-pressed]="isDay(day)"
                  [attr.aria-label]="S.DAYS_LONG[day]" (click)="toggleDay(day)">
                  {{ S.DAYS[day] }}
                </button>
              </div>
              <p class="field-error" id="wh-days-err" *ngIf="e()['days'] as k">{{ S.ERRORS[k] }}</p>
            </div>
            <div class="grid">
              <ng-container *ngTemplateOutlet="timeField; context: { key: 'openingTime', id: 'wh-opening', label: S.OPENING, required: true }"></ng-container>
              <ng-container *ngTemplateOutlet="timeField; context: { key: 'closingTime', id: 'wh-closing', label: S.CLOSING, required: true }"></ng-container>
            </div>
          </div>
        </section>

        <section class="ecard" aria-labelledby="wh-ops-receiving-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="wh-ops-receiving-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">local_shipping</span>{{ S.RECEIVING }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="switch-row">
              <span class="switch-text">
                <span class="switch-title" id="wh-receiving-title">{{ S.RECEIVING_ENABLED }}</span>
                <span class="switch-hint" id="wh-receiving-hint">{{ S.RECEIVING_HINT }}</span>
              </span>
              <button type="button" role="switch" class="switch" aria-labelledby="wh-receiving-title" aria-describedby="wh-receiving-hint"
                [attr.aria-checked]="o.receivingEnabled" (click)="toggle('receivingEnabled')"></button>
            </div>
            <ng-container *ngIf="o.receivingEnabled">
              <span class="sub-label">{{ S.RECEIVING_HOURS }}</span>
              <div class="grid">
                <ng-container *ngTemplateOutlet="timeField; context: { key: 'receivingStart', id: 'wh-receiving-start', label: S.START, required: false }"></ng-container>
                <ng-container *ngTemplateOutlet="timeField; context: { key: 'receivingEnd', id: 'wh-receiving-end', label: S.END, required: false }"></ng-container>
              </div>
            </ng-container>
            <hr class="divider" />
            <div class="switch-row">
              <span class="switch-text">
                <span class="switch-title" id="wh-quality-title">{{ S.QUALITY }}</span>
                <span class="switch-hint" id="wh-quality-hint">{{ S.QUALITY_HINT }}</span>
              </span>
              <button type="button" role="switch" class="switch" aria-labelledby="wh-quality-title" aria-describedby="wh-quality-hint"
                [attr.aria-checked]="o.qualityCheckArea" (click)="toggle('qualityCheckArea')"></button>
            </div>
          </div>
        </section>
      </div>

      <section class="ecard" aria-labelledby="wh-ops-holidays-title">
        <div class="ecard-head">
          <h2 class="ecard-title" id="wh-ops-holidays-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span>{{ S.HOLIDAYS }}
          </h2>
        </div>
        <div class="ecard-body">
          <ul class="holidays" *ngIf="o.holidays.length > 0">
            <li class="holiday" *ngFor="let h of o.holidays">
              <span><strong>{{ h.date }}</strong>{{ h.reason }}</span>
              <button type="button" class="remove" [attr.aria-label]="S.removeHoliday(h.date)" (click)="removeHoliday(h.id)">
                <span class="material-symbols-outlined icon" aria-hidden="true">delete</span>
              </button>
            </li>
          </ul>

          <div class="holiday-form" *ngIf="addingHoliday(); else holidayRow">
            <div class="field">
              <label class="tohfa-label" for="wh-holiday-date">{{ S.HOLIDAY_DATE }}</label>
              <input id="wh-holiday-date" type="date" class="tohfa-input" [class.invalid]="holidayError()" [(ngModel)]="holidayDate" />
            </div>
            <div class="field">
              <label class="tohfa-label" for="wh-holiday-reason">{{ S.HOLIDAY_REASON }}</label>
              <input id="wh-holiday-reason" class="tohfa-input" [maxLength]="limits.placeMax" [placeholder]="S.HOLIDAY_REASON_PLACEHOLDER"
                [(ngModel)]="holidayReason" />
            </div>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="addHoliday()">{{ S.HOLIDAY_ADD_CONFIRM }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="cancelHoliday()">{{ S.HOLIDAY_CANCEL }}</button>
            <p class="field-error full" role="alert" *ngIf="holidayError() as msg">{{ msg }}</p>
          </div>
          <ng-template #holidayRow>
            <div class="holiday-row">
              <p class="holiday-empty" *ngIf="o.holidays.length === 0">{{ S.NO_HOLIDAYS }}</p>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber add-holiday" (click)="addingHoliday.set(true)">
                <span class="material-symbols-outlined icon" aria-hidden="true">calendar_add_on</span>{{ S.ADD_HOLIDAY }}
              </button>
            </div>
          </ng-template>

          <div class="field">
            <label class="visually-hidden" for="wh-ops-notes">{{ S.OPS_NOTES }}</label>
            <textarea id="wh-ops-notes" name="notes" class="tohfa-input" [maxLength]="limits.notesMax"
              [placeholder]="S.OPS_NOTES_PLACEHOLDER" aria-describedby="wh-ops-notes-count"
              [(ngModel)]="o.notes" (ngModelChange)="svc.touch()"></textarea>
            <p class="counter" id="wh-ops-notes-count">{{ S.counter(o.notes.length, limits.notesMax) }}</p>
          </div>
        </div>
      </section>
    </div>

    <ng-template #timeField let-key="key" let-id="id" let-label="label" let-required="required">
      <div class="field">
        <label class="tohfa-label" [class.tohfa-label-required]="required" [attr.for]="id">{{ label }}</label>
        <div class="group" [class.invalid]="e()[key]">
          <span class="affix" aria-hidden="true"><span class="material-symbols-outlined icon">schedule</span></span>
          <input [id]="id" [name]="key" type="time" class="tohfa-input" [attr.aria-invalid]="!!e()[key]"
            [ngModel]="time(key)" (ngModelChange)="setTime(key, $event)" />
        </div>
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseStepOperationsComponent {
  readonly svc = inject(WarehouseDraftService);
  readonly S = S;
  readonly limits = LIMITS;
  readonly days = DAY_KEYS;

  readonly e = computed(() => this.svc.errors().operations);
  readonly addingHoliday = signal(false);
  readonly holidayError = signal<string | null>(null);
  holidayDate = '';
  holidayReason = '';

  get o(): OperationsDraft {
    return this.svc.draft.operations;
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
    this.svc.touch();
  }

  toggle(key: 'receivingEnabled' | 'qualityCheckArea'): void {
    this.o[key] = !this.o[key];
    this.svc.touch();
  }

  time(key: TimeKey): string {
    return this.o[key];
  }

  setTime(key: TimeKey, value: string): void {
    this.o[key] = value ?? '';
    this.svc.touch();
  }

  errorText(key: TimeKey): string | null {
    const k = this.e()[key];
    return k === undefined ? null : S.ERRORS[k];
  }

  addHoliday(): void {
    const date = this.holidayDate.trim();
    if (date === '') {
      this.holidayError.set(S.HOLIDAY_DATE_REQUIRED);
      return;
    }
    if (this.o.holidays.some((h) => h.date === date)) {
      this.holidayError.set(S.HOLIDAY_DUPLICATE);
      return;
    }
    this.o.holidays = [...this.o.holidays, { id: this.svc.nextHolidayId(), date, reason: this.holidayReason.trim() }].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    this.svc.touch();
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
    this.svc.touch();
  }
}
