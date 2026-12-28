/**
 * Mobile CreateAdminAccountScreen in edit mode (EditAdminRoute), `?view=edit&id=`.
 *
 * The account is re-read from GET /admin/accounts/{id} (mobile passes the row object). Name,
 * mobile and role are read-only: the server has no route to edit them. The only write is a Farmer
 * Admin's zone set (PUT /admin/accounts/{id}/zones, admin.farmer_admin.assign_zones, BR-113); after
 * it the module returns to the directory (mobile toDirectory). Disable is offered per disableOffer,
 * fed by the BR-110 decision (GET /auth/me + GET /roles), and confirmed first; a DISABLED account
 * gets the "not available yet" note instead of a re-enable action (BR-110).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { AdminAccountStatus, AdminZoneOptionDto } from './admin-accounts.api';
import { AdminAccountsActor } from './admin-accounts.actor';
import { accountActions, detailToAdminAccountData, type AdminAccountData } from './admin-accounts-flow.logic';
import { conflictAwareMessage } from './admin-accounts-governance.logic';
import { ADMIN_ACCOUNT_CODES, disableOffer, editZonesAllowed, roleLabelKey, zoneEditPlan, zonePickerRows } from './admin-accounts.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';
import { AaNotAvailableComponent } from './aa-not-available.component';
import { AaZonePickerComponent } from './aa-zone-picker.component';

interface Notice {
  tone: 'ok' | 'warn' | 'danger';
  title: string;
  body: string;
}

@Component({
  selector: 'tohfa-aa-edit',
  standalone: true,
  imports: [AaZonePickerComponent, AaNotAvailableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">manage_accounts</span></span>
        <div>
          <h1 class="wf-title">{{ s['adminAccountCreate.title.edit'] }}</h1>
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

    @if (loading()) {
      <div class="state" role="status"><p class="state-subtitle">{{ s['adminAccounts.detail.loading'] }}</p></div>
    } @else if (loadError()) {
      <div class="state" role="alert">
        <p class="state-title">{{ s['adminAccounts.detail.error.title'] }}</p>
        <p class="state-subtitle">{{ loadError() }}</p>
        <button type="button" class="btn btn-outline btn-sm" (click)="load()">{{ s['async.retry'] }}</button>
      </div>
    } @else if (!data()) {
      <tohfa-aa-not-available></tohfa-aa-not-available>
    } @else {
      @if (data(); as d) {
        @if (notice(); as n) {
          <div [class]="'note ' + n.tone" role="status">
            <strong>{{ n.title }}</strong>
            <div>{{ n.body }}</div>
          </div>
        }
        <section class="wf-panel">
          <div class="wf-panel-body aa-stack">
            <label class="field">
              <span class="label">{{ s['adminAccountCreate.field.name'] }}</span>
              <input class="input" type="text" [value]="d.fullName" readonly />
            </label>
            <label class="field">
              <span class="label">{{ s['adminAccountCreate.field.mobile'] }}</span>
              <input class="input" type="tel" value="" [placeholder]="s['adminAccountCreate.field.mobileHidden']" readonly />
            </label>
            <div class="field">
              <span class="label">{{ s['adminAccountCreate.field.role'] }}</span>
              <div class="aa-chips"><span class="aa-chip active">{{ s[roleKey()] }}</span></div>
            </div>
            @if (zoneEditAllowed()) {
              <tohfa-aa-zone-picker
                [editing]="true"
                [zoneView]="zoneView()"
                [loading]="zonesLoading()"
                [error]="zonesError()"
                [rows]="zoneRows()"
                [selected]="selectedZoneIds()"
                (toggle)="toggleZone($event)"
              ></tohfa-aa-zone-picker>
            }
            <p class="note">{{ s['adminAccountCreate.edit.readOnlyNote'] }}</p>
          </div>
        </section>

        @if (zoneEditAllowed()) {
          <p class="muted">{{ s['adminAccountCreate.edit.zonesOnlyNote'] }}</p>
        }
        @if (saveError()) {
          <p class="error-text" role="alert">{{ saveError() }}</p>
        }
        @if (offer() === 'alreadyDisabled') {
          <p class="note warn">{{ s['adminAccount.reactivate.unavailable'] }}</p>
        }
        @if (offer() === 'notAllowed') {
          <p class="note">{{ s['adminAccountCreate.disable.notAllowed'] }}</p>
        }
        @if (disableError()) {
          <p class="error-text" role="alert">{{ disableError() }}</p>
        }

        <div class="wf-footer-bar">
          @if (offer() === 'offer') {
            <button type="button" class="btn btn-danger" (click)="confirmOpen.set(true)" [disabled]="disabling()">
              <span class="material-symbols-outlined" aria-hidden="true">block</span>
              {{ disabling() ? s['adminAccount.disable.saving'] : s['adminAccountCreate.action.disable'] }}
            </button>
          }
          <button type="button" class="btn btn-outline" (click)="nav.back()">{{ s['adminAccounts.action.cancel'] }}</button>
          <button type="button" class="btn btn-primary" (click)="saveZones()" [disabled]="!zoneSaveReady() || saving()">
            <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
            {{ saving() ? s['adminAccountCreate.action.saving'] : s['adminAccountCreate.action.save'] }}
          </button>
        </div>

        @if (confirmOpen()) {
          <div class="wf-modal-backdrop" role="presentation" (click)="confirmOpen.set(false)">
            <div class="wf-modal" role="alertdialog" aria-modal="true" (click)="$event.stopPropagation()">
              <div class="wf-modal-head"><h3>{{ s['adminAccount.disable.confirmTitle'] }}</h3></div>
              <div class="wf-modal-body"><p>{{ confirmBody() }}</p></div>
              <div class="wf-modal-foot">
                <button type="button" class="btn btn-outline" (click)="confirmOpen.set(false)">{{ s['adminAccount.disable.cancel'] }}</button>
                <button type="button" class="btn btn-danger" (click)="disable()">{{ s['adminAccount.disable.confirmAction'] }}</button>
              </div>
            </div>
          </div>
        }
      }
    }
  `,
})
export class AaEditComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly actor = inject(AdminAccountsActor);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;

  private readonly can = (code: string) => this.rbac.can(code);

  readonly id = signal<string | null>(null);
  readonly data = signal<AdminAccountData | null>(null);
  readonly status = signal<AdminAccountStatus>('ACTIVE');
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly selectedZoneIds = signal<string[]>([]);
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly disabling = signal(false);
  readonly disableError = signal('');
  readonly confirmOpen = signal(false);
  readonly notice = signal<Notice | null>(null);

  readonly zones = signal<AdminZoneOptionDto[]>([]);
  readonly zonesLoading = signal(false);
  readonly zonesError = signal('');

  readonly roleKey = computed(() => roleLabelKey(this.data()?.role ?? 'SW'));
  readonly zoneView = computed(() => this.can(ADMIN_ACCOUNT_CODES.zoneView));
  // BR-113: the only edit route is PUT /admin/accounts/{id}/zones, for a Farmer Admin target.
  readonly zoneEditAllowed = computed(() => editZonesAllowed(this.can, { roles: this.data()?.roleCodes ?? [] }));
  readonly zoneSaveReady = computed(() => this.zoneEditAllowed() && this.zoneView());
  readonly zoneRows = computed(() => zonePickerRows(this.zones(), this.selectedZoneIds()));
  readonly canDisableTarget = computed(() => {
    const d = this.data();
    return d === null ? undefined : accountActions({ can: this.can, me: this.actor.me(), roles: this.actor.roles(), target: { ...d, status: this.status() } }).disable;
  });
  readonly offer = computed(() => disableOffer({ can: this.can, canDisableTarget: this.canDisableTarget(), status: this.status() }));
  readonly confirmBody = computed(() => aat('adminAccount.disable.confirmBody', { name: this.data()?.fullName ?? '' }));

  ngOnInit(): void {
    this.actor.load();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const id = p.get('id');
      if (id !== this.id()) {
        this.id.set(id);
        this.load();
      }
    });
  }

  load(): void {
    const id = this.id();
    this.data.set(null);
    this.notice.set(null);
    if (id === null || id === '') return;
    this.loading.set(true);
    this.loadError.set('');
    this.api
      .getAdminAccount(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const d = detailToAdminAccountData(dto);
          this.data.set(d);
          this.status.set(dto.status);
          this.selectedZoneIds.set(d?.zoneIds ?? []);
          this.loading.set(false);
          this.loadZones();
        },
        error: (err: unknown) => {
          this.loadError.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  private loadZones(): void {
    if (!this.zoneEditAllowed() || !this.zoneView()) return;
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
          this.zonesError.set(errorMessage(err));
          this.zonesLoading.set(false);
        },
      });
  }

  toggleZone(id: string): void {
    this.saveError.set('');
    const now = this.selectedZoneIds();
    this.selectedZoneIds.set(now.includes(id) ? now.filter((z) => z !== id) : [...now, id]);
  }

  saveZones(): void {
    const d = this.data();
    if (!this.zoneSaveReady() || this.saving() || d?.id === undefined) return;
    const plan = zoneEditPlan(d.zoneIds ?? [], this.selectedZoneIds());
    if (plan === 'empty') {
      this.notice.set({ tone: 'danger', title: this.s['adminAccount.validation.title'], body: this.s['adminAccountCreate.validation.zonesEmpty'] });
      return;
    }
    if (plan === 'unchanged') {
      this.notice.set({ tone: 'warn', title: this.s['adminAccountCreate.zones.unchangedTitle'], body: this.s['adminAccountCreate.zones.unchangedBody'] });
      return;
    }
    this.saving.set(true);
    this.saveError.set('');
    this.api
      .updateAdminZones(d.id, plan.zoneIds)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Only a real 200: back to the directory (mobile onSuccess -> toDirectory).
        next: () => {
          this.saving.set(false);
          this.nav.toDirectory();
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.saveError.set(conflictAwareMessage(err, 'adminAccount.error.conflict'));
        },
      });
  }

  /** Only DISABLE exists on the server; there is no re-enable route (BR-110). */
  disable(): void {
    this.confirmOpen.set(false);
    const id = this.data()?.id;
    if (this.offer() !== 'offer' || this.disabling() || id === undefined) return;
    this.disabling.set(true);
    this.disableError.set('');
    this.api
      .disableAdminAccount(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // Only a real 200: the status shown is the server's, not an assumption.
        next: (res) => {
          this.disabling.set(false);
          this.status.set(res.status);
          this.notice.set({ tone: 'ok', title: this.s['adminAccount.disable.doneTitle'], body: aat('adminAccount.disable.doneBody', { name: res.fullName }) });
        },
        error: (err: unknown) => {
          this.disabling.set(false);
          this.disableError.set(conflictAwareMessage(err, 'adminAccount.error.lastSuperAdmin'));
        },
      });
  }
}
