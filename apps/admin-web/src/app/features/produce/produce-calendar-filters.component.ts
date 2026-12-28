/**
 * The calendar's Filters popup: choices are a draft until Apply; Reset clears and applies. The farmer comes from the
 * farmer directory (its own permission; without it the choice stays inert). Season and growth stage are not filters the
 * API accepts, so, like mobile, they are drawn disabled.
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, effect, inject, signal, type OnInit } from '@angular/core';
import { ProduceModalComponent } from './produce-modal.component';
import { PERM } from './produce-views.logic';
import { Resource, debouncedSearch, inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { ProduceFarmerListPage } from './produce.types';

export interface CalendarFilterChoice {
  /** The name is kept so the field can show it after the picker list is gone. */
  farmer: { id: string; name: string } | null;
  zoneId: string;
  cropId: string;
}

@Component({
  selector: 'tohfa-produce-calendar-filters',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('produce.filters.title')" (closed)="closed.emit()">
      @if (picking()) {
        <label class="field">
          <span class="label">{{ t('produce.filters.farmer') }}</span>
          <input class="input" type="search" data-autofocus [placeholder]="t('produce.filters.farmerSearch')" [value]="search()" (input)="search.set(val($event))" />
        </label>
        <button type="button" class="click-row" (click)="pickFarmer(null)">{{ t('produce.filters.all') }}</button>
        @for (f of farmers.data()?.items ?? []; track f.id) {
          <button type="button" class="click-row" (click)="pickFarmer({ id: f.id, name: f.name })">{{ f.name }}</button>
        }
        @if (farmers.loading()) {
          <p class="hint" role="status">{{ t('async.loading') }}</p>
        } @else if ((farmers.data()?.items ?? []).length === 0) {
          <p class="hint">{{ t('produce.filters.farmerNone') }}</p>
        }
      } @else {
        <div class="field">
          <span class="label" id="pc-cal-farmer">{{ t('produce.filters.farmer') }}</span>
          <button type="button" class="btn pc-picker" aria-describedby="pc-cal-farmer" [disabled]="!canPickFarmer" (click)="picking.set(true)">
            {{ farmer()?.name ?? t('produce.filters.all') }}
            <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
          </button>
        </div>
        <label class="field">
          <span class="label">{{ t('produce.filters.zone') }}</span>
          <select class="select" (change)="zoneId.set(val($event))">
            <option value="">{{ t('produce.filters.all') }}</option>
            @for (z of store.filterOptions.data()?.zones ?? []; track z.id) {
              <option [value]="z.id" [selected]="z.id === zoneId()">{{ z.name }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span class="label">{{ t('produce.filters.crop') }}</span>
          <select class="select" (change)="cropId.set(val($event))">
            <option value="">{{ t('produce.filters.all') }}</option>
            @for (c of store.filterOptions.data()?.crops ?? []; track c.id) {
              <option [value]="c.id" [selected]="c.id === cropId()">{{ c.name }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span class="label">{{ t('produce.filters.season') }}</span>
          <select class="select" disabled><option>{{ t('produce.filters.all') }}</option></select>
        </label>
        <label class="field">
          <span class="label">{{ t('produce.filters.growthStage') }}</span>
          <select class="select" disabled><option>{{ t('produce.filters.all') }}</option></select>
        </label>
        <div class="btn-row">
          <button type="button" class="btn" (click)="reset()">{{ t('produce.filters.reset') }}</button>
          <button type="button" class="btn btn-primary" (click)="apply()">{{ t('produce.filters.apply') }}</button>
        </div>
      }
    </tohfa-produce-modal>
  `,
  styles: ['.pc-picker { justify-content: space-between; width: 100%; }'],
})
export class ProduceCalendarFiltersComponent implements OnInit {
  private readonly api = inject(ProduceService);
  readonly store = inject(ProduceStore);

  @Input({ required: true }) applied: CalendarFilterChoice = { farmer: null, zoneId: '', cropId: '' };
  @Output() readonly applyFilters = new EventEmitter<CalendarFilterChoice>();
  @Output() readonly closed = new EventEmitter<void>();

  readonly t = pt;
  readonly val = inputValue;
  readonly canPickFarmer = this.store.can(PERM.farmers);
  readonly farmer = signal<CalendarFilterChoice['farmer']>(null);
  readonly zoneId = signal('');
  readonly cropId = signal('');
  readonly picking = signal(false);
  readonly search = signal('');
  private readonly q = debouncedSearch(this.search);
  readonly farmers = new Resource<ProduceFarmerListPage>();

  constructor() {
    effect(
      () => {
        const q = this.q();
        if (this.picking()) this.farmers.load(q, () => this.api.farmers(q));
      },
      { allowSignalWrites: true },
    );
  }

  ngOnInit(): void {
    this.store.loadFilterOptions();
    this.farmer.set(this.applied.farmer);
    this.zoneId.set(this.applied.zoneId);
    this.cropId.set(this.applied.cropId);
  }

  pickFarmer(farmer: CalendarFilterChoice['farmer']): void {
    this.farmer.set(farmer);
    this.picking.set(false);
  }

  apply(): void {
    this.applyFilters.emit({ farmer: this.farmer(), zoneId: this.zoneId(), cropId: this.cropId() });
  }

  reset(): void {
    this.applyFilters.emit({ farmer: null, zoneId: '', cropId: '' });
  }
}
