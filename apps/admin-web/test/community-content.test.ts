/**
 * Community & Knowledge content screens (home, knowledge library, content detail, pending review,
 * article details): the pure decisions in community-content.logic.ts. Run with `npm run test:unit`.
 *
 * Each case mirrors what the Super Admin mobile screen does (origin/Dev:
 * apps/mobile/src/roles/admin/screens/community/*Screen.tsx), which is the source of truth.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARTICLE_STATUS_CHIPS,
  HOME_HEADER_CREATE_TARGET,
  HOME_QUICK_ACTIONS,
  LIBRARY_STATUS_FILTERS,
  LIBRARY_TABS,
  LIBRARY_TYPE_FILTERS,
  PENDING_REVIEW_QUERY,
  articleChipSelected,
  articleThreadsState,
  asyncViewState,
  buildArticleTitleBody,
  contentEditTarget,
  detailFooterVariant,
  filterLibraryRows,
  homeTiles,
  libraryFiltersActive,
  libraryRowTarget,
  libraryTabAllowed,
  nextPageNumber,
  publishBody,
  publishSuccessKey,
  qaQueryForContent,
  repliesState,
  reviewPressOutcome,
  versionHistoryLine,
  versionHistoryState,
} from '../src/app/features/community/community-content.logic';
import { COMMUNITY_CONTENT_STRINGS as S } from '../src/app/features/community/community-content.strings';
import { NO_VALUE, type LibraryRowView } from '../src/app/features/community/community.logic';

const all = (): boolean => true;
const none = (): boolean => false;
const only =
  (...codes: string[]) =>
  (code: string): boolean =>
    codes.includes(code);

function row(over: Partial<LibraryRowView>): LibraryRowView {
  return {
    id: 'r1',
    kind: 'article',
    title: 'T',
    typeBadge: 'Article',
    status: 'Published',
    statusText: 'Published',
    reviewStatus: 'NOT_SUBMITTED',
    subtitle: '',
    ...over,
  };
}

describe('nextPageNumber (mobile pagination.nextNumberedPage)', () => {
  it('asks for the next page while page * limit < total', () => {
    assert.equal(nextPageNumber({ items: [1], total: 45, page: 1, limit: 20 }), 2);
    assert.equal(nextPageNumber({ items: [1], total: 40, page: 2, limit: 20 }), undefined);
  });
  it('an empty page ends the walk whatever total says', () => {
    assert.equal(nextPageNumber({ items: [], total: 99, page: 1, limit: 20 }), undefined);
  });
});

describe('home tiles (CommunityKnowledgeHomeScreen)', () => {
  const loaded = {
    communities: 3,
    groups: 8,
    activeGroups: 7,
    articles: 5,
    videos: 2,
    discussions: 11,
    pending: [1, 0, 2, 1] as (number | undefined)[],
  };

  it('draws the eight designed tiles in the mobile order', () => {
    assert.deepEqual(
      homeTiles(loaded).map((t) => t.label),
      [
        S.tileCommunities,
        S.tileGroups,
        'Content items (5 articles, 2 videos)',
        S.tileAnnouncements,
        S.tileDiscussions,
        S.tileOpenReports,
        S.tilePendingReview,
        S.tileUnverifiedCrop,
      ],
    );
  });

  it('uses server totals and sums exactly as mobile does', () => {
    const v = homeTiles(loaded).map((t) => t.value);
    assert.deepEqual(v, ['3', '8 (7 active)', '7', NO_VALUE, '11', NO_VALUE, '4', NO_VALUE]);
  });

  it('dashes a total that has not arrived, and a sum with any missing part', () => {
    const v = homeTiles({
      communities: undefined,
      groups: 8,
      activeGroups: null,
      articles: 5,
      videos: undefined,
      discussions: undefined,
      pending: [1, undefined, 2, 1],
    }).map((t) => t.value);
    assert.deepEqual(v, [NO_VALUE, `8 (${NO_VALUE} active)`, NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE]);
  });

  it('only the first four tiles navigate, where mobile sends them', () => {
    assert.deepEqual(
      homeTiles(loaded).map((t) => t.target),
      [
        { view: 'all_communities' },
        { view: 'all_groups' },
        { view: 'knowledge_library' },
        { view: 'create_content', type: 'Announcement' },
        null,
        null,
        null,
        null,
      ],
    );
  });

  it('the header + creates an Article; quick actions are the three mobile cards', () => {
    assert.deepEqual(HOME_HEADER_CREATE_TARGET, { view: 'create_content', type: 'Article' });
    assert.deepEqual(
      HOME_QUICK_ACTIONS.map((a) => [a.label, a.target.view]),
      [
        [S.quickKnowledgeLibrary, 'knowledge_library'],
        [S.quickAllGroups, 'all_groups'],
        [S.quickCommunity, 'all_communities'],
      ],
    );
  });

  it('pending review is asked per resource with limit 1', () => {
    assert.deepEqual(PENDING_REVIEW_QUERY, { reviewStatus: 'PENDING_REVIEW', limit: 1 });
  });
});

describe('knowledge library (KnowledgeLibraryScreen)', () => {
  it('has the five mobile tabs and the mobile chip sets', () => {
    assert.deepEqual(
      LIBRARY_TABS.map((t) => t.id),
      ['Articles', 'Videos', 'Trainings', 'Groups', 'Communities'],
    );
    assert.deepEqual(
      LIBRARY_TYPE_FILTERS.map((f) => f.value),
      ['All', 'Article', 'Video', 'Training', 'Group Post'],
    );
    assert.deepEqual(
      LIBRARY_STATUS_FILTERS.map((f) => f.value),
      ['All', 'Published', 'Draft', 'Active', 'Archived'],
    );
  });

  it('the four content tabs need learning.admin.manage; Communities needs community.group.moderate', () => {
    assert.equal(libraryTabAllowed('Articles', only('learning.admin.manage')), true);
    assert.equal(libraryTabAllowed('Communities', only('learning.admin.manage')), false);
    assert.equal(libraryTabAllowed('Communities', only('community.group.moderate')), true);
    assert.equal(libraryTabAllowed('Groups', only('community.group.moderate')), false);
    assert.equal(libraryTabAllowed('Videos', undefined), false);
  });

  it('narrows loaded rows by type badge and canonical status', () => {
    const rows = [
      row({ id: 'a', typeBadge: 'Article', status: 'Published' }),
      row({ id: 'b', typeBadge: 'Article', status: 'Draft' }),
      row({ id: 'c', typeBadge: 'Group Post', status: 'Active' }),
    ];
    assert.deepEqual(filterLibraryRows(rows, 'All', 'All').map((r) => r.id), ['a', 'b', 'c']);
    assert.deepEqual(filterLibraryRows(rows, 'Article', 'All').map((r) => r.id), ['a', 'b']);
    assert.deepEqual(filterLibraryRows(rows, 'All', 'Draft').map((r) => r.id), ['b']);
    assert.deepEqual(filterLibraryRows(rows, 'Video', 'All').map((r) => r.id), []);
  });

  it('the filter button reads active when either chip is not All', () => {
    assert.equal(libraryFiltersActive('All', 'All'), false);
    assert.equal(libraryFiltersActive('Video', 'All'), true);
    assert.equal(libraryFiltersActive('All', 'Archived'), true);
  });

  it('a pending item opens review for a reviewer, else the detail, carrying kind and id', () => {
    const pending = row({ id: 'x', kind: 'video', reviewStatus: 'PENDING_REVIEW' });
    assert.deepEqual(libraryRowTarget(pending, true), { view: 'content_pending_review', kind: 'video', id: 'x' });
    assert.deepEqual(libraryRowTarget(pending, false), { view: 'content_item_detail', kind: 'video', id: 'x' });
    assert.deepEqual(libraryRowTarget(row({ id: 'y', kind: 'training', reviewStatus: 'APPROVED' }), true), {
      view: 'content_item_detail',
      kind: 'training',
      id: 'y',
    });
  });

  it('asyncViewState: rows win, then loading, then error, then empty (mobile queryViewState)', () => {
    assert.equal(asyncViewState({ loading: true, error: new Error('x'), count: 3 }), 'ready');
    assert.equal(asyncViewState({ loading: true, error: new Error('x'), count: 0 }), 'loading');
    assert.equal(asyncViewState({ loading: false, error: new Error('x'), count: 0 }), 'error');
    assert.equal(asyncViewState({ loading: false, error: null, count: 0 }), 'empty');
    assert.equal(asyncViewState({ loading: false, error: undefined, count: 2 }), 'ready');
  });
});

describe('content detail (ContentItemDetailScreen)', () => {
  it('Edit opens the form of the kind with edit=1, never for a training or without manage', () => {
    assert.deepEqual(contentEditTarget('article', 'a1', true), { view: 'create_content', kind: 'article', id: 'a1', edit: true });
    assert.deepEqual(contentEditTarget('video', 'v1', true), { view: 'add_video', kind: 'video', id: 'v1', edit: true });
    assert.deepEqual(contentEditTarget('group', 'g1', true), { view: 'create_group', kind: 'group', id: 'g1', edit: true });
    assert.equal(contentEditTarget('training', 't1', true), null);
    assert.equal(contentEditTarget('article', undefined, true), null);
    assert.equal(contentEditTarget('article', 'a1', false), null);
    assert.equal(contentEditTarget(undefined, 'a1', true), null);
  });

  it('the Super Admin footer is drawn for a learning.content.review holder (mobile role SUPER_ADMIN)', () => {
    assert.equal(detailFooterVariant(only('learning.content.review')), 'reviewer');
    assert.equal(detailFooterVariant(only('learning.admin.manage')), 'standard');
    assert.equal(detailFooterVariant(undefined), 'standard');
  });

  it('the Replies questions are filtered by the item, and not asked without one', () => {
    assert.deepEqual(qaQueryForContent('article', 'a1'), { contentType: 'articles', contentId: 'a1' });
    assert.deepEqual(qaQueryForContent('group', 'g1'), { contentType: 'groups', contentId: 'g1' });
    assert.equal(qaQueryForContent(undefined, 'a1'), null);
    assert.equal(qaQueryForContent('video', undefined), null);
  });

  it('Replies state follows the mobile order: denied, loading, item error, replies error, empty, ready', () => {
    const base = { allowed: true, contentLoading: false, contentError: null, repliesLoading: false, repliesError: null, count: 0 };
    assert.equal(repliesState({ ...base, allowed: false, contentLoading: true }), 'denied');
    assert.equal(repliesState({ ...base, contentLoading: true }), 'loading');
    assert.equal(repliesState({ ...base, repliesLoading: true }), 'loading');
    assert.equal(repliesState({ ...base, repliesLoading: true, count: 2 }), 'ready');
    assert.equal(repliesState({ ...base, contentError: new Error('x') }), 'content-error');
    assert.equal(repliesState({ ...base, repliesError: new Error('x') }), 'replies-error');
    assert.equal(repliesState({ ...base, repliesError: new Error('x'), count: 1 }), 'ready');
    assert.equal(repliesState(base), 'empty');
    assert.equal(repliesState({ ...base, count: 3 }), 'ready');
  });

  it('Publish sends only isPublished, and reports the matching success line', () => {
    assert.deepEqual(publishBody(true), { isPublished: true });
    assert.deepEqual(publishBody(false), { isPublished: false });
    assert.equal(publishSuccessKey(true), 'community.publish.published');
    assert.equal(publishSuccessKey(false), 'community.publish.unpublished');
  });

  it('the review button submits, opens the approve / reject prompt, or does nothing', () => {
    assert.equal(reviewPressOutcome({ kind: 'submit', labelKey: 'community.action.submitReview', disabled: false }, false), 'submit');
    assert.equal(reviewPressOutcome({ kind: 'decide', labelKey: 'community.action.review', disabled: false }, false), 'open-decide');
    assert.equal(reviewPressOutcome({ kind: 'decide', labelKey: 'community.action.review', disabled: false }, true), 'none');
    assert.equal(reviewPressOutcome({ kind: 'none', labelKey: 'community.action.review', disabled: true }, false), 'none');
  });
});

describe('content pending review (ContentPendingReviewScreen)', () => {
  it('version history is the created day and a dashed actor', () => {
    assert.equal(versionHistoryLine('1 Nov 2026'), `1 Nov 2026 · ${NO_VALUE}`);
  });
  it('version history panel: denied, loading, error, else the "not tracked" gap', () => {
    assert.equal(versionHistoryState({ allowed: false, loading: true, error: null }), 'denied');
    assert.equal(versionHistoryState({ allowed: true, loading: true, error: null }), 'loading');
    assert.equal(versionHistoryState({ allowed: true, loading: false, error: new Error('x') }), 'error');
    assert.equal(versionHistoryState({ allowed: true, loading: false, error: null }), 'gap');
  });
});

describe('article details (ArticleDetailsScreen)', () => {
  it('the title edit sends only a trimmed title of 1..200 characters', () => {
    assert.deepEqual(buildArticleTitleBody('  New title '), { ok: true, body: { title: 'New title' } });
    assert.deepEqual(buildArticleTitleBody('   '), { ok: false, errorKey: 'community.validation.articleTitle' });
    assert.deepEqual(buildArticleTitleBody('x'.repeat(201)), { ok: false, errorKey: 'community.validation.articleTitle' });
    assert.equal(buildArticleTitleBody('x'.repeat(200)).ok, true);
  });

  it('status chips are the three designed ones; only Draft is ever selected (isPublished false)', () => {
    assert.deepEqual(
      ARTICLE_STATUS_CHIPS.map((c) => c.label),
      [S.chipApproved, S.chipPendingReview, S.chipDraft],
    );
    assert.equal(articleChipSelected('Draft', false), true);
    assert.equal(articleChipSelected('Draft', true), false);
    assert.equal(articleChipSelected('Draft', undefined), false);
    assert.equal(articleChipSelected('Approved', true), false);
  });

  it('the messages panel: denied, loading, error, else the "not built" gap', () => {
    const base = { allowed: true, hasId: true, pending: false, error: null, hasData: true };
    assert.equal(articleThreadsState({ ...base, allowed: false }), 'denied');
    assert.equal(articleThreadsState({ ...base, pending: true, hasData: false }), 'loading');
    // No article id: nothing is asked, so it is not loading.
    assert.equal(articleThreadsState({ ...base, hasId: false, pending: true, hasData: false }), 'gap');
    assert.equal(articleThreadsState({ ...base, error: new Error('x'), hasData: false }), 'error');
    assert.equal(articleThreadsState(base), 'gap');
  });
});

describe('fail closed', () => {
  it('no checker means no tabs and the standard footer', () => {
    assert.equal(libraryTabAllowed('Articles', none), false);
    assert.equal(libraryTabAllowed('Articles', all), true);
  });
});
