/**
 * Operating Information (route `/warehouses/:id/operating`, design "Operating Information").
 *
 * Reached from the Warehouse Profile's section tiles. Read-only; guarded by GET /warehouses/{id}'s
 * own `warehouse.own.view`.
 *
 * DATA IS MOCKED (warehouse-view.mock.ts via WarehouseViewService), by request, with the design's
 * values:
 * - Warehouse Status and Operating Hours: `warehouse()` (`isActive`, `operatingHours` in the BR-80
 *   shape; a stored value in any other shape is reported as "not set", never guessed at).
 * - Today, notes, services, fulfilment, daily capacity, special days: `operating()`, which has no
 *   endpoint yet. Live, "today" is `weekdayInKolkata(new Date())`.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  WEEKDAYS,
  formatClock,
  formatDayMonth,
  parseOperatingHours,
  type DayHours,
  type WeekdayKey,
} from './warehouse-view.logic';
import {
  WarehouseViewService,
  type WarehouseDetail,
  type WarehouseOperatingView,
} from './warehouse-view.service';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';

interface HoursRow {
  key: WeekdayKey;
  label: string;
  hours: string;
  closed: boolean;
  today: boolean;
}

@Component({
  selector: 'tohfa-warehouse-operating',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
      }
      .status-tiles {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12);
      }
      .status-tile {
        padding: var(--space-12) var(--space-14);
        border-radius: var(--r-md);
        border: 1px solid transparent;
      }
      .status-tile .label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .status-tile .value {
        display: flex;
        align-items: center;
        gap: var(--space-6);
        margin-top: var(--space-6);
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .status-tile.ok {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
        color: var(--ok);
      }
      .status-tile.off {
        background: var(--neutral-status-bg);
        border-color: var(--neutral-status-bd);
        color: var(--neutral-status);
      }
      .status-tile.ok .value::before,
      .status-tile.off .value::before {
        content: '';
        width: var(--space-6);
        height: var(--space-6);
        border-radius: var(--r-circle);
        background: currentColor;
      }
      .status-tile.today {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber-border);
        color: var(--tohfa-brown);
      }
      .hours {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .hours li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
        padding: var(--space-10) var(--space-12);
        border-bottom: var(--border-divider);
        font-size: var(--fs-dense);
      }
      .hours li:last-child {
        border-bottom: none;
      }
      .hours .day {
        font-weight: var(--fw-bold);
      }
      .hours .time {
        color: var(--tohfa-slate);
      }
      .hours .closed {
        color: var(--err);
        font-weight: var(--fw-bold);
      }
      .hours li.today {
        margin: var(--space-4) 0;
        border-radius: var(--r-md);
        border-bottom: none;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .hours li.today .time {
        color: var(--tohfa-brown);
        font-weight: var(--fw-semi);
      }
      .fulfil {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-10);
        margin: 0;
      }
      .fulfil dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .fulfil dt {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }

      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-6) var(--space-10);
        border-radius: var(--r-sm);
        background: var(--ok-bg);
        border: 1px solid var(--ok-bd);
        color: var(--ok);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .chip .icon {
        font-size: var(--icon-row-action);
      }
      .rows {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .rows li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
        padding: var(--space-10) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-dense);
      }
      .rows li:last-child {
        border-bottom: none;
      }
      .rows .label {
        color: var(--tohfa-slate);
      }
      .rows .value,
      .rows .day {
        font-weight: var(--fw-bold);
      }
      .notes {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      @media (max-width: 1200px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <a class="back" [routerLink]="['/warehouses', id]">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_PROFILE }}
    </a>

    <header class="page-head">
      <div class="head-title">
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">settings_suggest</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.OPERATING_TITLE }}</h1>
          <p class="page-subtitle">{{ S.OPERATING_SUBTITLE }}</p>
        </div>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="loading()" role="status">{{ S.LOADING }}</p>
    <div class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">
      {{ S.LOAD_ERROR }}
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="load()">{{ S.RETRY }}</button>
    </div>

    <div class="grid" *ngIf="warehouse() as w">
      <div class="col">
        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.STATUS_TITLE }}</span>
          </h2>
          <div class="card-body status-tiles">
            <div class="status-tile" [ngClass]="w.isActive ? 'ok' : 'off'">
              <span class="label">{{ S.WAREHOUSE_STATUS }}</span>
              <span class="value">{{ w.isActive ? S.OPERATIONAL : S.NOT_OPERATIONAL }}</span>
            </div>
            <div class="status-tile today">
              <span class="label">{{ S.TODAY }}</span>
              <span class="value">{{ todayText() }}</span>
            </div>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">schedule</span>{{ S.HOURS_TITLE }}</span>
          </h2>
          <div class="card-body">
            <ul class="hours" *ngIf="hoursRows() as rows; else noHours">
              <li *ngFor="let r of rows" [class.today]="r.today" [attr.aria-current]="r.today ? 'date' : null">
                <span class="day">{{ r.today ? S.todayLabel(r.label) : r.label }}</span>
                <span [ngClass]="r.closed ? 'closed' : 'time'">{{ r.hours }}</span>
              </li>
            </ul>
            <ng-template #noHours><p class="empty">{{ S.HOURS_EMPTY }}</p></ng-template>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.NOTES_TITLE }}</span>
          </h2>
          <div class="card-body">
            <p class="notes" *ngIf="ops()?.notes as notes; else noNotes">{{ notes }}</p>
            <ng-template #noNotes><p class="empty">{{ S.NOTES_EMPTY }}</p></ng-template>
          </div>
        </section>
      </div>

      <div class="col">
        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.SERVICES_TITLE }}</span>
          </h2>
          <div class="card-body">
            <ul class="chips" *ngIf="ops()?.services?.length; else noServices">
              <li class="chip" *ngFor="let svc of ops()?.services">
                <span class="material-symbols-outlined icon" aria-hidden="true">check</span>{{ svc }}
              </li>
            </ul>
            <ng-template #noServices><p class="empty">{{ S.SERVICES_EMPTY }}</p></ng-template>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">local_shipping</span>{{ S.FULFILLMENT_TITLE }}</span>
          </h2>
          <div class="card-body">
            <dl class="fulfil">
              <div *ngFor="let f of ops()?.fulfillment">
                <dt>{{ f.label }}</dt>
                <dd [ngClass]="f.available ? 'ok-text' : 'err-text'">{{ f.available ? S.AVAILABLE : S.NOT_AVAILABLE }}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">bar_chart</span>{{ S.CAPACITY_TITLE }}</span>
          </h2>
          <div class="card-body">
            <ul class="rows" *ngIf="ops()?.dailyCapacity?.length; else noCapacity">
              <li *ngFor="let c of ops()?.dailyCapacity">
                <span class="label">{{ c.label }}</span><span class="value">{{ c.value }}</span>
              </li>
            </ul>
            <ng-template #noCapacity><p class="empty">{{ S.CAPACITY_EMPTY }}</p></ng-template>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">event</span>{{ S.SPECIAL_DAYS_TITLE }}</span>
          </h2>
          <div class="card-body">
            <ul class="rows" *ngIf="ops()?.specialDays?.length; else noDays">
              <li *ngFor="let d of ops()?.specialDays">
                <span class="day">{{ dayMonth(d.date) }}</span>
                <span class="value" [ngClass]="d.closed ? 'err-text' : 'ok-text'">{{ d.closed ? S.CLOSED : S.OPEN }}</span>
              </li>
            </ul>
            <ng-template #noDays><p class="empty">{{ S.SPECIAL_DAYS_EMPTY }}</p></ng-template>
          </div>
        </section>
      </div>
    </div>
  `,
})
export class WarehouseOperatingComponent implements OnInit {
  private readonly service = inject(WarehouseViewService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  readonly warehouse = signal<WarehouseDetail | null>(null);
  readonly ops = signal<WarehouseOperatingView | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  private readonly week = computed(() => parseOperatingHours(this.warehouse()?.operatingHours));
  private readonly today = computed((): WeekdayKey | null => this.ops()?.today ?? null);

  readonly hoursRows = computed((): HoursRow[] | null => {
    const week = this.week();
    if (week === null) return null;
    return WEEKDAYS.map((key) => ({
      key,
      label: S.WEEKDAY[key],
      hours: this.hoursText(week[key]),
      closed: week[key].closed,
      today: key === this.today(),
    }));
  });

  readonly todayText = computed(() => {
    const week = this.week();
    const today = this.today();
    if (week === null || today === null) return S.HOURS_NOT_SET;
    const day = week[today];
    return day.closed ? S.CLOSED : S.openToday(this.hoursText(day));
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({ warehouse: this.service.warehouse(this.id), ops: this.service.operating(this.id) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ warehouse, ops }) => {
          this.warehouse.set(warehouse);
          this.ops.set(ops);
          this.loading.set(false);
        },
        error: () => {
          this.warehouse.set(null);
          this.ops.set(null);
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  dayMonth(date: string): string {
    return formatDayMonth(date) ?? S.DASH;
  }

  private hoursText(day: DayHours): string {
    return day.closed ? S.CLOSED : S.range(formatClock(day.open, S.CLOCK), formatClock(day.close, S.CLOCK));
  }
}
