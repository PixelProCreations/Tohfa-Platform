/**
 * Mobile AdminPermissionsMatrixScreen (BR-109), `?view=matrix`: every role's grants exactly as
 * GET /roles reports them, read-only (no grant editing here, as on mobile). Nothing is a client
 * literal: the roles, their names and order, every permission code, its description and each
 * grant's scope/predicate come from the server. Gated on role.definition.view; without it the view
 * says so and sends no request. Web layout: one table per module, a column per compared role.
 */
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { AdminAccountsActor } from './admin-accounts.actor';
import {
  filterMatrixRows,
  groupRowsByModule,
  matrixGate,
  scopeLabelKey,
  toggleRoleSelection,
  visibleRoleCodes,
} from './admin-accounts-governance.logic';
import { permissionMatrix, type MatrixRow } from './admin-accounts.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AA_STRINGS, aat } from './admin-accounts.strings';

@Component({
  selector: 'tohfa-aa-matrix',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span></span>
        <div>
          <h1 class="wf-title">{{ s['adminGovernance.matrix.title'] }}</h1>
          <p class="wf-page-sub">{{ s['adminGovernance.matrix.subtitle'] }}</p>
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        {{ s['adminGovernance.back'] }}
      </button>
    </div>

    @if (!available()) {
      <div class="state" role="status">
        <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">lock</span>
        <p class="state-title">{{ s['adminGovernance.matrix.unavailable.title'] }}</p>
        <p class="state-subtitle">{{ s['adminGovernance.matrix.unavailable.message'] }}</p>
      </div>
    } @else if (actor.rolesLoading()) {
      <div class="state" role="status"><p class="state-subtitle">{{ s['adminGovernance.matrix.loading'] }}</p></div>
    } @else if (actor.rolesError()) {
      <div class="state" role="alert">
        <p class="state-title">{{ s['adminGovernance.matrix.error.title'] }}</p>
        <p class="state-subtitle">{{ errorText() }}</p>
        <button type="button" class="btn btn-outline btn-sm" (click)="actor.refreshRoles()">{{ s['async.retry'] }}</button>
      </div>
    } @else if (matrix().roleCodes.length === 0) {
      <div class="state">
        <p class="state-title">{{ s['adminGovernance.matrix.empty.title'] }}</p>
        <p class="state-subtitle">{{ s['adminGovernance.matrix.empty.message'] }}</p>
      </div>
    } @else {
      <p class="note">{{ s['adminGovernance.matrix.readOnlyNote'] }}</p>
      <div class="wf-toolbar-card">
        <div class="wf-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            class="input"
            type="search"
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
            [placeholder]="s['adminGovernance.matrix.search.placeholder']"
            [attr.aria-label]="s['adminGovernance.matrix.search.placeholder']"
          />
        </div>
        <span class="muted">{{ countText() }}</span>
      </div>
      <p class="section-label">{{ s['adminGovernance.matrix.compare.label'] }}</p>
      <div class="aa-chips" role="group">
        @for (code of matrix().roleCodes; track code) {
          <button type="button" class="aa-chip" role="checkbox" [class.active]="columns().includes(code)" [attr.aria-checked]="columns().includes(code)" (click)="toggle(code)">
            {{ matrix().roleNames[code] ?? code }}
            <span class="aa-chip-code">{{ code }}</span>
          </button>
        }
      </div>

      @if (groups().length === 0) {
        <div class="state">
          <p class="state-title">{{ s['adminGovernance.matrix.noResults.title'] }}</p>
          <p class="state-subtitle">{{ s['adminGovernance.matrix.noResults.message'] }}</p>
        </div>
      }
      @for (group of groups(); track group.module) {
        <p class="aa-module">{{ group.module }}</p>
        <div class="wf-table-card">
          <table class="wf-table">
            <thead>
              <tr>
                <th></th>
                @for (code of columns(); track code) {
                  <th>{{ matrix().roleNames[code] ?? code }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of group.rows; track row.code) {
                <tr>
                  <td>
                    <span class="aa-code">{{ row.code }}</span>
                    <span class="aa-predicate">{{ row.description }}</span>
                  </td>
                  @for (code of columns(); track code) {
                    <td [class.aa-cell-no]="cell(row, code) === null">
                      {{ scopeText(row, code) }}
                      @if (cell(row, code)?.predicate) {
                        <span class="aa-predicate">{{ cell(row, code)?.predicate }}</span>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class AaMatrixComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  readonly actor = inject(AdminAccountsActor);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;

  readonly available = computed(() => matrixGate((code) => this.rbac.can(code)).available);
  readonly query = signal('');
  readonly selected = signal<string[] | null>(null);
  readonly matrix = computed(() => permissionMatrix(this.actor.roles()));
  readonly columns = computed(() => visibleRoleCodes(this.matrix().roleCodes, this.selected()));
  readonly groups = computed(() => groupRowsByModule(filterMatrixRows(this.matrix().rows, this.query())));
  readonly countText = computed(() => aat('adminGovernance.matrix.count', { count: this.groups().reduce((n, g) => n + g.rows.length, 0) }));
  readonly errorText = computed(() => errorMessage(this.actor.rolesError()));

  ngOnInit(): void {
    if (this.available()) this.actor.load();
  }

  toggle(code: string): void {
    this.selected.set(toggleRoleSelection(this.selected(), code, this.matrix().roleCodes));
  }

  cell(row: MatrixRow, code: string) {
    return row.cells[code] ?? null;
  }

  scopeText(row: MatrixRow, code: string): string {
    return this.s[scopeLabelKey(this.cell(row, code))];
  }
}
