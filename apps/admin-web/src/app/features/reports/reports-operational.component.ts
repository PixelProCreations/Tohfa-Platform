/** Operational reports (mobile warehouse/reports ReportsScreen, hub): warehouse, period, figures and the report cards. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { hubKpis } from './reports-data.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { REPORT_PRESETS } from './reports-periods.logic';
import { CARD_KEY, visibleCards, type ReportCard } from './reports-views.logic';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-operational',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.home.operational')" [subtitle]="store.scopeName()"></tohfa-rp-header>
    @if (store.mayPickWarehouse()) {
      @if (store.warehouses.data() === undefined) {
        <tohfa-pr-gate [ready]="false" [error]="store.warehouses.error()" (retry)="store.warehouses.reload()"></tohfa-pr-gate>
      } @else {
        <tohfa-rp-chips name="warehouse" [label]="t('reports.picker.title')" [options]="warehouses()" [(value)]="store.warehouseId"></tohfa-rp-chips>
      }
    }
    <tohfa-rp-chips name="preset" [label]="t('reports.web.period')" [options]="presets" [value]="store.preset()" (valueChange)="setPreset($event)"></tohfa-rp-chips>

    @if (sections.length === 0) {
      <tohfa-pr-empty [title]="t('reports.hub.empty.title')" [body]="t('reports.hub.empty.subtitle')"></tohfa-pr-empty>
    } @else {
      @if (store.waiting()) {
        <tohfa-pr-gate [ready]="false" [error]="null"></tohfa-pr-gate>
      } @else {
        <tohfa-rp-kpis [kpis]="kpis()"></tohfa-rp-kpis>
      }
      @for (section of sections; track section.id) {
        <h2 class="section-title rp-section">{{ t(section.label) }}</h2>
        <div class="pc-cards">
          @for (card of section.cards; track card.view) {
            <button type="button" class="pc-card-button" [attr.data-testid]="'reports.open.' + card.view" (click)="nav.go({ view: card.view })">
              <span class="pc-card-button-main">
                <span class="name">{{ title(card) }}</span>
                <span class="pc-line">{{ subtitle(card) }}</span>
              </span>
              <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
            </button>
          }
        </div>
      }
    }
  `,
})
export class ReportsOperationalComponent {
  readonly nav = inject(ReportsNav);
  readonly store = inject(ReportsStore);
  readonly t = rt;
  readonly sections = visibleCards(this.store.can);
  readonly presets = REPORT_PRESETS.map((preset) => ({ value: preset, label: rt(`reports.preset.${preset}`) }));
  readonly warehouses = computed(() => [
    { value: '', label: rt('reports.scope.allWarehouses') },
    ...(this.store.warehouses.data() ?? []).map((w) => ({ value: w.id, label: w.name })),
  ]);
  readonly kpis = computed(() => hubKpis(this.store.loaded(), this.store.canRead));

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        this.store.range();
        this.store.warehouseId();
        untracked(() => this.store.loadAll());
      },
      { allowSignalWrites: true },
    );
  }

  setPreset(value: string): void {
    this.store.preset.set(REPORT_PRESETS.find((preset) => preset === value) ?? 'Today');
  }

  title({ view }: ReportCard): string {
    return rt(`reports.card.${CARD_KEY[view]}.title`);
  }

  subtitle({ view }: ReportCard): string {
    return rt(`reports.card.${CARD_KEY[view]}.subtitle`);
  }
}
