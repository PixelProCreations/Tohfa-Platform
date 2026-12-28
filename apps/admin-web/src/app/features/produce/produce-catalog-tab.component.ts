/**
 * One master list of Farm Data > Plants / Livestock / Assets (BR-274, BR-306): the options a farmer's dropdowns offer,
 * retired ones included. A species card opens its breeds. Mounted only with admin.catalog_options.manage.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { ProduceCatalogFormComponent } from './produce-catalog-form.component';
import { CATALOG_HEADING, catalogKpis, catalogUsageText, filterCatalogOptions, livestockKpis, type CatalogParent, type CatalogScope } from './produce-catalog.logic';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceGateComponent, ProduceStatsComponent, type ProduceStat } from './produce-parts.component';
import { PRODUCE_DASH, countText, produceErrorText } from './produce.logic';
import { Resource } from './produce.resource';
import { ProduceService } from './produce.service';
import { pt } from './produce.strings';
import type { CatalogOptionDto, CatalogOptionListDto } from './produce.types';

@Component({
  selector: 'tohfa-produce-catalog-tab',
  standalone: true,
  imports: [ProduceStatsComponent, ProduceGateComponent, ProduceCatalogFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-stats [stats]="stats()"></tohfa-produce-stats>
    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">list_alt</span>
          <span>{{ heading() }}</span>
          @if (list.data()) {
            <span class="pc-count-pill">{{ t('produce.catalog.count', { count: items().length }) }}</span>
          }
        </h2>
        @if (scope().parent) {
          <button type="button" class="btn btn-sm" (click)="backToSpecies.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>{{ t('produce.catalog.backToSpecies') }}
          </button>
        }
      </div>
      <div class="ck-panel-body">
        @if (list.data(); as data) {
          @if (items().length === 0) {
            <p class="pc-line">{{ t(data.items.length > 0 && search().trim() !== '' ? 'produce.cropData.searchEmpty' : 'produce.catalog.empty') }}</p>
          } @else {
            <div class="pc-cards">
              @for (item of items(); track item.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h3 class="pc-card-title" [class.retired]="!item.isActive">{{ item.name }}</h3>
                    <span class="badge" [class.badge-ok]="item.isActive" [class.badge-muted]="!item.isActive">{{ t(item.isActive ? 'produce.status.active' : 'produce.catalog.status.retired') }}</span>
                  </div>
                  <p class="pc-line">{{ item.nameTa ?? dash }}@if (item.code !== null) { · {{ item.code }} }</p>
                  <p class="pc-line">{{ usage(item.usageCount) }}</p>
                  <div class="pc-card-actions">
                    @if (isSpecies()) {
                      <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.catalog.openBreedsA11y', { name: item.name })" (click)="openBreeds.emit({ id: item.id, name: item.name })">{{ t('produce.catalog.action.breeds') }}</button>
                    }
                    <button type="button" class="btn btn-sm" [attr.aria-label]="t('produce.action.edit') + ' ' + item.name" (click)="editing.set(item)">{{ t('produce.action.edit') }}</button>
                    <button type="button" class="btn btn-sm" [class.btn-danger]="item.isActive" [disabled]="saving()" [attr.aria-label]="t(item.isActive ? 'produce.action.retire' : 'produce.action.activate') + ' ' + item.name" (click)="askStatus(item)">
                      {{ t(item.isActive ? 'produce.action.retire' : 'produce.action.activate') }}
                    </button>
                  </div>
                </article>
              }
            </div>
          }
        } @else {
          <tohfa-produce-gate [loading]="!list.error()" [error]="t('produce.catalog.loadError')" (retry)="list.reload()"></tohfa-produce-gate>
        }
      </div>
    </section>

    @if (addOpen()) {
      <tohfa-produce-catalog-form [scope]="scope()" [item]="null" (settled)="refresh()" (closed)="addClosed.emit()"></tohfa-produce-catalog-form>
    }
    @if (editing(); as item) {
      <tohfa-produce-catalog-form [scope]="scope()" [item]="item" (settled)="refresh()" (closed)="editing.set(null)"></tohfa-produce-catalog-form>
    }
  `,
})
export class ProduceCatalogTabComponent {
  private readonly api = inject(ProduceService);
  private readonly dialogs = inject(ProduceDialogs);

  readonly scope = input.required<CatalogScope>();
  readonly search = input.required<string>();
  readonly addOpen = input.required<boolean>();
  readonly addClosed = output<void>();
  readonly openBreeds = output<CatalogParent>();
  readonly backToSpecies = output<void>();

  readonly t = pt;
  readonly dash = PRODUCE_DASH;
  readonly usage = catalogUsageText;
  readonly editing = signal<CatalogOptionDto | null>(null);
  readonly saving = signal(false);

  readonly list = new Resource<CatalogOptionListDto>();
  /** Every breed of every species, for the Livestock tiles only. */
  private readonly breeds = new Resource<CatalogOptionListDto>();
  readonly isSpecies = computed(() => this.scope().kind === 'LIVESTOCK_SPECIES');
  readonly items = computed(() => filterCatalogOptions(this.list.data()?.items ?? [], this.search()));
  readonly heading = computed(() => {
    const { kind, parent } = this.scope();
    return kind === 'LIVESTOCK_BREED' ? pt('produce.catalog.heading.breeds', { species: parent?.name ?? PRODUCE_DASH }) : pt(CATALOG_HEADING[kind]);
  });
  readonly stats = computed<ProduceStat[]>(() => {
    if (this.isSpecies()) {
      const s = livestockKpis(this.list.data()?.items, this.breeds.data()?.items);
      return [
        { label: pt('produce.kpi.catalog.species'), value: countText(s.species), icon: 'pets', tone: 'amber' },
        { label: pt('produce.kpi.catalog.activeSpecies'), value: countText(s.activeSpecies), success: true, icon: 'check_circle', tone: 'ok' },
        { label: pt('produce.kpi.catalog.breeds'), value: countText(s.breeds), icon: 'category', tone: 'info' },
        { label: pt('produce.kpi.catalog.retired'), value: countText(s.retired), icon: 'pause_circle', tone: 'warn' },
      ];
    }
    const k = catalogKpis(this.list.data()?.items);
    return [
      { label: pt(this.scope().kind === 'LIVESTOCK_BREED' ? 'produce.kpi.catalog.breeds' : 'produce.kpi.catalog.total'), value: countText(k?.total), icon: 'list_alt', tone: 'amber' },
      { label: pt('produce.kpi.catalog.active'), value: countText(k?.active), success: true, icon: 'check_circle', tone: 'ok' },
      { label: pt('produce.kpi.catalog.retired'), value: countText(k?.retired), icon: 'pause_circle', tone: 'warn' },
      { label: pt('produce.kpi.catalog.inUse'), value: countText(k?.inUse), icon: 'inventory_2', tone: 'info' },
    ];
  });

  constructor() {
    effect(
      () => {
        const { kind, parent } = this.scope();
        this.editing.set(null);
        this.list.load(`${kind}:${parent?.id ?? ''}`, () => this.api.catalogOptions({ kind, parentId: parent?.id }));
        if (kind === 'LIVESTOCK_SPECIES') this.breeds.load('breeds', () => this.api.catalogOptions({ kind: 'LIVESTOCK_BREED' }));
      },
      { allowSignalWrites: true },
    );
  }

  refresh(): void {
    this.list.reload();
    if (this.isSpecies()) this.breeds.reload();
  }

  askStatus(item: CatalogOptionDto): void {
    const activate = !item.isActive;
    this.dialogs.confirm({
      title: pt(activate ? 'produce.catalog.activateTitle' : 'produce.catalog.retireTitle'),
      message: pt(activate ? 'produce.catalog.activateBody' : 'produce.catalog.retireBody', { name: item.name }),
      confirmLabel: pt(activate ? 'produce.action.activate' : 'produce.action.retire'),
      destructive: !activate,
      onConfirm: () => this.setStatus(item, activate),
    });
  }

  private setStatus(item: CatalogOptionDto, activate: boolean): void {
    this.saving.set(true);
    this.api.updateCatalogOption(item.id, { isActive: activate }).subscribe({
      next: () => {
        this.saving.set(false);
        this.refresh();
        this.dialogs.notice(
          pt(activate ? 'produce.catalog.activatedDoneTitle' : 'produce.catalog.retiredDoneTitle'),
          pt(activate ? 'produce.catalog.activatedDoneBody' : 'produce.catalog.retiredDoneBody', { name: item.name }),
          'success',
        );
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.refresh();
        this.dialogs.notice(pt('produce.error.title'), produceErrorText(err), 'error');
      },
    });
  }
}
