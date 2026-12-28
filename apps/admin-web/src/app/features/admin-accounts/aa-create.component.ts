/**
 * Mobile CreateAdminAccountScreen (create mode), `?view=create`.
 *
 *   POST /admin/accounts               SA / TA / FA / MW, each by its own admin.<role>.create (BR-28, BR-112)
 *   POST /admin/sub-warehouse-admins   SW, admin.sub_wh_admin.create (BR-81)
 *
 * Same fields as mobile: full name, mobile (+91), the role segment (every role drawn, the ones the
 * caller cannot create greyed out), the Sub Warehouse picker (GET /warehouses, warehouse.all.view,
 * active SUB only) for SW and the one-zone picker (GET /admin/zones, zone.view) for FA. No password,
 * status or code field: the account starts ACTIVE with no password (BR-112). After the 201 the
 * "Created" modal shows the generated admin code; Done returns to the directory (mobile toDirectory).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { AdminZoneOptionDto, WarehouseRowDto } from './admin-accounts.api';
import { conflictAwareMessage } from './admin-accounts-governance.logic';
import {
  ADMIN_ACCOUNT_CODES,
  buildCreateRequest,
  defaultRoleKey,
  roleOptions as buildRoleOptions,
  subWarehouseOptions,
  zonePickerRows,
  type CreateRequest,
  type CreateRoleKey,
} from './admin-accounts.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, type AaKey } from './admin-accounts.strings';
import { AaCreatedModalComponent, type CreatedAccount } from './aa-created-modal.component';
import { AaZonePickerComponent } from './aa-zone-picker.component';

const INVALID_MESSAGE: Record<Extract<CreateRequest, { kind: 'invalid' }>['reason'], AaKey> = {
  name: 'adminAccount.validation.name',
  mobile: 'adminAccount.validation.mobile',
  zone: 'adminAccountCreate.validation.zone',
  warehouse: 'adminAccount.validation.warehouse',
};

/** Mobile maxLength of the mobile input (room for "+91 " and spaces). */
const MOBILE_INPUT_MAX = 14;

@Component({
  selector: 'tohfa-aa-create',
  standalone: true,
  imports: [FormsModule, AaZonePickerComponent, AaCreatedModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">person_add</span></span>
        <div>
          <h1 class="wf-title">{{ s['adminAccountCreate.title.create'] }}</h1>
          <p class="wf-page-sub">{{ s['adminAccountCreate.subtitle'] }}</p>
        </div>
      </div>
      <div class="wf-actions">
        <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ s['adminAccountCreate.back'] }}
        </button>
        <button type="button" class="btn btn-outline btn-sm" (click)="nav.toDirectory()">{{ s['adminAccountCreate.directory'] }}</button>
      </div>
    </div>

    <div class="wf-detail-grid">
      <section class="wf-panel">
        <div class="wf-panel-body aa-stack">
          <label class="field">
            <span class="label">{{ s['adminAccountCreate.field.name'] }}</span>
            <input class="input" type="text" autocomplete="off" [ngModel]="fullName()" (ngModelChange)="fullName.set($event)" [placeholder]="s['adminAccountCreate.field.namePlaceholder']" />
          </label>

          <label class="field">
            <span class="label">{{ s['adminAccountCreate.field.mobile'] }} ({{ countryCode }})</span>
            <input
              class="input"
              type="tel"
              autocomplete="off"
              [attr.maxlength]="mobileMax"
              [ngModel]="mobile()"
              (ngModelChange)="mobile.set($event)"
              [placeholder]="s['adminAccountCreate.field.mobilePlaceholder']"
            />
          </label>

          <div class="field">
            <span class="label">{{ s['adminAccountCreate.field.role'] }}</span>
            <div class="aa-chips" role="radiogroup">
              @for (role of options(); track role.key) {
                <button
                  type="button"
                  class="aa-chip"
                  role="radio"
                  [class.active]="selectedRole() === role.key"
                  [attr.aria-checked]="selectedRole() === role.key"
                  [attr.aria-disabled]="!role.allowed"
                  [class.muted]="!role.allowed && selectedRole() !== role.key"
                  (click)="selectRole(role.key, role.allowed)"
                >
                  {{ s[role.labelKey] }}
                </button>
              }
            </div>
            <p class="caption">{{ allGrantable() ? s['adminAccountCreate.roleHelper.all'] : s['adminAccount.roleHelper.restricted'] }}</p>
            @if (restricted()) {
              <div class="note warn" role="alert">
                <strong>{{ s['adminAccount.restricted.title'] }}</strong>
                <div>{{ s['adminAccount.restricted.body'] }}</div>
              </div>
            }
            @if (selectedRole() === 'MW') {
              <p class="note">{{ s['adminAccountCreate.mw.note'] }}</p>
            }
          </div>

          @if (selectedRole() === 'SW') {
            <div class="field">
              <span class="label">{{ s['adminAccountCreate.field.warehouse'] }}</span>
              <p class="caption">{{ s['adminAccountCreate.warehouseModal.subtitle'] }}</p>
              @if (warehousesLoading()) {
                <p class="muted">{{ s['adminAccount.warehouse.loading'] }}</p>
              } @else if (warehousesError()) {
                <p class="error-text" role="alert">{{ warehousesError() }}</p>
              } @else if (subWarehouses().length === 0) {
                <p class="muted">{{ s['adminAccount.warehouse.empty'] }}</p>
              } @else {
                <select class="select" [ngModel]="warehouseId()" (ngModelChange)="warehouseId.set($event)" [attr.aria-label]="s['adminAccountCreate.warehouseModal.title']">
                  <option [ngValue]="''" disabled>{{ s['adminAccount.warehouse.placeholder'] }}</option>
                  @for (w of subWarehouses(); track w.id) {
                    <option [ngValue]="w.id">{{ w.name }}</option>
                  }
                </select>
              }
            </div>
          }

          @if (zonePickerWanted()) {
            <tohfa-aa-zone-picker
              [editing]="false"
              [zoneView]="zoneView()"
              [loading]="zonesLoading()"
              [error]="zonesError()"
              [rows]="zoneRows()"
              [selected]="zoneId() ? [zoneId()] : []"
              (toggle)="zoneId.set($event)"
            ></tohfa-aa-zone-picker>
          }
        </div>
      </section>

      <div class="aa-stack">
        <section class="wf-panel">
          <div class="wf-panel-head"><h2>{{ s['adminAccountCreate.rules.title'] }}</h2></div>
          <div class="wf-panel-body">
            <ol class="aa-rules">
              <li>{{ s['adminAccountCreate.rules.super'] }}</li>
              <li>{{ s['adminAccountCreate.rules.tohfa'] }}</li>
              <li>{{ s['adminAccountCreate.rules.main'] }}</li>
            </ol>
          </div>
        </section>
        <p class="note">{{ s['adminAccount.create.infoNotice'] }}</p>
      </div>
    </div>

    @if (validation()) {
      <div class="note danger" role="alert">
        <strong>{{ s['adminAccount.validation.title'] }}</strong>
        <div>{{ validation() }}</div>
      </div>
    }
    @if (saveError()) {
      <p class="error-text" role="alert">{{ saveError() }}</p>
    }

    <div class="wf-footer-bar">
      <button type="button" class="btn btn-outline" (click)="nav.back()">{{ s['adminAccounts.action.cancel'] }}</button>
      <button type="button" class="btn btn-primary" (click)="save()" [disabled]="!sendable() || saving()">
        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
        {{ saving() ? s['adminAccount.create.saving'] : s['adminAccountCreate.action.create'] }}
      </button>
    </div>

    <tohfa-aa-created-modal [created]="created()" (done)="finish()"></tohfa-aa-created-modal>
  `,
})
export class AaCreateComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;
  readonly countryCode = '+91';
  readonly mobileMax = MOBILE_INPUT_MAX;

  private readonly can = (code: string) => this.rbac.can(code);

  readonly fullName = signal('');
  readonly mobile = signal('');
  readonly pickedRole = signal<CreateRoleKey | null>(null);
  readonly warehouseId = signal('');
  readonly zoneId = signal('');
  readonly restricted = signal(false);
  readonly validation = signal('');
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly created = signal<CreatedAccount | null>(null);

  // Role availability comes from the caller's permission codes, not from a role name (BR-28).
  readonly options = computed(() => buildRoleOptions(this.can));
  readonly allGrantable = computed(() => this.options().every((r) => r.allowed));
  readonly selectedRole = computed<CreateRoleKey>(() => this.pickedRole() ?? defaultRoleKey(this.options()) ?? 'SW');
  readonly selectedOption = computed(() => this.options().find((o) => o.key === this.selectedRole())!);
  readonly zoneView = computed(() => this.can(ADMIN_ACCOUNT_CODES.zoneView));
  readonly sendable = computed(() => this.selectedOption().allowed && this.selectedOption().blocked === null);
  readonly zonePickerWanted = computed(() => this.selectedRole() === 'FA' && this.selectedOption().allowed);

  readonly zones = signal<AdminZoneOptionDto[]>([]);
  readonly zonesLoading = signal(false);
  readonly zonesError = signal('');
  readonly zoneRows = computed(() => zonePickerRows(this.zones(), []));

  readonly warehouses = signal<WarehouseRowDto[]>([]);
  readonly warehousesLoading = signal(false);
  readonly warehousesError = signal('');
  readonly subWarehouses = computed(() => subWarehouseOptions(this.warehouses()));

  private zonesRequested = false;
  private warehousesRequested = false;

  ngOnInit(): void {
    this.loadPickers();
  }

  selectRole(key: CreateRoleKey, allowed: boolean): void {
    if (!allowed) {
      this.restricted.set(true);
      return;
    }
    this.restricted.set(false);
    this.saveError.set('');
    this.validation.set('');
    this.pickedRole.set(key);
    if (key !== 'SW') this.warehouseId.set('');
    if (key !== 'FA') this.zoneId.set('');
    this.loadPickers();
  }

  /** Each list is read only when its picker is on screen and the caller holds its read code. */
  private loadPickers(): void {
    if (this.zonePickerWanted() && this.zoneView() && !this.zonesRequested) {
      this.zonesRequested = true;
      this.zonesLoading.set(true);
      this.api
        .listZones()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (z) => {
            this.zones.set(z);
            this.zonesLoading.set(false);
          },
          error: (err: unknown) => {
            this.zonesRequested = false;
            this.zonesError.set(errorMessage(err));
            this.zonesLoading.set(false);
          },
        });
    }
    if (this.selectedRole() === 'SW' && this.can(ADMIN_ACCOUNT_CODES.warehouseList) && !this.warehousesRequested) {
      this.warehousesRequested = true;
      this.warehousesLoading.set(true);
      this.api
        .listActiveWarehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (rows) => {
            this.warehouses.set(rows);
            this.warehousesLoading.set(false);
          },
          error: (err: unknown) => {
            this.warehousesRequested = false;
            this.warehousesError.set(errorMessage(err));
            this.warehousesLoading.set(false);
          },
        });
    }
  }

  save(): void {
    if (!this.sendable() || this.saving()) return;
    const role = this.selectedRole();
    const req = buildCreateRequest({ role, fullName: this.fullName(), mobile: this.mobile(), zoneId: this.zoneId(), warehouseId: this.warehouseId() });
    if (req.kind === 'invalid') {
      this.validation.set(this.s[INVALID_MESSAGE[req.reason]]);
      return;
    }
    this.validation.set('');
    this.saveError.set('');
    this.saving.set(true);
    const call: Observable<{ userId: string; adminCode: string; fullName: string }> =
      req.kind === 'subAdmin' ? this.api.createSubAdmin(req.body) : this.api.createAdminAccount(req.body);
    const mobile = req.body.mobile;
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // Only a real 201 gets here: the Created modal is the success state.
      next: (res) => {
        this.saving.set(false);
        this.created.set({ userId: res.userId, adminCode: res.adminCode, fullName: res.fullName, role: req.kind === 'subAdmin' ? 'SW' : role, mobile });
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(conflictAwareMessage(err, 'adminAccount.error.conflict'));
      },
    });
  }

  finish(): void {
    this.created.set(null);
    this.nav.toDirectory();
  }
}
