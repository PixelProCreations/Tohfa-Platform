/** System Alerts (mobile SystemAlertsScreen), and its Configure Alert Thresholds form, which has no endpoint. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PagedList } from '../pricing/pricing.resource';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ALERT_LEVELS, alertCounts, alertsOf, toAlertRow, type AlertFilter, type AlertLevel } from './reports-alerts.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { ReportsNav } from './reports.nav';
import { ReportsService } from './reports.service';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';
import type { AlertDto } from './reports.types';

const NONE: ReadonlySet<string> = new Set();

@Component({
  selector: 'tohfa-rp-alerts',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.alerts.title')" [subtitle]="t('reports.web.alerts.subtitle')">
      <button type="button" class="btn" data-testid="reports.alerts.configure" (click)="nav.go({ view: 'alert-thresholds' })">{{ t('reports.web.thresholds.title') }}</button>
    </tohfa-rp-header>
    @if (!alerts.complete()) {
      <tohfa-pr-gate [ready]="false" [error]="alerts.error()" (retry)="alerts.reload()"></tohfa-pr-gate>
    } @else {
      <div class="pc-stats">
        @for (level of levels; track level) {
          <button type="button" class="pc-stat fin-kpi" [class.rp-selected]="filter() === level" [attr.aria-pressed]="filter() === level" [attr.data-testid]="'reports.alerts.' + level" (click)="toggle(level)">
            <span class="pc-stat-body">
              <span class="pc-stat-value" [attr.data-level]="level">{{ counts()[level] }}</span>
              <span class="pc-stat-label">{{ levelText(level) }}</span>
            </span>
          </button>
        }
      </div>
      <div class="pc-cards">
        @for (row of rows(); track row.key) {
          <article class="card rp-alert" [attr.data-level]="row.level" data-testid="reports.alert">
            <span class="material-symbols-outlined" aria-hidden="true">{{ row.icon }}</span>
            <div class="spacer">
              <h2 class="name pc-flush">{{ row.title }}</h2>
              <p class="caption pc-flush">{{ row.text }}</p>
            </div>
            <button type="button" class="btn btn-sm" data-testid="reports.alert.dismiss" [disabled]="sending().has(row.key)" [attr.aria-label]="t('reports.web.alerts.dismiss', { title: row.title })" (click)="dismiss(row.key)">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </article>
        }
      </div>
      @if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('reports.systemAlerts.empty.title')" [body]="filter() === 'all' ? t('reports.systemAlerts.empty.message') : null"></tohfa-pr-empty>
      }
    }
  `,
})
export class ReportsAlertsComponent {
  private readonly api = inject(ReportsService);
  private readonly store = inject(ReportsStore);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(ReportsNav);
  readonly t = rt;
  readonly levels = ALERT_LEVELS;

  /** Every page: the three counts are of the whole list. */
  readonly alerts = new PagedList<AlertDto>(true);
  readonly filter = signal<AlertFilter>('all');
  readonly sending = signal(NONE);
  private readonly dismissed = signal(NONE);
  private readonly all = computed(() => this.alerts.items().map((alert) => toAlertRow(alert, (id) => this.store.warehouseName(id))));
  readonly counts = computed(() => alertCounts(this.all(), this.dismissed()));
  readonly rows = computed(() => alertsOf(this.all(), this.filter(), this.dismissed()));

  constructor() {
    this.store.loadWarehouses();
    this.alerts.load((cursor) => this.api.alerts(cursor));
  }

  levelText(level: AlertLevel): string {
    return rt(`reports.web.alerts.${level}`);
  }

  toggle(level: AlertLevel): void {
    this.filter.update((current) => (current === level ? 'all' : level));
  }

  async dismiss(key: string): Promise<void> {
    if (this.sending().has(key)) return;
    this.sending.update((keys) => new Set([...keys, key]));
    try {
      await firstValueFrom(this.api.dismissAlert(key));
      this.dismissed.update((keys) => new Set([...keys, key]));
    } catch {
      this.dialogs.notice(rt('wiringReports.alerts.dismissFailedTitle'), rt('wiringReports.alerts.dismissFailedBody'), 'error');
    } finally {
      this.sending.update((keys) => new Set([...keys].filter((k) => k !== key)));
    }
  }
}

/** Mobile lets the four values be typed into a form that cannot save them; here they are drawn disabled, without a value. */
@Component({
  selector: 'tohfa-rp-alert-thresholds',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.thresholds.title')" [subtitle]="t('reports.web.thresholds.subtitle')"></tohfa-rp-header>
    <section class="card">
      <p class="ck-note ck-note-unavailable" role="status">{{ t('wiringReports.alerts.thresholdsUnavailable') }}</p>
      <div class="pc-form-grid">
        @for (label of fields; track label) {
          <label class="field">
            <span class="label">{{ label }}</span>
            <input class="input" disabled [value]="t('reports.web.noValue')" />
          </label>
        }
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" disabled data-testid="reports.thresholds.save">{{ t('reports.web.thresholds.save') }}</button>
      </div>
    </section>
  `,
})
export class ReportsAlertThresholdsComponent {
  readonly t = rt;
  readonly fields = [rt('reports.web.thresholds.stock'), rt('reports.web.thresholds.audit'), rt('reports.web.thresholds.certification'), rt('reports.web.thresholds.offer')];
}
