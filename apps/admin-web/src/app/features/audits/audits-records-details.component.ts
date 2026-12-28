/** The "Details & Farmer Records" tab: everything it draws is handed in; it only opens the farmer's documents. */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { NO_VALUE } from './audits-dates.logic';
import { AuditsRowsComponent } from './audits-parts.component';
import {
  DOCUMENT_ROW_TYPES,
  activityRows,
  categoryScoreRows,
  certRecord,
  certificationRows,
  correctiveActionCards,
  documentRows,
  farmLandRows,
  farmerRows,
  firstDocument,
  overviewRows,
  previousAuditCards,
  redFlagRows,
} from './audits-records.logic';
import { AuditsService } from './audits.service';
import { AuditsStore } from './audits.store';
import { at } from './audits.strings';
import type { AuditDetailDto, AuditFarmerDto, AuditSummaryDto, CertificationDto, FarmerDocumentDto } from './audits.types';

/** Admins have no read of a certification's own file, so its View opens the farmer's CERTIFICATE document (mobile). */
const CERTIFICATE = 'CERTIFICATE';

@Component({
  selector: 'tohfa-au-records-details',
  standalone: true,
  imports: [AuditsRowsComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <div class="grid-2">
      <section class="card">
        <h2 class="name">{{ t('admin.audits.records.section.overview') }}</h2>
        <tohfa-au-rows [rows]="overview()"></tohfa-au-rows>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.records.section.farmer') }}</h2>
        <tohfa-au-rows [rows]="farmerInfo()"></tohfa-au-rows>
        <p class="hint">{{ t('admin.audits.records.farmer.caption') }}</p>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.records.section.farmLand') }}</h2>
        <tohfa-au-rows [rows]="farmLand()"></tohfa-au-rows>
        <p class="hint">{{ t('admin.audits.records.farmLand.caption') }}</p>
      </section>
      <section class="card">
        <h2 class="name">{{ t('admin.audits.records.section.certifications') }}</h2>
        <tohfa-au-rows [rows]="certRows()"></tohfa-au-rows>
        <button type="button" class="link-btn" data-testid="audits.records.cert" (click)="certOpen.set(true)">{{ t('admin.audits.records.cert.openRecord') }}</button>
        <p class="hint">{{ t('admin.audits.records.cert.caption') }}</p>
      </section>
    </div>

    <h2 class="section-title">{{ t('admin.audits.records.section.documents') }}</h2>
    <div class="grid-2">
      <section class="card">
        <!-- The API exposes no FMB sketch and no external audit file, so those two are never on file here. -->
        <div class="ck-row">
          <span class="ck-row-main"><span class="name">{{ t('admin.audits.records.doc.fmbSketch') }}</span><span class="caption">{{ t('admin.audits.records.doc.notOnFile') }}</span></span>
          <button type="button" class="btn btn-sm" disabled>{{ t('admin.audits.records.doc.view') }}</button>
        </div>
        <div class="ck-row">
          <span class="ck-row-main"><span class="name">{{ t('admin.audits.records.doc.pgsCertificate') }}</span><span class="caption">{{ certificate() ? t('admin.audits.records.doc.onFile') : t('admin.audits.records.doc.notOnFile') }}</span></span>
          <button type="button" class="btn btn-sm" data-testid="audits.records.certificate" [disabled]="!certificate() || store.opening()" (click)="view(certificate())">{{ t('admin.audits.records.doc.view') }}</button>
        </div>
        <p class="label">{{ t('admin.audits.records.doc.externalHeading') }}</p>
        <div class="ck-row">
          <span class="ck-row-main"><span class="name">{{ t('admin.audits.records.doc.externalAudit') }}</span><span class="caption">{{ t('admin.audits.records.doc.notOnFile') }}</span></span>
          <button type="button" class="btn btn-sm" disabled>{{ t('admin.audits.records.doc.view') }}</button>
        </div>
      </section>
      <section class="card">
        <p class="label">{{ t('admin.audits.records.documents.farmerRecord') }}</p>
        @for (row of documentList(); track row.id) {
          <div class="ck-row">
            <span class="ck-row-main"><span class="name">{{ row.label }}</span><span class="caption">{{ row.value }}</span></span>
            @if (row.doc; as doc) {
              <button type="button" class="btn btn-sm" [disabled]="store.opening()" (click)="view(doc)">{{ t('admin.documentPreview.button') }}</button>
            }
          </div>
        }
        <p class="hint">{{ t('admin.audits.records.documents.caption') }}</p>
      </section>
    </div>

    <div class="grid-2">
      <div>
        <h2 class="section-title">{{ t('admin.audits.records.section.previousAudits') }}</h2>
        <section class="card">
          @for (p of previousCards(); track p.id) {
            <div class="ck-row">
              <span class="ck-row-main"><span class="name">{{ p.title }}</span><span class="caption">{{ p.meta }}</span></span>
              <strong>{{ p.score }}</strong>
            </div>
          } @empty {
            <p class="caption pc-flush">{{ t('admin.audits.records.previous.none') }}</p>
          }
        </section>
        <h2 class="section-title">{{ t('admin.audits.records.section.categoryScores') }}</h2>
        <section class="card">
          @for (s of scores(); track s.id) {
            <div class="kv"><span class="kv-label">{{ s.label }}</span><span class="kv-value">{{ s.score }}</span></div>
          } @empty {
            <p class="caption pc-flush">{{ dash }}</p>
          }
        </section>
      </div>
      <div>
        <h2 class="section-title">{{ t('admin.audits.records.section.corrective') }}</h2>
        @for (c of correctives(); track c.id) {
          <section class="card au-block">
            <div class="row-between">
              <span class="name">{{ dash }}</span>
              <span class="badge" [class.badge-ok]="c.closed" [class.badge-warn]="!c.closed">{{ c.statusText }}</span>
            </div>
            @for (line of c.lines; track $index) {
              <p class="caption">{{ line }}</p>
            }
          </section>
        } @empty {
          <section class="card"><p class="caption pc-flush">{{ t('admin.audits.records.corrective.none') }}</p></section>
        }
        <h2 class="section-title">{{ t('admin.audits.records.section.redFlag') }}</h2>
        <section class="card">
          <tohfa-au-rows [rows]="redFlag()"></tohfa-au-rows>
          @if (canClear()) {
            <button type="button" class="btn" data-testid="audits.records.clearFlag" [disabled]="busy()" (click)="clear.emit()">{{ t('admin.audits.records.redFlag.clear') }}</button>
          }
          @if (canRaise()) {
            <button type="button" class="btn btn-danger" data-testid="audits.records.raiseFlag" (click)="raise.emit()">{{ t('admin.audits.records.redFlag.raise') }}</button>
          }
          @if (canManageFlag() && !canRaise() && !canClear()) {
            <p class="hint">{{ t('admin.audits.records.redFlag.completedOnly') }}</p>
          }
        </section>
        <h2 class="section-title">{{ t('admin.audits.records.section.activity') }}</h2>
        <section class="card">
          <tohfa-au-rows [rows]="activity"></tohfa-au-rows>
          <p class="hint">{{ t('admin.audits.records.activity.appendOnly') }}</p>
        </section>
      </div>
    </div>

    @if (certOpen()) {
      <tohfa-produce-modal [title]="t('admin.audits.records.doc.pgsCertificate')" (closed)="certOpen.set(false)">
        <div class="row-between">
          <span class="name">{{ record().reference }}</span>
          <span class="badge badge-ok">{{ record().statusText }}</span>
        </div>
        <tohfa-au-rows [rows]="record().rows"></tohfa-au-rows>
        <div>
          <p class="name">{{ t('admin.audits.records.docModal.attached') }}</p>
          <p class="caption">{{ dash }}</p>
          <p class="caption">{{ t('admin.audits.records.docModal.vault') }}</p>
          @if (certificate(); as doc) {
            <button type="button" class="btn btn-sm" [disabled]="store.opening()" (click)="view(doc)">{{ t('admin.documentPreview.button') }}</button>
          } @else {
            <p class="caption">{{ t('admin.audits.records.doc.notOnFile') }}</p>
          }
        </div>
        <div class="btn-row"><button type="button" class="btn" (click)="certOpen.set(false)">{{ t('admin.audits.records.docModal.close') }}</button></div>
      </tohfa-produce-modal>
    }
  `,
})
export class AuditsRecordsDetailsComponent {
  private readonly api = inject(AuditsService);
  readonly store = inject(AuditsStore);

  readonly audit = input.required<AuditDetailDto | undefined>();
  readonly farmer = input.required<AuditFarmerDto | undefined>();
  readonly documents = input.required<readonly FarmerDocumentDto[] | undefined>();
  readonly cert = input.required<CertificationDto | undefined>();
  readonly previous = input.required<readonly AuditSummaryDto[]>();
  readonly canManageFlag = input.required<boolean>();
  readonly canRaise = input.required<boolean>();
  readonly canClear = input.required<boolean>();
  readonly busy = input.required<boolean>();
  readonly raise = output<void>();
  readonly clear = output<void>();

  readonly t = at;
  readonly dash = NO_VALUE;
  readonly certOpen = signal(false);

  readonly overview = computed(() => overviewRows(this.audit()));
  readonly farmerInfo = computed(() => farmerRows(this.audit(), this.farmer()));
  readonly farmLand = computed(() => farmLandRows(this.audit(), this.farmer()));
  readonly certRows = computed(() => certificationRows(this.cert()));
  readonly record = computed(() => certRecord(this.cert(), this.farmer()));
  readonly previousCards = computed(() => previousAuditCards(this.previous(), this.audit()?.id));
  readonly scores = computed(() => categoryScoreRows(this.audit()));
  readonly correctives = computed(() => correctiveActionCards(this.audit()));
  readonly redFlag = computed(() => redFlagRows(this.audit()));
  readonly activity = activityRows();
  /** Only a document with a file can be opened. */
  readonly certificate = computed(() => {
    const doc = firstDocument(this.documents(), CERTIFICATE);
    return doc?.readUrl ? doc : null;
  });
  readonly documentList = computed(() =>
    documentRows(this.documents()).map((row) => {
      const type = DOCUMENT_ROW_TYPES[row.id];
      const doc = type ? firstDocument(this.documents(), type) : undefined;
      return { ...row, doc: doc?.readUrl ? doc : null };
    }),
  );

  /** The loaded read URL may have expired (15 minutes, BR-54c), so the list is read again. */
  view(doc: FarmerDocumentDto | null): void {
    const farmerId = this.audit()?.farmerId;
    if (doc === null || farmerId === undefined) return;
    void this.store.openDocument(this.api.farmerDocuments(farmerId), ({ items }) => items.find((d) => d.id === doc.id)?.readUrl ?? null);
  }
}
