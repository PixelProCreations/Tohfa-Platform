/**
 * Audit Details & Farmer Records (mobile AuditDetailsFarmerRecordsScreen). The farmer, the documents and the
 * certifications are read only with their own permission and shown as the server returned them.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { PricingGateComponent } from '../pricing/pricing-parts.component';
import type { CursorPage } from '../pricing/pricing.types';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { orDash } from './audits-dates.logic';
import { AuditsHeaderComponent, AuditsReasonComponent, AuditsRowsComponent } from './audits-parts.component';
import { AuditsRecordsDetailsComponent } from './audits-records-details.component';
import { canClearRedFlagNow, canRaiseRedFlagNow, categoryScoreRows, headerSubtitle, inspectionHeaderRows, inspectionSummaryRows, statusLabel, summaryRows } from './audits-records.logic';
import { PERM } from './audits-views.logic';
import { AuditsNav } from './audits.nav';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditDetailDto, AuditFarmerDto, AuditPage, CertificationDto, FarmerDocumentDto } from './audits.types';

@Component({
  selector: 'tohfa-au-records',
  standalone: true,
  imports: [AuditsHeaderComponent, AuditsReasonComponent, AuditsRecordsDetailsComponent, AuditsRowsComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <tohfa-au-header [title]="tab() === 'details' ? t('admin.audits.records.title') : t('admin.audits.records.titleInspection')" [subtitle]="subtitle()"></tohfa-au-header>
    @if (!audit()) {
      <tohfa-pr-gate class="au-block" [ready]="false" [error]="store.audit.error()" (retry)="store.audit.reload()"></tohfa-pr-gate>
    }
    <section class="card au-block">
      <span class="badge" [class.badge-err]="audit()?.redFlagged" [class.badge-info]="!audit()?.redFlagged">{{ status() }}</span>
      <tohfa-au-rows [rows]="summary()"></tohfa-au-rows>
    </section>

    <div class="tabs" role="tablist">
      <button type="button" class="tab" role="tab" [class.active]="tab() === 'details'" [attr.aria-selected]="tab() === 'details'" (click)="tab.set('details')">{{ t('admin.audits.records.tab.details') }}</button>
      <button type="button" class="tab" role="tab" data-testid="audits.records.inspection" [class.active]="tab() === 'inspection'" [attr.aria-selected]="tab() === 'inspection'" (click)="tab.set('inspection')">{{ t('admin.audits.records.tab.inspection') }}</button>
    </div>

    @if (tab() === 'details') {
      <tohfa-au-records-details
        [audit]="audit()"
        [farmer]="farmer.data()"
        [documents]="documentItems()"
        [cert]="cert()"
        [previous]="previous.data()?.items ?? []"
        [canManageFlag]="canRedFlag"
        [canRaise]="canRaise()"
        [canClear]="canClear()"
        [busy]="saving()"
        (raise)="askReason()"
        (clear)="clearFlag()"
      ></tohfa-au-records-details>
      <div class="btn-row">
        <button type="button" class="btn" [disabled]="!canSchedule" (click)="edit()">{{ t('admin.audits.records.action.editSchedule') }}</button>
        <button type="button" class="btn" [disabled]="!canSchedule" (click)="edit()">{{ t('admin.audits.records.action.reschedule') }}</button>
        <!-- On mobile this button only goes back to the list; an audit is cancelled from the schedule. -->
        <button type="button" class="btn" [disabled]="!canSchedule" (click)="nav.back()">{{ t('admin.audits.records.action.cancel') }}</button>
      </div>
    } @else {
      <section class="card"><tohfa-au-rows [rows]="inspection()"></tohfa-au-rows></section>
      <h2 class="section-title">{{ t('admin.audits.records.inspection.categories') }}</h2>
      <p class="caption">{{ t('admin.audits.records.inspection.categoriesCaption') }}</p>
      <div class="grid-2">
        @for (s of scores(); track s.id) {
          <section class="card">
            <div class="row-between">
              <h3 class="name">{{ s.label }}</h3>
              <span class="caption">{{ t('admin.audits.records.inspection.max', { max: s.max }) }}</span>
            </div>
            <tohfa-au-rows [rows]="s.rows"></tohfa-au-rows>
            <p class="caption">{{ t('admin.audits.records.categoryScores.evidence', { value: dash }) }}</p>
          </section>
        } @empty {
          <section class="card">{{ dash }}</section>
        }
      </div>
      <h2 class="section-title">{{ t('admin.audits.records.inspection.findings') }}</h2>
      @if (audit()?.findings?.length === 0) {
        <p class="caption">{{ t('admin.audits.records.inspection.noFindings') }}</p>
      }
      <section class="card"><tohfa-au-rows [rows]="findings()"></tohfa-au-rows></section>
      <h2 class="section-title">{{ t('admin.audits.records.inspection.summary') }}</h2>
      <section class="card"><tohfa-au-rows [rows]="totals()"></tohfa-au-rows></section>
    }

    @if (reasonOpen()) {
      <tohfa-au-reason
        [title]="t('admin.audits.records.redFlag.modalTitle')"
        [placeholder]="t('admin.audits.records.redFlag.reasonPlaceholder')"
        [confirmLabel]="t('admin.audits.records.redFlag.raise')"
        [dismissLabel]="t('admin.audits.records.redFlag.cancel')"
        [busy]="saving()"
        [failure]="reasonError()"
        (confirmed)="raiseFlag($event)"
        (closed)="reasonOpen.set(false)"
      >
        <tohfa-au-rows [rows]="flagged()"></tohfa-au-rows>
      </tohfa-au-reason>
    }
  `,
})
export class AuditsRecordsComponent {
  private readonly api = inject(AuditsService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(AuditsNav);
  readonly store = inject(AuditsStore);
  readonly t = at;
  readonly dash = orDash(null);

  readonly canSchedule = this.store.can(PERM.schedule);
  readonly canRedFlag = this.store.can(PERM.redFlag);
  readonly tab = signal<'details' | 'inspection'>('details');
  readonly audit = this.store.audit.data;

  readonly farmer = new Resource<AuditFarmerDto>();
  readonly documents = new Resource<{ items: FarmerDocumentDto[] }>();
  readonly certs = new Resource<CursorPage<CertificationDto>>();
  readonly previous = new Resource<AuditPage>();

  /** Not `?.` in the template: Angular turns that into null, and these are "undefined until read". */
  readonly documentItems = computed(() => this.documents.data()?.items);
  readonly cert = computed(() => this.certs.data()?.items[0]);

  readonly subtitle = computed(() => headerSubtitle(this.audit()));
  readonly status = computed(() => statusLabel(this.audit()?.status));
  readonly summary = computed(() => summaryRows(this.audit()));
  readonly inspection = computed(() => inspectionHeaderRows(this.audit()));
  readonly totals = computed(() => inspectionSummaryRows(this.audit()));
  readonly scores = computed(() =>
    categoryScoreRows(this.audit()).map((s) => ({
      id: s.id,
      label: s.label,
      max: s.max,
      rows: [
        { id: `${s.id}.score`, label: at('admin.audits.records.inspection.score'), value: s.score },
        { id: `${s.id}.remarks`, label: at('admin.audits.records.categoryScores.remarks'), value: s.remarks },
      ],
    })),
  );
  readonly findings = computed(() => [
    { id: 'findings.major', label: at('admin.audits.records.inspection.majorFindings'), value: orDash(this.audit()?.findingCounts.major) },
    { id: 'findings.minor', label: at('admin.audits.records.inspection.minorFindings'), value: orDash(this.audit()?.findingCounts.minor) },
  ]);
  readonly flagged = computed(() => [
    { id: 'flag.audit', label: at('admin.audits.records.redFlag.audit'), value: this.dash },
    { id: 'flag.farm', label: at('admin.audits.records.redFlag.farm'), value: orDash(this.audit()?.farmName) },
  ]);

  readonly canRaise = computed(() => canRaiseRedFlagNow(this.audit(), this.canRedFlag));
  readonly canClear = computed(() => canClearRedFlagNow(this.audit(), this.canRedFlag));
  readonly reasonOpen = signal(false);
  readonly reasonError = signal<string | null>(null);
  readonly saving = signal(false);

  constructor() {
    this.store.open(this.nav.target().id);
    effect(
      () => {
        const farmerId = this.audit()?.farmerId;
        if (farmerId !== undefined) untracked(() => this.loadFarmer(farmerId));
      },
      { allowSignalWrites: true },
    );
  }

  private loadFarmer(id: string): void {
    if (this.store.can(PERM.farmers)) this.farmer.ensure(id, () => this.api.farmer(id));
    if (this.store.can(PERM.farmerDocuments)) this.documents.ensure(id, () => this.api.farmerDocuments(id));
    if (this.store.can(PERM.certifications)) this.certs.ensure(id, () => this.api.certifications(id));
    this.previous.ensure(id, () => this.api.list({ farmerId: id, sort: '-scheduledFor' }));
  }

  edit(): void {
    this.nav.go({ view: 'form', id: this.nav.target().id, from: 'records' });
  }

  askReason(): void {
    this.reasonError.set(null);
    this.reasonOpen.set(true);
  }

  async raiseFlag(reason: string): Promise<void> {
    const id = this.audit()?.id;
    if (id === undefined) return;
    this.reasonError.set(null);
    const failure = await this.save(this.api.raiseRedFlag(id, reason));
    if (failure === null) this.reasonOpen.set(false);
    else this.reasonError.set(failure);
  }

  async clearFlag(): Promise<void> {
    const id = this.audit()?.id;
    if (id === undefined) return;
    const failure = await this.save(this.api.clearRedFlag(id));
    if (failure !== null) this.dialogs.notice(at('admin.audits.inspectionOverview.error.title'), failure, 'error');
  }

  /** The failure's words, or null once the audit is saved and being read again. */
  private async save(request: Observable<AuditDetailDto>): Promise<string | null> {
    if (this.saving()) return null;
    this.saving.set(true);
    try {
      await firstValueFrom(request);
      this.store.audit.reload();
      return null;
    } catch (err) {
      return produceErrorText(err);
    } finally {
      this.saving.set(false);
    }
  }
}
