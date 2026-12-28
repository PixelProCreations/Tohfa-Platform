/** Audit History & Compliance (mobile AuditHistoryComplianceScreen): the completed audits and the red-flag figure. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { PricingEmptyComponent, PricingGateComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { Resource, inputValue } from '../produce/produce.resource';
import { complianceCard, complianceHeadline, filterCompliance } from './audits-compliance.logic';
import { NO_VALUE } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { at } from './audits.strings';
import type { AuditComplianceSummaryDto, AuditSummaryDto, AuditType } from './audits.types';

/** The date and score fields are drawn by mobile and filter nothing there. */
const NO_INERT = { dateFrom: '', dateTo: '', minScore: '', maxScore: '' };

@Component({
  selector: 'tohfa-au-history',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent, PricingEmptyComponent, PricingGateComponent, PricingSearchComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.compliance.title')">
      <button type="button" class="btn" data-testid="audits.compliance.filters" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('admin.audits.schedule.openFilters') }}</span>
      </button>
    </tohfa-au-header>
    <div class="ck-filter-shell au-block">
      <tohfa-pr-search [placeholder]="t('admin.audits.schedule.searchPlaceholder')" [(value)]="search"></tohfa-pr-search>
      <span class="caption" data-testid="audits.compliance.count">{{ headline() }}</span>
    </div>

    @if (!list.loaded() || list.error()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (cards().length === 0) {
      <tohfa-pr-empty [title]="dash"></tohfa-pr-empty>
    }
    <div class="grid-2">
      @for (card of cards(); track card.id) {
        <article class="card">
          <button type="button" class="au-open" data-testid="audits.compliance.card" (click)="nav.go({ view: 'records', id: card.id })">
            <span class="row-between">
              <span class="name">{{ card.title }}</span>
              <span class="badge" [class.badge-err]="card.redFlagged" [class.badge-ok]="!card.redFlagged">{{ card.badge }}</span>
            </span>
            <span class="caption">{{ card.details }}</span>
          </button>
        </article>
      }
    </div>
    @if (list.hasMore()) {
      <div class="btn-row"><button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('admin.audits.web.loadMore') }}</button></div>
    }

    <h2 class="section-title">{{ t('admin.audits.compliance.corrective') }}</h2>
    <!-- No endpoint lists corrective actions across audits. -->
    <div class="card row-between">
      <span class="name">{{ dash }}</span>
      <span class="badge badge-warn">{{ dash }}</span>
    </div>
    <h2 class="section-title">{{ t('admin.audits.records.section.redFlag') }}</h2>
    <div class="card"><tohfa-au-rows [rows]="redFlag()"></tohfa-au-rows></div>

    @if (filtersOpen()) {
      <tohfa-produce-modal [title]="t('admin.audits.schedule.filters.title')" (closed)="filtersOpen.set(false)">
        <label class="field">
          <span class="label">{{ t('admin.audits.reportConfig.auditType') }}</span>
          <select class="select" (change)="setType($event)">
            <option value="" [selected]="type() === null">{{ t('admin.audits.schedule.filters.all') }}</option>
            <option value="INTERNAL" [selected]="type() === 'INTERNAL'">{{ t('admin.audits.management.type.INTERNAL') }}</option>
            <option value="EXTERNAL" [selected]="type() === 'EXTERNAL'">{{ t('admin.audits.management.type.EXTERNAL') }}</option>
          </select>
        </label>
        <div class="field">
          <span class="label">{{ t('admin.audits.reportConfig.dateRange') }}</span>
          <div class="grid-2">
            <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" [attr.aria-label]="t('admin.audits.schedule.filters.dateFrom')" [value]="inert().dateFrom" (input)="keep({ dateFrom: read($event) })" />
            <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" [attr.aria-label]="t('admin.audits.schedule.filters.dateTo')" [value]="inert().dateTo" (input)="keep({ dateTo: read($event) })" />
          </div>
        </div>
        <div class="field">
          <span class="label">{{ t('admin.audits.compliance.scoreRange') }}</span>
          <div class="grid-2">
            <input class="input" inputmode="numeric" [placeholder]="t('admin.audits.compliance.min')" [attr.aria-label]="t('admin.audits.schedule.filters.minScore')" [value]="inert().minScore" (input)="keep({ minScore: read($event) })" />
            <input class="input" inputmode="numeric" [placeholder]="t('admin.audits.compliance.max')" [attr.aria-label]="t('admin.audits.schedule.filters.maxScore')" [value]="inert().maxScore" (input)="keep({ maxScore: read($event) })" />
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
export class AuditsHistoryComponent {
  private readonly api = inject(AuditsService);
  readonly nav = inject(AuditsNav);
  readonly t = at;
  readonly dash = NO_VALUE;
  readonly read = inputValue;

  readonly search = signal('');
  readonly type = signal<AuditType | null>(null);
  readonly inert = signal(NO_INERT);
  readonly filtersOpen = signal(false);

  private readonly compliance = new Resource<AuditComplianceSummaryDto>();
  readonly list = new PagedList<AuditSummaryDto>();
  readonly headline = computed(() => complianceHeadline(this.compliance.data()?.counts, this.list.items().length));
  readonly cards = computed(() => filterCompliance(this.list.items(), this.type(), this.search()).map(complianceCard));
  readonly redFlag = computed<RecordRow[]>(() => {
    const flagged = (this.compliance.data()?.counts.redFlaggedAudits ?? 0) > 0;
    return [
      { id: 'redFlag.status', label: at('admin.audits.records.redFlag.status'), value: flagged ? at('admin.audits.compliance.flagged') : NO_VALUE },
      { id: 'redFlag.setBy', label: at('admin.audits.compliance.setBy'), value: NO_VALUE },
      { id: 'redFlag.reason', label: at('admin.audits.records.redFlag.reason'), value: NO_VALUE },
    ];
  });

  constructor() {
    this.compliance.load('compliance', () => this.api.compliance());
    this.list.load((cursor) => this.api.list({ status: ['COMPLETED'], cursor }));
  }

  setType(event: Event): void {
    const value = inputValue(event);
    this.type.set(value === 'INTERNAL' || value === 'EXTERNAL' ? value : null);
  }

  keep(change: Partial<typeof NO_INERT>): void {
    this.inert.update((d) => ({ ...d, ...change }));
  }

  reset(): void {
    this.type.set(null);
    this.inert.set(NO_INERT);
    this.filtersOpen.set(false);
  }
}
