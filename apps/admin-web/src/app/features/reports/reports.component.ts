/**
 * Reports host (`/reports?view=...`): the Super Admin mobile Reports & Analytics flow (origin/Dev). It picks the view,
 * refuses one the caller holds no docs/rbac.json code for (nothing is requested then), and draws the dialogs.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { ReportsAlertThresholdsComponent, ReportsAlertsComponent } from './reports-alerts.component';
import { ReportsAnalyticsComponent } from './reports-analytics.component';
import { ReportsAnnouncementNewComponent, ReportsAnnouncementsComponent } from './reports-announcements.component';
import { ReportsBuilderComponent, ReportsBuilderFieldComponent } from './reports-builder.component';
import { ReportsDataComponent } from './reports-data.component';
import { ReportsFarmersComponent } from './reports-farmers.component';
import { ReportsHomeComponent } from './reports-home.component';
import { ReportsOperationalComponent } from './reports-operational.component';
import { RP_STYLES, ReportsDeniedComponent } from './reports-parts.component';
import { ReportsRecentComponent } from './reports-recent.component';
import { ReportsSummaryComponent } from './reports-summary.component';
import { canOpen, type ReportsView } from './reports-views.logic';
import { ReportsWarehouseComponent } from './reports-warehouse.component';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';

const VIEWS: Readonly<Record<ReportsView, Type<unknown>>> = {
  home: ReportsHomeComponent,
  operational: ReportsOperationalComponent,
  sales: ReportsDataComponent,
  inventory: ReportsDataComponent,
  receiving: ReportsDataComponent,
  customers: ReportsDataComponent,
  revenue: ReportsDataComponent,
  expenses: ReportsDataComponent,
  'cash-topups': ReportsDataComponent,
  returns: ReportsDataComponent,
  summary: ReportsSummaryComponent,
  analytics: ReportsAnalyticsComponent,
  farmers: ReportsFarmersComponent,
  'warehouse-ops': ReportsWarehouseComponent,
  recent: ReportsRecentComponent,
  builder: ReportsBuilderComponent,
  'builder-field': ReportsBuilderFieldComponent,
  alerts: ReportsAlertsComponent,
  'alert-thresholds': ReportsAlertThresholdsComponent,
  announcements: ReportsAnnouncementsComponent,
  'announcement-new': ReportsAnnouncementNewComponent,
};

@Component({
  selector: 'tohfa-reports',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [ReportsStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    @for (screen of screens(); track screen.key) {
      <ng-container *ngComponentOutlet="screen.component"></ng-container>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        @if (d.message) {
          <p class="ck-note" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        }
        <div class="btn-row">
          @if (d.cancelLabel) {
            <button type="button" class="btn" data-testid="reports.dialog.cancel" (click)="dialogs.dismiss()">{{ d.cancelLabel }}</button>
          }
          <button type="button" class="btn btn-primary" data-autofocus data-testid="reports.dialog.confirm" (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class ReportsComponent {
  private readonly nav = inject(ReportsNav);
  private readonly store = inject(ReportsStore);
  readonly dialogs = inject(ProduceDialogs);

  /** Keyed by the view, so one report's component is never reused for another. */
  readonly screens = computed(() => {
    const view = this.nav.view();
    return [{ key: view, component: canOpen(view, this.store.can) ? VIEWS[view] : ReportsDeniedComponent }];
  });
}
