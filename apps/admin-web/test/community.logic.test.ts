/**
 * Community & Knowledge logic (Super Admin > Community & Knowledge). Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile tests (origin/Dev: apps/mobile/src/roles/admin/tests/
 * community_logic.test.ts, the review half of community_wiring_logic.test.ts and the query
 * contract of api_learning.test.ts) so the web module makes the same decisions as mobile's
 * screens/community/communityLogic.ts and reviewLogic.ts. The web-only parts (permission helpers,
 * query-param builders, URL views and Back) are pinned below them.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  LearningArticleDto,
  LearningArticleSummaryDto,
  LearningGroupDto,
  LearningReviewStatus,
  LearningTrainingDto,
  LearningVideoDto,
} from '../src/app/features/community/community.types';
import { COMMUNITY_STRINGS } from '../src/app/features/community/community.strings';
import {
  ANNOUNCE_SYSTEM_WIDE,
  COMMUNITY_MODERATE,
  COMMUNITY_VIEWS,
  COMMUNITY_VIEW_PERMISSION,
  CROP_TAXONOMY_MANAGE,
  LEARNING_MANAGE,
  LEARNING_REVIEW,
  NO_VALUE,
  QA_PARTICIPATE,
  announcementsQuery,
  archiveStatus,
  articleDetailView,
  articleRow,
  buildArticleBody,
  buildArticleUpdateBody,
  buildGroupBody,
  buildVideoBody,
  buildVideoUpdateBody,
  canBrowseCrops,
  canManageLearning,
  canModerateCommunities,
  canPublishAnnouncement,
  canReviewLearning,
  canSendAnswer,
  canViewCommunity,
  communitiesQuery,
  communityMembersQuery,
  communityPageQuery,
  communityQueryParams,
  contentDetailView,
  contentTypeOf,
  countLoadedWhere,
  cropChipLabel,
  cropPickerState,
  editRouteOf,
  groupLibraryRow,
  groupPostsQuery,
  groupSortParam,
  groupSwatch,
  isHttpsUrl,
  languageCode,
  languageFormLabel,
  learningListQuery,
  libraryOpenView,
  longMetaRows,
  mergeCropOptions,
  parentView,
  parseCommunityView,
  parseContentKind,
  parseCreateContentType,
  publishAction,
  publishStatus,
  qaQuestionsQuery,
  reviewAction,
  reviewStatusLabel,
  reviewSuccessKey,
  searchParam,
  shortMetaRows,
  subCountText,
  sumTotalsText,
  toGroupRow,
  totalText,
  totalWithActiveText,
  trainingRow,
  videoMetaRows,
  videoRow,
  type ContentDto,
} from '../src/app/features/community/community.logic';

const DASH = NO_VALUE;
const ID = '6f0c6a53-9d1e-4f6e-8a55-1f6b2d0f5a11';

function makeCan(codes: readonly string[]): (code: string) => boolean {
  return (code) => codes.includes(code);
}

function article(over: Partial<LearningArticleSummaryDto> = {}): LearningArticleSummaryDto {
  return {
    id: 'art-1',
    title: 'Mulching for water retention',
    snippet: 'Keep the soil covered.',
    readTime: '4 min read',
    author: 'Demo TOHFA Admin',
    tag: 'Guide',
    language: 'en',
    isPublished: true,
    crops: [],
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    ...over,
  };
}

function video(over: Partial<LearningVideoDto> = {}): LearningVideoDto {
  return {
    id: 'vid-1',
    title: 'Organic practices',
    description: 'A demonstration of organic practices.',
    videoUrl: 'https://video.example.org/organic',
    duration: '6:10',
    author: 'Demo TOHFA Admin',
    language: 'en',
    isFeatured: false,
    isPublished: false,
    crops: [],
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    ...over,
  };
}

function training(over: Partial<LearningTrainingDto> = {}): LearningTrainingDto {
  return {
    id: 'trn-1',
    title: 'Composting workshop',
    trainingDate: '2026-11-01',
    startTime: '10:00',
    mode: 'IN_FIELD',
    location: 'Coonoor',
    instructor: 'Selvi',
    capacity: 20,
    enrolledCount: 4,
    language: 'en',
    isPublished: true,
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    ...over,
  };
}

function group(over: Partial<LearningGroupDto> = {}): LearningGroupDto {
  return {
    id: 'grp-1',
    name: 'Tomato Growers Circle',
    description: null,
    category: 'Crops',
    memberCount: 24,
    isArchived: false,
    archivedAt: null,
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    ...over,
  };
}

function reviewArticle(over: Partial<LearningArticleDto> = {}): ContentDto {
  return {
    kind: 'article',
    dto: {
      id: 'a1',
      title: 'Mulching',
      snippet: null,
      content: 'Body',
      readTime: '4 min',
      author: 'A',
      tag: 'Guide',
      language: 'en',
      isPublished: false,
      reviewStatus: 'NOT_SUBMITTED',
      crops: [],
      createdAt: '2026-10-10T03:30:00.000Z',
      updatedAt: '2026-10-10T03:30:00.000Z',
      ...over,
    },
  };
}

// ─── Ported: community_logic.test.ts ────────────────────────────────────────

describe('access (fail closed)', () => {
  it('fails closed when there is no permission function at all', () => {
    assert.equal(canManageLearning(undefined), false);
    assert.equal(canReviewLearning(undefined), false);
    assert.equal(canModerateCommunities(undefined), false);
    assert.equal(canSendAnswer(undefined), false);
    assert.equal(canPublishAnnouncement(undefined), false);
    assert.equal(canBrowseCrops(undefined), false);
    assert.equal(canViewCommunity(undefined), false);
  });

  it('reads the Learning Hub only with learning.admin.manage', () => {
    assert.equal(canManageLearning(makeCan([])), false);
    assert.equal(canManageLearning(makeCan(['farmer.learning.manage'])), false);
    assert.equal(canManageLearning(makeCan([LEARNING_MANAGE])), true);
  });

  it('pins every permission code to docs/rbac.json', () => {
    assert.equal(COMMUNITY_VIEW_PERMISSION, 'farmer.learning.view');
    assert.equal(LEARNING_MANAGE, 'learning.admin.manage');
    assert.equal(LEARNING_REVIEW, 'learning.content.review');
    assert.equal(CROP_TAXONOMY_MANAGE, 'admin.crop_taxonomy.manage');
    assert.equal(COMMUNITY_MODERATE, 'community.group.moderate');
    assert.equal(QA_PARTICIPATE, 'farmer.learning.qa_participate');
    assert.equal(ANNOUNCE_SYSTEM_WIDE, 'announcement.system_wide.create');
  });

  it('each helper reads exactly its own code', () => {
    assert.equal(canViewCommunity(makeCan([COMMUNITY_VIEW_PERMISSION])), true);
    assert.equal(canBrowseCrops(makeCan([LEARNING_MANAGE])), false);
    assert.equal(canBrowseCrops(makeCan([CROP_TAXONOMY_MANAGE])), true);
    assert.equal(canModerateCommunities(makeCan([LEARNING_MANAGE])), false);
    assert.equal(canSendAnswer(makeCan([LEARNING_MANAGE])), false);
    assert.equal(canSendAnswer(makeCan([QA_PARTICIPATE])), true);
    assert.equal(canPublishAnnouncement(makeCan(['announcement.warehouse.create'])), false);
    assert.equal(canPublishAnnouncement(makeCan([ANNOUNCE_SYSTEM_WIDE])), true);
  });
});

describe('counts', () => {
  it("shows the server's total, and a dash before the first page arrives", () => {
    assert.equal(totalText(8), '8');
    assert.equal(totalText(0), '0');
    assert.equal(totalText(undefined), DASH);
  });

  it('sums server totals, but dashes the whole sum if any part has not loaded', () => {
    assert.equal(sumTotalsText(8, 6), '14');
    assert.equal(sumTotalsText(0, 0), '0');
    assert.equal(sumTotalsText(8, undefined), DASH);
    assert.equal(sumTotalsText(undefined, 6), DASH);
    assert.equal(sumTotalsText(), DASH);
  });

  it('BR-59n: a sub-count is a DASH while pages remain, never a partial number', () => {
    const loaded = [group({ id: 'a', isArchived: false }), group({ id: 'b', isArchived: false })];
    const partial = countLoadedWhere(loaded, (g) => g.isArchived === false, false);
    assert.equal(partial, null);
    assert.equal(subCountText(partial), DASH);
    assert.equal(totalWithActiveText(8, partial), `8 (${DASH} active)`);
  });

  it('states the sub-count only once every page is loaded', () => {
    const loaded = [group({ id: 'a', isArchived: false }), group({ id: 'b', isArchived: true })];
    const complete = countLoadedWhere(loaded, (g) => g.isArchived === false, true);
    assert.equal(complete, 1);
    assert.equal(totalWithActiveText(2, complete), '2 (1 active)');
    assert.equal(countLoadedWhere([], () => true, true), 0);
  });

  it('dashes both halves when nothing has loaded', () => {
    assert.equal(totalWithActiveText(undefined, null), `${DASH} (${DASH} active)`);
  });
});

describe('status', () => {
  it('BR-59l: isPublished is the only state these resources have; absent is unknown', () => {
    assert.equal(publishStatus(true), 'Published');
    assert.equal(publishStatus(false), 'Draft');
    assert.equal(publishStatus(undefined), 'unknown');
  });

  it('BR-59q: an absent isArchived is unknown, never false', () => {
    assert.equal(archiveStatus(false), 'Active');
    assert.equal(archiveStatus(true), 'Archived');
    assert.equal(archiveStatus(undefined), 'unknown');
  });
});

describe('groups list', () => {
  it('maps memberCount and isArchived, and dashes the community it has no field for', () => {
    const row = toGroupRow(group(), 0);
    assert.equal(row.name, 'Tomato Growers Circle');
    assert.equal(row.membersText, '24 farmers');
    assert.equal(row.statusText, 'Active');
    assert.equal(row.community, DASH);
    assert.equal(row.communityId, null);
    assert.equal(row.subtitle, `${DASH} · 24 farmers`);
  });

  it('keeps the designed swatch cycle as decoration, not data', () => {
    assert.equal(groupSwatch(0), 'ochre');
    assert.equal(groupSwatch(5), 'ochre');
    assert.notEqual(groupSwatch(1), groupSwatch(0));
    assert.equal(groupSwatch(-1), 'info');
  });

  it('BR-59n: maps the design sort chips onto the documented sort values', () => {
    assert.equal(groupSortParam('farmers'), 'members');
    assert.equal(groupSortParam('alphabetical'), 'name');
  });

  it('BR-59n: does not send a search longer than the documented 80 characters', () => {
    assert.equal(searchParam('  tomato '), 'tomato');
    assert.equal(searchParam('   '), undefined);
    assert.equal(searchParam('x'.repeat(81)), undefined);
    assert.equal(searchParam('x'.repeat(80))?.length, 80);
  });
});

describe('knowledge library rows', () => {
  it('keeps the crop and expert-verification slots as dashes rather than dropping them', () => {
    const row = articleRow(article());
    assert.equal(row.typeBadge, 'Article');
    assert.equal(row.statusText, 'Published');
    assert.equal(row.subtitle, `Guide · ${DASH} · ${DASH} · English · Demo TOHFA Admin`);
  });

  it('renders a video duration verbatim and never parses it', () => {
    const row = videoRow(video({ duration: '6:10' }));
    assert.ok(row.subtitle.startsWith('6:10 · '));
    assert.equal(row.statusText, 'Draft');
  });

  it('uses the training fields the spec has, and the instructor as free text', () => {
    const row = trainingRow(training());
    assert.equal(row.typeBadge, 'Training');
    assert.ok(row.subtitle.includes('In field'));
    assert.ok(row.subtitle.includes('Coonoor'));
    assert.ok(row.subtitle.includes('Selvi'));
  });

  it('dashes the author of a group, which records no creator', () => {
    const row = groupLibraryRow(group());
    assert.equal(row.typeBadge, 'Group Post');
    assert.equal(row.subtitle, `24 farmers · Crops · ${DASH}`);
  });
});

describe('content detail metadata', () => {
  it('keeps every designed row and dashes the ones with no field in the spec', () => {
    const rows = longMetaRows({ kind: 'video', dto: video() });
    const byKey = new Map(rows.map((r) => [r.labelKey, r.value]));
    assert.equal(rows.length, 16);
    for (const key of [
      'community.meta.relatedCrops',
      'community.meta.farmingTypes',
      'community.meta.season',
      'community.meta.reviewer',
      'community.meta.expertVerification',
      'community.meta.published',
      'community.meta.expires',
      'community.meta.visibility',
    ] as const) {
      assert.equal(byKey.get(key), DASH, key);
    }
    assert.equal(byKey.get('community.meta.contentId'), 'vid-1');
    assert.equal(byKey.get('community.meta.language'), 'English');
    assert.equal(byKey.get('community.meta.author'), 'Demo TOHFA Admin');
    assert.equal(byKey.get('community.meta.featured'), 'No');
    assert.equal(byKey.get('community.meta.type'), 'Training Video');
  });

  it('dashes "Featured" for anything that is not a video', () => {
    const rows = shortMetaRows({ kind: 'article', dto: article() });
    assert.equal(rows.find((r) => r.labelKey === 'community.meta.featured')?.value, DASH);
    assert.equal(shortMetaRows({ kind: 'video', dto: video({ isFeatured: true }) }).at(-1)?.value, 'Yes');
  });

  it('BR-59l: the short card drops Expires and Visibility and states the real published status', () => {
    const keys = shortMetaRows({ kind: 'article', dto: article() }).map((r) => r.labelKey);
    assert.deepEqual(keys, ['community.meta.published', 'community.meta.reviewStatus', 'community.meta.featured']);
    assert.equal(shortMetaRows({ kind: 'article', dto: article({ isPublished: true }) })[0]?.value, 'Published');
    assert.equal(shortMetaRows({ kind: 'article', dto: article({ isPublished: false }) })[0]?.value, 'Draft');
    assert.equal(shortMetaRows(undefined)[0]?.value, DASH);
  });

  it('shows a video URL and its free-text duration only', () => {
    const rows = videoMetaRows({ kind: 'video', dto: video() });
    assert.deepEqual(
      rows.map((r) => [r.labelKey, r.value]),
      [
        ['community.meta.fileOrLink', 'https://video.example.org/organic'],
        ['community.meta.duration', '6:10'],
      ],
    );
    assert.ok(videoMetaRows({ kind: 'article', dto: article() }).every((r) => r.value === DASH));
  });

  it('renders every value as a dash before anything is loaded', () => {
    const view = contentDetailView(undefined);
    assert.equal(view.title, DASH);
    assert.equal(view.description, DASH);
    assert.equal(view.statusText, DASH);
    assert.equal(view.videoRows, null);
    assert.ok(view.metaRows.every((r) => r.value === DASH));
  });

  it('BR-59m: fills a group detail from the group resource', () => {
    const view = contentDetailView({ kind: 'group', dto: group({ isArchived: true }) });
    assert.equal(view.title, 'Tomato Growers Circle');
    assert.equal(view.statusText, 'Archived');
  });

  it('BR-59m: keeps the snippet as the summary and the full content as the body', () => {
    const view = contentDetailView({
      kind: 'article',
      dto: { ...article({ snippet: 'Keep the soil covered.' }), content: 'The whole article, several paragraphs long.' },
    });
    assert.equal(view.description, 'Keep the soil covered.');
    assert.equal(view.body, 'The whole article, several paragraphs long.');
    assert.equal(contentDetailView({ kind: 'article', dto: article() }).body, DASH);
  });

  it('has no body section and no video card for resources without those fields', () => {
    assert.equal(contentDetailView({ kind: 'video', dto: video() }).body, null);
    assert.equal(contentDetailView({ kind: 'training', dto: training() }).body, null);
    assert.equal(contentDetailView({ kind: 'group', dto: group() }).body, null);
    assert.equal(contentDetailView({ kind: 'article', dto: article() }).videoRows, null);
    assert.equal(contentDetailView({ kind: 'video', dto: video() }).videoRows?.length, 2);
  });
});

describe('footer publish action', () => {
  it('BR-59l: offers Publish for an unpublished item and Unpublish for a published one', () => {
    const draft = publishAction({ kind: 'video', dto: video({ isPublished: false }) });
    assert.equal(draft.labelKey, 'community.action.publish');
    assert.equal(draft.disabled, false);
    assert.equal(draft.nextIsPublished, true);
    const live = publishAction({ kind: 'training', dto: training({ isPublished: true }) });
    assert.equal(live.labelKey, 'community.action.unpublish');
    assert.equal(live.nextIsPublished, false);
  });

  it('disables the action when the published flag is absent, or nothing is loaded', () => {
    const unknown = publishAction({ kind: 'article', dto: { ...article(), isPublished: undefined as unknown as boolean } });
    assert.equal(unknown.disabled, true);
    assert.equal(unknown.nextIsPublished, null);
    assert.equal(unknown.noteKey, 'community.gap.publish.unknown');
    assert.equal(publishAction(undefined).disabled, true);
  });

  it('BR-59q: a group has no published state, so the action is disabled and says so', () => {
    const action = publishAction({ kind: 'group', dto: group() });
    assert.equal(action.disabled, true);
    assert.equal(action.noteKey, 'community.gap.publish.group');
  });
});

describe('article details', () => {
  it('shows the stored read time verbatim and the created day as "Submitted"', () => {
    const view = articleDetailView(article());
    assert.equal(view.readTime, '4 min read');
    assert.equal(view.title, 'Mulching for water retention');
    assert.equal(view.submittedText, 'Submitted 10 Oct 2026');
    assert.equal(view.subtitle, `Guide · ${DASH} · English · Demo TOHFA Admin`);
  });

  it('dashes everything when there is no article, and a blank author', () => {
    const view = articleDetailView(undefined);
    assert.equal(view.title, DASH);
    assert.equal(view.readTime, DASH);
    assert.equal(view.submittedText, DASH);
    assert.ok(articleDetailView(article({ author: '   ' })).subtitle.includes(DASH));
  });
});

// ─── Ported: crops (BR-59r) ─────────────────────────────────────────────────

describe('crop picker (BR-59r)', () => {
  it('labels a chip English · Tamil, English alone without a Tamil name', () => {
    assert.equal(cropChipLabel({ id: 'c', name: 'Carrot', nameTa: 'கேரட்' }), 'Carrot · கேரட்');
    assert.equal(cropChipLabel({ id: 'c', name: 'Carrot', nameTa: null }), 'Carrot');
    assert.equal(cropChipLabel({ id: 'c', name: 'Carrot', nameTa: '' }), 'Carrot');
  });

  it('reports denied before anything else, and never an error as empty', () => {
    assert.equal(cropPickerState({ canBrowse: false, isPending: true, error: new Error('x'), optionCount: 0 }), 'denied');
    assert.equal(cropPickerState({ canBrowse: true, isPending: false, error: new Error('x'), optionCount: 0 }), 'error');
    assert.equal(cropPickerState({ canBrowse: true, isPending: true, error: null, optionCount: 0 }), 'loading');
    assert.equal(cropPickerState({ canBrowse: true, isPending: false, error: undefined, optionCount: 0 }), 'empty');
    assert.equal(cropPickerState({ canBrowse: true, isPending: false, error: null, optionCount: 3 }), 'ready');
  });

  it('keeps an already-tagged crop the list did not return, each id once', () => {
    const merged = mergeCropOptions(
      [{ id: 'a', name: 'A', nameTa: null }],
      [
        { id: 'a', name: 'A', nameTa: null },
        { id: 'z', name: 'Z', nameTa: 'ஜ' },
      ],
    );
    assert.deepEqual(merged.map((c) => c.id), ['a', 'z']);
  });
});

// ─── Ported: write bodies ───────────────────────────────────────────────────

describe('write bodies', () => {
  const articleInput = { title: ' T ', summary: '', body: ' B ', category: 'Guide', readTime: '4 min', author: 'Admin' };

  it('BR-59d: an article create is trimmed, published, and leaves out what the form did not set', () => {
    assert.deepEqual(buildArticleBody(articleInput), {
      ok: true,
      body: { title: 'T', content: 'B', snippet: null, readTime: '4 min', author: 'Admin', tag: 'Guide', isPublished: true },
    });
  });

  it('BR-59d: the article bounds and the unloaded author are refused before anything is sent', () => {
    assert.deepEqual(buildArticleBody({ ...articleInput, title: '' }), { ok: false, errorKey: 'community.validation.title' });
    assert.deepEqual(buildArticleBody({ ...articleInput, category: 'Select' }), { ok: false, errorKey: 'community.validation.category' });
    assert.deepEqual(buildArticleBody({ ...articleInput, body: 'x'.repeat(20001) }), { ok: false, errorKey: 'community.validation.body' });
    assert.deepEqual(buildArticleBody({ ...articleInput, readTime: 'x'.repeat(21) }), { ok: false, errorKey: 'community.validation.readTime' });
    assert.deepEqual(buildArticleBody({ ...articleInput, author: undefined }), { ok: false, errorKey: 'community.gap.author.unknown' });
  });

  it('BR-59r / BR-269: crops are de-duplicated; photo fields follow omitted / null / id semantics', () => {
    const built = buildArticleBody({ ...articleInput, cropIds: ['a', 'a', 'b'], coverImageUploadId: null, imageUploadIds: [] });
    assert.ok(built.ok);
    if (built.ok) {
      assert.deepEqual(built.body.cropIds, ['a', 'b']);
      assert.equal(built.body.coverImageUploadId, null);
      assert.deepEqual(built.body.imageUploadIds, []);
    }
  });

  it('an update never moves isPublished', () => {
    const built = buildArticleUpdateBody(articleInput);
    assert.ok(built.ok && !('isPublished' in built.body));
    const v = buildVideoUpdateBody({ title: 'V', description: '', videoUrl: 'https://x.org/v', duration: '6:10', language: 'English', author: 'A' });
    assert.ok(v.ok && !('isPublished' in v.body));
  });

  it('BR-59j: a video needs an https link and a chosen language', () => {
    const ok = { title: 'V', description: ' d ', videoUrl: 'https://x.org/v', duration: '6:10', language: 'Tamil', author: 'A' };
    assert.deepEqual(buildVideoBody(ok), {
      ok: true,
      body: { title: 'V', description: 'd', videoUrl: 'https://x.org/v', duration: '6:10', author: 'A', language: 'ta', isPublished: true },
    });
    assert.deepEqual(buildVideoBody({ ...ok, videoUrl: 'http://x.org/v' }), { ok: false, errorKey: 'community.validation.videoUrl' });
    assert.deepEqual(buildVideoBody({ ...ok, language: 'Select' }), { ok: false, errorKey: 'community.validation.language' });
    assert.equal(isHttpsUrl('https://a'), true);
    assert.equal(isHttpsUrl('javascript:alert(1)'), false);
    assert.equal(isHttpsUrl(`https://${'a'.repeat(2048)}`), false);
  });

  it('maps the language dropdown both ways', () => {
    assert.equal(languageCode('English'), 'en');
    assert.equal(languageCode('Select'), undefined);
    assert.equal(languageFormLabel('ta'), 'Tamil');
    assert.equal(languageFormLabel(undefined), 'Select');
  });

  it('BR-59s: a group body carries communityId only when the form set it (null clears)', () => {
    assert.deepEqual(buildGroupBody({ name: ' G ', description: ' D ', category: 'Soil' }), {
      ok: true,
      body: { name: 'G', description: 'D', category: 'Soil' },
    });
    const withNull = buildGroupBody({ name: 'G', description: 'D', category: 'Soil', communityId: null });
    assert.ok(withNull.ok && withNull.body.communityId === null);
    assert.deepEqual(buildGroupBody({ name: '', description: 'D', category: 'Soil' }), { ok: false, errorKey: 'community.validation.groupName' });
    assert.deepEqual(buildGroupBody({ name: 'G', description: '', category: 'Soil' }), { ok: false, errorKey: 'community.validation.groupDescription' });
    assert.deepEqual(buildGroupBody({ name: 'G', description: 'D', category: 'Select' }), { ok: false, errorKey: 'community.validation.groupCategory' });
  });
});

// ─── Ported: review workflow (community_wiring_logic.test.ts) ──────────────

describe('review workflow (BR-59t)', () => {
  const manage = makeCan([LEARNING_MANAGE]);
  const reviewer = makeCan([LEARNING_MANAGE, LEARNING_REVIEW]);

  it('BR-59t: only a holder of learning.content.review can decide', () => {
    assert.equal(canReviewLearning(reviewer), true);
    assert.equal(canReviewLearning(manage), false);
  });

  it('BR-59t: unsubmitted or rejected content offers Submit for review to a manager', () => {
    for (const status of ['NOT_SUBMITTED', 'REJECTED'] as LearningReviewStatus[]) {
      const action = reviewAction(reviewArticle({ reviewStatus: status }), manage);
      assert.deepEqual(action, { kind: 'submit', disabled: false, labelKey: 'community.action.submitReview' });
    }
  });

  it('BR-59t: pending content offers the decision to a reviewer, and is only a status to anyone else', () => {
    assert.equal(reviewAction(reviewArticle({ reviewStatus: 'PENDING_REVIEW' }), reviewer).kind, 'decide');
    assert.deepEqual(reviewAction(reviewArticle({ reviewStatus: 'PENDING_REVIEW' }), manage), {
      kind: 'none',
      disabled: true,
      labelKey: 'community.review.status.PENDING_REVIEW',
    });
  });

  it('BR-59t: approved content, a missing item, status or permission sends nothing', () => {
    assert.equal(reviewAction(reviewArticle({ reviewStatus: 'APPROVED' }), reviewer).disabled, true);
    assert.equal(reviewAction(undefined, reviewer).disabled, true);
    const { reviewStatus: _omit, ...rest } = reviewArticle().dto as LearningArticleDto;
    const none = reviewAction({ kind: 'article', dto: rest as LearningArticleDto }, reviewer);
    assert.deepEqual(none, { kind: 'none', disabled: true, labelKey: 'community.action.review' });
    assert.equal(reviewAction(reviewArticle(), undefined).disabled, true);
    assert.equal(reviewAction(reviewArticle(), makeCan([])).disabled, true);
  });

  it('BR-59t: review state and published state are independent axes', () => {
    for (const isPublished of [true, false]) {
      assert.equal(reviewAction(reviewArticle({ isPublished, reviewStatus: 'PENDING_REVIEW' }), reviewer).kind, 'decide');
      assert.equal(reviewAction(reviewArticle({ isPublished, reviewStatus: 'NOT_SUBMITTED' }), manage).kind, 'submit');
    }
    for (const reviewStatus of ['NOT_SUBMITTED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'] as LearningReviewStatus[]) {
      assert.equal(publishAction(reviewArticle({ isPublished: false, reviewStatus })).nextIsPublished, true);
      assert.equal(publishAction(reviewArticle({ isPublished: true, reviewStatus })).nextIsPublished, false);
    }
  });

  it('addresses the four resources by their plural path segment', () => {
    assert.equal(contentTypeOf('article'), 'articles');
    assert.equal(contentTypeOf('video'), 'videos');
    assert.equal(contentTypeOf('training'), 'trainings');
    assert.equal(contentTypeOf('group'), 'groups');
  });

  it('a status the server did not send is the dash, never NOT_SUBMITTED', () => {
    assert.equal(reviewStatusLabel(undefined), DASH);
    assert.equal(reviewStatusLabel('PENDING_REVIEW'), COMMUNITY_STRINGS['community.review.status.PENDING_REVIEW']);
  });

  it('names the success line of each settled review write', () => {
    assert.equal(reviewSuccessKey('submit'), 'community.review.submitted');
    assert.equal(reviewSuccessKey('APPROVED'), 'community.review.approved');
    assert.equal(reviewSuccessKey('REJECTED'), 'community.review.rejected');
  });
});

// ─── Ported: query contract (api_learning.test.ts) ──────────────────────────

describe('list query params (mobile learning.ts / communities.ts / qa.ts / announcements.ts)', () => {
  it('BR-59l: articles send page/limit and the documented admin filters, booleans as text', () => {
    assert.deepEqual(learningListQuery('articles', { page: 2, limit: 50, language: 'ta', tag: 'soil', isPublished: false, q: 'mulch', reviewStatus: 'PENDING_REVIEW' }), {
      page: '2',
      limit: '50',
      language: 'ta',
      tag: 'soil',
      isPublished: 'false',
      reviewStatus: 'PENDING_REVIEW',
      q: 'mulch',
    });
  });

  it('sends no query at all when no filter is set (the server defaults page=1, limit=20)', () => {
    assert.deepEqual(learningListQuery('articles', {}), {});
    assert.deepEqual(learningListQuery('groups', {}), {});
  });

  it('BR-59n: videos and trainings take no tag; groups take no language or isPublished', () => {
    const v = learningListQuery('videos', { language: 'en', isPublished: true, q: 'drip', tag: 'x' } as never);
    assert.deepEqual(v, { language: 'en', isPublished: 'true', q: 'drip' });
    const t = learningListQuery('trainings', { page: 3, language: 'ta', tag: 'x' } as never);
    assert.deepEqual(t, { page: '3', language: 'ta' });
    const g = learningListQuery('groups', { page: 1, limit: 10, category: 'Soil', q: 'tea', sort: 'members', communityId: ID, language: 'en', isPublished: true } as never);
    assert.deepEqual(g, { page: '1', limit: '10', category: 'Soil', communityId: ID, q: 'tea', sort: 'members' });
  });

  it('the learning-hub article list sends the article set without reviewStatus', () => {
    assert.deepEqual(learningListQuery('hub', { page: 2, tag: 'soil', reviewStatus: 'APPROVED' } as never), { page: '2', tag: 'soil' });
  });

  it('communities, members and community pages send only their documented params', () => {
    assert.deepEqual(communitiesQuery({ page: 1, limit: 20, category: 'Tea', isArchived: false, q: 'nil', sort: 'members' }), {
      page: '1',
      limit: '20',
      category: 'Tea',
      isArchived: 'false',
      q: 'nil',
      sort: 'members',
    });
    assert.deepEqual(communityPageQuery({ page: 2 }), { page: '2' });
    assert.deepEqual(communityMembersQuery({ limit: 5, q: 'ravi' }), { limit: '5', q: 'ravi' });
    assert.deepEqual(groupPostsQuery({ page: 1, limit: 20 }), { page: '1', limit: '20' });
  });

  it('Q&A questions and announcements send only their documented params', () => {
    assert.deepEqual(qaQuestionsQuery({ communityId: ID, contentType: 'articles', contentId: 'a1', q: 'neem', authorUserId: 'u1', page: 1 }), {
      page: '1',
      communityId: ID,
      contentType: 'articles',
      contentId: 'a1',
      q: 'neem',
      authorUserId: 'u1',
    });
    assert.deepEqual(announcementsQuery({ cursor: 'c1', limit: 20, target: 'SYSTEM_WIDE', status: 'ACTIVE' }), {
      cursor: 'c1',
      limit: '20',
      target: 'SYSTEM_WIDE',
      status: 'ACTIVE',
    });
    assert.deepEqual(announcementsQuery({}), {});
  });

  it('drops empty strings rather than sending a blank filter', () => {
    assert.deepEqual(learningListQuery('articles', { q: '', tag: '' }), {});
  });
});

// ─── Web-only: URL views and Back ───────────────────────────────────────────

describe('views (CommunityKnowledgeFlow routes on /community?view=)', () => {
  it('lists the thirteen mobile routes', () => {
    assert.deepEqual([...COMMUNITY_VIEWS].sort(), [
      'add_video',
      'all_communities',
      'all_groups',
      'article_details',
      'community_details',
      'content_item_detail',
      'content_pending_review',
      'create_community',
      'create_content',
      'create_group',
      'home',
      'knowledge_library',
      'qa_chat',
    ]);
    for (const view of COMMUNITY_VIEWS) assert.ok(`ck.title.${view}` in COMMUNITY_STRINGS, view);
  });

  it('an unknown or missing view is home', () => {
    assert.equal(parseCommunityView('knowledge_library'), 'knowledge_library');
    assert.equal(parseCommunityView('trainings'), 'home');
    assert.equal(parseCommunityView(undefined), 'home');
    assert.equal(parseCommunityView(['qa_chat']), 'home');
  });

  it('parses the content kind and the create-content type', () => {
    assert.equal(parseContentKind('video'), 'video');
    assert.equal(parseContentKind('post'), undefined);
    assert.equal(parseContentKind(null), undefined);
    assert.equal(parseCreateContentType('Video'), 'Video');
    assert.equal(parseCreateContentType('Farming Guide'), 'Farming Guide');
    assert.equal(parseCreateContentType('Training'), 'Article');
    assert.equal(parseCreateContentType(undefined), 'Article');
  });

  it('BR-59t: a pending item opens the review screen only for a reviewer', () => {
    assert.equal(libraryOpenView({ reviewStatus: 'PENDING_REVIEW' }, true), 'content_pending_review');
    assert.equal(libraryOpenView({ reviewStatus: 'PENDING_REVIEW' }, false), 'content_item_detail');
    assert.equal(libraryOpenView({ reviewStatus: 'APPROVED' }, true), 'content_item_detail');
    assert.equal(libraryOpenView({ reviewStatus: undefined }, true), 'content_item_detail');
  });

  it('only articles, videos and groups have an edit form', () => {
    assert.equal(editRouteOf('article'), 'create_content');
    assert.equal(editRouteOf('video'), 'add_video');
    assert.equal(editRouteOf('group'), 'create_group');
    assert.equal(editRouteOf('training'), null);
    assert.equal(editRouteOf(undefined), null);
  });

  it('Back falls back to the screen each view is reached from', () => {
    assert.equal(parentView('home'), null);
    assert.equal(parentView('knowledge_library'), 'home');
    assert.equal(parentView('content_item_detail'), 'knowledge_library');
    assert.equal(parentView('content_pending_review'), 'knowledge_library');
    assert.equal(parentView('community_details'), 'all_communities');
    assert.equal(parentView('create_community'), 'all_communities');
    assert.equal(parentView('create_group'), 'all_groups');
    assert.equal(parentView('create_content'), 'knowledge_library');
    assert.equal(parentView('add_video'), 'knowledge_library');
    assert.equal(parentView('qa_chat'), 'home');
    assert.equal(parentView('article_details'), 'home');
  });

  it('builds the URL params of a navigation target with only what is set', () => {
    assert.deepEqual(communityQueryParams({ view: 'home' }), {});
    assert.deepEqual(communityQueryParams({ view: 'content_item_detail', kind: 'video', id: ID }), { view: 'content_item_detail', kind: 'video', id: ID });
    assert.deepEqual(communityQueryParams({ view: 'create_content', type: 'Video' }), { view: 'create_content', type: 'Video' });
    assert.deepEqual(communityQueryParams({ view: 'create_community', community: ID, edit: true }), { view: 'create_community', community: ID, edit: '1' });
    assert.deepEqual(communityQueryParams({ view: 'qa_chat', question: 'q1', edit: false }), { view: 'qa_chat', question: 'q1' });
  });
});
