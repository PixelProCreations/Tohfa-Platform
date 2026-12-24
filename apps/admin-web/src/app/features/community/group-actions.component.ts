/**
 * Delete / archive confirmation dialogs for a community group (mobile useGroupActionDialogs.tsx,
 * origin/Dev, BR-59q): confirm delete -> DELETE /admin/learning/groups/{id}; a 409 CONFLICT (the
 * group has members) offers archive instead; confirm archive -> POST .../{id}/archive; then a
 * success or error notice. The transitions are pure (community-groups.logic).
 *
 * Contract (unchanged):
 *   <tohfa-ck-group-actions #groupActions (deleted)="..." (archived)="..."></tohfa-ck-group-actions>
 *   groupActions.requestDelete({ groupId, groupName }) / groupActions.requestArchive({ groupId, groupName })
 * The component performs the write itself and emits the group id once the success notice is
 * dismissed (mobile afterClose). Callers gate the triggers on learning.admin.manage, as mobile does;
 * the server decides independently.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { errorMessage } from '../customers/customers.logic';
import {
  closeGroupDialog,
  groupDialogAfterArchive,
  groupDialogAfterDelete,
  requestGroupArchive,
  requestGroupDelete,
  type GroupDialogState,
  type GroupTarget,
} from './community-groups.logic';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct } from './community.strings';

export type GroupActionTrigger = GroupTarget;

interface DialogView {
  title: string;
  message: string;
  confirm: string;
  cancel: boolean;
  danger: boolean;
}

@Component({
  selector: 'tohfa-ck-group-actions',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <div *ngIf="view() as v" class="ck-overlay" (click)="cancel()">
      <div class="ck-dialog" role="dialog" aria-modal="true" [attr.aria-labelledby]="'ck-ga-title'" (click)="$event.stopPropagation()">
        <h2 id="ck-ga-title">{{ v.title }}</h2>
        <p>{{ v.message }}</p>
        <div class="btn-row">
          <button *ngIf="v.cancel" type="button" class="btn" [disabled]="busy()" (click)="cancel()">{{ s['community.action.cancel'] }}</button>
          <button type="button" class="btn" [class.btn-danger]="v.danger" [class.btn-primary]="!v.danger" [disabled]="busy()" (click)="confirm()">
            {{ v.confirm }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class GroupActionsComponent {
  @Output() readonly deleted = new EventEmitter<string>();
  @Output() readonly archived = new EventEmitter<string>();

  private readonly api = inject(CommunityService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = COMMUNITY_STRINGS;

  readonly dialog = signal<GroupDialogState>({ kind: 'closed' });
  readonly busy = signal(false);

  readonly view = computed<DialogView | null>(() => {
    const d = this.dialog();
    const busy = this.busy();
    const saving = ct('community.action.saving');
    switch (d.kind) {
      case 'confirmDelete':
        return {
          title: ct('community.group.delete.confirm.title'),
          message: ct('community.group.delete.confirm.message', { name: d.groupName }),
          confirm: busy ? saving : ct('community.group.delete.confirm.action'),
          cancel: true,
          danger: true,
        };
      case 'conflictArchive':
        return {
          title: ct('community.group.delete.conflictTitle'),
          message: ct('community.group.delete.conflictMessage', { name: d.groupName }),
          confirm: busy ? saving : ct('community.group.archive.confirm.action'),
          cancel: true,
          danger: true,
        };
      case 'confirmArchive':
        return {
          title: ct('community.group.archive.confirm.title'),
          message: ct('community.group.archive.confirm.message', { name: d.groupName }),
          confirm: busy ? saving : ct('community.group.archive.confirm.action'),
          cancel: true,
          danger: false,
        };
      case 'notice':
        return {
          title: d.variant === 'success' ? ct('community.publish.success.title') : ct('community.group.errorTitle'),
          message: d.variant === 'success' && d.messageKey !== undefined ? ct(d.messageKey) : errorMessage(d.error),
          confirm: ct('community.action.ok'),
          cancel: false,
          danger: d.variant === 'danger',
        };
      default:
        return null;
    }
  });

  requestDelete(target: GroupActionTrigger): void {
    if (this.busy()) return;
    this.dialog.set(requestGroupDelete(target));
  }

  requestArchive(target: GroupActionTrigger): void {
    if (this.busy()) return;
    this.dialog.set(requestGroupArchive(target));
  }

  cancel(): void {
    // A notice has no cancel; the overlay click only closes the confirms.
    if (this.dialog().kind === 'notice') return;
    this.dialog.set(closeGroupDialog(this.dialog(), this.busy()));
  }

  confirm(): void {
    const d = this.dialog();
    if (d.kind === 'confirmDelete') this.runDelete({ groupId: d.groupId, groupName: d.groupName });
    else if (d.kind === 'confirmArchive' || d.kind === 'conflictArchive') this.runArchive(d.groupId);
    else if (d.kind === 'notice') {
      this.dialog.set({ kind: 'closed' });
      if (d.emit?.event === 'deleted') this.deleted.emit(d.emit.groupId);
      else if (d.emit?.event === 'archived') this.archived.emit(d.emit.groupId);
    }
  }

  private runDelete(target: GroupTarget): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api
      .deleteGroup(target.groupId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.settle(groupDialogAfterDelete(target, { ok: true })),
        error: (error: unknown) => this.settle(groupDialogAfterDelete(target, { ok: false, error })),
      });
  }

  private runArchive(groupId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api
      .archiveGroup(groupId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.settle(groupDialogAfterArchive(groupId, { ok: true })),
        error: (error: unknown) => this.settle(groupDialogAfterArchive(groupId, { ok: false, error })),
      });
  }

  private settle(next: GroupDialogState): void {
    this.busy.set(false);
    this.dialog.set(next);
  }
}
