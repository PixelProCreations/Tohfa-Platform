/**
 * Audit Inspection overview (mobile AuditInspectionOverviewScreen). The 12 sections are a list, not links: on mobile a
 * tap opens nothing. Review & Submit completes the audit, which the server refuses until every category has a score.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { NO_VALUE, dayOnly, orDash } from './audits-dates.logic';
import { AUDIT_SECTIONS, completedSectionIds, overviewActions, overviewProgress, sectionSubtitle, sectionTitle } from './audits-inspection.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditDetailDto } from './audits.types';

@Component({
  selector: 'tohfa-au-inspection',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.inspectionOverview.title')" [subtitle]="subtitle()"></tohfa-au-header>
    @if (!audit()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    }
    <div class="grid-2">
      <section class="card"><tohfa-au-rows [rows]="info()"></tohfa-au-rows></section>
      <section class="card" data-testid="audits.inspection.progress">
        <p class="name">{{ progress().heading }}</p>
        <p class="caption">{{ progress().subtext }}</p>
        <progress class="au-progress" max="100" [value]="progress().percent" [attr.aria-label]="progress().heading"></progress>
      </section>
    </div>

    <h2 class="section-title">{{ t('admin.audits.inspectionOverview.sectionsHeading') }}</h2>
    <div class="grid-2">
      @for (s of sections(); track s.id) {
        <div class="card au-section">
          <span class="au-section-number">{{ s.id }}</span>
          <div class="au-section-main">
            <p class="name">{{ s.title }}</p>
            <p class="caption pc-flush">{{ s.subtitle }}</p>
          </div>
          <span class="badge" [class.badge-ok]="s.done" [class.badge-muted]="!s.done">{{
            s.done ? t('admin.audits.inspectionOverview.badge.done') : t('admin.audits.inspectionOverview.badge.notStarted')
          }}</span>
        </div>
      }
    </div>

    <div class="btn-row">
      <button type="button" class="btn" data-testid="audits.inspection.draft" [disabled]="!actions().canSaveDraft" (click)="saveDraft()">{{ t('admin.audits.inspectionOverview.saveDraft') }}</button>
      <button type="button" class="btn btn-primary" data-testid="audits.inspection.submit" [disabled]="!actions().canSubmit" (click)="submit()">{{ t('admin.audits.inspectionOverview.submit') }}</button>
    </div>
  `,
})
export class AuditsInspectionComponent {
  private readonly api = inject(AuditsService);
  private readonly nav = inject(AuditsNav);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(AuditsStore);
  readonly t = at;

  private readonly busy = signal(false);
  readonly audit = this.store.audit.data;
  private readonly done = computed(() => completedSectionIds(this.audit()?.status));
  readonly progress = computed(() => overviewProgress(this.done()));
  readonly actions = computed(() => overviewActions({ status: this.audit()?.status, canConduct: this.store.can(PERM.conduct), busy: this.busy() }));
  readonly subtitle = computed(() => at('admin.audits.inspectionOverview.subtitle', { code: NO_VALUE, farmer: orDash(this.audit()?.farmerName) }));
  readonly sections = computed(() =>
    AUDIT_SECTIONS.map((s) => {
      const done = this.done().has(s.id);
      return { id: s.id, title: sectionTitle(s), subtitle: sectionSubtitle(s, done), done };
    }),
  );
  readonly info = computed<RecordRow[]>(() => {
    const a = this.audit();
    return [
      { id: 'auditId', label: at('admin.audits.inspectionOverview.label.auditId'), value: NO_VALUE },
      { id: 'type', label: at('admin.audits.inspectionOverview.label.type'), value: a === undefined ? NO_VALUE : at(`admin.audits.inspectionOverview.type.${a.auditType}`) },
      { id: 'farmer', label: at('admin.audits.inspectionOverview.label.farmer'), value: orDash(a?.farmerName) },
      { id: 'farm', label: at('admin.audits.inspectionOverview.label.farm'), value: orDash(a?.farmName) },
      { id: 'date', label: at('admin.audits.inspectionOverview.label.date'), value: dayOnly(a?.scheduledFor) },
      { id: 'auditor', label: at('admin.audits.inspectionOverview.label.auditor'), value: orDash(a?.auditorName ?? a?.externalAgencyName) },
    ];
  });

  constructor() {
    this.store.open(this.nav.target().id);
  }

  submit(): void {
    const id = this.audit()?.id;
    if (id !== undefined && this.actions().canSubmit) void this.run(this.api.complete(id));
  }

  /** There is no draft endpoint: starting the audit is what makes it a draft (mobile). */
  saveDraft(): void {
    const id = this.audit()?.id;
    if (id === undefined || !this.actions().canSaveDraft) return;
    if (this.actions().draftStartsAudit) void this.run(this.api.start(id));
    else this.nav.back();
  }

  private async run(request: Observable<AuditDetailDto>): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(request);
      this.nav.back();
    } catch (err) {
      this.dialogs.notice(at('admin.audits.inspectionOverview.error.title'), produceErrorText(err), 'error');
    } finally {
      this.busy.set(false);
    }
  }
}
