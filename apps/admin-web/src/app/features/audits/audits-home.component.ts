/** Audit Management home (mobile AuditManagementScreen): 6 figures, the month calendar, the day's audits, 4 quick actions. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { PricingEmptyComponent, PricingGateComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { Resource } from '../produce/produce.resource';
import {
  LIVE_STATUSES,
  TONE_CLASS,
  auditBadge,
  auditKpiTiles,
  auditRowDetails,
  auditRowTitle,
  auditsOnDay,
  dayHeading,
  dayMarkers,
  istToday,
  monthCells,
  monthRange,
  monthTitle,
  shiftMonth,
  type CalendarMonth,
} from './audits-calendar.logic';
import { AuditsHeaderComponent } from './audits-parts.component';
import { PERM, type AuditView } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at, type AuditsStringKey } from './audits.strings';
import type { AuditComplianceSummaryDto, AuditSummaryDto } from './audits.types';

/** The largest page the API gives; every page of the month is read, because the markers must cover all of it. */
const PAGE_LIMIT = 100;

const WEEKDAYS: readonly AuditsStringKey[] = [
  'admin.audits.management.weekday.0',
  'admin.audits.management.weekday.1',
  'admin.audits.management.weekday.2',
  'admin.audits.management.weekday.3',
  'admin.audits.management.weekday.4',
  'admin.audits.management.weekday.5',
  'admin.audits.management.weekday.6',
];

const QUICK_ACTIONS: readonly { view: AuditView; label: AuditsStringKey; icon: string; code: string }[] = [
  { view: 'schedule', label: 'admin.audits.management.quick.schedule', icon: 'calendar_month', code: PERM.view },
  { view: 'history', label: 'admin.audits.management.quick.history', icon: 'history', code: PERM.view },
  { view: 'generate-report', label: 'admin.audits.management.quick.generateReport', icon: 'description', code: PERM.report },
  { view: 'report-history', label: 'admin.audits.management.quick.reportHistory', icon: 'history', code: PERM.view },
];

@Component({
  selector: 'tohfa-au-home',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingEmptyComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', '../produce/produce-calendar.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.management.header.title')" [subtitle]="t('admin.audits.management.header.subtitle')"></tohfa-au-header>

    <div class="ck-stat-grid">
      @for (tile of tiles(); track tile.id) {
        <div class="ck-stat {{ tile.tone }}" [attr.data-testid]="'audits.kpi.' + tile.id">
          <div class="ck-stat-meta">
            <p class="ck-stat-value">{{ tile.value }}</p>
            <p class="ck-stat-label">{{ t(tile.label) }}</p>
          </div>
          <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ tile.icon }}</span></span>
        </div>
      }
    </div>
    @if (compliance.error() && !compliance.data()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="compliance.error()" (retry)="compliance.reload()"></tohfa-pr-gate>
    }

    <div class="au-split">
      <section class="card">
        <div class="row-between au-block">
          <div class="cal-nav">
            <button type="button" class="pc-icon-btn" [attr.aria-label]="t('admin.audits.management.calendar.prevMonth')" (click)="changeMonth(-1)">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            </button>
            <span class="cal-month-label" aria-live="polite">{{ title() }}</span>
            <button type="button" class="pc-icon-btn" [attr.aria-label]="t('admin.audits.management.calendar.nextMonth')" (click)="changeMonth(1)">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        </div>
        <div class="cal-grid">
          @for (day of weekdays; track $index) {
            <span class="cal-weekday" aria-hidden="true">{{ t(day) }}</span>
          }
          @for (day of cells(); track $index) {
            @if (day === null) {
              <span class="cal-empty"></span>
            } @else {
              <button
                type="button"
                class="cal-day"
                [attr.data-selected]="day === selectedDay()"
                [attr.aria-pressed]="day === selectedDay()"
                [attr.aria-label]="heading(day)"
                (click)="selectedDay.set(day)"
              >
                <span class="cal-day-num">{{ day }}</span>
                <span class="cal-dots">
                  @if (markers()[day]?.completed) {
                    <span class="cal-dot au-dot-completed"></span>
                  } @else {
                    @if (markers()[day]?.inProgress) {
                      <span class="cal-dot au-dot-progress"></span>
                    }
                    @if (markers()[day]?.scheduled || day === selectedDay()) {
                      <span class="cal-dot au-dot-scheduled"></span>
                    }
                  }
                </span>
              </button>
            }
          }
        </div>
        <div class="cal-legend">
          <span><span class="cal-dot au-dot-scheduled"></span>{{ t('admin.audits.management.badge.scheduled') }}</span>
          <span><span class="cal-dot au-dot-progress"></span>{{ t('admin.audits.management.badge.inProgress') }}</span>
          <span><span class="cal-dot au-dot-completed"></span>{{ t('admin.audits.management.badge.completed') }}</span>
        </div>
      </section>

      <section class="ck-panel">
        <div class="ck-panel-head"><h2>{{ heading(selectedDay()) }}</h2></div>
        <div class="ck-panel-body" data-testid="audits.day">
          @for (row of rows(); track row.id) {
            <button type="button" class="click-row" (click)="nav.go({ view: 'detail', id: row.id })">
              <span class="ck-row-main">
                <span class="name">{{ row.title }}</span>
                <span class="caption">{{ row.details }}</span>
              </span>
              <span class="badge {{ row.badgeClass }}">{{ row.badge }}</span>
            </button>
          } @empty {
            @if (audits.loaded() && !audits.error()) {
              <tohfa-pr-empty [title]="t('admin.audits.management.day.empty')"></tohfa-pr-empty>
            } @else {
              <tohfa-pr-gate [ready]="false" [error]="audits.error()" (retry)="audits.reload()"></tohfa-pr-gate>
            }
          }
        </div>
      </section>
    </div>

    <h2 class="section-title">{{ t('admin.audits.management.quick.title') }}</h2>
    <div class="au-tiles">
      @for (action of quickActions; track action.view) {
        <button type="button" class="au-tile" [attr.data-testid]="'audits.quick.' + action.view" [disabled]="!can(action.code)" (click)="nav.go({ view: action.view })">
          <span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span>
          <span>{{ t(action.label) }}</span>
        </button>
      }
    </div>
  `,
})
export class AuditsHomeComponent {
  private readonly api = inject(AuditsService);
  readonly nav = inject(AuditsNav);
  readonly can = inject(AuditsStore).can;
  readonly t = at;
  readonly weekdays = WEEKDAYS;
  readonly quickActions = QUICK_ACTIONS;

  private readonly now = new Date();
  readonly month = signal<CalendarMonth>(istToday(this.now));
  readonly selectedDay = signal(istToday(this.now).day);

  readonly compliance = new Resource<AuditComplianceSummaryDto>();
  readonly audits = new PagedList<AuditSummaryDto>(true);

  readonly tiles = computed(() => auditKpiTiles(this.compliance.data()?.counts));
  readonly title = computed(() => monthTitle(this.month()));
  readonly cells = computed(() => monthCells(this.month()));
  readonly markers = computed(() => dayMarkers(this.audits.items(), this.month()));
  readonly rows = computed(() =>
    auditsOnDay(this.audits.items(), { ...this.month(), day: this.selectedDay() }).map((a) => {
      const badge = auditBadge(a, this.now);
      return { id: a.id, title: auditRowTitle(a), details: auditRowDetails(a), badge: badge.label, badgeClass: TONE_CLASS[badge.tone] };
    }),
  );

  constructor() {
    this.compliance.load('compliance', () => this.api.compliance());
    effect(
      () => {
        const range = monthRange(this.month());
        untracked(() =>
          this.audits.load((cursor) => this.api.list({ status: LIVE_STATUSES, ...range, sort: 'scheduledFor', limit: PAGE_LIMIT, cursor })),
        );
      },
      { allowSignalWrites: true },
    );
  }

  heading(day: number): string {
    return dayHeading({ ...this.month(), day });
  }

  changeMonth(delta: number): void {
    this.month.update((m) => shiftMonth(m, delta));
    this.selectedDay.set(1);
  }
}
