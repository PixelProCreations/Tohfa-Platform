/**
 * Community & Knowledge view `create_group` (mobile CreateGroupScreen.tsx behind EditItemGate.tsx,
 * origin/Dev).
 *
 * Create (no `edit`): the blank form. Edit (`edit=1&kind=group&id=…`): mobile's EditItemGate -
 * GET /admin/learning/groups/{id} (learning.admin.manage) and the form is drawn only once that
 * group is in hand, so an edit never falls back to a blank create form that would POST a
 * duplicate. Without the permission nothing is requested (denied state). An edit link carrying no
 * id draws the form in edit mode with Save disabled and mobile's "no group was opened" note.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { GroupFormComponent } from './community-groups-form.component';
import { editGateState, initialGroupForm } from './community-groups.logic';
import { canManageLearning } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS } from './community.strings';
import type { LearningGroupDto } from './community.types';

@Component({
  selector: 'tohfa-ck-create-group',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, GroupFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <ng-container *ngIf="editId() as id; else plain">
      <ng-container [ngSwitch]="gate()">
        <tohfa-customer-state
          *ngSwitchCase="'denied'"
          kind="empty"
          icon="lock"
          [title]="s['community.denied.title']"
          [subtitle]="s['community.denied.subtitle']"
        ></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="errorText()" (retry)="load(id)"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-ck-group-form *ngSwitchCase="'ready'" [editing]="true" [groupId]="id" [initial]="initial()"></tohfa-ck-group-form>
      </ng-container>
    </ng-container>
    <ng-template #plain>
      <tohfa-ck-group-form [editing]="nav.edit()" [groupId]="undefined"></tohfa-ck-group-form>
    </ng-template>
  `,
})
export class CreateGroupComponent implements OnInit {
  readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = COMMUNITY_STRINGS;

  readonly allowed = canManageLearning((code) => this.rbac.can(code));

  /** The group an Edit opened; undefined means create (or an edit with no id). */
  readonly editId = computed(() => (this.nav.edit() && this.nav.kind() === 'group' ? this.nav.id() : undefined));

  readonly group = signal<LearningGroupDto | undefined>(undefined);
  readonly error = signal<unknown>(null);
  readonly gate = computed(() => {
    const id = this.editId();
    return editGateState({ allowed: this.allowed, error: this.error(), group: this.group(), targetId: id ?? '' });
  });
  readonly initial = computed(() => initialGroupForm(this.group()));
  readonly errorText = computed(() => errorMessage(this.error()));

  ngOnInit(): void {
    const id = this.editId();
    if (id !== undefined) this.load(id);
  }

  load(id: string): void {
    if (!this.allowed) return;
    this.error.set(null);
    this.api
      .getGroup(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (g) => this.group.set(g),
        error: (err: unknown) => this.error.set(err),
      });
  }
}
