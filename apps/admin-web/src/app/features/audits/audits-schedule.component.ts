/** Audit Schedule & Assignment (mobile AuditScheduleAssignmentScreen): search, filters, and per audit View, Edit, Reschedule, Cancel. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PricingEmptyComponent, PricingGateComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { produceErrorText } from '../produce/produce.logic';
import { TONE_CLASS } from './audits-calendar.logic';
import { AuditsHeaderComponent, AuditsReasonComponent } from './audits-parts.component';
import { AuditsScheduleFiltersComponent } from './audits-schedule-filters.component';
import {
  EMPTY_SCHEDULE_FILTERS,
  countText,
  isAnyFilterActive,
  matchesSearch,
  mergeOptions,
  parseScoreBound,
  toListFilters,
  toScheduleRow,
  withinScore,
  type FilterChoices,
  type ScheduleFilters,
} from './audits-schedule.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditSummaryDto } from './audits.types';

@Component({
  selector: 'tohfa-au-schedule',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsReasonComponent, AuditsScheduleFiltersComponent, PricingEmptyComponent, PricingGateComponent, PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.schedule.title')">
      <button type="button" class="btn" data-testid="audits.schedule.filters" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('admin.audits.schedule.openFilters') }}</span>
      </button>
    </tohfa-au-header>

    <div class="ck-filter-shell au-block">
      <tohfa-pr-search [placeholder]="t('admin.audits.schedule.searchPlaceholder')" [(value)]="search"></tohfa-pr-search>
      <span class="caption" data-testid="audits.schedule.count">{{ count() }}</span>
      @if (filtered()) {
        <button type="button" class="link-btn" (click)="filters.set(empty)">{{ t('admin.audits.schedule.resetFilter') }}</button>
      }
    </div>

    @if (!list.loaded() || list.error()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t('admin.audits.schedule.empty')"></tohfa-pr-empty>
    }
    <div class="grid-2">
      @for (row of rows(); track row.id) {
        <article class="card" data-testid="audits.schedule.card">
          <button type="button" class="au-open" (click)="nav.go({ view: 'detail', id: row.id, from: 'schedule' })">
            <span class="row-between">
              <span class="name">{{ row.title }}</span>
              <span class="badge {{ toneClass[row.tone] }}">{{ row.statusLabel }}</span>
            </span>
            <span class="caption">{{ row.details }}</span>
          </button>
          @if (row.isViewOnly) {
            <p class="hint">{{ t('admin.audits.schedule.viewOnly') }}</p>
          } @else {
            <div class="au-actions">
              <button type="button" class="btn btn-sm" (click)="nav.go({ view: 'detail', id: row.id, from: 'schedule' })">{{ t('admin.audits.schedule.action.view') }}</button>
              <button type="button" class="btn btn-sm" [disabled]="!canSchedule || !row.isEditable" (click)="nav.go({ view: 'form', id: row.id })">{{ t('admin.audits.schedule.action.edit') }}</button>
              <button type="button" class="btn btn-sm" [disabled]="!canSchedule || !row.isEditable" (click)="nav.go({ view: 'form', id: row.id })">{{ t('admin.audits.schedule.action.reschedule') }}</button>
              <button type="button" class="btn btn-sm btn-danger" data-testid="audits.schedule.cancel" [disabled]="!canSchedule || !row.isCancellable" (click)="askCancel(row.id)">{{ t('admin.audits.schedule.action.cancel') }}</button>
            </div>
          }
        </article>
      }
    </div>
    @if (list.hasMore()) {
      <div class="btn-row"><button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('admin.audits.web.loadMore') }}</button></div>
    }

    @if (filtersOpen()) {
      <tohfa-au-schedule-filters [initial]="filters()" [choices]="choices()" (applied)="apply($event)" (closed)="filtersOpen.set(false)"></tohfa-au-schedule-filters>
    }
    @if (cancelId() !== null) {
      <tohfa-au-reason
        [title]="t('admin.audits.schedule.cancel.title')"
        [placeholder]="t('admin.audits.schedule.cancel.reasonPlaceholder')"
        [confirmLabel]="t('admin.audits.schedule.cancel.confirm')"
        [dismissLabel]="t('admin.audits.schedule.cancel.dismiss')"
        [busy]="cancelling()"
        [failure]="cancelError()"
        (confirmed)="cancel($event)"
        (closed)="cancelId.set(null)"
      ></tohfa-au-reason>
    }
  `,
})
export class AuditsScheduleComponent {
  private readonly api = inject(AuditsService);
  readonly nav = inject(AuditsNav);
  readonly canSchedule = inject(AuditsStore).can(PERM.schedule);
  readonly t = at;
  readonly empty = EMPTY_SCHEDULE_FILTERS;
  readonly toneClass = TONE_CLASS;

  readonly search = signal('');
  readonly filters = signal<ScheduleFilters>(EMPTY_SCHEDULE_FILTERS);
  readonly filtersOpen = signal(false);
  readonly choices = signal<FilterChoices>({ farmers: [], zones: [] });
  readonly list = new PagedList<AuditSummaryDto>();

  readonly filtered = computed(() => isAnyFilterActive(this.filters()));
  readonly rows = computed(() => {
    const min = parseScoreBound(this.filters().minScore);
    const max = parseScoreBound(this.filters().maxScore);
    const now = new Date();
    return this.list
      .items()
      .filter((a) => matchesSearch(a, this.search()) && withinScore(a, min, max))
      .map((a) => toScheduleRow(a, now));
  });
  readonly count = computed(() => countText(this.rows().length));

  readonly cancelId = signal<string | null>(null);
  readonly cancelling = signal(false);
  readonly cancelError = signal<string | null>(null);

  constructor() {
    effect(
      () => {
        const query = toListFilters(this.filters());
        untracked(() => this.list.load((cursor) => this.api.list({ ...query, cursor })));
      },
      { allowSignalWrites: true },
    );
    effect(
      () => {
        const items = this.list.items();
        untracked(() => this.choices.update((seen) => mergeOptions(seen, items)));
      },
      { allowSignalWrites: true },
    );
  }

  apply(filters: ScheduleFilters): void {
    this.filters.set(filters);
    this.filtersOpen.set(false);
  }

  askCancel(id: string): void {
    this.cancelError.set(null);
    this.cancelId.set(id);
  }

  async cancel(reason: string): Promise<void> {
    const id = this.cancelId();
    if (id === null || this.cancelling()) return;
    this.cancelling.set(true);
    this.cancelError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id, reason));
      this.cancelId.set(null);
      this.list.reload();
    } catch (err) {
      this.cancelError.set(produceErrorText(err));
    } finally {
      this.cancelling.set(false);
    }
  }
}
