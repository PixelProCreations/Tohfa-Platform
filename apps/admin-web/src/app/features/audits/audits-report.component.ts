/** Farmer Audit Report (mobile AuditReportView): the audit's result and its PDF, which only a COMPLETED audit has. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { NO_VALUE, dayOnly, orDash } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { PERM } from './audits-views.logic';
import { auditCode, auditorOf, canDownloadReport, statusText, typeText } from './audits-visit.logic';
import { AuditsNav } from './audits.nav';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';

@Component({
  selector: 'tohfa-au-report',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.dashSchedule.header.farmerAuditReport')" [subtitle]="code()">
      <button type="button" class="btn btn-primary" data-testid="audits.report.download" [disabled]="!downloadable()" (click)="download()">
        <span class="material-symbols-outlined" aria-hidden="true">download</span>
        <span>{{ t('admin.audits.dashSchedule.report.downloadPdf') }}</span>
      </button>
    </tohfa-au-header>
    @if (!audit()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    }
    <div class="grid-2 au-block">
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.report.farmerDetails') }}</h2>
        <tohfa-au-rows [rows]="farmerRows()"></tohfa-au-rows>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.report.auditDetails') }}</h2>
        <tohfa-au-rows [rows]="auditRows()"></tohfa-au-rows>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.report.findingsSummary') }}</h2>
        <tohfa-au-rows [rows]="findingRows()"></tohfa-au-rows>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.report.auditScore') }}</h2>
        <p class="au-score">{{ score() }}</p>
        <p class="hint">{{ t('admin.audits.dashSchedule.report.scoreCaption') }}</p>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.report.remarks') }}</h2>
        <p class="body-text">{{ remarks() }}</p>
      </section>
      @if (canSchedule) {
        <section class="card">
          <h2 class="name">{{ t('admin.audits.dashSchedule.report.inference') }}</h2>
          <p class="body-text">{{ dash }}</p>
        </section>
      }
    </div>
    @if (canSchedule) {
      <div class="btn-row">
        <!-- The Super Admin flow gives this button nowhere to go, so it is disabled there (mobile). -->
        <button type="button" class="btn" disabled>{{ t('admin.audits.dashSchedule.report.viewFarmer') }}</button>
        <button type="button" class="btn" (click)="nav.sibling('audit-history')">{{ t('admin.audits.dashSchedule.detail.viewAuditHistory') }}</button>
      </div>
    }
  `,
})
export class AuditsReportComponent {
  readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly dash = NO_VALUE;
  readonly canSchedule = this.store.can(PERM.schedule);

  readonly audit = this.store.audit.data;
  readonly code = computed(() => auditCode(this.audit()?.id ?? ''));
  readonly remarks = computed(() => orDash(this.audit()?.summary));
  readonly downloadable = computed(() => canDownloadReport(this.store.can, this.audit()?.status, this.store.opening()));
  readonly score = computed(() => {
    const a = this.audit();
    return at('admin.audits.web.scoreOf', { score: orDash(a?.totalScore), total: at('admin.audits.dashSchedule.report.scoreTotal', { total: a?.maxScore ?? NO_VALUE }) });
  });

  readonly farmerRows = computed<RecordRow[]>(() => [
    { id: 'farmer', label: at('admin.audits.dashSchedule.field.farmer'), value: orDash(this.audit()?.farmerName) },
    { id: 'farm', label: at('admin.audits.dashSchedule.field.farmField'), value: orDash(this.audit()?.farmName) },
    { id: 'farmingType', label: at('admin.audits.dashSchedule.field.farmingType'), value: NO_VALUE },
  ]);
  readonly auditRows = computed<RecordRow[]>(() => {
    const a = this.audit();
    return [
      { id: 'auditType', label: at('admin.audits.dashSchedule.field.auditType'), value: typeText(a?.auditType) },
      { id: 'auditDate', label: at('admin.audits.dashSchedule.field.auditDate'), value: dayOnly(a?.completedAt ?? a?.scheduledFor) },
      { id: 'auditor', label: at('admin.audits.dashSchedule.field.auditor'), value: a === undefined ? NO_VALUE : auditorOf(a) },
      { id: 'status', label: at('admin.audits.dashSchedule.field.status'), value: statusText(a?.status) },
    ];
  });
  readonly findingRows = computed<RecordRow[]>(() => {
    const a = this.audit();
    return [
      { id: 'major', label: at('admin.audits.dashSchedule.report.major'), value: orDash(a?.findingCounts.major) },
      { id: 'minor', label: at('admin.audits.dashSchedule.report.minor'), value: orDash(a?.findingCounts.minor) },
      { id: 'redFlags', label: at('admin.audits.dashSchedule.report.redFlags'), value: orDash(a && Number(a.redFlagged)) },
    ];
  });

  constructor() {
    this.store.open(this.nav.target().id);
  }

  download(): void {
    const id = this.audit()?.id;
    if (id !== undefined && this.downloadable()) void this.store.openReport(id);
  }
}
