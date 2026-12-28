/** Audit History (mobile HistoryView): every audit of a year by type and status, opened from an audit. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { PricingEmptyComponent, PricingGateComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { orDash } from './audits-dates.logic';
import { AuditsHeaderComponent } from './audits-parts.component';
import { PERM } from './audits-views.logic';
import {
  HISTORY_STATUS_FILTERS,
  TYPE_FILTERS,
  auditCode,
  defaultHistoryFilters,
  historyFootnote,
  historyListQuery,
  historyYears,
  matchesHistorySearch,
  statusText,
  typeText,
  type HistoryFilters,
} from './audits-visit.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditSummaryDto } from './audits.types';

@Component({
  selector: 'tohfa-au-audit-history',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingEmptyComponent, PricingGateComponent, PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.dashSchedule.header.auditHistory')">
      <button type="button" class="btn" data-testid="audits.history.filters" [attr.aria-expanded]="store.historyFilterOpen()" (click)="toggleFilters()">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('admin.audits.dashSchedule.a11y.filters') }}</span>
      </button>
    </tohfa-au-header>

    <div class="ck-filter-shell au-block">
      <tohfa-pr-search [placeholder]="t('admin.audits.dashSchedule.search.historyPlaceholder')" [(value)]="store.historySearch"></tohfa-pr-search>
    </div>

    @if (store.historyFilterOpen()) {
      <section class="card au-block">
        <h2 class="name">{{ t('admin.audits.dashSchedule.filter.title') }}</h2>
        <p class="label">{{ t('admin.audits.dashSchedule.filter.auditType') }}</p>
        <div class="chips">
          @for (o of types; track o) {
            <button type="button" class="chip" [class.selected]="draft().type === o" [attr.aria-pressed]="draft().type === o" (click)="patch({ type: o })">{{ typeLabel(o) }}</button>
          }
        </div>
        <p class="label">{{ t('admin.audits.dashSchedule.filter.year') }}</p>
        <div class="chips">
          @for (o of years; track o) {
            <button type="button" class="chip" [class.selected]="draft().year === o" [attr.aria-pressed]="draft().year === o" (click)="patch({ year: o })">{{ o }}</button>
          }
        </div>
        <p class="label">{{ t('admin.audits.dashSchedule.filter.status') }}</p>
        <div class="chips">
          @for (o of statuses; track o) {
            <button type="button" class="chip" [class.selected]="draft().status === o" [attr.aria-pressed]="draft().status === o" (click)="patch({ status: o })">{{ statusLabel(o) }}</button>
          }
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="clear()">{{ t('admin.audits.dashSchedule.filter.clear') }}</button>
          <button type="button" class="btn btn-primary" (click)="store.historyFilters.set(draft())">{{ t('admin.audits.dashSchedule.filter.apply') }}</button>
        </div>
      </section>
    }

    @if (query() !== null && (!list.loaded() || list.error())) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t('admin.audits.dashSchedule.history.emptyTitle')" [body]="t('admin.audits.dashSchedule.history.emptySub')"></tohfa-pr-empty>
    }
    <div class="grid-2">
      @for (row of rows(); track row.id) {
        <article class="card">
          <button type="button" class="au-open" data-testid="audits.history.card" (click)="open(row.id)">
            <span class="row-between">
              <span class="name">{{ row.code }}</span>
              <span class="badge badge-ok">{{ row.status }}</span>
            </span>
            <span class="caption">{{ row.subtitle }}</span>
            <span class="caption">{{ row.footnote }}</span>
          </button>
        </article>
      }
    </div>
    @if (query() !== null && list.hasMore()) {
      <div class="btn-row"><button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('admin.audits.web.loadMore') }}</button></div>
    }
  `,
})
export class AuditsAuditHistoryComponent {
  private readonly api = inject(AuditsService);
  private readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly types = TYPE_FILTERS;
  readonly statuses = HISTORY_STATUS_FILTERS;
  private readonly now = new Date();
  readonly years = historyYears(this.now);

  readonly draft = signal<HistoryFilters>(this.store.historyFilters());
  readonly query = computed(() => historyListQuery(this.store.historyFilters()));
  readonly list = new PagedList<AuditSummaryDto>();
  readonly rows = computed(() => {
    if (this.query() === null) return [];
    return this.list
      .items()
      .filter((a) => matchesHistorySearch(a, this.store.historySearch()))
      .map((a) => ({
        id: a.id,
        code: auditCode(a.id),
        status: statusText(a.status),
        subtitle: at('admin.audits.dashSchedule.history.cardSubtitle', { farmer: orDash(a.farmerName), type: typeText(a.auditType) }),
        footnote: historyFootnote(a),
      }));
  });

  constructor() {
    effect(
      () => {
        const query = this.query();
        if (query !== null) untracked(() => this.list.load((cursor) => this.api.list({ ...query, cursor })));
      },
      { allowSignalWrites: true },
    );
  }

  typeLabel(type: HistoryFilters['type']): string {
    return at(`admin.audits.dashSchedule.filter.type.${type}`);
  }

  statusLabel(status: HistoryFilters['status']): string {
    return at(`admin.audits.dashSchedule.filter.historyStatus.${status}`);
  }

  toggleFilters(): void {
    this.draft.set(this.store.historyFilters());
    this.store.historyFilterOpen.update((open) => !open);
  }

  patch(change: Partial<HistoryFilters>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  clear(): void {
    this.draft.set(defaultHistoryFilters(this.now));
    this.store.historyFilters.set(this.draft());
  }

  /** Without audit.schedule mobile goes straight to the report. */
  open(id: string): void {
    this.nav.sibling(this.store.can(PERM.schedule) ? 'timeline' : 'report', id);
  }
}
