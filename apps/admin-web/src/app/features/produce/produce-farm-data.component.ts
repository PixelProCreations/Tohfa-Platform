/**
 * Farm Data (mobile CropDataScreen): the six master-data tabs, their search and their add buttons. The tab is in the
 * URL, so a form's Back returns to it. The chosen Plants / Assets list and the opened species survive a tab switch; the
 * search and the add popup do not. Each tab shows its own no-permission line and then requests nothing.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ProduceCatalogTabComponent } from './produce-catalog-tab.component';
import {
  ASSET_KINDS,
  ASSET_KIND_LABEL,
  CATALOG_ADD_LABEL,
  PLANT_KIND_LABEL,
  PLANT_TAB_KINDS,
  catalogScopeFor,
  type AssetCatalogKind,
  type CatalogParent,
  type PlantCatalogKind,
} from './produce-catalog.logic';
import { ProduceCropsTabComponent } from './produce-crops-tab.component';
import { ProduceDiaryTabComponent } from './produce-diary-tab.component';
import { ProduceEventsTabComponent } from './produce-events-tab.component';
import { ProduceHeaderComponent } from './produce-parts.component';
import { FARM_DATA_TABS, PERM, farmDataCtas, parseFarmDataTab, type FarmDataCta, type FarmDataTab } from './produce-views.logic';
import { ProduceNav } from './produce.nav';
import { inputValue } from './produce.resource';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';

const CTA_LABEL: Readonly<Record<Exclude<FarmDataCta, 'addCatalogOption'>, ProduceStringKey>> = {
  addCropType: 'produce.cta.addCropType',
  plantCrop: 'produce.cta.plantCrop',
  addDiaryEntry: 'produce.cta.addDiaryEntry',
  registerAnimal: 'produce.cta.registerAnimal',
  registerAsset: 'produce.cta.registerAsset',
  createEvent: 'produce.cta.createEvent',
};

@Component({
  selector: 'tohfa-produce-farm-data',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceCropsTabComponent, ProduceDiaryTabComponent, ProduceEventsTabComponent, ProduceCatalogTabComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-header [title]="t('produce.cropData.title')" icon="database">
      @for (cta of ctas(); track cta.key; let first = $first) {
        <button type="button" class="btn" [class.btn-primary]="first" (click)="run(cta.key)">{{ cta.label }}</button>
      }
    </tohfa-produce-header>

    <div class="tabs" role="tablist">
      @for (item of tabs; track item.tab) {
        <button type="button" class="tab" role="tab" [class.active]="tab() === item.tab" [attr.aria-selected]="tab() === item.tab" (click)="openTab(item.tab)">{{ t(item.label) }}</button>
      }
    </div>

    <div class="ck-toolbar-card">
      <label class="ck-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input class="input" type="search" [placeholder]="t('produce.cropData.searchPlaceholder')" [attr.aria-label]="t('produce.cropData.searchPlaceholder')"
          [value]="search()" (input)="search.set(val($event))" />
      </label>
      @if (canCatalog && tab() === 'plants') {
        <div class="chips">
          @for (kind of plantKinds; track kind) {
            <button type="button" class="chip" [class.selected]="plantKind() === kind" [attr.aria-pressed]="plantKind() === kind" (click)="setPlantKind(kind)">{{ t(plantLabel[kind]) }}</button>
          }
        </div>
      }
      @if (canCatalog && tab() === 'assets') {
        <div class="chips">
          @for (kind of assetKinds; track kind) {
            <button type="button" class="chip" [class.selected]="assetKind() === kind" [attr.aria-pressed]="assetKind() === kind" (click)="setAssetKind(kind)">{{ t(assetLabel[kind]) }}</button>
          }
        </div>
      }
    </div>

    @switch (tab()) {
      @case ('crop_types') {
        <tohfa-produce-crops-tab [search]="search()"></tohfa-produce-crops-tab>
      }
      @case ('diary_activity') {
        <tohfa-produce-diary-tab [search]="search()"></tohfa-produce-diary-tab>
      }
      @case ('platform_events') {
        <tohfa-produce-events-tab [search]="search()"></tohfa-produce-events-tab>
      }
      @default {
        @if (canCatalog && scope(); as s) {
          <tohfa-produce-catalog-tab [scope]="s" [search]="search()" [addOpen]="addOpen()" (addClosed)="addOpen.set(false)" (openBreeds)="setSpecies($event)" (backToSpecies)="setSpecies(null)">
          </tohfa-produce-catalog-tab>
        } @else {
          <div class="ck-panel"><div class="ck-panel-body"><p class="pc-line">{{ t('produce.catalog.noAccess') }}</p></div></div>
        }
      }
    }
  `,
})
export class ProduceFarmDataComponent {
  private readonly nav = inject(ProduceNav);
  private readonly store = inject(ProduceStore);

  readonly t = pt;
  readonly val = inputValue;
  readonly tabs = FARM_DATA_TABS;
  readonly plantKinds = PLANT_TAB_KINDS;
  readonly plantLabel = PLANT_KIND_LABEL;
  readonly assetKinds = ASSET_KINDS;
  readonly assetLabel = ASSET_KIND_LABEL;
  readonly canCatalog = this.store.can(PERM.catalog);

  readonly tab = computed(() => parseFarmDataTab(this.nav.tab()));
  readonly plantKind = signal<PlantCatalogKind>('PLANT_TYPE');
  readonly assetKind = signal<AssetCatalogKind>('TOOL');
  private readonly species = signal<CatalogParent | null>(null);
  readonly addOpen = signal(false);
  readonly search = signal('');

  /** Null on the tabs that are not a master list. */
  readonly scope = computed(() => {
    const tab = this.tab();
    if (tab !== 'plants' && tab !== 'livestock' && tab !== 'assets') return null;
    return catalogScopeFor(tab, this.assetKind(), this.species(), this.plantKind());
  });

  readonly ctas = computed(() =>
    farmDataCtas(this.tab(), this.store.can).map((key) => ({
      key,
      label: pt(key === 'addCatalogOption' ? CATALOG_ADD_LABEL[this.scope()?.kind ?? 'PLANT_TYPE'] : CTA_LABEL[key]),
    })),
  );

  constructor() {
    // Whatever changed the tab (a click, or the browser's Back), the search and the add popup start over.
    effect(
      () => {
        this.tab();
        untracked(() => this.startOver());
      },
      { allowSignalWrites: true },
    );
  }

  openTab(tab: FarmDataTab): void {
    this.nav.go({ view: 'farm_data', tab }, true);
  }

  setPlantKind(kind: PlantCatalogKind): void {
    this.plantKind.set(kind);
    this.startOver();
  }

  setAssetKind(kind: AssetCatalogKind): void {
    this.assetKind.set(kind);
    this.startOver();
  }

  setSpecies(species: CatalogParent | null): void {
    this.species.set(species);
    this.startOver();
  }

  run(cta: FarmDataCta): void {
    switch (cta) {
      case 'addCropType':
        return this.nav.go({ view: 'crop_form' });
      case 'addCatalogOption':
        return this.addOpen.set(true);
      case 'createEvent':
        return this.nav.go({ view: 'event_form' });
      case 'addDiaryEntry':
        return this.nav.go({ view: 'record_form', tab: 'Diary' });
      case 'plantCrop':
        return this.nav.go({ view: 'record_form', tab: 'Plant' });
      case 'registerAnimal':
        return this.nav.go({ view: 'record_form', tab: 'Livestock' });
      case 'registerAsset':
        return this.nav.go({ view: 'record_form', tab: 'Assets' });
    }
  }

  private startOver(): void {
    this.search.set('');
    this.addOpen.set(false);
  }
}
