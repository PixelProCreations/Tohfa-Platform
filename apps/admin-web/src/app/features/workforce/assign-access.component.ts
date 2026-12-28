/**
 * Assign & Access (`/workforce?view=assign-access[&role=CODE]`): the Super Admin mobile
 * AssignAccessScreen (origin/Dev apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/
 * AssignAccessScreen.tsx, design SA-M14 Assign & Access). Pick an admin user (GET /admin/accounts,
 * readable with role.definition.view) or a role, and see that role's module permissions from
 * GET /roles.
 *
 *   Select Admin User   the admin directory; picking one shows their role
 *   Assign Role         the role definitions from the server (kept in the URL as `role`)
 *   Module Permissions  one row per module; Access is on where the role holds a grant, the
 *                       Permissions list shows them
 *
 * BR-300: a viewer holding role.permission.edit (Super Admin) edits the grants of a role the
 * server marks `editable`. Edits are a local draft, saved with PUT /roles/{code}/permissions after
 * a confirmation; "Reset to defaults" (DELETE .../overrides) is confirmed too. Every decision is
 * a tested pure helper in workforce-roles.logic.ts. A locked role or a viewer without the
 * permission sees the same table read-only, with a note saying why. As on mobile there is no role
 * type, select-all or per-module expiry: the API has none.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { AssignAccessConfirmComponent } from './assign-access-confirm.component';
import { AssignAccessPermissionsComponent } from './assign-access-permissions.component';
import type { AdminAccountListItemDto, GrantScope, RoleDefinitionDto } from './workforce-roles.api';
import {
  MODULE_ICON_SYMBOL,
  accessModuleRows,
  assignPickerState,
  assignRoleOptions,
  assignUserOptions,
  canViewRoles,
  editModuleDisplayRows,
  editorMode,
  grantDraftBody,
  grantEditorModules,
  grantWriteErrorMessage,
  moduleToggle,
  readModuleDisplayRows,
  readOnlyNoteKey,
  roleCodeForAdminUser,
  setDraftScope,
  violationLines,
  type AssignPickerState,
  type EditModuleDisplayRow,
  type GrantDraft,
  type ModuleDisplayRow,
  type ModuleIconKind,
} from './workforce-roles.logic';
import { WorkforceRolesService } from './workforce-roles.service';
import { WorkforceRolesStore } from './workforce-roles.store';
import { rt, type RolesStringKey } from './workforce-roles.strings';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';

type DisplayRow = ModuleDisplayRow & Partial<Pick<EditModuleDisplayRow, 'changed' | 'switchDisabled'>>;

@Component({
  selector: 'tohfa-wf-assign-access',
  standalone: true,
  imports: [CommonModule, WorkforceNotAvailableComponent, AssignAccessPermissionsComponent, AssignAccessConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-roles.css'],
  template: `
    <tohfa-wf-not-available *ngIf="!allowed; else page" [message]="deniedMessage"></tohfa-wf-not-available>
    <ng-template #page>
      <header class="wf-page-header">
        <div class="wf-title-wrap">
          <span class="wf-title-chip" aria-hidden="true">
            <span class="material-symbols-outlined">verified_user</span>
          </span>
          <div>
            <h1 class="wf-title">{{ t('staffAccess.assign.title') }}</h1>
            <p class="wf-page-sub">{{ selected()?.name ?? '' }}</p>
          </div>
        </div>
        <div class="wf-actions">
          <button type="button" class="btn btn-outline" (click)="nav.back()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            {{ s['workforce.back'] }}
          </button>
        </div>
      </header>

      <section class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">manage_accounts</span>
            {{ t('staffAccess.assign.role') }}
          </h2>
        </div>
        <div class="wf-panel-body wr-selects">
          <div class="field">
            <label class="label" for="wr-user">
              {{ t('staffAccess.assign.user') }}<span class="wr-required">{{ t('staffAccess.common.required') }}</span>
            </label>
            <select id="wr-user" class="select" [disabled]="userState() !== 'ready' || busy()" (change)="pickUser($any($event.target).value)">
              <option value="" [selected]="userId() === undefined">{{ dash }}</option>
              <option *ngFor="let u of userOptions(); trackBy: byValue" [value]="u.value" [selected]="u.selected">
                {{ t('staffAccounts.assign.userOption', { name: u.name, role: u.roleName }) }}
              </option>
            </select>
            <p *ngIf="userHint() as hint" class="wr-hint">{{ hint }}</p>
            <div *ngIf="userState() === 'failed'" class="note danger" role="alert">
              {{ message(adminError()) }}
              <button type="button" class="link-btn" (click)="loadAdmins()">{{ t('async.retry') }}</button>
            </div>
          </div>

          <div class="field">
            <label class="label" for="wr-role">
              {{ t('staffAccess.assign.role') }}<span class="wr-required">{{ t('staffAccess.common.required') }}</span>
            </label>
            <select id="wr-role" class="select" [disabled]="roleState() !== 'ready' || busy()" (change)="pickRole($any($event.target).value)">
              <option value="" [selected]="roleCode() === undefined">{{ dash }}</option>
              <option *ngFor="let r of roleOptions(); trackBy: byValue" [value]="r.value" [selected]="r.selected">{{ r.label }}</option>
            </select>
            <p *ngIf="roleHint() as hint" class="wr-hint">{{ hint }}</p>
          </div>
        </div>
      </section>

      <section class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">grid_view</span>
            {{ t('staffAccess.assign.modules') }}
          </h2>
          <span class="badge badge-muted">{{ t('staffAccess.assign.moduleCount', { count: displayRows().length }) }}</span>
        </div>

        <div *ngIf="(store.loading() && !store.list()) || store.error() !== null" class="wf-panel-body">
          <div *ngIf="store.loading() && !store.list()" class="state" role="status" aria-live="polite">
            <p class="state-title">{{ t('staffAccounts.assign.loading') }}</p>
          </div>
          <div *ngIf="store.error() as err" class="note danger" role="alert">
            {{ message(err) }}
            <button type="button" class="link-btn" (click)="store.load(true)">{{ t('async.retry') }}</button>
          </div>
        </div>

        <div class="wf-panel-flush">
          <div class="wf-table-card">
            <table class="wf-table">
              <thead>
                <tr>
                  <th class="wr-num">{{ t('staffAccess.assign.col.num') }}</th>
                  <th>{{ t('staffAccess.assign.col.module') }}</th>
                  <th class="wr-center">{{ t('staffAccess.assign.col.permissions') }}</th>
                  <th class="wr-center">{{ t('staffAccess.assign.col.access') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of displayRows(); trackBy: byModule">
                  <td class="wr-num">{{ row.index }}</td>
                  <td>
                    <div class="wr-module-cell">
                      <span class="wr-icon-box small" aria-hidden="true">
                        <span class="material-symbols-outlined">{{ moduleIcon(row.icon) }}</span>
                      </span>
                      <div>
                        <div class="name">{{ row.module }}</div>
                        <div *ngIf="row.override || row.changed" class="wr-badges">
                          <span *ngIf="row.override" class="badge badge-warn">{{ t('staffAccounts.assign.override') }}</span>
                          <span *ngIf="row.changed" class="badge badge-info">{{ t('staffAccounts.assign.unsaved') }}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td class="wr-center">
                    <button type="button" class="btn btn-outline btn-sm" [disabled]="!row.permEnabled" (click)="permModule.set(row.module)">
                      {{ row.permLabel }}
                      <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
                    </button>
                  </td>
                  <td class="wr-center">
                    <label class="switch">
                      <input
                        type="checkbox"
                        [checked]="row.accessOn"
                        [disabled]="!editing() || row.switchDisabled"
                        (change)="onModuleSwitch(row.module, $any($event.target).checked, $event)"
                        [attr.aria-label]="row.module"
                      />
                      <span class="switch-track"></span>
                    </label>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <p *ngIf="editing() && pendingBody() as body" class="wr-hint">
        {{ t('staffAccounts.assign.pendingCount', { count: body.grants.length }) }}
      </p>
      <p *ngIf="writeError() !== null" class="note danger wr-pre" role="alert">{{ writeErrorText() }}</p>
      <p *ngIf="notice() as n" class="note ok" role="status">
        {{ t(n === 'saved' ? 'staffAccounts.assign.savedNote' : 'staffAccounts.assign.resetNote') }}
      </p>

      <div class="wf-footer-bar">
        <button type="button" class="btn btn-outline" (click)="nav.back()">{{ s['staff.common.close'] }}</button>
        <button *ngIf="editing()" type="button" class="btn btn-outline" [disabled]="busy() || !hasOverrides()" (click)="confirm.set('reset')">
          {{ t('staffAccounts.assign.reset') }}
        </button>
        <button *ngIf="editing()" type="button" class="btn btn-primary" [disabled]="pendingBody() === null || busy()" (click)="confirm.set('save')">
          {{ t(saving() ? 'staffAccounts.assign.saving' : 'staffAccounts.assign.save') }}
        </button>
      </div>
      <p *ngIf="readOnlyNote() as note" class="note">{{ note }}</p>

      <tohfa-wf-assign-access-permissions
        *ngIf="permModule() as mod"
        [module]="mod"
        [editModule]="sheetEditModule()"
        [readGrants]="sheetReadGrants()"
        [busy]="busy()"
        (changed)="applyGrant($event)"
        (closed)="permModule.set(null)"
      ></tohfa-wf-assign-access-permissions>

      <tohfa-wf-assign-access-confirm
        *ngIf="confirm() === 'save'"
        [title]="t('staffAccounts.assign.confirmSaveTitle')"
        [message]="confirmSaveMessage()"
        (cancelled)="confirm.set(null)"
        (confirmed)="save()"
      ></tohfa-wf-assign-access-confirm>
      <tohfa-wf-assign-access-confirm
        *ngIf="confirm() === 'reset'"
        [title]="t('staffAccounts.assign.confirmResetTitle')"
        [message]="confirmResetMessage()"
        [destructive]="true"
        (cancelled)="confirm.set(null)"
        (confirmed)="reset()"
      ></tohfa-wf-assign-access-confirm>
    </ng-template>
  `,
})
export class AssignAccessComponent {
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(WorkforceRolesService);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(WorkforceNav);
  readonly store = inject(WorkforceRolesStore);
  readonly s = WORKFORCE_STRINGS;
  readonly t = rt;
  readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly deniedMessage = rt('staffAccess.denied.roles');

  private readonly can = (code: string) => this.rbac.can(code);
  readonly allowed = canViewRoles(this.can);

  readonly roleCode = signal<string | undefined>(undefined);
  readonly userId = signal<string | undefined>(undefined);
  /** The module whose Permissions list is open (by name, so it follows draft edits). */
  readonly permModule = signal<string | null>(null);
  readonly draft = signal<GrantDraft>({});
  readonly notice = signal<'saved' | 'reset' | null>(null);
  readonly writeError = signal<unknown>(null);
  readonly confirm = signal<'save' | 'reset' | null>(null);
  readonly saving = signal(false);
  readonly resetting = signal(false);
  readonly busy = computed(() => this.saving() || this.resetting());

  readonly adminItems = signal<AdminAccountListItemDto[]>([]);
  readonly adminLoading = signal(false);
  readonly adminError = signal<unknown>(null);
  private adminSub: Subscription | null = null;

  readonly roles = computed(() => this.store.list()?.items ?? []);
  readonly selected = computed<RoleDefinitionDto | undefined>(() => this.roles().find((r) => r.code === this.roleCode()));
  readonly mode = computed(() => editorMode(this.can, this.selected()));
  readonly editing = computed(() => this.mode() === 'edit' && this.roleCode() !== undefined);

  readonly readRows = computed(() => accessModuleRows(this.roles(), this.roleCode()));
  readonly modules = computed(() => {
    const code = this.roleCode();
    return this.editing() && code !== undefined ? grantEditorModules(this.roles(), code, this.draft()) : [];
  });
  readonly displayRows = computed<DisplayRow[]>(() =>
    this.editing() ? editModuleDisplayRows(this.modules(), this.busy()) : readModuleDisplayRows(this.readRows()),
  );
  readonly pendingBody = computed(() => {
    const code = this.roleCode();
    return this.editing() && code !== undefined ? grantDraftBody(this.roles(), code, this.draft()) : null;
  });
  readonly hasOverrides = computed(() => (this.selected()?.overrides.length ?? 0) > 0);

  readonly roleOptions = computed(() => assignRoleOptions(this.roles(), this.roleCode()));
  readonly userOptions = computed(() => assignUserOptions(this.adminItems(), this.roles(), this.userId()));
  readonly userState = computed(() =>
    assignPickerState({ loading: this.adminLoading(), failed: this.adminError() !== null, count: this.adminItems().length }),
  );
  readonly roleState = computed(() =>
    assignPickerState({ loading: this.store.loading(), failed: this.store.error() !== null, count: this.roles().length }),
  );
  readonly userHint = computed(() => USER_HINT[this.userState()]);
  readonly roleHint = computed(() => ROLE_HINT[this.roleState()]);

  readonly readOnlyNote = computed(() => {
    const key = readOnlyNoteKey(this.mode());
    return key === null ? null : rt(key, { role: this.selected()?.name ?? '' });
  });
  readonly writeErrorText = computed(() => {
    const err = this.writeError();
    const lines = violationLines(err, this.roles()).map((v) =>
      rt('staffAccounts.assign.violation', { permission: v.permission, reason: rt(v.reasonKey) }),
    );
    return [grantWriteErrorMessage(err), ...lines].join('\n');
  });
  readonly confirmSaveMessage = computed(() =>
    rt('staffAccounts.assign.confirmSaveMessage', { count: this.pendingBody()?.grants.length ?? 0, role: this.selected()?.name ?? '' }),
  );
  readonly confirmResetMessage = computed(() => rt('staffAccounts.assign.confirmResetMessage', { role: this.selected()?.name ?? '' }));

  readonly sheetEditModule = computed(() => (this.editing() ? this.modules().find((m) => m.module === this.permModule()) : undefined));
  readonly sheetReadGrants = computed(() =>
    this.editing() ? [] : (this.readRows().find((r) => r.module === this.permModule())?.grants ?? []),
  );

  constructor() {
    // The same instance stays mounted when only `role` changes: follow the URL.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const role = p.get('role');
      this.setRoleCode(role === null || role === '' ? undefined : role);
    });
    // No request without role.definition.view (the host refuses the view too).
    if (this.allowed) {
      this.store.load();
      this.loadAdmins();
    }
    this.destroyRef.onDestroy(() => this.adminSub?.unsubscribe());
  }

  loadAdmins(): void {
    this.adminSub?.unsubscribe();
    this.adminLoading.set(true);
    this.adminError.set(null);
    this.adminSub = this.api.adminDirectory().subscribe({
      next: (state) => {
        this.adminItems.set(state.items);
        this.adminLoading.set(state.loading);
      },
      error: (err: unknown) => {
        this.adminError.set(err);
        this.adminLoading.set(false);
      },
    });
  }

  /** A different role starts a fresh draft: edits belong to the role they were made on. */
  private setRoleCode(code: string | undefined): void {
    if (code !== this.roleCode()) {
      this.draft.set({});
      this.notice.set(null);
      this.writeError.set(null);
      this.permModule.set(null);
    }
    this.roleCode.set(code);
  }

  pickRole(code: string): void {
    this.nav.go('assign-access', { role: code }, true);
  }

  /** The table then shows the picked user's own role and its grants. */
  pickUser(id: string): void {
    this.userId.set(id === '' ? undefined : id);
    const user = this.adminItems().find((a) => a.id === id);
    if (user !== undefined) this.nav.go('assign-access', { role: roleCodeForAdminUser(user, this.roles()) }, true);
  }

  applyToDraft(patch: Record<string, GrantScope>): void {
    const code = this.roleCode();
    if (code === undefined || !this.editing()) return;
    let next = this.draft();
    for (const [permission, scope] of Object.entries(patch)) next = setDraftScope(this.roles(), code, next, permission, scope);
    this.draft.set(next);
    this.notice.set(null);
    this.writeError.set(null);
  }

  applyGrant(change: { code: string; scope: GrantScope }): void {
    this.applyToDraft({ [change.code]: change.scope });
  }

  onModuleSwitch(module: string, on: boolean, event: Event): void {
    const mod = this.modules().find((m) => m.module === module);
    if (mod === undefined) return;
    const patch = moduleToggle(mod, on);
    if (patch === null) {
      // No default to restore in this module: let the admin pick in its list instead of granting it all.
      (event.target as HTMLInputElement).checked = false;
      this.permModule.set(module);
    } else {
      this.applyToDraft(patch);
    }
  }

  /** BR-300: only after Confirm; the draft is cleared only once the server answered. */
  save(): void {
    this.confirm.set(null);
    const code = this.roleCode();
    const body = this.pendingBody();
    if (code === undefined || body === null || !this.editing()) return;
    this.saving.set(true);
    this.writeError.set(null);
    this.api.updateRolePermissions(code, body).subscribe({
      next: (role) => {
        this.store.applySaved(role);
        this.draft.set({});
        this.notice.set('saved');
        this.saving.set(false);
      },
      error: (err: unknown) => {
        this.writeError.set(err);
        this.saving.set(false);
        this.store.load(true);
      },
    });
  }

  /** BR-300: only after Confirm. */
  reset(): void {
    this.confirm.set(null);
    const code = this.roleCode();
    if (code === undefined || !this.editing()) return;
    this.resetting.set(true);
    this.writeError.set(null);
    this.api.resetRoleOverrides(code).subscribe({
      next: (role) => {
        this.store.applySaved(role);
        this.draft.set({});
        this.notice.set('reset');
        this.resetting.set(false);
      },
      error: (err: unknown) => {
        this.writeError.set(err);
        this.resetting.set(false);
        this.store.load(true);
      },
    });
  }

  moduleIcon(kind: ModuleIconKind): string {
    return MODULE_ICON_SYMBOL[kind];
  }

  message(err: unknown): string {
    return errorMessage(err);
  }

  byValue(_: number, o: { value: string }): string {
    return o.value;
  }

  byModule(_: number, row: DisplayRow): string {
    return row.module;
  }
}

const HINT = (key: RolesStringKey | null): string | null => (key === null ? null : rt(key));

const USER_HINT: Readonly<Record<AssignPickerState, string | null>> = {
  loading: HINT('staffAccounts.assign.loading'),
  failed: HINT('staffAccounts.assign.usersFailed'),
  empty: HINT('staffAccounts.assign.noUsers'),
  ready: null,
};

/** The role load error is drawn with its retry in the module card. */
const ROLE_HINT: Readonly<Record<AssignPickerState, string | null>> = {
  loading: HINT('staffAccounts.assign.loading'),
  failed: null,
  empty: HINT('staffAccounts.assign.noRoles'),
  ready: null,
};
