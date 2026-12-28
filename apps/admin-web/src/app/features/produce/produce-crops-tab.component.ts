/** Farm Data > Crops: the crop_master list, with View, Edit and an immediate Activate / Deactivate. */
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceGateComponent, ProduceStatsComponent, type ProduceStat } from './produce-parts.component';
import { PERM } from './produce-views.logic';
import {
  PRODUCE_DASH,
  countText,
  cropCategoryOptions,
  cropKpis,
  formatProduceDate,
  matchesSearch,
  produceErrorText,
  recentlyAddedCount,
  todayInIndia,
} from './produce.logic';
import { ProduceNav } from './produce.nav';
import { inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { CropMasterDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-crops-tab',
  standalone: true,
  imports: [ProduceStatsComponent, ProduceGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    @if (!canManage) {
      <div class="ck-panel"><div class="ck-panel-body"><p class="pc-line">{{ t('produce.cropData.crops.noAccess') }}</p></div></div>
    } @else {
      <tohfa-produce-stats [stats]="stats()"></tohfa-produce-stats>
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">eco</span>
            <span>{{ t('produce.cropData.heading.cropTypes') }}</span>
            <span class="pc-count-pill">{{ countLabel() }}</span>
          </h2>
          <label class="row">
            <span class="label">{{ t('produce.cropData.filter.category') }}</span>
            <select class="select pc-filter-select" [disabled]="!store.categories.data()" [attr.aria-label]="t('produce.cropData.filter.title')" (change)="category.set(val($event))">
              <option value="">{{ t('produce.filters.all') }}</option>
              @for (c of categories(); track c.id) {
                <option [value]="c.id" [selected]="c.id === category()">{{ c.label }}</option>
              }
            </select>
          </label>
        </div>
        <div class="ck-panel-body">
          @if (store.categories.error() && !store.categories.data()) {
            <p class="hint pc-lead" role="status">{{ t('produce.cropData.filter.unavailable') }}</p>
          }

          @if (store.crops.data()) {
            @if (rows().length === 0) {
              <p class="pc-line">{{ t(narrowed() ? 'produce.cropData.searchEmpty' : 'produce.cropData.crops.empty') }}</p>
            } @else {
              <div class="pc-cards">
                @for (row of rows(); track row.crop.id) {
                  <article class="card">
                    <div class="pc-card-head">
                      <h3 class="pc-card-title">{{ row.crop.code ?? row.crop.slug }} · {{ row.crop.name }}</h3>
                      <span class="badge" [class.badge-ok]="row.crop.isActive" [class.badge-muted]="!row.crop.isActive">{{ t(row.crop.isActive ? 'produce.status.active' : 'produce.status.inactive') }}</span>
                    </div>
                    <p class="pc-line">{{ row.crop.nameTa ?? dash }} · {{ row.category }}</p>
                    <p class="pc-line">{{ row.history }}</p>
                    <div class="pc-card-actions">
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.view') + ' ' + row.crop.name" (click)="nav.go({ view: 'crop_form', id: row.crop.id, mode: 'view' })">{{ t('produce.action.view') }}</button>
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.edit') + ' ' + row.crop.name" (click)="nav.go({ view: 'crop_form', id: row.crop.id })">{{ t('produce.action.edit') }}</button>
                      <button type="button" class="btn btn-sm" [class.btn-danger]="row.crop.isActive" [disabled]="saving()" [attr.aria-label]="t(row.crop.isActive ? 'produce.action.deactivate' : 'produce.action.activate') + ' ' + row.crop.name" (click)="toggle(row.crop)">
                        {{ t(row.crop.isActive ? 'produce.action.deactivate' : 'produce.action.activate') }}
                      </button>
                    </div>
                  </article>
                }
              </div>
            }
          } @else {
            <tohfa-produce-gate [loading]="!store.crops.error()" [error]="t('produce.cropData.crops.loadError')" (retry)="store.crops.reload()"></tohfa-produce-gate>
          }
        </div>
      </section>
    }
  `,
  styles: [],
})
export class ProduceCropsTabComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(ProduceStore);
  readonly nav = inject(ProduceNav);

  readonly search = input.required<string>();
  readonly t = pt;
  readonly val = inputValue;
  readonly dash = PRODUCE_DASH;
  readonly canManage = this.store.can(PERM.crops);
  readonly category = signal('');
  readonly saving = signal(false);

  readonly categories = computed(() => cropCategoryOptions(this.store.categories.data()?.items));
  readonly narrowed = computed(() => (this.store.crops.data()?.items.length ?? 0) > 0 && (this.search().trim() !== '' || this.category() !== ''));
  readonly rows = computed(() => {
    const names = new Map((this.store.categories.data()?.items ?? []).map((c) => [c.id, c.name]));
    return (this.store.crops.data()?.items ?? [])
      .filter((c) => (this.category() === '' || c.categoryId === this.category()) && matchesSearch(this.search(), c.name, c.slug))
      .map((crop) => ({ crop, category: names.get(crop.categoryId) ?? PRODUCE_DASH, history: historyLine(crop) }));
  });
  readonly countLabel = computed(() => pt('produce.cropData.count.types', { count: this.store.crops.data() ? this.rows().length : PRODUCE_DASH }));
  readonly stats = computed<ProduceStat[]>(() => {
    const items = this.store.crops.data()?.items;
    const k = items ? cropKpis(items) : undefined;
    return [
      { label: pt('produce.kpi.crop.total'), value: countText(k?.total), icon: 'eco', tone: 'amber' },
      { label: pt('produce.kpi.crop.active'), value: countText(k?.active), success: true, icon: 'check_circle', tone: 'ok' },
      { label: pt('produce.kpi.crop.inactive'), value: countText(k?.inactive), icon: 'pause_circle', tone: 'warn' },
      { label: pt('produce.kpi.crop.recent'), value: countText(items ? recentlyAddedCount(items, todayInIndia()) : undefined), icon: 'schedule', tone: 'info' },
    ];
  });

  constructor() {
    this.store.loadCrops(true);
    if (this.canManage) this.store.loadCategories();
  }

  toggle(crop: CropMasterDto): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.api.updateCrop(crop.id, { isActive: !crop.isActive }).subscribe({
      next: () => this.saving.set(false),
      error: (err: unknown) => {
        this.saving.set(false);
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
      complete: () => this.store.loadCrops(true),
    });
  }
}

/** The server has no deactivated-at field; deactivating stamps updatedAt, so that is the date shown. */
function historyLine(crop: CropMasterDto): string {
  if (!crop.isActive) {
    return pt('produce.cropData.deactivatedReason', { date: formatProduceDate(crop.updatedAt), reason: crop.deactivationReason ?? PRODUCE_DASH });
  }
  return pt('produce.cropData.createdUpdated', { creator: crop.createdByName ?? PRODUCE_DASH, updated: formatProduceDate(crop.updatedAt ?? crop.createdAt) });
}
