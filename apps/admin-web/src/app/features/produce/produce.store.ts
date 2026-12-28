/**
 * What the Produce & Crop views share while the module is open: the filters of the breakdown, forecast and history
 * (one set on mobile), the record handed to the detail view, and the lists Farm Data and its forms both read.
 * Provided by ProduceComponent, so everything is dropped on leaving the module.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { ALL_FILTERS, nextFilters, recordFiltersOf, type RecordFilterState } from './produce-records.logic';
import { PERM } from './produce-views.logic';
import { Resource } from './produce.resource';
import { ProduceService } from './produce.service';
import type {
  CatalogCategoryDto,
  CropMasterListDto,
  DiaryCategoryListDto,
  PlatformEventListDto,
  ProduceFarmerListPage,
  ProduceFilterOptionsDto,
  ProduceRecordSummaryDto,
} from './produce.types';

@Injectable()
export class ProduceStore {
  private readonly api = inject(ProduceService);
  private readonly rbac = inject(RbacService);

  readonly can = (code: string): boolean => this.rbac.can(code);

  // ── Filters of breakdown, forecast and history ──────────────────────────

  private readonly state = signal<RecordFilterState>(ALL_FILTERS);
  readonly filters = this.state.asReadonly();
  readonly recordFilters = computed(() => recordFiltersOf(this.state()));

  setFilter(key: keyof RecordFilterState, value: string): void {
    this.state.update((s) => nextFilters(s, key, value));
  }

  resetFilters(): void {
    this.state.set(ALL_FILTERS);
  }

  readonly filterOptions = new Resource<ProduceFilterOptionsDto>();
  readonly farmers = new Resource<ProduceFarmerListPage>();

  loadFilterOptions(): void {
    this.filterOptions.ensure('options', () => this.api.filterOptions());
  }

  /** The farmer list has its own permission; without it the farmer filter stays empty rather than 403ing. */
  loadFarmers(): void {
    if (this.can(PERM.farmers)) this.farmers.ensure('farmers', () => this.api.farmers(''));
  }

  // ── The record the detail view shows (mobile makes no detail call) ──────

  readonly record = signal<ProduceRecordSummaryDto | null>(null);

  // ── Farm data ───────────────────────────────────────────────────────────

  readonly crops = new Resource<CropMasterListDto>();
  readonly categories = new Resource<{ items: CatalogCategoryDto[] }>();
  readonly diary = new Resource<DiaryCategoryListDto>();
  readonly events = new Resource<PlatformEventListDto>();

  /** Crops carry short-lived signed image URLs, so a list view always refetches; a form reuses what the list has. */
  loadCrops(fresh = false): void {
    if (!this.can(PERM.crops)) return;
    if (fresh) this.crops.load('crops', () => this.api.crops());
    else this.crops.ensure('crops', () => this.api.crops());
  }

  loadCategories(): void {
    this.categories.ensure('categories', () => this.api.categories());
  }

  loadDiary(fresh = false): void {
    if (!this.can(PERM.diary)) return;
    if (fresh) this.diary.load('diary', () => this.api.diaryCategories());
    else this.diary.ensure('diary', () => this.api.diaryCategories());
  }

  loadEvents(fresh = false): void {
    if (!this.can(PERM.events)) return;
    if (fresh) this.events.load('events', () => this.api.events());
    else this.events.ensure('events', () => this.api.events());
  }
}
