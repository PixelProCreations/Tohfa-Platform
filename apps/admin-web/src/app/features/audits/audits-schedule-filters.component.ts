/** The filter popup of Audit Schedule & Assignment. Nothing changes until Apply; Reset clears the popup's own fields. */
import { ChangeDetectionStrategy, Component, input, output, signal, type OnInit } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import { EMPTY_SCHEDULE_FILTERS, type FilterChoices, type ScheduleFilters } from './audits-schedule.logic';
import { at } from './audits.strings';

@Component({
  selector: 'tohfa-au-schedule-filters',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('admin.audits.schedule.filters.title')" (closed)="closed.emit()">
      <label class="field">
        <span class="label">{{ t('admin.audits.schedule.filters.farmer') }}</span>
        <select class="select" (change)="patch({ farmerId: read($event) || null })">
          <option value="" [selected]="draft().farmerId === null">{{ t('admin.audits.schedule.filters.all') }}</option>
          @for (o of choices().farmers; track o.id) {
            <option [value]="o.id" [selected]="draft().farmerId === o.id">{{ o.label }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">{{ t('admin.audits.schedule.filters.zone') }}</span>
        <select class="select" (change)="patch({ zoneId: read($event) || null })">
          <option value="" [selected]="draft().zoneId === null">{{ t('admin.audits.schedule.filters.all') }}</option>
          @for (o of choices().zones; track o.id) {
            <option [value]="o.id" [selected]="draft().zoneId === o.id">{{ o.label }}</option>
          }
        </select>
      </label>
      <label class="field">
        <span class="label">{{ t('admin.audits.schedule.filters.type') }}</span>
        <select class="select" (change)="setType($event)">
          <option value="" [selected]="draft().type === null">{{ t('admin.audits.schedule.filters.all') }}</option>
          <option value="INTERNAL" [selected]="draft().type === 'INTERNAL'">{{ t('admin.audits.schedule.type.INTERNAL') }}</option>
          <option value="EXTERNAL" [selected]="draft().type === 'EXTERNAL'">{{ t('admin.audits.schedule.type.EXTERNAL') }}</option>
          <!-- Drawn by the design; the API has no such audit type (mobile). -->
          <option value="FIELD_VISIT" disabled>{{ t('admin.audits.schedule.type.FIELD_VISIT') }}</option>
        </select>
      </label>
      <div class="pc-form-grid">
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.dateFrom') }}</span>
          <input class="input" [placeholder]="t('admin.audits.schedule.filters.datePlaceholder')" [value]="draft().dateFrom" (input)="patch({ dateFrom: read($event) })" />
        </label>
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.dateTo') }}</span>
          <input class="input" [placeholder]="t('admin.audits.schedule.filters.datePlaceholder')" [value]="draft().dateTo" (input)="patch({ dateTo: read($event) })" />
        </label>
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.minScore') }}</span>
          <input class="input" inputmode="numeric" [value]="draft().minScore" (input)="patch({ minScore: read($event) })" />
        </label>
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.maxScore') }}</span>
          <input class="input" inputmode="numeric" [value]="draft().maxScore" (input)="patch({ maxScore: read($event) })" />
        </label>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" (click)="draft.set(empty)">{{ t('admin.audits.schedule.filters.reset') }}</button>
        <button type="button" class="btn btn-primary" data-testid="audits.filters.apply" (click)="applied.emit(draft())">{{ t('admin.audits.schedule.filters.apply') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class AuditsScheduleFiltersComponent implements OnInit {
  readonly initial = input.required<ScheduleFilters>();
  readonly choices = input.required<FilterChoices>();
  readonly applied = output<ScheduleFilters>();
  readonly closed = output<void>();

  readonly t = at;
  readonly read = inputValue;
  readonly empty = EMPTY_SCHEDULE_FILTERS;
  readonly draft = signal<ScheduleFilters>(EMPTY_SCHEDULE_FILTERS);

  ngOnInit(): void {
    this.draft.set(this.initial());
  }

  patch(change: Partial<ScheduleFilters>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  setType(event: Event): void {
    const value = inputValue(event);
    this.patch({ type: value === 'INTERNAL' || value === 'EXTERNAL' ? value : null });
  }
}
