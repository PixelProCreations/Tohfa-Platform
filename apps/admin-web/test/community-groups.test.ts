/**
 * Groups of Community & Knowledge (BR-59d, BR-59n, BR-59q, BR-59s): the list's filters and row
 * menu, the create / edit form, the delete / archive dialogs and the group feed. Run with
 * `npm run test:unit`.
 *
 * Mirrors the Super Admin mobile screens (origin/Dev: GroupsListScreen.tsx, CreateGroupScreen.tsx,
 * EditItemGate.tsx, useGroupActionDialogs.tsx, AdminGroupFeedSection.tsx, adminGroupMedia.ts).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminGroupPostDto, LearningGroupDto } from '../src/app/features/community/community.types';
import { COMMUNITY_STRINGS } from '../src/app/features/community/community.strings';
import { COMMUNITY_GROUPS_STRINGS } from '../src/app/features/community/community-groups.strings';
import {
  GROUP_MESSAGE_MAX_LENGTH,
  GROUP_POSTS_PAGE,
  authorInitials,
  buildGroupFormBody,
  buildGroupPostBody,
  canSendReply,
  canSubmitPost,
  closeGroupDialog,
  commentsLabel,
  editGateState,
  feedState,
  groupDialogAfterArchive,
  groupDialogAfterDelete,
  groupFilterActive,
  groupListParams,
  groupListState,
  groupMenuItems,
  groupSaveDisabled,
  groupsHaveMore,
  initialGroupForm,
  isGroupConflictError,
  mediaPickMessage,
  postAfterComment,
  postAuthorLabel,
  commentAuthorLabel,
  requestGroupArchive,
  requestGroupDelete,
  visibleGroupRows,
  type GroupDialogState,
} from '../src/app/features/community/community-groups.logic';

function group(over: Partial<LearningGroupDto> = {}): LearningGroupDto {
  return {
    id: 'g1',
    name: 'Tomato growers',
    description: 'Tips',
    category: 'Training',
    memberCount: 4,
    isArchived: false,
    communityId: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

function post(over: Partial<AdminGroupPostDto> = {}): AdminGroupPostDto {
  return {
    id: 'p1',
    groupId: 'g1',
    authorFarmerId: null,
    authorRole: 'ADMIN',
    authorName: 'Asha Kumar',
    isSelf: false,
    body: 'Hello',
    media: null,
    commentsCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

const problem = (status: number, code: string) => ({ problem: { status, code, title: 't' } });

describe('groups list (GroupsListScreen)', () => {
  it('BR-59n: sends q only when 1-80 chars and maps the sort chips onto members / name', () => {
    assert.deepEqual(groupListParams('  tom ', 'farmers', 1), { q: 'tom', sort: 'members', page: 1 });
    assert.deepEqual(groupListParams('', 'alphabetical', 2), { sort: 'name', page: 2 });
    assert.deepEqual(groupListParams('x'.repeat(81), 'farmers', 1), { sort: 'members', page: 1 });
  });

  it('narrows loaded rows by the archived / active chip and drops deleted ids', () => {
    const items = [group({ id: 'a' }), group({ id: 'b', isArchived: true }), group({ id: 'c' })];
    assert.deepEqual(visibleGroupRows(items, new Set(), 'All').map((r) => r.id), ['a', 'b', 'c']);
    assert.deepEqual(visibleGroupRows(items, new Set(), 'Archived').map((r) => r.id), ['b']);
    assert.deepEqual(visibleGroupRows(items, new Set(['a']), 'Active').map((r) => r.id), ['c']);
  });

  it('marks the filter button active only off the defaults', () => {
    assert.equal(groupFilterActive('All', 'All'), false);
    assert.equal(groupFilterActive('All', 'Archived'), true);
  });

  it('fails closed without learning.admin.manage and reports error before empty', () => {
    assert.equal(groupListState({ allowed: false, loading: true, error: null, count: 0 }), 'denied');
    assert.equal(groupListState({ allowed: true, loading: true, error: null, count: 0 }), 'loading');
    assert.equal(groupListState({ allowed: true, loading: false, error: new Error('x'), count: 0 }), 'error');
    assert.equal(groupListState({ allowed: true, loading: false, error: null, count: 0 }), 'empty');
    assert.equal(groupListState({ allowed: true, loading: false, error: null, count: 2 }), 'ready');
  });

  it('has more while fewer rows are loaded than the server total', () => {
    assert.equal(groupsHaveMore(10, 12), true);
    assert.equal(groupsHaveMore(12, 12), false);
    assert.equal(groupsHaveMore(0, undefined), false);
  });

  it('row menu: archive only for a non-archived group and delete only with the permission (as mobile)', () => {
    const [active] = visibleGroupRows([group()], new Set(), 'All');
    const [archived] = visibleGroupRows([group({ isArchived: true })], new Set(), 'All');
    assert.deepEqual(groupMenuItems(active!, true), ['view', 'edit', 'createPost', 'archive', 'delete']);
    assert.deepEqual(groupMenuItems(archived!, true), ['view', 'edit', 'createPost', 'delete']);
    assert.deepEqual(groupMenuItems(active!, false), ['view', 'edit', 'createPost']);
  });
});

describe('group action dialogs (useGroupActionDialogs, BR-59q)', () => {
  const target = { groupId: 'g1', groupName: 'Tomato growers' };

  it('opens the right confirm', () => {
    assert.deepEqual(requestGroupDelete(target), { kind: 'confirmDelete', ...target });
    assert.deepEqual(requestGroupArchive(target), { kind: 'confirmArchive', ...target });
  });

  it('detects a 409 / CONFLICT from the problem or the raw status', () => {
    assert.equal(isGroupConflictError(problem(409, 'CONFLICT')), true);
    assert.equal(isGroupConflictError(problem(400, 'CONFLICT')), true);
    assert.equal(isGroupConflictError({ status: 409 }), true);
    assert.equal(isGroupConflictError(problem(404, 'NOT_FOUND')), false);
    assert.equal(isGroupConflictError(null), false);
  });

  it('a deleted group becomes a success notice that emits `deleted`', () => {
    const next = groupDialogAfterDelete(target, { ok: true });
    assert.deepEqual(next, { kind: 'notice', variant: 'success', messageKey: 'community.group.delete.success', emit: { event: 'deleted', groupId: 'g1' } });
  });

  it('a 409 on delete offers archive instead; any other failure is an error notice', () => {
    assert.deepEqual(groupDialogAfterDelete(target, { ok: false, error: problem(409, 'CONFLICT') }), { kind: 'conflictArchive', ...target });
    const failed = groupDialogAfterDelete(target, { ok: false, error: problem(500, 'INTERNAL') });
    assert.equal(failed.kind, 'notice');
    assert.equal(failed.kind === 'notice' && failed.variant, 'danger');
    assert.equal(failed.kind === 'notice' && failed.emit, undefined);
  });

  it('archive settles to a success notice that emits `archived`, or a danger notice', () => {
    assert.deepEqual(groupDialogAfterArchive('g1', { ok: true }), {
      kind: 'notice',
      variant: 'success',
      messageKey: 'community.group.archive.success',
      emit: { event: 'archived', groupId: 'g1' },
    });
    const failed = groupDialogAfterArchive('g1', { ok: false, error: problem(409, 'CONFLICT') });
    assert.equal(failed.kind === 'notice' && failed.variant, 'danger');
  });

  it('cannot be closed while a write is in flight', () => {
    const open: GroupDialogState = { kind: 'confirmDelete', ...target };
    assert.equal(closeGroupDialog(open, true), open);
    assert.deepEqual(closeGroupDialog(open, false), { kind: 'closed' });
  });
});

describe('create / edit group (CreateGroupScreen + EditItemGate)', () => {
  const base = { name: ' Tomato ', description: ' Tips ', category: 'Training' };

  it('BR-59s: a create sends communityId only when chosen', () => {
    assert.deepEqual(buildGroupFormBody({ ...base, editing: false, parentCommunityId: null }), {
      ok: true,
      body: { name: 'Tomato', description: 'Tips', category: 'Training' },
    });
    assert.deepEqual(buildGroupFormBody({ ...base, editing: false, parentCommunityId: 'c1' }), {
      ok: true,
      body: { name: 'Tomato', description: 'Tips', category: 'Training', communityId: 'c1' },
    });
  });

  it('BR-59s: an edit always states the parent, null clearing it', () => {
    assert.deepEqual(buildGroupFormBody({ ...base, editing: true, parentCommunityId: null }), {
      ok: true,
      body: { name: 'Tomato', description: 'Tips', category: 'Training', communityId: null },
    });
  });

  it('BR-59d: validates name, description, category (Select is empty)', () => {
    assert.deepEqual(buildGroupFormBody({ ...base, name: ' ', editing: false, parentCommunityId: null }), { ok: false, errorKey: 'community.validation.groupName' });
    assert.deepEqual(buildGroupFormBody({ ...base, category: 'Select', editing: false, parentCommunityId: null }), {
      ok: false,
      errorKey: 'community.validation.groupCategory',
    });
  });

  it('save is disabled without permission, without an edit target or while saving', () => {
    assert.equal(groupSaveDisabled({ allowed: true, missingEditTarget: false, saving: false }), false);
    assert.equal(groupSaveDisabled({ allowed: false, missingEditTarget: false, saving: false }), true);
    assert.equal(groupSaveDisabled({ allowed: true, missingEditTarget: true, saving: false }), true);
    assert.equal(groupSaveDisabled({ allowed: true, missingEditTarget: false, saving: true }), true);
  });

  it('the edit gate never shows the form without the opened group', () => {
    assert.equal(editGateState({ allowed: false, error: null, group: group(), targetId: 'g1' }), 'denied');
    assert.equal(editGateState({ allowed: true, error: new Error('x'), group: undefined, targetId: 'g1' }), 'error');
    assert.equal(editGateState({ allowed: true, error: null, group: undefined, targetId: 'g1' }), 'loading');
    assert.equal(editGateState({ allowed: true, error: null, group: group({ id: 'other' }), targetId: 'g1' }), 'loading');
    assert.equal(editGateState({ allowed: true, error: null, group: group(), targetId: 'g1' }), 'ready');
  });

  it('the form starts from the stored group, or blank on create', () => {
    assert.deepEqual(initialGroupForm(group({ communityId: 'c1', description: null })), {
      name: 'Tomato growers',
      description: '',
      category: 'Training',
      communityId: 'c1',
    });
    assert.deepEqual(initialGroupForm(undefined), { name: '', description: '', category: 'Select', communityId: null });
  });
});

describe('group feed (AdminGroupFeedSection)', () => {
  it('loads one page of 50, as mobile', () => {
    assert.deepEqual(GROUP_POSTS_PAGE, { page: 1, limit: 50 });
    assert.equal(GROUP_MESSAGE_MAX_LENGTH, 4000);
  });

  it('builds the post body from trimmed text and / or the upload id', () => {
    assert.deepEqual(buildGroupPostBody('  hi ', undefined), { body: 'hi' });
    assert.deepEqual(buildGroupPostBody('', 'u1'), { mediaUploadId: 'u1' });
    assert.deepEqual(buildGroupPostBody('hi', 'u1'), { body: 'hi', mediaUploadId: 'u1' });
    assert.equal(buildGroupPostBody('   ', undefined), null);
  });

  it('enables Post and Reply only with content and nothing in flight', () => {
    assert.equal(canSubmitPost('', false, false), false);
    assert.equal(canSubmitPost('', true, false), true);
    assert.equal(canSubmitPost('x', false, true), false);
    assert.equal(canSendReply(' ', false), false);
    assert.equal(canSendReply('ok', true), false);
    assert.equal(canSendReply('ok', false), true);
  });

  it('labels replies, authors and initials as mobile', () => {
    assert.equal(commentsLabel(0), COMMUNITY_STRINGS['community.groupFeed.commentsZero']);
    assert.equal(commentsLabel(1), COMMUNITY_STRINGS['community.groupFeed.commentsOne']);
    assert.equal(commentsLabel(3), '3 replies');
    assert.equal(authorInitials('asha kumar'), 'AK');
    assert.equal(authorInitials('  '), 'M');
    assert.equal(postAuthorLabel({ isSelf: true, authorName: 'X' }), 'You');
    assert.equal(postAuthorLabel({ isSelf: false, authorName: 'X' }), 'X');
    assert.equal(commentAuthorLabel({ isSelf: false, authorName: 'X', authorRole: 'ADMIN' }), 'X · Admin');
    assert.equal(commentAuthorLabel({ isSelf: true, authorName: 'X', authorRole: 'FARMER' }), 'You');
  });

  it('maps a media pick check onto mobile messages', () => {
    assert.equal(mediaPickMessage({ ok: true, contentType: 'application/pdf' }), null);
    assert.equal(mediaPickMessage({ ok: false, error: 'tooLarge' }), COMMUNITY_GROUPS_STRINGS['feed.tooLarge']);
    assert.equal(mediaPickMessage({ ok: false, error: 'wrongType' }), COMMUNITY_STRINGS['community.groupFeed.errorGeneric']);
  });

  it('counts a new reply on its post only', () => {
    const posts = [post({ id: 'a', commentsCount: 1 }), post({ id: 'b' })];
    const next = postAfterComment(posts, 'a');
    assert.equal(next[0]!.commentsCount, 2);
    assert.equal(next[1]!.commentsCount, 0);
  });

  it('feed state: loading / error only while nothing is shown', () => {
    assert.equal(feedState({ loading: true, error: null, count: 0 }), 'loading');
    assert.equal(feedState({ loading: false, error: new Error('x'), count: 0 }), 'error');
    assert.equal(feedState({ loading: false, error: null, count: 0 }), 'empty');
    assert.equal(feedState({ loading: true, error: null, count: 2 }), 'ready');
  });
});
