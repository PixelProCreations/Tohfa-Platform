/**
 * Crop & Produce Calendar: the month grid, its overview, the search and filters (they narrow every figure on the page)
 * and the quick actions. Mirrors the mobile ProduceCalendarView (origin/Dev). GET /admin/produce/{calendar, records,
 * filter-options}; clicking a day opens the day popup. "Records needing an update" has no rule, and says so.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceCalendarFiltersComponent, type CalendarFilterChoice } from './produce-calendar-filters.component';
import { ProduceDayModalComponent } from './produce-day-modal.component';
import { ProduceDialogs } from './produce-dialogs';
import { ProduceHeaderComponent } from './produce-parts.component';
import { calendarOverview } from './produce-records.logic';
import { canOpenFarmData, type ProduceView } from './produce-views.logic';
import {
  countText,
  dayMarks,
  dayParam,
  longMonthName,
  monthCells,
  monthParam,
  shiftMonth,
  todayInIndia,
  yearMonthOf,
  type DayMarks,
} from './produce.logic';
import { ProduceNav } from './produce.nav';
import { Resource, debouncedSearch, inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import type { ProduceCalendarDto, ProduceFilters, ProduceRecordListPage } from './produce.types';

interface DayCell {
  day: number;
  iso: string;
  marks: DayMarks;
  today: boolean;
  label: string;
}

const MARKS: readonly { mark: keyof DayMarks; label: ProduceStringKey }[] = [
  { mark: 'planting', label: 'produce.legend.planting' },
  { mark: 'growthStage', label: 'produce.legend.growthStage' },
  { mark: 'harvest', label: 'produce.event.HARVEST' },
  { mark: 'activity', label: 'produce.legend.activity' },
];

@Component({
  selector: 'tohfa-produce-calendar',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceDayModalComponent, ProduceCalendarFiltersComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css', './produce-calendar.css'],
  template: `
    <tohfa-produce-header [title]="title" [subtitle]="subtitle()" icon="calendar_month"></tohfa-produce-header>

    <div class="ck-toolbar-card">
      <label class="ck-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input class="input" type="search" [placeholder]="t('produce.calendar.searchPlaceholder')"
          [attr.aria-label]="t('produce.calendar.searchPlaceholder')" [value]="search()" (input)="search.set(val($event))" />
      </label>
      <button type="button" class="btn" [class.active]="hasFilters()" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ t('produce.filters.title') }}
      </button>
    </div>

    <div class="ck-detail-grid">
      <section class="ck-panel" [attr.aria-label]="monthTitle()">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span>{{ monthTitle() }}</span>
          </h2>
          <div class="cal-nav">
            <button type="button" class="btn pc-icon-btn" [attr.aria-label]="t('produce.calendar.previousMonth')" (click)="goMonth(-1)">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            </button>
            <span class="cal-month-label" aria-live="polite">{{ monthTitle() }}</span>
            <button type="button" class="btn pc-icon-btn" [attr.aria-label]="t('produce.calendar.nextMonth')" (click)="goMonth(1)">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        </div>
        <div class="ck-panel-body">
          @if (calendar.error() && !calendar.data()) {
            <p class="ck-note ck-note-error" role="alert">
              {{ t('async.error.title') }} <button type="button" class="link-btn" (click)="calendar.reload()">{{ t('async.retry') }}</button>
            </p>
          }
          <div class="cal-grid" aria-hidden="true">
            @for (key of weekdays; track key) {
              <span class="cal-weekday">{{ t(key) }}</span>
            }
          </div>
          <div class="cal-grid">
            @for (cell of cells(); track $index) {
              @if (cell) {
                <button type="button" class="cal-day" [attr.data-selected]="cell.day === selectedDay()" [attr.data-today]="cell.today"
                  [attr.aria-label]="cell.label" [attr.aria-current]="cell.today ? 'date' : null" (click)="openDay(cell.day)">
                  <span class="cal-day-num">{{ cell.day }}</span>
                  <span class="cal-dots" aria-hidden="true">
                    @for (m of marks; track m.mark) {
                      @if (cell.marks[m.mark]) {
                        <span class="cal-dot" [attr.data-mark]="m.mark"></span>
                      }
                    }
                  </span>
                </button>
              } @else {
                <span class="cal-empty"></span>
              }
            }
          </div>
          <ul class="cal-legend">
            <li><span class="cal-dot" data-mark="planting"></span>{{ t('produce.legend.planting') }}</li>
            <li><span class="cal-dot" data-mark="growthStage"></span>{{ t('produce.legend.growthStage') }}</li>
            <li><span class="cal-dot ring"></span>{{ t('produce.legend.expectedHarvest') }}</li>
            <li><span class="cal-dot" data-mark="harvest"></span>{{ t('produce.legend.pastHarvest') }}</li>
            <li><span class="cal-dot" data-mark="activity"></span>{{ t('produce.legend.activity') }}</li>
          </ul>
          <p class="hint pc-flush">{{ t('produce.calendar.footnote') }}</p>
        </div>
      </section>

      <div class="stack">
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2>
              <span class="material-symbols-outlined" aria-hidden="true">insights</span>
              <span>{{ t('produce.overview.title') }}</span>
            </h2>
          </div>
          <div class="ck-panel-body">
            @for (row of overview(); track row.label) {
              <div class="kv"><span class="kv-label">{{ t(row.label) }}</span><span class="kv-value">{{ row.value }}</span></div>
            }
          </div>
        </section>
        <section class="ck-panel">
          <div class="ck-panel-head">
            <h2>
              <span class="material-symbols-outlined" aria-hidden="true">bolt</span>
              <span>{{ t('produce.quick.title') }}</span>
            </h2>
          </div>
          <div class="ck-panel-body">
            <div class="cal-quick">
              @for (q of quick; track q.view) {
                <button type="button" class="cal-quick-btn" (click)="openQuick(q.view)">
                  <span class="cal-quick-left">
                    <span class="cal-quick-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ q.icon }}</span></span>
                    <span>{{ t(q.label) }}</span>
                  </span>
                  <span class="material-symbols-outlined cal-quick-arrow" aria-hidden="true">chevron_right</span>
                </button>
              }
            </div>
          </div>
        </section>
      </div>
    </div>

    @if (dayOpen()) {
      <tohfa-produce-day-modal [date]="selectedIso()" [filters]="filters()" [records]="records.data()?.items ?? []" (closed)="dayOpen.set(false)">
      </tohfa-produce-day-modal>
    }
    @if (filtersOpen()) {
      <tohfa-produce-calendar-filters [applied]="choice()" (applyFilters)="apply($event)" (closed)="filtersOpen.set(false)">
      </tohfa-produce-calendar-filters>
    }
  `,
})
export class ProduceCalendarComponent {
  private readonly api = inject(ProduceService);
  private readonly store = inject(ProduceStore);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly nav = inject(ProduceNav);

  readonly t = pt;
  readonly val = inputValue;
  readonly marks = MARKS;
  readonly weekdays: readonly ProduceStringKey[] = [
    'produce.weekday.mon', 'produce.weekday.tue', 'produce.weekday.wed', 'produce.weekday.thu', 'produce.weekday.fri', 'produce.weekday.sat',
    'produce.weekday.sun',
  ];
  readonly quick: readonly { view: ProduceView; label: ProduceStringKey; icon: string }[] = [
    { view: 'breakdown', label: 'produce.quick.zoneBreakdown', icon: 'grid_view' },
    { view: 'forecast', label: 'produce.quick.harvestForecast', icon: 'trending_up' },
    { view: 'history', label: 'produce.quick.cropHistory', icon: 'history' },
    { view: 'farm_data', label: 'produce.quick.cropData', icon: 'database' },
  ];

  private readonly today = todayInIndia();
  private readonly farmData = canOpenFarmData(this.store.can);
  readonly title = pt(this.farmData ? 'produce.calendar.titleSuperAdmin' : 'produce.calendar.title');

  private readonly month = signal(yearMonthOf(this.today));
  readonly selectedDay = signal(Number(this.today.slice(8, 10)));
  readonly dayOpen = signal(false);
  readonly filtersOpen = signal(false);
  readonly search = signal('');
  private readonly q = debouncedSearch(this.search);
  readonly choice = signal<CalendarFilterChoice>({ farmer: null, zoneId: '', cropId: '' });

  readonly filters = computed<ProduceFilters>(() => {
    const c = this.choice();
    return { farmerId: c.farmer?.id, zoneId: c.zoneId, cropId: c.cropId, q: this.q() };
  });
  readonly hasFilters = computed(() => {
    const c = this.choice();
    return c.farmer !== null || c.zoneId !== '' || c.cropId !== '';
  });
  readonly selectedIso = computed(() => dayParam(this.month(), this.selectedDay()));
  readonly monthTitle = computed(() => `${longMonthName(this.month().month)} ${this.month().year}`);

  readonly calendar = new Resource<ProduceCalendarDto>();
  readonly records = new Resource<ProduceRecordListPage>();
  private readonly total = computed(() => countText(this.records.data()?.page.total));

  readonly subtitle = computed(() => pt('produce.calendar.subtitle', { month: this.monthTitle(), count: this.total() }));
  readonly overview = computed<{ label: ProduceStringKey; value: string }[]>(() => {
    const o = calendarOverview(this.records.data()?.items ?? [], monthParam(this.month()));
    return [
      { label: 'produce.overview.recordsInView', value: this.total() },
      { label: 'produce.overview.expectedHarvests', value: countText(o.expectedHarvests) },
      { label: 'produce.overview.missingPlanting', value: countText(o.missingPlanting) },
      { label: 'produce.overview.needingUpdate', value: pt('produce.overview.ruleNotDefined') },
    ];
  });

  readonly cells = computed<(DayCell | null)[]>(() => {
    const ym = this.month();
    const data = this.calendar.data();
    return monthCells(ym).map((day) => {
      if (day === null) return null;
      const iso = dayParam(ym, day);
      const marks = dayMarks(data, iso);
      const names = MARKS.filter((m) => marks[m.mark]).map((m) => pt(m.label));
      const date = `${day} ${this.monthTitle()}`;
      return { day, iso, marks, today: iso === this.today, label: names.length === 0 ? date : pt('pc.weekday.long', { day: date, marks: names.join(', ') }) };
    });
  });

  constructor() {
    effect(
      () => {
        const month = monthParam(this.month());
        const filters = this.filters();
        this.calendar.load(JSON.stringify([month, filters]), () => this.api.calendar(month, filters));
      },
      { allowSignalWrites: true },
    );
    effect(
      () => {
        const filters = this.filters();
        this.records.load(JSON.stringify(filters), () => this.api.records(filters));
      },
      { allowSignalWrites: true },
    );
  }

  goMonth(delta: number): void {
    this.month.update((m) => shiftMonth(m, delta));
    this.selectedDay.set(1);
  }

  openDay(day: number): void {
    this.selectedDay.set(day);
    this.dayOpen.set(true);
  }

  apply(choice: CalendarFilterChoice): void {
    this.choice.set(choice);
    this.filtersOpen.set(false);
  }

  openQuick(view: ProduceView): void {
    if (view === 'farm_data' && !this.farmData) {
      this.dialogs.notice(pt('produce.permissionDenied.title'), pt('produce.permissionDenied.cropData'));
      return;
    }
    this.nav.go({ view });
  }
}
