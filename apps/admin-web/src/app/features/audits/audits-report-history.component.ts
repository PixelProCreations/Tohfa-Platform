/**
 * Report History (mobile AuditReportHistoryScreen). No endpoint stores or lists generated reports. Mobile draws five
 * sample rows; the web keeps the search and the filters and says that nothing is recorded, rather than show samples.
 */
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { PricingEmptyComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import { AuditsHeaderComponent } from './audits-parts.component';
import { REPORT_HISTORY_STATUSES } from './audits-reports.logic';
import { at } from './audits.strings';

const NO_FILTERS = { status: 'all', dateFrom: '', dateTo: '' };

@Component({
  selector: 'tohfa-au-report-history',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingEmptyComponent, PricingSearchComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.management.quick.reportHistory')">
      <button type="button" class="btn" data-testid="audits.reports.filters" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('admin.audits.schedule.openFilters') }}</span>
      </button>
    </tohfa-au-header>
    <div class="ck-filter-shell au-block">
      <tohfa-pr-search [placeholder]="t('admin.audits.reportHistory.search')" [(value)]="search"></tohfa-pr-search>
    </div>
    <tohfa-pr-empty [title]="t('admin.audits.reportHistory.empty.title')" [body]="t('admin.audits.reportHistory.empty.body')"></tohfa-pr-empty>

    @if (filtersOpen()) {
      <tohfa-produce-modal [title]="t('admin.audits.reportHistory.filterTitle')" (closed)="filtersOpen.set(false)">
        <p class="label">{{ t('admin.audits.dashSchedule.filter.status') }}</p>
        <div class="chips">
          @for (s of statuses; track s.id) {
            <button type="button" class="chip" [class.selected]="filters().status === s.id" [attr.aria-pressed]="filters().status === s.id" (click)="patch({ status: s.id })">{{ t(s.label) }}</button>
          }
        </div>
        <div class="field">
          <span class="label">{{ t('admin.audits.reportConfig.dateRange') }}</span>
          <div class="grid-2">
            <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" [attr.aria-label]="t('admin.audits.schedule.filters.dateFrom')" [value]="filters().dateFrom" (input)="patch({ dateFrom: read($event) })" />
            <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" [attr.aria-label]="t('admin.audits.schedule.filters.dateTo')" [value]="filters().dateTo" (input)="patch({ dateTo: read($event) })" />
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="reset()">{{ t('admin.audits.schedule.filters.reset') }}</button>
          <button type="button" class="btn btn-primary" (click)="filtersOpen.set(false)">{{ t('admin.audits.schedule.filters.apply') }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class AuditsReportHistoryComponent {
  readonly t = at;
  readonly read = inputValue;
  readonly statuses = REPORT_HISTORY_STATUSES;
  readonly search = signal('');
  readonly filters = signal(NO_FILTERS);
  readonly filtersOpen = signal(false);

  patch(change: Partial<typeof NO_FILTERS>): void {
    this.filters.update((f) => ({ ...f, ...change }));
  }

  reset(): void {
    this.filters.set(NO_FILTERS);
    this.filtersOpen.set(false);
  }
}
