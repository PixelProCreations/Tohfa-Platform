/**
 * Schedule Market Open / Close (mobile ScheduleMarketOpenCloseScreen; BR-296). Save creates the schedule on every
 * active warehouse; an edit then deletes the old copies, because there is no group PATCH. Dates and times are IST.
 */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, type OnInit } from '@angular/core';
import { ProduceModalComponent } from '../../produce/produce-modal.component';
import { produceErrorText } from '../../produce/produce.logic';
import { inputValue } from '../../produce/produce.resource';
import {
  fanOutFeedbackMessage,
  istDateChoices,
  istDateLabel,
  istTimeChoices,
  istTimeLabel,
  REPEAT_LABEL_KEY,
  REPEAT_OPTIONS,
  scheduleBody,
  scheduleDateTimeError,
  type MarketMode,
  type MarketRepeatRule,
  type PickerChoice,
  type UpcomingScheduleGroup,
} from './market-control.logic';
import { MarketControlStore } from './market-control.store';
import { mct } from './market-control.strings';

const DATE_CHOICES = 7;

/** The schedule being edited may lie outside the offered days or hours. */
function withCurrent(choices: PickerChoice[], value: string, label: string): PickerChoice[] {
  return value === '' || choices.some((c) => c.value === value) ? choices : [{ value, label }, ...choices];
}

export interface ScheduleFormResult {
  title: string;
  message: string;
  failed: boolean;
}

@Component({
  selector: 'tohfa-market-schedule-form',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../community/community-shared.css', './market-control.css'],
  template: `
    <tohfa-produce-modal [title]="t('saSchedule.title')" (closed)="cancel()">
      <div class="chips" role="radiogroup" [attr.aria-label]="t('saSchedule.action')">
        <button type="button" class="chip" role="radio" [class.selected]="mode() === 'OPEN'" [attr.aria-checked]="mode() === 'OPEN'" (click)="mode.set('OPEN')">{{ t('saSchedule.scheduleOpen') }}</button>
        <button type="button" class="chip" role="radio" [class.selected]="mode() === 'CLOSE'" [attr.aria-checked]="mode() === 'CLOSE'" (click)="mode.set('CLOSE')">{{ t('saSchedule.scheduleClose') }}</button>
      </div>
      <p class="ck-note">{{ t(mode() === 'OPEN' ? 'saSchedule.infoOpen' : 'saSchedule.infoClose') }}</p>

      <label class="field">
        <span class="label">{{ t(mode() === 'OPEN' ? 'saSchedule.openDate' : 'saSchedule.closeDate') }} <span class="required">{{ t('marketControl.web.required') }}</span></span>
        <select class="input" data-testid="market.schedule.date" (change)="date.set(read($event))">
          <option value="" [selected]="date() === ''">{{ t('saSchedule.selectDate') }}</option>
          @for (d of dates(); track d.value) {
            <option [value]="d.value" [selected]="date() === d.value">{{ d.label }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">{{ t(mode() === 'OPEN' ? 'saSchedule.openTime' : 'saSchedule.closeTime') }} <span class="required">{{ t('marketControl.web.required') }}</span></span>
        <select class="input" data-testid="market.schedule.time" (change)="time.set(read($event))">
          <option value="" [selected]="time() === ''">{{ t('saSchedule.selectTime') }}</option>
          @for (h of times(); track h.value) {
            <option [value]="h.value" [selected]="time() === h.value">{{ h.label }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">{{ t('saSchedule.repeat') }} <span class="caption">{{ t('saSchedule.optional') }}</span></span>
        <select class="input" (change)="setRepeat(read($event))">
          @for (r of repeats; track r) {
            <option [value]="r" [selected]="repeat() === r">{{ t(repeatKey[r]) }}</option>
          }
        </select>
      </label>
      @if (dateTimeError() === 'PAST') {
        <p class="error-text" role="alert">{{ t('marketControl.form.pastError') }}</p>
      }
      <label class="field">
        <span class="label">{{ t('marketControl.form.notesLabel') }} <span class="caption">{{ t('saSchedule.optional') }}</span></span>
        <textarea class="input" rows="2" [placeholder]="t('marketControl.form.notesPlaceholder')" [value]="notes()" (input)="notes.set(read($event))"></textarea>
      </label>

      <p class="caption">{{ scope() }}</p>
      @if (saveError(); as message) {
        <p class="ck-note ck-note-error" role="alert">{{ message }}</p>
      }

      <section class="card mc-summary">
        <h3 class="name">{{ t('saSchedule.summary') }}</h3>
        @for (row of summary(); track row.label) {
          <div class="kv">
            <span class="kv-label">{{ row.label }}</span>
            <span class="kv-value">{{ t('saSchedule.summaryValue', { value: row.value }) }}</span>
          </div>
        }
      </section>

      <div class="btn-row">
        <button type="button" class="btn" [disabled]="saving()" (click)="cancel()">{{ t('saSchedule.cancel') }}</button>
        <button type="button" class="btn btn-primary" [disabled]="!submitEnabled()" data-testid="market.schedule.save" (click)="save()">{{ t(mode() === 'OPEN' ? 'saSchedule.submitOpen' : 'saSchedule.submitClose') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class MarketScheduleFormComponent implements OnInit {
  private readonly store = inject(MarketControlStore);
  /** The row being edited; its old copies are deleted after the new schedule is stored. */
  readonly edit = input<UpcomingScheduleGroup | null>(null);
  readonly initialMode = input<MarketMode>('OPEN');
  readonly closed = output<void>();
  readonly saved = output<ScheduleFormResult>();

  readonly mode = signal<MarketMode>('OPEN');
  readonly date = signal('');
  readonly time = signal('');
  readonly repeat = signal<MarketRepeatRule>('ONE_TIME');
  readonly notes = signal('');
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);

  readonly dates = computed(() => withCurrent(istDateChoices(new Date(), DATE_CHOICES), this.date(), istDateLabel(this.date())));
  readonly times = computed(() => withCurrent(istTimeChoices(), this.time(), istTimeLabel(this.time())));
  readonly summary = computed(() => {
    const dash = mct('marketControl.web.noValue');
    return [
      { label: mct('saSchedule.action'), value: mct(this.mode() === 'OPEN' ? 'saSchedule.actionOpen' : 'saSchedule.actionClose') },
      { label: mct('saSchedule.date'), value: istDateLabel(this.date()) || dash },
      { label: mct('saSchedule.time'), value: this.time() === '' ? dash : istTimeLabel(this.time()) || dash },
      { label: mct('saSchedule.summaryRepeat'), value: mct(REPEAT_LABEL_KEY[this.repeat()]) },
    ];
  });
  readonly scope = computed(() => {
    const data = this.store.data();
    if (data?.warehouseIds.length === 0) return mct('marketControl.form.noWarehouses');
    return mct('marketControl.scope', { count: data === undefined ? mct('marketControl.web.noValue') : data.warehouseIds.length });
  });

  readonly t = mct;
  readonly read = inputValue;
  readonly repeats = REPEAT_OPTIONS;
  readonly repeatKey = REPEAT_LABEL_KEY;

  ngOnInit(): void {
    const edit = this.edit();
    this.mode.set(edit?.mode ?? this.initialMode());
    if (edit === null) return;
    this.date.set(edit.scheduleDate);
    this.time.set(edit.scheduleTime);
    this.repeat.set(edit.repeatRule);
    this.notes.set(edit.notes ?? '');
  }

  /** A method, not a signal: a slot can pass while the form is open. */
  dateTimeError(): ReturnType<typeof scheduleDateTimeError> {
    return scheduleDateTimeError(this.date(), this.time(), this.repeat(), new Date());
  }

  submitEnabled(): boolean {
    return this.store.canManage && this.store.warehouseIds().length > 0 && this.dateTimeError() === null && !this.saving();
  }

  setRepeat(raw: string): void {
    this.repeat.set(REPEAT_OPTIONS.find((r) => r === raw) ?? 'ONE_TIME');
  }

  cancel(): void {
    if (!this.saving()) this.closed.emit();
  }

  async save(): Promise<void> {
    if (!this.submitEnabled()) return;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const summary = await this.store.createSchedule(
        scheduleBody({ mode: this.mode(), date: this.date(), time: this.time(), repeat: this.repeat(), notes: this.notes() }),
      );
      const old = this.edit()?.members ?? [];
      try {
        if (old.length > 0) await this.store.deleteSchedules(old);
        this.saved.emit({ title: mct('marketControl.feedback.scheduleSaved'), message: fanOutFeedbackMessage(summary), failed: false });
      } catch (err) {
        // The edited schedule is stored; the old copies stay and can be deleted from the card.
        this.saved.emit({ title: mct('marketControl.feedback.failed'), message: produceErrorText(err), failed: true });
      }
    } catch (err) {
      this.saveError.set(produceErrorText(err));
    } finally {
      this.saving.set(false);
    }
  }
}
