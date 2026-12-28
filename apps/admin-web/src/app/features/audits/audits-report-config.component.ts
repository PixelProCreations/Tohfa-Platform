/**
 * Report Configuration (mobile AuditReportsTierConfigScreen). Only the tiers come from the API. No endpoint runs a
 * configured report, so Export Report only opens the report history, and the choices are kept nowhere (mobile).
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { Resource } from '../produce/produce.resource';
import { NO_VALUE } from './audits-dates.logic';
import { AuditsHeaderComponent } from './audits-parts.component';
import { tierOptions } from './audits-reports.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at, type AuditsStringKey } from './audits.strings';
import type { TierThresholdsDto } from './audits.types';

interface Field {
  label: AuditsStringKey;
  options: readonly string[];
}

const NONE = [NO_VALUE];

const BEFORE_DATES: readonly Field[] = [
  {
    label: 'admin.audits.reportConfig.reportType',
    options: [
      at('admin.audits.reportConfig.reportType.summary'),
      at('admin.audits.reportConfig.reportType.farmer'),
      at('admin.audits.reportConfig.reportType.quarterly'),
      at('admin.audits.reportConfig.reportType.findings'),
      at('admin.audits.reportConfig.reportType.corrective'),
    ],
  },
  {
    label: 'admin.audits.reportConfig.auditType',
    options: [
      at('admin.audits.schedule.filters.all'),
      at('admin.audits.management.type.INTERNAL'),
      at('admin.audits.management.type.EXTERNAL'),
      at('admin.audits.dashSchedule.cert.pgsOrganic'),
    ],
  },
];

const AFTER_DATES: readonly Field[] = [
  { label: 'admin.audits.schedule.filters.farmer', options: NONE },
  { label: 'admin.audits.reportConfig.farmZone', options: NONE },
  { label: 'admin.audits.dashSchedule.field.auditor', options: NONE },
  { label: 'admin.audits.reportConfig.auditStatus', options: NONE },
  { label: 'admin.audits.reportConfig.redFlagStatus', options: NONE },
];

const EXPORT_TYPES: readonly AuditsStringKey[] = [
  'admin.audits.schedule.filters.all',
  'admin.audits.reportConfig.export.csv',
  'admin.audits.reportConfig.export.pdf',
  'admin.audits.reportConfig.export.excel',
];

@Component({
  selector: 'tohfa-au-report-config',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.reportConfig.title')"></tohfa-au-header>
    <h2 class="section-title">{{ t('admin.audits.reportConfig.filters') }}</h2>
    <section class="card">
      <div class="pc-form-grid">
        @for (f of beforeDates; track f.label) {
          <label class="field">
            <span class="label">{{ t(f.label) }}</span>
            <select class="select">
              <option>{{ t('admin.audits.tierConfig.select') }}</option>
              @for (o of f.options; track o) {
                <option>{{ o }}</option>
              }
            </select>
          </label>
        }
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.dateFrom') }}</span>
          <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" />
        </label>
        <label class="field">
          <span class="label">{{ t('admin.audits.schedule.filters.dateTo') }}</span>
          <input class="input" [placeholder]="t('admin.audits.reportConfig.datePlaceholder')" />
        </label>
        @for (f of afterDates; track f.label) {
          <label class="field">
            <span class="label">{{ t(f.label) }}</span>
            <select class="select">
              <option>{{ t('admin.audits.tierConfig.select') }}</option>
              @for (o of f.options; track o) {
                <option>{{ o }}</option>
              }
            </select>
          </label>
        }
        <label class="field">
          <span class="label">{{ t('admin.audits.reportConfig.exportType') }}</span>
          <select class="select">
            @for (key of exportTypes; track key) {
              <option>{{ t(key) }}</option>
            }
          </select>
        </label>
        @if (tiers().length > 0) {
          <label class="field">
            <span class="label">{{ t('admin.audits.tierConfig.field.tier') }}</span>
            <select class="select" data-testid="audits.config.tier">
              <option>{{ t('admin.audits.tierConfig.select') }}</option>
              @for (o of tiers(); track $index) {
                <option>{{ o }}</option>
              }
            </select>
          </label>
        }
      </div>
      <p class="hint">{{ t('admin.audits.reportConfig.formats') }}</p>
      @if (thresholds.error()) {
        <tohfa-pr-gate [ready]="false" [error]="thresholds.error()" (retry)="thresholds.reload()"></tohfa-pr-gate>
      } @else if (tiers().length === 0) {
        <p class="hint">{{ t('admin.audits.tierConfig.tiersPending') }}</p>
      }
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-testid="audits.config.export" [disabled]="!canConfigure" (click)="nav.go({ view: 'report-history', from: 'report-config' })">{{ t('admin.audits.reportConfig.submit') }}</button>
      </div>
    </section>
  `,
})
export class AuditsReportConfigComponent {
  readonly nav = inject(AuditsNav);
  readonly t = at;
  readonly beforeDates = BEFORE_DATES;
  readonly afterDates = AFTER_DATES;
  readonly exportTypes = EXPORT_TYPES;

  /** Super Admin only (docs/rbac.json); the read is a 403 without it, so it is not asked for then. */
  readonly canConfigure = inject(AuditsStore).can(PERM.tiers);
  readonly thresholds = new Resource<TierThresholdsDto>();
  readonly tiers = computed(() => tierOptions(this.thresholds.data()));

  constructor() {
    const api = inject(AuditsService);
    if (this.canConfigure) this.thresholds.load('tiers', () => api.tierThresholds());
  }
}
