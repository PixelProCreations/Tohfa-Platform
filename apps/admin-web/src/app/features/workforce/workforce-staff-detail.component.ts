/**
 * Staff Detail (`/workforce?view=detail&id=…[&name=…]`), the Super Admin mobile StaffDetailScreen
 * (M14-S02): one roster member, live from GET /v1/admin/warehouse-staff/{id}.
 *
 * Gate: admin.staff.list_view. BR-84r: without admin.staff.manage the server sends name and
 * designation only, so every other line and section is drawn only when staffDetailSections allows
 * it (manage AND the data present); a limited caller sees name + designation (+ attendance), never
 * an empty card. Edit and Deactivate need manage; Deactivate is soft (status INACTIVE, attendance
 * kept, BR-83h), asks for confirmation, and is offered only for an ACTIVE member. No reactivate.
 *
 * The BR-295 details come from the same detail read, read-only (bank and ID number: last 4 only,
 * BR-298). The photo and documents (BR-299) are short-lived signed URLs: each Open re-reads the
 * detail for a fresh URL (freshStaffDocumentUrl) and opens it in a new tab, never the URL loaded
 * with the view, which expires 15 minutes after the read.
 *
 * "Attendance This Month" is GET /v1/admin/staff-attendance/summary for this member
 * (admin.staff.attendance.view); the card opens Attendance History, the "Edit" link opens
 * Attendance Correction (mark + correct, BR-84t), as mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom, type Subscription } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { errorMessage } from '../customers/customers.logic';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { StaffInfoPanelComponent, type StaffInfoPair } from './staff-info-panel.component';
import type { AttendanceCounts } from './workforce-attendance.api';
import { monthOf } from './workforce-attendance.logic';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';
import { hasProfileDetails, staffProfileRows } from './workforce-staff-details.logic';
import { freshStaffDocumentUrl, staffDocumentRows, staffFileUri } from './workforce-staff-uploads.logic';
import { isFullStaffDto, type StaffDetailDto, type StaffLimitedDto } from './workforce-staff.api';
import {
  canDeactivateStaff,
  canManageStaff,
  makeWarehouseNameOf,
  staffBasicInfoRows,
  staffDetailSections,
  staffRowMeta,
  staffScopeOf,
  staffStatusLabel,
  staffStatusTone,
  toStaffMember,
  toneBadgeClass,
} from './workforce-staff.logic';
import { WorkforceStaffService } from './workforce-staff.service';
import { st, type StaffStringKey } from './workforce-staff.strings';
import { STAFF_CODES, canCorrectAttendance, istToday, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

type StaffRead = StaffDetailDto | StaffLimitedDto;

@Component({
  selector: 'tohfa-wf-staff-detail',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, StaffInfoPanelComponent, WorkforceNotAvailableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-profile.css'],
  template: `
    <tohfa-wf-not-available *ngIf="!allowed(); else page" [message]="w['staff.denied.roster']"></tohfa-wf-not-available>

    <ng-template #page>
      <header class="wf-page-header">
        <div class="wf-title-wrap">
          <span class="wf-title-chip" aria-hidden="true"><span class="material-symbols-outlined">person</span></span>
          <div>
            <h1 class="wf-title">{{ st('staff.detail.title') }}</h1>
            <p *ngIf="headerName()" class="wf-page-sub">{{ headerName() }}</p>
          </div>
        </div>
        <div class="wf-actions">
          <button type="button" class="btn btn-outline" (click)="nav.back()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            {{ w['workforce.back'] }}
          </button>
        </div>
      </header>

      <tohfa-customer-state *ngIf="loading() && !member()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state
        *ngIf="!loading() && notFound()"
        kind="empty"
        icon="person_off"
        [title]="st('staff.detail.notFound.title')"
        [subtitle]="st('staff.detail.notFound.subtitle')"
      ></tohfa-customer-state>
      <tohfa-customer-state
        *ngIf="!loading() && loadError() !== null && !member()"
        kind="error"
        [message]="loadError()"
        (retry)="reload()"
      ></tohfa-customer-state>

      <ng-container *ngIf="member() as m">
        <section class="wf-hero">
          <div class="sp-hero-main">
            <img *ngIf="photoUri() as photo; else avatar" class="sp-photo" [src]="photo" [alt]="st('staffAccountCreate.detail.photo')" />
            <ng-template #avatar>
              <span class="wf-avatar lg" aria-hidden="true">{{ initials(m.name) }}</span>
            </ng-template>
            <div>
              <p class="sp-name">{{ m.name }}</p>
              <p class="sp-meta">{{ meta() }}</p>
              <div *ngIf="sections()?.status && m.status !== undefined" class="sp-badges">
                <span class="badge" [ngClass]="statusBadge()">{{ statusLabel() }}</span>
              </div>
            </div>
          </div>
        </section>

        <div class="wf-detail-grid">
          <div class="stack">
            <tohfa-staff-info-panel
              [title]="st('staff.detail.basic')"
              icon="badge"
              [rows]="basicPairs()"
              [note]="sections()?.hrNote ? st('staff.detail.noHrNote') : ''"
            ></tohfa-staff-info-panel>

            <tohfa-staff-info-panel
              *ngIf="profilePairs() as pairs"
              [title]="st('staffAccountCreate.detailsTitle')"
              icon="contact_page"
              [rows]="pairs"
              [emptyText]="st('staffAccountCreate.detailsEmpty')"
            ></tohfa-staff-info-panel>

            <section *ngIf="documentRows().length > 0" class="wf-panel">
              <div class="wf-panel-head">
                <h2>
                  <span class="material-symbols-outlined" aria-hidden="true">description</span>
                  {{ st('staffAccountCreate.detail.documents') }}
                </h2>
              </div>
              <div class="wf-panel-body">
                <div *ngFor="let doc of documentRows()" class="sp-doc-row">
                  <div>
                    <p class="sp-doc-title">{{ st(doc.titleKey) }}</p>
                    <p *ngIf="openError()?.id === doc.id" class="wf-error" aria-live="polite">{{ openError()?.message }}</p>
                  </div>
                  <button
                    *ngIf="doc.fileUrl !== null"
                    type="button"
                    class="btn btn-outline btn-sm"
                    [disabled]="openingId() !== null"
                    (click)="openDocument(doc.id)"
                  >
                    <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>
                    {{ openingId() === doc.id ? st('web.staff.loading') : st('web.staff.preview') }}
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div class="stack">
            <section *ngIf="attendanceAllowed()" class="wf-panel">
              <div class="wf-panel-head">
                <h2>
                  <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
                  {{ st('staff.detail.attendanceMonth') }}
                </h2>
                <button *ngIf="correctAllowed()" type="button" class="sp-link" (click)="openCorrection()">
                  {{ st('staffAccess.correction.edit') }}
                </button>
              </div>
              <div class="wf-panel-body">
                <tohfa-customer-state
                  *ngIf="summaryError() !== null; else totalsTpl"
                  kind="error"
                  [message]="summaryError()"
                  (retry)="loadSummary()"
                ></tohfa-customer-state>
                <ng-template #totalsTpl>
                  <div class="wf-kpi-grid cols-3">
                    <button
                      *ngFor="let tile of attendanceTiles()"
                      type="button"
                      class="wf-kpi-card clickable sp-kpi-button"
                      [ngClass]="tile.tone"
                      [attr.aria-label]="st('staff.detail.openHistoryA11y')"
                      (click)="openHistory()"
                    >
                      <span class="wf-kpi-val">{{ tile.value }}</span>
                      <span class="wf-kpi-lbl">{{ tile.label }}</span>
                    </button>
                  </div>
                </ng-template>
              </div>
            </section>

            <section *ngIf="timeline().length > 0" class="wf-panel">
              <div class="wf-panel-head">
                <h2>
                  <span class="material-symbols-outlined" aria-hidden="true">history</span>
                  {{ st('staff.detail.activity') }}
                </h2>
              </div>
              <div class="wf-panel-body">
                <ol class="wf-timeline">
                  <li *ngFor="let item of timeline()">
                    <p class="sp-doc-title">{{ item.title }}</p>
                    <p class="sp-meta">{{ item.subtitle }}</p>
                  </li>
                </ol>
              </div>
            </section>
          </div>
        </div>

        <div *ngIf="manage()" class="wf-footer-bar">
          <button *ngIf="showDeactivate()" type="button" class="btn btn-outline" (click)="askDeactivate()">
            <span class="material-symbols-outlined" aria-hidden="true">person_off</span>
            {{ st('staff.detail.deactivate') }}
          </button>
          <button type="button" class="btn btn-primary" (click)="nav.go('edit', { id: m.id, name: m.name })">
            <span class="material-symbols-outlined" aria-hidden="true">edit</span>
            {{ st('staff.detail.edit') }}
          </button>
        </div>

        <div *ngIf="confirmDeactivate()" class="wf-modal-backdrop" role="presentation">
          <div class="wf-modal" role="dialog" aria-modal="true" aria-labelledby="sp-deactivate-title">
            <div class="wf-modal-head">
              <h3 id="sp-deactivate-title">{{ st('staff.detail.deactivate') }}</h3>
              <button type="button" class="btn btn-outline btn-sm" (click)="cancelDeactivate()" [attr.aria-label]="w['staff.common.close']">
                <span class="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <div class="wf-modal-body">
              <p>{{ st('staff.detail.deactivate.confirm', { name: m.name }) }}</p>
              <p *ngIf="deactivateError() !== null" class="wf-error" role="alert">{{ deactivateError() }}</p>
            </div>
            <div class="wf-modal-foot">
              <button type="button" class="btn btn-outline" [disabled]="deactivating()" (click)="cancelDeactivate()">
                {{ w['staff.common.cancel'] }}
              </button>
              <button type="button" class="btn btn-danger" [disabled]="deactivating()" (click)="deactivate()">
                {{ st('staff.detail.deactivate.yes') }}
              </button>
            </div>
          </div>
        </div>
      </ng-container>
    </ng-template>
  `,
})
export class WorkforceStaffDetailComponent {
  readonly nav = inject(WorkforceNav);
  private readonly route = inject(ActivatedRoute);
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);
  private readonly staffApi = inject(WorkforceStaffService);
  private readonly attendanceApi = inject(WorkforceAttendanceService);
  private readonly destroyRef = inject(DestroyRef);

  readonly w = WORKFORCE_STRINGS;
  readonly st = st;
  readonly initials = workforceInitials;
  private readonly can = (code: string): boolean => this.rbac.can(code);

  readonly allowed = computed(() => this.rbac.can(STAFF_CODES.listView));
  readonly manage = computed(() => canManageStaff(this.can));
  readonly correctAllowed = computed(() => canCorrectAttendance(this.can));
  private readonly scope = computed(() => staffScopeOf(this.auth.user()?.roles ?? [], this.auth.activeRole()));

  private readonly id = signal<string | null>(null);
  private readonly paramName = signal<string>('');
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly notFound = signal(false);
  private readonly dto = signal<StaffRead | null>(null);
  private readonly warehouses = signal<readonly WarehouseDto[]>([]);
  private readonly totals = signal<AttendanceCounts | null>(null);
  readonly summaryError = signal<string | null>(null);
  readonly confirmDeactivate = signal(false);
  readonly deactivating = signal(false);
  readonly deactivateError = signal<string | null>(null);
  readonly openingId = signal<string | null>(null);
  readonly openError = signal<{ id: string; message: string } | null>(null);

  private detailRequest: Subscription | null = null;
  private summaryRequest: Subscription | null = null;

  readonly member = computed(() => {
    const dto = this.dto();
    return dto === null ? null : toStaffMember(dto, makeWarehouseNameOf(this.scope(), this.warehouses()));
  });
  readonly headerName = computed(() => this.member()?.name ?? this.paramName());
  readonly sections = computed(() => {
    const m = this.member();
    const dto = this.dto();
    return m === null ? null : staffDetailSections(m, dto ?? undefined, this.can);
  });
  readonly meta = computed(() => {
    const m = this.member();
    return m === null ? '' : staffRowMeta(m, false);
  });
  readonly statusLabel = computed(() => {
    const status = this.member()?.status;
    return status === undefined ? '' : staffStatusLabel(status);
  });
  readonly statusBadge = computed(() => {
    const status = this.member()?.status;
    return status === undefined ? 'badge-muted' : toneBadgeClass(staffStatusTone(status));
  });
  readonly basicPairs = computed<StaffInfoPair[]>(() => {
    const m = this.member();
    const sections = this.sections();
    if (m === null || sections === null) return [];
    return staffBasicInfoRows(m, sections).map((row) => ({ label: st(row.labelKey), value: row.value }));
  });
  /** BR-295: the details come only with a full detail read, never with a limited one (BR-84r). */
  private readonly profileDto = computed<StaffDetailDto | null>(() => {
    const dto = this.dto();
    if (!this.sections()?.profileDetails || dto === null || !isFullStaffDto(dto) || !hasProfileDetails(dto)) return null;
    return dto;
  });
  readonly profilePairs = computed<StaffInfoPair[] | null>(() => {
    const dto = this.profileDto();
    return dto === null ? null : staffProfileRows(dto).map((row) => ({ label: st(row.labelKey), value: row.value }));
  });
  readonly photoUri = computed(() => (this.sections()?.photo ? staffFileUri(this.profileDto()?.photoUrl) : null));
  readonly documentRows = computed(() => (this.sections()?.documents ? staffDocumentRows(this.profileDto()?.documents) : []));
  readonly attendanceAllowed = computed(() => this.member() !== null && this.rbac.can(STAFF_CODES.attendanceView));
  readonly attendanceTiles = computed(() => {
    const totals = this.totals();
    const days = (count: number | undefined): string => (count === undefined ? st('staff.kpi.unknown') : st('staff.detail.days', { count }));
    const tile = (labelKey: StaffStringKey, tone: string, count: number | undefined) => ({ label: st(labelKey), tone, value: days(count) });
    return [
      tile('staff.attendance.status.PRESENT', 'tone-ok', totals?.present),
      tile('staff.attendance.status.ABSENT', 'tone-err', totals?.absent),
      tile('staff.attendance.status.LEAVE', 'tone-warn', totals?.leave),
    ];
  });
  readonly timeline = computed(() => {
    const m = this.member();
    if (m === null || !this.sections()?.activity) return [];
    const items: { title: string; subtitle: string }[] = [];
    if (m.createdAtText !== undefined) items.push({ title: st('staff.detail.activity.created'), subtitle: m.createdAtText });
    if (m.warehouseName !== undefined && m.joinedOnText !== undefined) {
      items.push({ title: st('staff.detail.activity.joined', { warehouse: m.warehouseName }), subtitle: m.joinedOnText });
    }
    if (m.updatedAtText !== null && m.updatedAtText !== undefined) items.push({ title: st('staff.detail.activity.updated'), subtitle: m.updatedAtText });
    return items;
  });
  readonly showDeactivate = computed(() => {
    const m = this.member();
    return m !== null && canDeactivateStaff(this.can, m);
  });

  constructor() {
    // Names for the warehouse line come from the master list, which needs warehouse.all.view.
    if (this.rbac.can(STAFF_CODES.listView) && this.rbac.can(STAFF_CODES.warehouseList)) {
      this.attendanceApi
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.paramName.set(params.get('name') ?? '');
      const id = params.get('id');
      if (id === this.id()) return;
      this.id.set(id);
      this.reset();
      this.reload();
    });
  }

  private reset(): void {
    this.dto.set(null);
    this.notFound.set(false);
    this.loadError.set(null);
    this.totals.set(null);
    this.summaryError.set(null);
    this.confirmDeactivate.set(false);
    this.deactivateError.set(null);
    this.openingId.set(null);
    this.openError.set(null);
  }

  reload(): void {
    const id = this.id();
    this.detailRequest?.unsubscribe();
    if (!this.allowed()) return;
    if (id === null || id === '') {
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.loadError.set(null);
    this.detailRequest = this.staffApi
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.dto.set(dto);
          this.notFound.set(false);
          this.loading.set(false);
          this.loadSummary();
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if ((err as { status?: unknown } | null)?.status === 404) {
            this.dto.set(null);
            this.notFound.set(true);
          } else {
            this.loadError.set(errorMessage(err));
          }
        },
      });
  }

  loadSummary(): void {
    const m = this.member();
    this.summaryRequest?.unsubscribe();
    if (m === null || !this.attendanceAllowed()) return;
    this.summaryError.set(null);
    this.summaryRequest = this.attendanceApi
      .summary({ staffId: m.id, month: monthOf(istToday(new Date())) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => this.totals.set(dto.totals),
        error: (err: unknown) => this.summaryError.set(errorMessage(err)),
      });
  }

  openHistory(): void {
    const m = this.member();
    if (m !== null) this.nav.go('history', { staffId: m.id, name: m.name });
  }

  openCorrection(): void {
    const m = this.member();
    if (m !== null && this.correctAllowed()) this.nav.go('correction', { staffId: m.id, name: m.name });
  }

  /**
   * BR-299: a click re-reads the detail for a fresh signed URL (the one loaded with the view lives 15
   * minutes), then opens it in a new tab without an opener. A document gone from the record shows
   * fileGone and reloads the view, as mobile.
   */
  async openDocument(documentId: string): Promise<void> {
    const m = this.member();
    if (m === null || this.openingId() !== null) return;
    const staffId = m.id;
    this.openError.set(null);
    this.openingId.set(documentId);
    // A document is offered only from a full detail read, so a re-read that comes back limited has none.
    const reread = async () => {
      const dto = await firstValueFrom(this.staffApi.get(staffId));
      return { documents: isFullStaffDto(dto) && hasProfileDetails(dto) ? dto.documents : [] };
    };
    try {
      const fresh = await freshStaffDocumentUrl(reread, documentId);
      if (fresh === null) {
        this.openError.set({ id: documentId, message: st('staffAccountCreate.detail.fileGone') });
        this.reload();
      } else {
        window.open(fresh.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err: unknown) {
      this.openError.set({ id: documentId, message: errorMessage(err) });
    } finally {
      this.openingId.set(null);
    }
  }

  askDeactivate(): void {
    this.deactivateError.set(null);
    this.confirmDeactivate.set(true);
  }

  cancelDeactivate(): void {
    this.confirmDeactivate.set(false);
  }

  deactivate(): void {
    const m = this.member();
    if (m === null || !canDeactivateStaff(this.can, m) || this.deactivating()) return;
    this.deactivating.set(true);
    this.deactivateError.set(null);
    this.staffApi
      .deactivate(m.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.deactivating.set(false);
          this.confirmDeactivate.set(false);
          this.reload();
        },
        error: (err: unknown) => {
          this.deactivating.set(false);
          this.deactivateError.set(errorMessage(err));
        },
      });
  }
}
