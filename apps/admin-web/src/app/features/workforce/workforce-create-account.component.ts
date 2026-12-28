/**
 * Create account (`/workforce?view=create`), the web port of the Super Admin mobile
 * CreateStaffAccountScreen (design SA-M14): one form for a person who works for TOHFA, with or
 * without a login.
 *
 *   Application login       POST /v1/admin/accounts (admin.<role>.create) or
 *                           POST /v1/admin/sub-warehouse-admins (admin.sub_wh_admin.create, needs a warehouse)
 *   No application access   POST /v1/admin/warehouse-staff (admin.staff.manage, needs a warehouse)
 *
 * Only roles the viewer holds a create code for can be picked; the server checks again (BR-28).
 * Same cards, fields, order and pills as mobile (cards 1-6, 8, 9: mobile has no card 7). Validation,
 * the request body and the server-error mapping are the mobile ports in
 * workforce-staff-account.logic.ts (buildAccountRequest, accountServerFieldErrors); uploads run
 * pickAndUploadStaffFile per slot with a token so a late result of a replaced upload is ignored, and
 * only finished uploads are sent (BR-299). Web stand-ins: native selects for mobile's option sheets,
 * date inputs for its calendar sheet, a hidden file input for its picker, an in-page done panel for
 * its success alert.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map, type Observable } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import type { AdminZoneOptionDto, WarehouseRowDto } from '../admin-accounts/admin-accounts.api';
import { ADMIN_ACCOUNT_CODES, zonePickerRows } from '../admin-accounts/admin-accounts.logic';
import { AdminAccountsService } from '../admin-accounts/admin-accounts.service';
import { errorMessage } from '../customers/customers.logic';
import {
  idRows,
  problemOf,
  withAccess,
  withRole,
  zoneLabel,
  type FormEdit,
  type UploadPick,
  type WarehouseFieldState,
  type ZoneFieldState,
} from './create-account.logic';
import { CreateAccountAccessComponent } from './create-account-access.component';
import { CreateAccountBankComponent } from './create-account-bank.component';
import { CreateAccountContactComponent } from './create-account-contact.component';
import { CreateAccountDocumentsComponent } from './create-account-documents.component';
import { CreateAccountEmergencyComponent } from './create-account-emergency.component';
import { CreateAccountEmploymentComponent } from './create-account-employment.component';
import { CreateAccountIdProofComponent } from './create-account-id-proof.component';
import { CreateAccountPersonalComponent } from './create-account-personal.component';
import {
  APPLICATION_ROLE_LABEL,
  APPLICATION_ROLES,
  accountServerFieldErrors,
  applicationRoleSelectable,
  buildAccountRequest,
  emptyAccountForm,
  optionRows,
  type AccountAccess,
  type AccountForm,
  type AccountRequest,
} from './workforce-staff-account.logic';
import type { FieldErrors } from './workforce-staff-details.logic';
import {
  isAnyUploading,
  pickAndUploadStaffFile,
  staffUploadErrorKey,
  staffUploadServerErrors,
  uploadFailed,
  uploadRefused,
  uploadRemoved,
  uploadStarted,
  uploadSucceeded,
  withServerUploadErrors,
  type StaffUploads,
  type StaffUploadSlot,
} from './workforce-staff-uploads.logic';
import { canManageStaff, creatableLoginRoles, makeWarehouseNameOf, staffScopeOf } from './workforce-staff.logic';
import { WorkforceStaffService } from './workforce-staff.service';
import { st, type StaffStringKey } from './workforce-staff.strings';
import { ACCOUNT_CREATE_CODES, STAFF_CODES, istToday, type PermissionCheck } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';

type Load<T> = { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: T[] };

@Component({
  selector: 'tohfa-wf-create-account',
  standalone: true,
  imports: [
    CommonModule,
    WorkforceNotAvailableComponent,
    CreateAccountPersonalComponent,
    CreateAccountContactComponent,
    CreateAccountIdProofComponent,
    CreateAccountBankComponent,
    CreateAccountEmploymentComponent,
    CreateAccountAccessComponent,
    CreateAccountEmergencyComponent,
    CreateAccountDocumentsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <header class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">person_add</span>
        </span>
        <div>
          <h1 class="wf-title">{{ t('staffAccess.create.title') }}</h1>
        </div>
      </div>
      <div class="wf-actions">
        <button type="button" class="btn btn-outline" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ w['workforce.back'] }}
        </button>
      </div>
    </header>

    <tohfa-wf-not-available *ngIf="!loginAllowed && !recordAllowed; else page" [message]="w['staff.denied.screen']" />

    <ng-template #page>
      <section *ngIf="doneCode() as code; else formTpl" class="wf-panel">
        <div class="wf-panel-body state" role="status">
          <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">check_circle</span>
          <p class="state-title">{{ t('staffAccess.create.doneTitle') }}</p>
          <p class="state-subtitle">{{ doneMessage(code) }}</p>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" (click)="finish()">{{ t('staffAccess.common.ok') }}</button>
          </div>
        </div>
      </section>

      <ng-template #formTpl>
        <div #bannerAnchor tabindex="-1">
          <div *ngIf="banner() as b" class="note danger ca-banner" role="alert">
            <strong *ngIf="b.title">{{ b.title }}</strong>
            <span>{{ b.message }}</span>
          </div>
        </div>

        <form class="ca-form" novalidate (submit)="$event.preventDefault(); submit()">
          <div class="ca-grid">
            <tohfa-ca-access
              class="ca-span-all"
              [form]="form()"
              [errors]="fieldErrors()"
              [loginAllowed]="loginAllowed"
              [recordAllowed]="recordAllowed"
              [roleRows]="roleRows()"
              [zone]="zoneField()"
              (edit)="apply($event)"
              (access)="setAccess($event)"
              (role)="setRole($event)"
              (pickZone)="pickZone($event)"
              (retryZones)="loadZones()"
            />
            <tohfa-ca-personal
              [form]="form()"
              [errors]="fieldErrors()"
              [today]="today"
              (edit)="apply($event)"
              (picked)="startUpload($event)"
              (removed)="removeUpload($event)"
            />
            <tohfa-ca-contact [form]="form()" [errors]="fieldErrors()" (edit)="apply($event)" />
            <tohfa-ca-employment
              [form]="form()"
              [errors]="fieldErrors()"
              [warehouse]="warehouseField()"
              (edit)="apply($event)"
              (pickWarehouse)="pickWarehouse($event)"
              (retryWarehouses)="loadWarehouses()"
            />
            <tohfa-ca-id-proof
              [form]="form()"
              [errors]="fieldErrors()"
              (edit)="apply($event)"
              (picked)="startUpload($event)"
              (removed)="removeUpload($event)"
            />
            <tohfa-ca-bank
              *ngIf="isRecord()"
              [form]="form()"
              [errors]="fieldErrors()"
              (edit)="apply($event)"
              (picked)="startUpload($event)"
              (removed)="removeUpload($event)"
            />
            <tohfa-ca-emergency [form]="form()" [errors]="fieldErrors()" (edit)="apply($event)" />
            <tohfa-ca-documents
              *ngIf="isRecord()"
              class="ca-span-all"
              [form]="form()"
              (picked)="startUpload($event)"
              (removed)="removeUpload($event)"
            />
          </div>

          <div class="wf-footer-bar">
            <div class="btn-row">
              <button type="button" class="btn btn-outline" (click)="nav.back()">{{ w['staff.common.cancel'] }}</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving() || uploading()">
                {{ t('staffAccess.create.submit') }}
              </button>
            </div>
          </div>
        </form>
      </ng-template>
    </ng-template>
  `,
})
export class WorkforceCreateAccountComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);
  private readonly adminApi = inject(AdminAccountsService);
  private readonly staffApi = inject(WorkforceStaffService);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(WorkforceNav);

  readonly w = WORKFORCE_STRINGS;
  private readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly today = istToday(new Date());

  private readonly can: PermissionCheck = (code) => this.rbac.can(code);
  readonly loginAllowed = creatableLoginRoles(this.can).length > 0;
  readonly recordAllowed = canManageStaff(this.can);
  private readonly scope = staffScopeOf(this.auth.user()?.roles ?? [], this.auth.activeRole());
  private readonly confined = this.scope.warehouseId !== undefined;
  private readonly warehouseListAllowed = this.can(STAFF_CODES.warehouseList);
  private readonly pickerAllowed = !this.confined && this.warehouseListAllowed;
  private readonly zoneViewAllowed = this.can(ADMIN_ACCOUNT_CODES.zoneView);

  readonly form = signal<AccountForm>({ ...emptyAccountForm(this.today), access: this.loginAllowed ? 'login' : 'no_login' });
  readonly fieldErrors = signal<FieldErrors>({});
  readonly banner = signal<{ title: string | null; message: string } | null>(null);
  readonly saving = signal(false);
  readonly doneCode = signal<string | null>(null);
  private readonly pickedWarehouseId = signal<string | undefined>(undefined);
  private readonly warehouses = signal<Load<WarehouseRowDto>>({ status: 'idle' });
  private readonly zones = signal<Load<AdminZoneOptionDto>>({ status: 'idle' });
  private readonly bannerEl = viewChild<ElementRef<HTMLElement>>('bannerAnchor');
  private uploadToken = 0;

  readonly isRecord = computed(() => this.form().access === 'no_login');
  /** BR-299: Create waits while a file of the staff record is still uploading (mobile `uploading`). */
  readonly uploading = computed(() => this.isRecord() && isAnyUploading(this.form().uploads));

  private readonly warehouseId = computed(() => (this.confined ? this.scope.warehouseId : this.pickedWarehouseId()));

  readonly warehouseField = computed<WarehouseFieldState>(() => {
    const list = this.warehouses();
    const items = list.status === 'ready' ? list.items : [];
    const nameOf = makeWarehouseNameOf(this.scope, items);
    if (this.confined) {
      const id = this.scope.warehouseId;
      return { kind: 'confined', name: id === undefined || list.status !== 'ready' ? (this.scope.warehouseName ?? this.dash) : nameOf(id) };
    }
    if (!this.pickerAllowed) return { kind: 'unavailable' };
    if (list.status === 'error') return { kind: 'error', message: list.message };
    if (list.status !== 'ready') return { kind: 'loading' };
    return { kind: 'picker', rows: idRows(items.map((x) => x.id), this.pickedWarehouseId(), nameOf) };
  });

  readonly roleRows = computed(() => {
    const form = this.form();
    return optionRows(APPLICATION_ROLES, form.role, (r) => st(APPLICATION_ROLE_LABEL[r]), (r) => applicationRoleSelectable(r, form.access, this.can));
  });

  private readonly zoneWanted = computed(() => this.form().access === 'login' && this.form().role === 'FARMER_ADMIN');

  readonly zoneField = computed<ZoneFieldState>(() => {
    if (!this.zoneWanted()) return { kind: 'hidden' };
    if (!this.zoneViewAllowed) return { kind: 'noPermission' };
    const z = this.zones();
    if (z.status === 'error') return { kind: 'error', message: z.message };
    if (z.status !== 'ready') return { kind: 'loading' };
    const zoneId = this.form().zoneId;
    const rows = zonePickerRows(z.items, zoneId === null ? [] : [zoneId]);
    if (rows.length === 0) return { kind: 'empty' };
    return { kind: 'picker', rows: idRows(rows.map((r) => r.id), zoneId, (id) => zoneLabel(z.items, id, this.dash)) };
  });

  ngOnInit(): void {
    // The list also names a confined viewer's own warehouse; it is read only with warehouse.all.view.
    if (this.warehouseListAllowed) this.loadWarehouses();
  }

  t(key: StaffStringKey): string {
    return st(key);
  }

  doneMessage(code: string): string {
    return st('staffAccess.create.doneMessage', { code });
  }

  loadWarehouses(): void {
    if (!this.warehouseListAllowed) return;
    this.warehouses.set({ status: 'loading' });
    this.adminApi
      .listActiveWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.warehouses.set({ status: 'ready', items }),
        error: (err: unknown) => this.warehouses.set({ status: 'error', message: errorMessage(err) }),
      });
  }

  /** GET /v1/admin/zones only for a Farmer Admin login and only with zone.view (mobile useAdminZones). */
  loadZones(): void {
    if (!this.zoneWanted() || !this.zoneViewAllowed) return;
    this.zones.set({ status: 'loading' });
    this.adminApi
      .listZones()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => this.zones.set({ status: 'ready', items }),
        error: (err: unknown) => this.zones.set({ status: 'error', message: errorMessage(err) }),
      });
  }

  private ensureZones(): void {
    const status = this.zones().status;
    if (status === 'idle' || status === 'error') this.loadZones();
  }

  apply(edit: FormEdit): void {
    this.form.update(edit.update);
    if (edit.clear !== undefined) this.clearError(edit.clear);
  }

  private clearError(field: keyof FieldErrors): void {
    this.fieldErrors.update((prev) => {
      if (prev[field] === undefined) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  setAccess(access: AccountAccess): void {
    if (access === 'login' ? !this.loginAllowed : !this.recordAllowed) return;
    this.form.update((f) => withAccess(f, access, this.can));
    if (this.zoneWanted()) this.ensureZones();
  }

  setRole(value: string): void {
    const role = APPLICATION_ROLES.find((r) => r === value);
    if (role === undefined || !applicationRoleSelectable(role, this.form().access, this.can)) return;
    this.form.update((f) => withRole(f, role));
    if (this.zoneWanted()) this.ensureZones();
  }

  pickZone(zoneId: string): void {
    this.form.update((f) => ({ ...f, zoneId }));
    this.clearError('zone');
  }

  pickWarehouse(id: string): void {
    this.pickedWarehouseId.set(id);
    this.clearError('warehouse');
  }

  private setUploads(change: (uploads: StaffUploads) => StaffUploads): void {
    this.form.update((f) => ({ ...f, uploads: change(f.uploads) }));
  }

  removeUpload(slot: StaffUploadSlot): void {
    this.setUploads((u) => uploadRemoved(u, slot));
  }

  /** BR-299: each pick gets a token, so a late result of a removed or replaced upload is ignored. */
  async startUpload({ slot, file }: UploadPick): Promise<void> {
    if (!this.recordAllowed) return;
    this.uploadToken += 1;
    const token = this.uploadToken;
    let started = false;
    const outcome = await pickAndUploadStaffFile(slot, this.staffApi.uploadDepsFor(file), (fileName) => {
      started = true;
      this.setUploads((u) => uploadStarted(u, slot, token, fileName));
    });
    if (outcome.kind === 'uploaded') {
      this.setUploads((u) => uploadSucceeded(u, slot, token, outcome.uploadId));
      return;
    }
    const errorKey = staffUploadErrorKey(outcome);
    if (errorKey === null) return;
    this.setUploads((u) => (started ? uploadFailed(u, slot, token, errorKey) : uploadRefused(u, slot, errorKey)));
  }

  /** The create code the request needs; nothing is sent without it (the server checks again). */
  private allowedToSend(request: AccountRequest): boolean {
    if (request.kind === 'staff') return this.can(STAFF_CODES.manage);
    if (request.kind === 'subAdmin') return this.can(ACCOUNT_CREATE_CODES.SUB_WH_ADMIN);
    return this.can(ACCOUNT_CREATE_CODES[request.body.role]);
  }

  private send(request: AccountRequest): Observable<string | null> {
    if (request.kind === 'admin') return this.adminApi.createAdminAccount(request.body).pipe(map((r) => r.adminCode));
    if (request.kind === 'subAdmin') return this.adminApi.createSubAdmin(request.body).pipe(map((r) => r.adminCode));
    return this.staffApi.create(request.body).pipe(map((r) => r.staffCode));
  }

  submit(): void {
    if (this.saving() || this.uploading()) return;
    const form = this.form();
    const result = buildAccountRequest(form, this.warehouseId(), this.today);
    if (!result.ok) {
      this.fieldErrors.set(result.fieldErrors ?? {});
      this.showBanner(null, st(result.errorKey));
      return;
    }
    if (!this.allowedToSend(result.body)) {
      this.showBanner(null, st('staffAccess.create.error.role'));
      return;
    }
    this.fieldErrors.set({});
    this.banner.set(null);
    const access = form.access;
    // BR-299: the documents as sent, so documents.<i> errors land on the right row.
    const sentDocuments = result.body.kind === 'staff' ? result.body.body.documents : undefined;
    this.saving.set(true);
    this.send(result.body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (code) => {
          this.saving.set(false);
          this.doneCode.set(code ?? this.dash);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.onCreateFailed(err, access, sentDocuments);
        },
      });
  }

  private onCreateFailed(err: unknown, access: AccountAccess, sentDocuments: Parameters<typeof staffUploadServerErrors>[2]): void {
    const problem = problemOf(err);
    // 422 field details and a taken employee id / login email / mobile (409) are shown under their fields.
    const serverErrors = problem === null ? {} : accountServerFieldErrors(access, problem.code, problem.errors);
    this.fieldErrors.set(serverErrors);
    const failedTitle = st('staffAccountCreate.failedTitle');
    // A taken mobile / email is named in the banner, not the generic message (the field may be out of view).
    const takenKey = serverErrors.mobile ?? serverErrors['login.email'] ?? serverErrors.email;
    if (takenKey !== undefined && problem !== null && (problem.code === 'CONFLICT' || problem.code === 'ADMIN_EMAIL_TAKEN')) {
      this.showBanner(failedTitle, st(takenKey));
      return;
    }
    // A refused or already-attached upload (422 / 409) is dropped from its row with the reason.
    if (access === 'no_login' && problem !== null) {
      const slotErrors = staffUploadServerErrors(problem.code, problem.errors, sentDocuments);
      this.setUploads((u) => withServerUploadErrors(u, slotErrors));
    }
    const fieldsNamed = Object.keys(serverErrors).length > 0;
    this.showBanner(failedTitle, fieldsNamed ? st('staffAccountCreate.error.fixFields') : errorMessage(err));
  }

  private showBanner(title: string | null, message: string): void {
    this.banner.set({ title, message });
    // The banner sits above the cards; bring it into view since Create is at the bottom.
    queueMicrotask(() => {
      const el = this.bannerEl()?.nativeElement;
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
    });
  }

  /** Mobile onSave after the success alert: back to the Staff screen (the hub), replacing this form. */
  finish(): void {
    this.nav.go('hub', {}, true);
  }
}
