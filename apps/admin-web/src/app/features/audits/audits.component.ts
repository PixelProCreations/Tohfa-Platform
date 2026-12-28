/**
 * Audit Management host (`/audits?tab=...`): the Super Admin mobile AuditManagementFlow (origin/Dev), i.e. the
 * quarterly farm inspection audits, not the system audit log. It picks the view, refuses one the caller holds no
 * docs/rbac.json code for (nothing is requested then), and draws the module's dialogs.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { AuditsAuditHistoryComponent } from './audits-audit-history.component';
import { AuditsDetailComponent } from './audits-detail.component';
import { AuditsFormComponent } from './audits-form.component';
import { AuditsGenerateReportComponent } from './audits-generate-report.component';
import { AuditsHistoryComponent } from './audits-history.component';
import { AuditsHomeComponent } from './audits-home.component';
import { AuditsInspectionComponent } from './audits-inspection.component';
import { AuditsDeniedComponent } from './audits-parts.component';
import { AuditsRecordsComponent } from './audits-records.component';
import { AuditsReportConfigComponent } from './audits-report-config.component';
import { AuditsReportHistoryComponent } from './audits-report-history.component';
import { AuditsReportComponent } from './audits-report.component';
import { AuditsScheduleComponent } from './audits-schedule.component';
import { AuditsTimelineComponent } from './audits-timeline.component';
import { canOpen, type AuditView } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsStore } from './audits.store';

const VIEWS: Readonly<Record<AuditView, Type<unknown>>> = {
  home: AuditsHomeComponent,
  schedule: AuditsScheduleComponent,
  form: AuditsFormComponent,
  detail: AuditsDetailComponent,
  timeline: AuditsTimelineComponent,
  'audit-history': AuditsAuditHistoryComponent,
  report: AuditsReportComponent,
  inspection: AuditsInspectionComponent,
  history: AuditsHistoryComponent,
  records: AuditsRecordsComponent,
  'generate-report': AuditsGenerateReportComponent,
  'report-config': AuditsReportConfigComponent,
  'report-history': AuditsReportHistoryComponent,
};

@Component({
  selector: 'tohfa-audits',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [AuditsStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    @for (screen of screens(); track screen.key) {
      <ng-container *ngComponentOutlet="screen.component"></ng-container>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        @if (d.message) {
          <p class="ck-note" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        }
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-autofocus (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class AuditsComponent {
  private readonly nav = inject(AuditsNav);
  private readonly store = inject(AuditsStore);
  readonly dialogs = inject(ProduceDialogs);

  /** Keyed by view and audit, so a view never shows another audit's state. */
  readonly screens = computed(() => {
    const { view, id } = this.nav.target();
    return [{ key: `${view}:${id ?? ''}`, component: canOpen(view, this.store.can) ? VIEWS[view] : AuditsDeniedComponent }];
  });
}
