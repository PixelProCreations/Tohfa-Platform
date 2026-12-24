/**
 * The create / edit group form (mobile CreateGroupScreen.tsx, origin/Dev, BR-59d, BR-59s), drawn by
 * create-group.component once it knows what it edits.
 *
 * Only name, description, category and the parent community are sent: POST /admin/learning/groups
 * or PATCH .../{id} (learning.admin.manage). The parent community comes from GET /admin/communities
 * (isArchived=false), which needs community.group.moderate; without it the selector is drawn
 * disabled and the group is still saveable. Every other designed control is drawn as mobile draws
 * it and saves nothing (the community.gap.group.* notes say so): language, targeting, settings,
 * "members can invite" are selectable; cover image, farmer search / filters and "notify" are
 * disabled. No member is added and the screen never claims otherwise.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { communityNameOf, communityOptions, type CommunityOption } from './communities.logic';
import { buildGroupFormBody, groupSaveDisabled, type GroupFormValues } from './community-groups.logic';
import {
  COMMUNITY_GROUPS_STRINGS,
  CROP_INTERESTS,
  FARMING_TYPES,
  GROUP_CATEGORIES,
  GROUP_LANGUAGES,
  MEMBERSHIP_METHODS,
  REGIONS_ZONES,
  VISIBILITY_OPTIONS,
  WHO_CAN_COMMENT_OPTIONS,
  WHO_CAN_POST_OPTIONS,
} from './community-groups.strings';
import { NO_VALUE, canManageLearning, canModerateCommunities } from './community.logic';
import { CommunityNav } from './community.nav';
import { CommunityService } from './community.service';
import { COMMUNITY_STRINGS, ct, type CommunityStringKey } from './community.strings';
import type { CommunityDto, LearningGroupDto } from './community.types';

@Component({
  selector: 'tohfa-ck-group-form',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  templateUrl: './community-groups-form.component.html',
})
export class GroupFormComponent implements OnInit {
  /** True for Edit (mobile isEditing). */
  @Input() editing = false;
  /** The group being edited; undefined on create (and on an edit with nothing opened: save is disabled). */
  @Input() groupId: string | undefined;
  @Input() initial: GroupFormValues = { name: '', description: '', category: 'Select', communityId: null };

  private readonly nav = inject(CommunityNav);
  private readonly api = inject(CommunityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = COMMUNITY_STRINGS;
  readonly g = COMMUNITY_GROUPS_STRINGS;
  readonly dash = NO_VALUE;
  readonly categories = GROUP_CATEGORIES;
  readonly languages = GROUP_LANGUAGES;
  readonly farmingTypes = FARMING_TYPES;
  readonly cropInterests = CROP_INTERESTS;
  readonly regions = REGIONS_ZONES;
  readonly visibilities = VISIBILITY_OPTIONS;
  readonly memberships = MEMBERSHIP_METHODS;
  readonly whoCanPostOptions = WHO_CAN_POST_OPTIONS;
  readonly whoCanCommentOptions = WHO_CAN_COMMENT_OPTIONS;

  private readonly can = (code: string): boolean => this.rbac.can(code);
  readonly allowed = canManageLearning(this.can);
  readonly parentAllowed = canModerateCommunities(this.can);

  // 1 · Group information (sent)
  readonly name = signal('');
  readonly description = signal('');
  readonly category = signal('Select');
  readonly parentCommunityId = signal<string | null>(null);
  // Drawn, selectable, never sent (mobile local state)
  readonly language = signal('Select');
  readonly farmingType = signal('All');
  readonly cropInterest = signal('All');
  readonly region = signal('All');
  readonly visibility = signal('All');
  readonly membership = signal('All');
  readonly whoCanPost = signal('All');
  readonly whoCanComment = signal('All');
  readonly membersCanInvite = signal(false);

  readonly communities = signal<CommunityDto[]>([]);
  readonly communitiesError = signal<unknown>(null);
  readonly parentOptions = computed<CommunityOption[]>(() => communityOptions(this.communities()));
  /** The stored parent when the loaded options do not include it (drawn as the dash, like mobile). */
  readonly orphanParent = computed(() => {
    const id = this.parentCommunityId();
    return id !== null && !this.parentOptions().some((o) => o.id === id) ? id : null;
  });
  readonly parentName = computed(() => communityNameOf(this.parentCommunityId(), this.parentOptions()));

  readonly saving = signal(false);
  readonly formErrorKey = signal<CommunityStringKey | null>(null);
  readonly saveError = signal<unknown>(null);
  readonly saved = signal(false);

  readonly missingEditTarget = computed(() => this.editing && this.groupId === undefined);
  readonly saveDisabled = computed(() => groupSaveDisabled({ allowed: this.allowed, missingEditTarget: this.missingEditTarget(), saving: this.saving() }));
  readonly saveLabel = computed(() =>
    this.saving() ? ct('community.action.saving') : this.editing ? this.g['createGroup.submitEdit'] : this.g['createGroup.submitCreate'],
  );
  readonly saveErrorText = computed(() => (this.saveError() === null ? null : errorMessage(this.saveError())));
  readonly communitiesErrorText = computed(() => errorMessage(this.communitiesError()));
  readonly savedMessage = computed(() => ct(this.editing ? 'community.group.updated' : 'community.group.created'));

  ngOnInit(): void {
    this.name.set(this.initial.name);
    this.description.set(this.initial.description);
    this.category.set(this.initial.category);
    this.parentCommunityId.set(this.initial.communityId);
    this.loadCommunities();
  }

  /** GET /admin/communities?isArchived=false, only with community.group.moderate (mobile useCommunities enabled). */
  loadCommunities(): void {
    if (!this.parentAllowed) return;
    this.communitiesError.set(null);
    this.api
      .listCommunities({ isArchived: false })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.communities.set(page.items),
        error: (err: unknown) => this.communitiesError.set(err),
      });
  }

  onParent(value: string): void {
    this.parentCommunityId.set(value === '' ? null : value);
  }

  text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  save(): void {
    if (this.saveDisabled()) return;
    const built = buildGroupFormBody({
      name: this.name(),
      description: this.description(),
      category: this.category(),
      editing: this.editing,
      parentCommunityId: this.parentCommunityId(),
    });
    if (!built.ok) {
      this.formErrorKey.set(built.errorKey);
      return;
    }
    this.formErrorKey.set(null);
    this.saveError.set(null);
    this.saving.set(true);
    const request =
      this.editing && this.groupId !== undefined ? this.api.updateGroup(this.groupId, built.body) : this.api.createGroup(built.body);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // Only a settled request reports success; no farmer count is claimed (nothing adds a member).
      next: (_group: LearningGroupDto) => {
        this.saving.set(false);
        this.saved.set(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.saveError.set(err);
      },
    });
  }

  /** The success notice's OK: mobile onSubmitSuccess -> all_groups. */
  done(): void {
    this.saved.set(false);
    this.nav.go({ view: 'all_groups' });
  }

  cancel(): void {
    this.nav.back();
  }
}
