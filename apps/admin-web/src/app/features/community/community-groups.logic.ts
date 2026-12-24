/**
 * Pure decisions of the group screens of Community & Knowledge, mirroring the Super Admin mobile
 * module (origin/Dev: GroupsListScreen.tsx, CreateGroupScreen.tsx, EditItemGate.tsx,
 * useGroupActionDialogs.tsx, AdminGroupFeedSection.tsx). No Angular; covered by
 * test/community-groups.test.ts.
 */
import {
  buildGroupBody,
  groupSortParam,
  matchesStatusFilter,
  searchParam,
  toGroupRow,
  type BuiltBody,
  type GroupRowView,
} from './community.logic';
import { ct, type CommunityStringKey } from './community.strings';
import { gt } from './community-groups.strings';
import type { FileCheck } from './community-uploads.logic';
import type {
  AdminGroupPostDto,
  CreateAdminGroupPostBody,
  CreateLearningGroupBody,
  GroupAuthorRole,
  LearningGroupDto,
  ListLearningGroupsParams,
} from './community.types';

// ═══ Groups list ════════════════════════════════════════════════════════════

export type GroupStatusFilter = 'All' | 'Active' | 'Archived';
export type GroupSortBy = 'farmers' | 'alphabetical';
export const GROUP_STATUS_FILTERS: readonly GroupStatusFilter[] = ['All', 'Active', 'Archived'];
/**
 * The "Community" filter chips. Mobile offers only "All": a group list row carries no community
 * name and the list has no community chip the screen fills, so "All" is the only option.
 */
export const GROUP_COMMUNITY_FILTERS: readonly string[] = ['All'];

/** GET /admin/learning/groups params: q (1-80), the sort chip and the page (mobile sends no limit). */
export function groupListParams(search: string, sortBy: GroupSortBy, page: number): ListLearningGroupsParams {
  const q = searchParam(search);
  return { ...(q === undefined ? {} : { q }), sort: groupSortParam(sortBy), page };
}

/** The loaded rows minus the ones deleted here, narrowed by the status chip (no server filter). */
export function visibleGroupRows(items: readonly LearningGroupDto[], deletedIds: ReadonlySet<string>, status: GroupStatusFilter): GroupRowView[] {
  return items
    .filter((dto) => !deletedIds.has(dto.id))
    .map((dto, index) => toGroupRow(dto, index))
    .filter((row) => matchesStatusFilter(row.status, status));
}

/** The filter button is highlighted when a filter is off its default (sort does not count). */
export function groupFilterActive(community: string, status: GroupStatusFilter): boolean {
  return community !== 'All' || status !== 'All';
}

export type ListState = 'denied' | 'loading' | 'error' | 'empty' | 'ready';

/** Mobile: denied first (no request made), then queryViewState over the FILTERED rows. */
export function groupListState(input: { allowed: boolean; loading: boolean; error: unknown; count: number }): ListState {
  if (!input.allowed) return 'denied';
  if (input.loading && input.count === 0) return 'loading';
  if (input.error !== null && input.error !== undefined && input.count === 0) return 'error';
  return input.count === 0 ? 'empty' : 'ready';
}

/** Mobile useNumberedList: more pages while fewer rows are loaded than the server's total. */
export function groupsHaveMore(loaded: number, total: number | undefined): boolean {
  return total !== undefined && loaded < total;
}

export type GroupMenuItem = 'view' | 'edit' | 'createPost' | 'archive' | 'delete';

/**
 * The row menu, as mobile draws it: View Details, Edit group and Create post always; Archive only
 * for a non-archived group and Delete, both only with learning.admin.manage.
 */
export function groupMenuItems(row: Pick<GroupRowView, 'status'>, allowed: boolean): GroupMenuItem[] {
  const items: GroupMenuItem[] = ['view', 'edit', 'createPost'];
  if (allowed && row.status !== 'Archived') items.push('archive');
  if (allowed) items.push('delete');
  return items;
}

// ═══ Group action dialogs (useGroupActionDialogs, BR-59q) ═══════════════════

export interface GroupTarget {
  groupId: string;
  groupName: string;
}

export interface GroupDialogEmit {
  event: 'deleted' | 'archived';
  groupId: string;
}

export type GroupDialogState =
  | { kind: 'closed' }
  | ({ kind: 'confirmDelete' } & GroupTarget)
  | ({ kind: 'confirmArchive' } & GroupTarget)
  | ({ kind: 'conflictArchive' } & GroupTarget)
  | {
      kind: 'notice';
      variant: 'success' | 'danger';
      /** Success: a catalogue key. */
      messageKey?: CommunityStringKey;
      /** Danger: the failure to render with errorMessage(). */
      error?: unknown;
      /** What the OK button emits once the notice closes (mobile afterClose). */
      emit?: GroupDialogEmit;
    };

export type WriteOutcome = { ok: true } | { ok: false; error: unknown };

export function requestGroupDelete(target: GroupTarget): GroupDialogState {
  return { kind: 'confirmDelete', groupId: target.groupId, groupName: target.groupName };
}

export function requestGroupArchive(target: GroupTarget): GroupDialogState {
  return { kind: 'confirmArchive', groupId: target.groupId, groupName: target.groupName };
}

/** A 409 / CONFLICT on delete: the group still has members (BR-59q). Reads ApiError.problem or a raw status. */
export function isGroupConflictError(err: unknown): boolean {
  if (err === null || typeof err !== 'object') return false;
  const rec = err as { status?: unknown; code?: unknown; problem?: { status?: unknown; code?: unknown } | null };
  const p = rec.problem;
  if (p !== null && typeof p === 'object' && (p.status === 409 || p.code === 'CONFLICT')) return true;
  return rec.status === 409 || rec.code === 'CONFLICT';
}

export function groupDialogAfterDelete(target: GroupTarget, outcome: WriteOutcome): GroupDialogState {
  if (outcome.ok) {
    return { kind: 'notice', variant: 'success', messageKey: 'community.group.delete.success', emit: { event: 'deleted', groupId: target.groupId } };
  }
  if (isGroupConflictError(outcome.error)) return { kind: 'conflictArchive', groupId: target.groupId, groupName: target.groupName };
  return { kind: 'notice', variant: 'danger', error: outcome.error };
}

export function groupDialogAfterArchive(groupId: string, outcome: WriteOutcome): GroupDialogState {
  if (outcome.ok) {
    return { kind: 'notice', variant: 'success', messageKey: 'community.group.archive.success', emit: { event: 'archived', groupId } };
  }
  return { kind: 'notice', variant: 'danger', error: outcome.error };
}

/** Cancel does nothing while a write is in flight (mobile closeDialog). */
export function closeGroupDialog(state: GroupDialogState, busy: boolean): GroupDialogState {
  return busy ? state : { kind: 'closed' };
}

// ═══ Create / edit group (CreateGroupScreen + EditItemGate) ═════════════════

export interface GroupFormValues {
  name: string;
  description: string;
  category: string;
  communityId: string | null;
}

/** The stored group's values (an edit starts from them), or the blank create form. */
export function initialGroupForm(dto: LearningGroupDto | undefined): GroupFormValues {
  if (dto === undefined) return { name: '', description: '', category: 'Select', communityId: null };
  return { name: dto.name, description: dto.description ?? '', category: dto.category, communityId: dto.communityId ?? null };
}

/**
 * BR-59s: a create files the group under a parent only when one was chosen; an edit always states
 * it, so choosing none clears a stored parent (null).
 */
export function buildGroupFormBody(input: {
  name: string;
  description: string;
  category: string;
  editing: boolean;
  parentCommunityId: string | null;
}): BuiltBody<CreateLearningGroupBody> {
  const parent = input.editing ? { communityId: input.parentCommunityId } : input.parentCommunityId === null ? {} : { communityId: input.parentCommunityId };
  return buildGroupBody({ name: input.name, description: input.description, category: input.category, ...parent });
}

export function groupSaveDisabled(input: { allowed: boolean; missingEditTarget: boolean; saving: boolean }): boolean {
  return !input.allowed || input.missingEditTarget || input.saving;
}

export type EditGateState = 'denied' | 'error' | 'loading' | 'ready';

/** EditItemGate: the form is drawn only once the opened group itself is in hand (never a blank create). */
export function editGateState(input: { allowed: boolean; error: unknown; group: LearningGroupDto | undefined; targetId: string }): EditGateState {
  if (!input.allowed) return 'denied';
  if (input.group !== undefined && input.group.id === input.targetId) return 'ready';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'loading';
}

// ═══ Group feed (AdminGroupFeedSection) ═════════════════════════════════════

/** Mobile loads one page of 50 posts and offers no further paging. */
export const GROUP_POSTS_PAGE = { page: 1, limit: 50 } as const;
export const GROUP_MESSAGE_MAX_LENGTH = 4000;

/** Text and / or an uploaded media id; null when there is neither (nothing is sent). */
export function buildGroupPostBody(text: string, mediaUploadId: string | undefined): CreateAdminGroupPostBody | null {
  const trimmed = text.trim();
  if (trimmed === '' && mediaUploadId === undefined) return null;
  return { ...(trimmed === '' ? {} : { body: trimmed }), ...(mediaUploadId === undefined ? {} : { mediaUploadId }) };
}

export function canSubmitPost(draft: string, hasMedia: boolean, posting: boolean): boolean {
  return (draft.trim().length > 0 || hasMedia) && !posting;
}

export function canSendReply(draft: string, submitting: boolean): boolean {
  return draft.trim().length > 0 && !submitting;
}

export function commentsLabel(count: number): string {
  if (count === 0) return ct('community.groupFeed.commentsZero');
  if (count === 1) return ct('community.groupFeed.commentsOne');
  return ct('community.groupFeed.commentsMany', { count: String(count) });
}

/** Mobile authorInitials: first letters of the first two words, 'M' when blank. */
export function authorInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? 'M';
  const second = parts[1]?.[0] ?? '';
  return `${first}${second}`.toUpperCase();
}

/** Mobile formatPostDate: "1 Jan, 5:30 pm" (en-IN); an unreadable instant is shown as sent. */
export function formatPostDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function isAdminAuthor(role: GroupAuthorRole): boolean {
  return role === 'ADMIN';
}

export function postAuthorLabel(p: { isSelf: boolean; authorName: string }): string {
  return p.isSelf ? ct('community.groupFeed.you') : p.authorName;
}

/** A comment's author line: "You" / the name, then " · Admin" for an admin who is not the caller. */
export function commentAuthorLabel(c: { isSelf: boolean; authorName: string; authorRole: GroupAuthorRole }): string {
  if (c.isSelf) return ct('community.groupFeed.you');
  return isAdminAuthor(c.authorRole) ? `${c.authorName} · ${ct('community.groupFeed.adminBadge')}` : c.authorName;
}

/**
 * The composer error for a pick, or null when it can be attached. Mobile's picker only offers
 * photos and PDFs, so a wrong type (possible from a browser file input) reads as its generic error.
 */
export function mediaPickMessage(check: FileCheck<string>): string | null {
  if (check.ok) return null;
  return check.error === 'tooLarge' ? gt('feed.tooLarge') : ct('community.groupFeed.errorGeneric');
}

export function postAfterComment(posts: readonly AdminGroupPostDto[], postId: string): AdminGroupPostDto[] {
  return posts.map((p) => (p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p));
}

/** Mobile: the spinner / error replace the list only while no post is shown. */
export function feedState(input: { loading: boolean; error: unknown; count: number }): 'loading' | 'error' | 'empty' | 'ready' {
  if (input.count > 0) return 'ready';
  if (input.loading) return 'loading';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'empty';
}
