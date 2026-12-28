/**
 * The Permissions list of one module (mobile Assign Access permissions sheet). In edit mode
 * (BR-300, role.permission.edit and an editable role) every permission of the module is listed
 * with its switch, its scope chips where the ceiling allows more than one, its "Custom" /
 * "Unsaved" badges and, when it can never be granted, the reason. Edits only change the parent's
 * local draft (`changed`); nothing is sent from here. Read-only, the role's grants are listed with
 * the default an in-app override replaced.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import type { GrantScope, RolePermissionGrantDto } from './workforce-roles.api';
import { SCOPE_LABEL, grantBlockKey, type GrantModule, type GrantRow } from './workforce-roles.logic';
import { rt } from './workforce-roles.strings';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-wf-assign-access-permissions',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-roles.css'],
  template: `
    <div class="wf-modal-backdrop" (click)="closed.emit()">
      <div class="wf-modal" role="dialog" aria-modal="true" [attr.aria-label]="title()" (click)="$event.stopPropagation()">
        <div class="wf-modal-head">
          <h3>{{ title() }}</h3>
          <button type="button" class="btn btn-outline btn-sm" (click)="closed.emit()" [attr.aria-label]="close">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <div class="wf-modal-body">
          <ng-container *ngIf="editModule as mod; else readList">
            <div *ngFor="let row of mod.rows; trackBy: byCode" class="wr-grant">
              <div class="wr-grant-head">
                <div class="wr-grant-text">
                  <p>{{ row.description }}</p>
                  <p class="wr-grant-meta">{{ t('staffAccess.assign.grantMeta', { code: row.code, scope: scopeLabel(row.scope) }) }}</p>
                  <p class="wr-grant-meta">{{ t('staffAccounts.assign.defaultScope', { scope: scopeLabel(row.defaultScope) }) }}</p>
                </div>
                <label class="switch">
                  <input
                    type="checkbox"
                    [checked]="row.scope !== 'none'"
                    [disabled]="busy || (row.scope === 'none' && row.onScope === null)"
                    (change)="toggle(row, $any($event.target).checked)"
                    [attr.aria-label]="row.description"
                  />
                  <span class="switch-track"></span>
                </label>
              </div>
              <div *ngIf="row.isOverride || row.changed" class="wr-badges">
                <span *ngIf="row.isOverride" class="badge badge-warn">{{ t('staffAccounts.assign.override') }}</span>
                <span *ngIf="row.changed" class="badge badge-info">{{ t('staffAccounts.assign.unsaved') }}</span>
              </div>
              <div *ngIf="row.scope !== 'none' && row.legalScopes.length > 1" class="wr-chips" role="radiogroup" [attr.aria-label]="row.description">
                <button
                  *ngFor="let scope of row.legalScopes"
                  type="button"
                  class="wr-chip"
                  role="radio"
                  [class.selected]="scope === row.scope"
                  [attr.aria-checked]="scope === row.scope"
                  [disabled]="busy"
                  (click)="changed.emit({ code: row.code, scope: scope })"
                >
                  {{ scopeLabel(scope) }}
                </button>
              </div>
              <p *ngIf="row.blockedReason !== null" class="note warn">{{ t(blockKey(row.blockedReason)) }}</p>
            </div>
          </ng-container>

          <ng-template #readList>
            <div *ngFor="let grant of readGrants; trackBy: byGrantCode" class="wr-grant">
              <div class="wr-grant-text">
                <p>{{ grant.description }}</p>
                <p class="wr-grant-meta">{{ t('staffAccess.assign.grantMeta', { code: grant.code, scope: scopeLabel(grant.scope) }) }}</p>
                <p *ngIf="grant.isOverride" class="wr-grant-meta">{{ t('staffAccounts.assign.defaultScope', { scope: scopeLabel(grant.defaultScope) }) }}</p>
              </div>
              <div *ngIf="grant.isOverride" class="wr-badges">
                <span class="badge badge-warn">{{ t('staffAccounts.assign.override') }}</span>
              </div>
            </div>
          </ng-template>
        </div>

        <div class="wf-modal-foot">
          <button type="button" class="btn btn-outline" (click)="closed.emit()">{{ close }}</button>
        </div>
      </div>
    </div>
  `,
})
export class AssignAccessPermissionsComponent {
  @Input({ required: true }) module = '';
  /** Edit mode: the module with every permission row. */
  @Input() editModule: GrantModule | undefined;
  /** Read-only: the role's grants in the module. */
  @Input() readGrants: readonly RolePermissionGrantDto[] = [];
  @Input() busy = false;
  @Output() readonly changed = new EventEmitter<{ code: string; scope: GrantScope }>();
  @Output() readonly closed = new EventEmitter<void>();

  readonly t = rt;
  readonly close = WORKFORCE_STRINGS['staff.common.close'];

  title(): string {
    return rt('staffAccounts.assign.grantsTitle', { module: this.module });
  }

  scopeLabel(scope: GrantScope): string {
    return rt(SCOPE_LABEL[scope]);
  }

  blockKey(reason: string) {
    return grantBlockKey(reason);
  }

  toggle(row: GrantRow, on: boolean): void {
    this.changed.emit({ code: row.code, scope: on ? (row.onScope ?? 'none') : 'none' });
  }

  byCode(_: number, row: GrantRow): string {
    return row.code;
  }

  byGrantCode(_: number, grant: RolePermissionGrantDto): string {
    return grant.code;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
