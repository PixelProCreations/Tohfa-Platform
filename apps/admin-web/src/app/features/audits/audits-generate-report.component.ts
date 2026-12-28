/**
 * Generate Audit Report (mobile GenerateAuditReportScreen). The API renders one audit's PDF and nothing else, so the
 * type previews hold dashes; without an audit opened before, the button leads to the report configuration.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { REPORT_TYPES, reportAction } from './audits-reports.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsStore } from './audits.store';
import { at, type AuditsStringKey } from './audits.strings';

const PREVIEW: readonly AuditsStringKey[] = [
  'admin.audits.generateReport.filtersApplied',
  'admin.audits.generateReport.auditCount',
  'admin.audits.generateReport.score',
  'admin.audits.generateReport.findings',
];

@Component({
  selector: 'tohfa-au-generate-report',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.management.quick.generateReport')"></tohfa-au-header>
    <h2 class="section-title">{{ t('admin.audits.generateReport.select') }}</h2>
    <div class="au-tiles au-block">
      @for (type of types; track type.id) {
        <button type="button" class="au-tile" [class.selected]="selected() === type" [attr.aria-pressed]="selected() === type" (click)="selected.set(type)">
          <span class="material-symbols-outlined" aria-hidden="true">{{ type.icon }}</span>
          <span>{{ t(type.label) }}</span>
        </button>
      }
    </div>
    <section class="card">
      <h2 class="name">{{ title() }}</h2>
      <tohfa-au-rows [rows]="rows"></tohfa-au-rows>
    </section>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" data-testid="audits.generate" [disabled]="action().kind === 'none' || store.opening()" (click)="generate()">
        {{ store.opening() ? t('admin.audits.generateReport.generating') : t('admin.audits.generateReport.generate') }}
      </button>
    </div>
  `,
})
export class AuditsGenerateReportComponent {
  private readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly types = REPORT_TYPES;
  readonly rows: readonly RecordRow[] = PREVIEW.map((key) => ({ id: key, label: at(key), value: NO_VALUE }));

  readonly selected = signal(REPORT_TYPES[0]);
  readonly title = computed(() => {
    const type = this.selected();
    return type === undefined ? '' : at('admin.audits.generateReport.preview', { type: at(type.label) });
  });
  readonly action = computed(() => reportAction(this.store.selectedId(), this.store.can(PERM.report)));

  generate(): void {
    const action = this.action();
    if (action.kind === 'open') void this.store.openReport(action.auditId);
    if (action.kind === 'configure') this.nav.go({ view: 'report-config' });
  }
}
