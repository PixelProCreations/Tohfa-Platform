/** The small shared pieces of the Reports views: header, figures, rows, chips, "no access". */
import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { FinanceBadgeComponent, FinanceRowsComponent } from '../finance/finance-parts.component';
import { PricingEmptyComponent, PricingGateComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import type { DataRow, Kpi } from './reports-data.logic';
import { ReportsNav } from './reports.nav';
import { rt } from './reports.strings';

/** The stylesheets of every view of this module. */
export const RP_STYLES = ['../community/community-shared.css', '../produce/produce-shared.css', '../finance/finance-shared.css', './reports-shared.css'];

@Component({
  selector: 'tohfa-rp-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">bar_chart</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="ck-subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" data-testid="reports.back" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('reports.a11y.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class ReportsHeaderComponent {
  readonly nav = inject(ReportsNav);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly t = rt;
}

@Component({
  selector: 'tohfa-rp-kpis',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <div class="pc-stats">
      @for (kpi of kpis(); track kpi.id) {
        <div class="pc-stat">
          <span class="pc-stat-body rp-kpi">
            <span class="pc-stat-label">{{ kpi.label }}</span>
            <span class="pc-stat-value" [attr.data-testid]="'reports.kpi.' + kpi.id">{{ kpi.value }}</span>
            @if (kpi.sub) {
              <span class="pc-stat-sub">{{ kpi.sub }}</span>
            }
          </span>
        </div>
      }
    </div>
  `,
})
export class ReportsKpisComponent {
  readonly kpis = input.required<readonly Kpi[]>();
}

/** The rows of one breakdown: title and count on the left, the value on the right. */
@Component({
  selector: 'tohfa-rp-rows',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    @for (row of rows(); track row.id) {
      <div class="kv" data-testid="reports.row">
        <span class="rp-row-title">
          <span class="name">{{ row.title }}</span>
          @if (row.meta) {
            <span class="caption">{{ row.meta }}</span>
          }
        </span>
        <span class="kv-value">{{ row.value }}</span>
      </div>
    }
  `,
})
export class ReportsRowsComponent {
  readonly rows = input.required<readonly DataRow[]>();
}

export interface Choice {
  value: string;
  label: string;
}

@Component({
  selector: 'tohfa-rp-chips',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <div class="chips rp-chips" role="group" [attr.aria-label]="label()">
      @for (option of options(); track option.value) {
        <button
          type="button"
          class="chip"
          [class.selected]="option.value === value()"
          [attr.aria-pressed]="option.value === value()"
          [attr.data-testid]="'reports.' + name() + '.' + (option.value || 'all')"
          (click)="value.set(option.value)"
        >
          {{ option.label }}
        </button>
      }
    </div>
  `,
})
export class ReportsChipsComponent {
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly options = input.required<readonly Choice[]>();
  readonly value = model.required<string>();
}

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-rp-denied',
  standalone: true,
  imports: [ReportsHeaderComponent, PricingEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-rp-header [title]="t('reports.title')"></tohfa-rp-header>
    <tohfa-pr-empty [title]="title()" [body]="t('reports.hub.empty.subtitle')"></tohfa-pr-empty>
  `,
})
export class ReportsDeniedComponent {
  private readonly nav = inject(ReportsNav);
  readonly t = rt;
  readonly title = computed(() => {
    switch (this.nav.view()) {
      case 'alerts':
        return rt('reports.web.denied', { title: rt('reports.web.alerts.title') });
      case 'announcements':
      case 'announcement-new':
        return rt('reports.web.denied', { title: rt('reports.web.announcements.title') });
      default:
        return rt('reports.hub.empty.title');
    }
  });
}

/** What nearly every view of this module draws. */
export const RP_PARTS = [
  ReportsHeaderComponent,
  ReportsKpisComponent,
  ReportsRowsComponent,
  ReportsChipsComponent,
  FinanceBadgeComponent,
  FinanceRowsComponent,
  PricingEmptyComponent,
  PricingGateComponent,
  PricingSearchComponent,
] as const;
