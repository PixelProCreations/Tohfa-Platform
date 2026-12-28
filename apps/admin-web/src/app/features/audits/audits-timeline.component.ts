/** Audit Detail with its timeline (mobile AuditTimelineView), opened from the audit history. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { NO_VALUE, dayOnly, orDash } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { auditCode, scoreText, timelineEntries } from './audits-visit.logic';
import { AuditsNav } from './audits.nav';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';

@Component({
  selector: 'tohfa-au-timeline',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.dashSchedule.header.auditDetail')">
      <button type="button" class="btn" (click)="openFilters()">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('admin.audits.dashSchedule.a11y.filters') }}</span>
      </button>
    </tohfa-au-header>
    @if (!audit()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    }
    <section class="card au-block"><tohfa-au-rows [rows]="rows()"></tohfa-au-rows></section>

    <h2 class="section-title">{{ t('admin.audits.dashSchedule.timeline.title') }}</h2>
    <section class="card">
      @for (entry of entries(); track entry.label) {
        <div class="ck-row">
          <span class="material-symbols-outlined" aria-hidden="true">{{ entry.icon }}</span>
          <span class="ck-row-main">
            <span class="name">{{ entry.label }}</span>
            <span class="caption">{{ entry.when }}</span>
          </span>
        </div>
      }
    </section>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" data-testid="audits.timeline.report" (click)="nav.sibling('report')">{{ t('admin.audits.dashSchedule.detail.viewReport') }}</button>
    </div>
  `,
})
export class AuditsTimelineComponent {
  readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly audit = this.store.audit.data;
  readonly entries = computed(() => timelineEntries(this.audit()));
  readonly rows = computed<RecordRow[]>(() => {
    const a = this.audit();
    return [
      { id: 'auditId', label: at('admin.audits.dashSchedule.field.auditId'), value: auditCode(a?.id ?? '') },
      { id: 'farmer', label: at('admin.audits.dashSchedule.field.farmer'), value: orDash(a?.farmerName) },
      { id: 'date', label: at('admin.audits.dashSchedule.field.date'), value: dayOnly(a?.scheduledFor) },
      { id: 'score', label: at('admin.audits.dashSchedule.field.score'), value: a === undefined ? NO_VALUE : scoreText(a) },
    ];
  });

  constructor() {
    this.store.open(this.nav.target().id);
  }

  openFilters(): void {
    this.store.historyFilterOpen.set(true);
    this.nav.sibling('audit-history');
  }
}
