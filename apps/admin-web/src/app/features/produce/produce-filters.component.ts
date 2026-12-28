/**
 * The Filters popup of the breakdown and history (mobile ProduceControlFiltersModal): one set for the module, applied
 * as soon as a value changes; Apply only closes, Reset clears and closes. Season and growth stage are not available.
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, inject } from '@angular/core';
import { ProduceModalComponent } from './produce-modal.component';
import type { RecordFilterState } from './produce-records.logic';
import { inputValue } from './produce.resource';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';

interface FilterField {
  key: keyof RecordFilterState;
  label: ProduceStringKey;
  options: readonly { id: string; name: string }[];
}

@Component({
  selector: 'tohfa-produce-filters',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('produce.filters.title')" (closed)="closed.emit()">
      @for (field of fields(); track field.key) {
        <label class="field">
          <span class="label">{{ t(field.label) }}</span>
          <select class="select" (change)="store.setFilter(field.key, val($event))">
            <option value="">{{ t('produce.filters.all') }}</option>
            @for (o of field.options; track o.id) {
              <option [value]="o.id" [selected]="o.id === store.filters()[field.key]">{{ o.name }}</option>
            }
          </select>
        </label>
      }
      @for (label of inert; track label) {
        <label class="field">
          <span class="label">{{ t(label) }}</span>
          <select class="select" disabled><option>{{ t('produce.filters.all') }}</option></select>
        </label>
      }
      <p class="hint">{{ t('wiringFarmers.produce.filtersUnavailable') }}</p>
      <div class="btn-row">
        <button type="button" class="btn" (click)="reset()">{{ t('produce.filters.reset') }}</button>
        <button type="button" class="btn btn-primary" (click)="closed.emit()">{{ t('produce.filters.apply') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class ProduceFiltersComponent {
  readonly store = inject(ProduceStore);
  @Output() readonly closed = new EventEmitter<void>();

  readonly t = pt;
  readonly val = inputValue;
  readonly inert: readonly ProduceStringKey[] = ['produce.filters.season', 'produce.filters.growthStage'];
  readonly fields = computed<FilterField[]>(() => [
    { key: 'farmerId', label: 'produce.filters.farmer', options: this.store.farmers.data()?.items ?? [] },
    { key: 'zoneId', label: 'produce.filters.zone', options: this.store.filterOptions.data()?.zones ?? [] },
    { key: 'cropId', label: 'produce.filters.crop', options: this.store.filterOptions.data()?.crops ?? [] },
  ]);

  constructor() {
    this.store.loadFilterOptions();
    this.store.loadFarmers();
  }

  reset(): void {
    this.store.resetFilters();
    this.closed.emit();
  }
}
