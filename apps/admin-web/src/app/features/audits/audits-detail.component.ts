/** One audit (mobile AuditDetailView): audit, farmer, certification and previous audit, then history or inspection. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import { Resource } from '../produce/produce.resource';
import { NO_VALUE, dayOnly, orDash } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsRowsComponent } from './audits-parts.component';
import type { RecordRow } from './audits-records.logic';
import { auditCode, auditorOf, previousAudit, scoreText, statusText, typeText } from './audits-visit.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditPage } from './audits.types';

/** This audit itself may be one of the two. */
const PREVIOUS_LIMIT = 2;

@Component({
  selector: 'tohfa-au-detail',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsRowsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="t('admin.audits.dashSchedule.header.auditTitle', { code: code() })" [subtitle]="t('admin.audits.dashSchedule.header.status', { status: status() })"></tohfa-au-header>
    @if (!audit()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    }
    <div class="grid-2">
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.detail.auditInformation') }}</h2>
        <tohfa-au-rows [rows]="auditRows()"></tohfa-au-rows>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.dashSchedule.detail.farmerInformation') }}</h2>
        <tohfa-au-rows [rows]="farmerRows()"></tohfa-au-rows>
      </section>
    </div>

    <h2 class="section-title">{{ t('admin.audits.dashSchedule.detail.certification') }}</h2>
    <div class="grid-2">
      @for (cert of certs; track cert) {
        <section class="card">
          <h3 class="name">{{ t(cert) }}</h3>
          <tohfa-au-rows [rows]="certRows"></tohfa-au-rows>
        </section>
      }
    </div>

    <h2 class="section-title">{{ t('admin.audits.dashSchedule.detail.previousAuditSummary') }}</h2>
    <section class="card"><tohfa-au-rows [rows]="previousRows()"></tohfa-au-rows></section>

    <div class="btn-row">
      <button type="button" class="btn" data-testid="audits.detail.history" (click)="nav.sibling('audit-history')">{{ t('admin.audits.dashSchedule.detail.viewAuditHistory') }}</button>
      <button type="button" class="btn btn-primary" data-testid="audits.detail.inspection" [disabled]="!audit()" (click)="nav.sibling('inspection')">{{ t('admin.audits.dashSchedule.detail.inspectionFindings') }}</button>
    </div>
  `,
})
export class AuditsDetailComponent {
  private readonly api = inject(AuditsService);
  readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly certs = ['admin.audits.dashSchedule.cert.pgsOrganic', 'admin.audits.dashSchedule.cert.npop'] as const;
  /** This view asks for no certification, on mobile either; the farmer records view does. */
  readonly certRows: readonly RecordRow[] = [
    { id: 'status', label: at('admin.audits.dashSchedule.field.status'), value: NO_VALUE },
    { id: 'renewal', label: at('admin.audits.dashSchedule.field.renewalDate'), value: NO_VALUE },
  ];

  private readonly latest = new Resource<AuditPage>();
  readonly audit = this.store.audit.data;
  readonly code = computed(() => auditCode(this.audit()?.id ?? ''));
  readonly status = computed(() => statusText(this.audit()?.status).toLowerCase());

  readonly auditRows = computed<RecordRow[]>(() => {
    const a = this.audit();
    return [
      { id: 'auditId', label: at('admin.audits.dashSchedule.field.auditId'), value: this.code() },
      { id: 'auditType', label: at('admin.audits.dashSchedule.field.auditType'), value: typeText(a?.auditType) },
      { id: 'scheduledDate', label: at('admin.audits.dashSchedule.field.scheduledDate'), value: dayOnly(a?.scheduledFor) },
      { id: 'farm', label: at('admin.audits.dashSchedule.field.farmField'), value: orDash(a?.farmName) },
      { id: 'auditor', label: at('admin.audits.dashSchedule.field.auditor'), value: a === undefined ? NO_VALUE : auditorOf(a) },
    ];
  });
  readonly farmerRows = computed<RecordRow[]>(() => [
    { id: 'farmerName', label: at('admin.audits.dashSchedule.field.farmerName'), value: orDash(this.audit()?.farmerName) },
    { id: 'farmerId', label: at('admin.audits.dashSchedule.field.farmerId'), value: orDash(this.audit()?.tohfaFarmerId) },
    { id: 'farmingType', label: at('admin.audits.dashSchedule.field.farmingType'), value: NO_VALUE },
    { id: 'yearsOrganic', label: at('admin.audits.dashSchedule.field.yearsOrganic'), value: NO_VALUE },
  ]);
  readonly previousRows = computed<RecordRow[]>(() => {
    const a = this.audit();
    const previous = a === undefined ? undefined : previousAudit(a, this.latest.data()?.items ?? []);
    return [
      { id: 'previousDate', label: at('admin.audits.dashSchedule.field.previousDate'), value: dayOnly(previous?.completedAt ?? previous?.scheduledFor) },
      { id: 'previousScore', label: at('admin.audits.dashSchedule.field.previousScore'), value: previous === undefined ? NO_VALUE : scoreText(previous) },
    ];
  });

  constructor() {
    this.store.open(this.nav.target().id);
    effect(
      () => {
        const a = this.audit();
        if (a === undefined) return;
        untracked(() =>
          this.latest.ensure(`${a.id}:${a.scheduledFor}`, () =>
            this.api.list({ farmerId: a.farmerId, status: ['COMPLETED'], scheduledTo: a.scheduledFor, sort: '-scheduledFor', limit: PREVIOUS_LIMIT }),
          ),
        );
      },
      { allowSignalWrites: true },
    );
  }
}
