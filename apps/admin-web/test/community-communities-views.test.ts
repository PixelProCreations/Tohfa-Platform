/**
 * View decisions of the Communities list, Community details, Create/Edit community and Q&A chat
 * screens (Community & Knowledge, BR-59s / BR-59u), mirrored from the Super Admin mobile screens
 * (origin/Dev: CommunitiesListScreen.tsx, CommunityDetailsScreen.tsx, CreateCommunityScreen.tsx,
 * QuestionAnswerChatScreen.tsx). Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CommunityDto, QaQuestionDetailDto } from '../src/app/features/community/community.types';
import {
  COMMUNITY_CATEGORIES,
  DETAIL_TABS,
  DISCOVERABILITY_FILTERS,
  MEMBERSHIP_FILTERS,
  STATUS_FILTERS,
  categoryOptions,
  chatControls,
  chatState,
  communitiesListParams,
  communityFormGate,
  communitySaveSuccessKey,
  detailsArchiveDisabled,
  detailsMenuVariant,
  formFromDto,
  listThumb,
  mergePage,
  moderationPrompt,
  pagerComplete,
  pagerHasMore,
  sectionState,
} from '../src/app/features/community/community-communities.logic';

const allow = (...codes: string[]) => (code: string) => codes.includes(code);

function community(over: Partial<CommunityDto> = {}): CommunityDto {
  return {
    id: 'c1',
    name: 'Ooty Growers',
    description: 'Desc',
    category: 'Regional Farmer Communities',
    rules: null,
    isArchived: false,
    groupCount: 2,
    memberCount: 9,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...over,
  };
}

function thread(over: Partial<QaQuestionDetailDto> = {}): QaQuestionDetailDto {
  return {
    id: 'q1',
    communityId: 'c1',
    title: 'Blight?',
    content: 'Leaves are brown',
    author: { id: 'u1', displayName: 'Ravi', role: 'FARMER' },
    answerCount: 0,
    isBlocked: false,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    answers: [],
    ...over,
  };
}

describe('BR-59s communities list', () => {
  it('draws the three filter groups with mobile labels', () => {
    assert.deepEqual([...STATUS_FILTERS], ['All', 'Active', 'Archived']);
    assert.deepEqual([...MEMBERSHIP_FILTERS], ['All', 'Open', 'Invitation-only']);
    assert.deepEqual([...DISCOVERABILITY_FILTERS], ['All', 'Discoverable', 'Hidden']);
  });

  it('sends q only when searchable and isArchived only for a status other than All', () => {
    assert.deepEqual(communitiesListParams('', 'All'), {});
    assert.deepEqual(communitiesListParams('  ooty ', 'All'), { q: 'ooty' });
    assert.deepEqual(communitiesListParams('', 'Active'), { isArchived: false });
    assert.deepEqual(communitiesListParams('x', 'Archived'), { q: 'x', isArchived: true });
    assert.deepEqual(communitiesListParams('a'.repeat(81), 'All'), {});
  });

  it('draws ochre for ochre/brand swatches and slate (info) otherwise', () => {
    assert.equal(listThumb('ochre'), 'ochre');
    assert.equal(listThumb('brand'), 'ochre');
    assert.equal(listThumb('sage'), 'info');
    assert.equal(listThumb('purple'), 'info');
  });
});

describe('section / list state (mobile SectionList)', () => {
  it('denied wins, then loading, error, empty and ready', () => {
    assert.equal(sectionState({ allowed: false, count: 3, loading: false, error: null }), 'denied');
    assert.equal(sectionState({ allowed: true, count: 0, loading: true, error: null }), 'loading');
    assert.equal(sectionState({ allowed: true, count: 0, loading: false, error: new Error('x') }), 'error');
    assert.equal(sectionState({ allowed: true, count: 0, loading: false, error: null }), 'empty');
    assert.equal(sectionState({ allowed: true, count: 2, loading: true, error: new Error('x') }), 'ready');
  });
});

describe('numbered paging', () => {
  it('appends a page and keeps the server total', () => {
    const merged = mergePage([1, 2], { items: [3], total: 5, page: 2, limit: 2 });
    assert.deepEqual(merged, { items: [1, 2, 3], total: 5 });
  });

  it('an empty page closes the list so Load more cannot loop', () => {
    assert.deepEqual(mergePage([1, 2], { items: [], total: 9, page: 3, limit: 2 }), { items: [1, 2], total: 2 });
  });

  it('has more only while fewer rows than the total are loaded', () => {
    assert.equal(pagerHasMore(2, 5), true);
    assert.equal(pagerHasMore(5, 5), false);
    assert.equal(pagerHasMore(0, undefined), false);
    assert.equal(pagerComplete(5, 5), true);
    assert.equal(pagerComplete(2, 5), false);
    assert.equal(pagerComplete(0, undefined), false);
  });
});

describe('BR-59s community details', () => {
  it('has the seven mobile jump tabs in order', () => {
    assert.deepEqual(
      DETAIL_TABS.map((t) => t.id),
      ['overview', 'members', 'groups', 'knowledge', 'discussions', 'announcements', 'settings'],
    );
  });

  it('archive is unavailable without moderate, before load, when archived or while pending', () => {
    assert.equal(detailsArchiveDisabled({ allowed: true, dto: community(), pending: false }), false);
    assert.equal(detailsArchiveDisabled({ allowed: false, dto: community(), pending: false }), true);
    assert.equal(detailsArchiveDisabled({ allowed: true, dto: undefined, pending: false }), true);
    assert.equal(detailsArchiveDisabled({ allowed: true, dto: community({ isArchived: true }), pending: false }), true);
    assert.equal(detailsArchiveDisabled({ allowed: true, dto: community(), pending: true }), true);
  });

  it('the Super Admin gets the lifecycle menu, everyone else Create post (mobile role branch)', () => {
    assert.equal(detailsMenuVariant((c) => c === 'learning.content.review'), 'superAdmin');
    assert.equal(detailsMenuVariant((c) => c === 'community.group.moderate'), 'other');
    assert.equal(detailsMenuVariant(undefined), 'other');
  });
});

describe('BR-59s create / edit community', () => {
  it('offers the six designed categories', () => {
    assert.deepEqual([...COMMUNITY_CATEGORIES], [
      'Regional Farmer Communities',
      'Crop & Soil Specialization',
      'Organic & Bio-Dynamic',
      'Women in Farming',
      'Youth & Agritech',
      'General Farming Forum',
    ]);
  });

  it('keeps an edited community category that is not in the designed list', () => {
    assert.deepEqual(categoryOptions('Select'), [...COMMUNITY_CATEGORIES]);
    assert.deepEqual(categoryOptions('Youth & Agritech'), [...COMMUNITY_CATEGORIES]);
    assert.deepEqual(categoryOptions('Legacy'), ['Legacy', ...COMMUNITY_CATEGORIES]);
  });

  it('create opens the form at once; edit waits for the loaded community', () => {
    assert.equal(communityFormGate({ isEditing: false, allowed: false, communityId: undefined, loaded: false, error: null }), 'form');
    assert.equal(communityFormGate({ isEditing: true, allowed: false, communityId: 'c1', loaded: false, error: null }), 'denied');
    assert.equal(communityFormGate({ isEditing: true, allowed: true, communityId: undefined, loaded: false, error: null }), 'noId');
    assert.equal(communityFormGate({ isEditing: true, allowed: true, communityId: 'c1', loaded: false, error: new Error('x') }), 'error');
    assert.equal(communityFormGate({ isEditing: true, allowed: true, communityId: 'c1', loaded: false, error: null }), 'loading');
    assert.equal(communityFormGate({ isEditing: true, allowed: true, communityId: 'c1', loaded: true, error: null }), 'form');
  });

  it('starts the form from the loaded community, or blank with category Select', () => {
    assert.deepEqual(formFromDto(undefined), { name: '', description: '', category: 'Select', rules: '' });
    assert.deepEqual(formFromDto(community({ rules: 'Be kind', description: null })), {
      name: 'Ooty Growers',
      description: '',
      category: 'Regional Farmer Communities',
      rules: 'Be kind',
    });
  });

  it('reports created or updated', () => {
    assert.equal(communitySaveSuccessKey(false), 'community.community.created');
    assert.equal(communitySaveSuccessKey(true), 'community.community.updated');
  });
});

describe('BR-59u Q&A chat', () => {
  it('denied, no thread, error, loading, ready', () => {
    assert.equal(chatState({ allowed: false, questionId: 'q1', hasThread: true, error: null }), 'denied');
    assert.equal(chatState({ allowed: true, questionId: undefined, hasThread: false, error: null }), 'noThread');
    assert.equal(chatState({ allowed: true, questionId: 'q1', hasThread: false, error: new Error('x') }), 'error');
    assert.equal(chatState({ allowed: true, questionId: 'q1', hasThread: false, error: null }), 'loading');
    assert.equal(chatState({ allowed: true, questionId: 'q1', hasThread: true, error: new Error('x') }), 'ready');
  });

  it('send needs qa_participate, a thread, text and no pending post', () => {
    const base = { dto: thread(), input: 'hi', posting: false, moderating: false, archiving: false };
    assert.equal(chatControls({ ...base, can: allow('farmer.learning.qa_participate') }).sendDisabled, false);
    assert.equal(chatControls({ ...base, can: allow() }).sendDisabled, true);
    assert.equal(chatControls({ ...base, can: allow('farmer.learning.qa_participate'), input: '   ' }).sendDisabled, true);
    assert.equal(chatControls({ ...base, can: allow('farmer.learning.qa_participate'), dto: undefined }).sendDisabled, true);
    assert.equal(chatControls({ ...base, can: allow('farmer.learning.qa_participate'), posting: true }).sendDisabled, true);
  });

  it('block and archive need community.group.moderate; archive also a community', () => {
    const base = { input: '', posting: false, moderating: false, archiving: false };
    const mod = chatControls({ ...base, dto: thread(), can: allow('community.group.moderate') });
    assert.equal(mod.blockDisabled, false);
    assert.equal(mod.archiveDisabled, false);
    assert.equal(mod.communityId, 'c1');
    const none = chatControls({ ...base, dto: thread(), can: allow() });
    assert.equal(none.blockDisabled, true);
    assert.equal(none.archiveDisabled, true);
    const noCommunity = chatControls({ ...base, dto: thread({ communityId: null }), can: allow('community.group.moderate') });
    assert.equal(noCommunity.archiveDisabled, true);
    assert.equal(noCommunity.communityId, undefined);
    assert.equal(chatControls({ ...base, dto: thread(), can: allow('community.group.moderate'), moderating: true }).blockDisabled, true);
    assert.equal(chatControls({ ...base, dto: thread(), can: allow('community.group.moderate'), archiving: true }).archiveDisabled, true);
  });

  it('the block row flips to Unblock Chat once blocked', () => {
    const base = { input: '', posting: false, moderating: false, archiving: false, can: allow() };
    assert.equal(chatControls({ ...base, dto: thread() }).blockLabelKey, 'community.chat.block');
    assert.equal(chatControls({ ...base, dto: thread({ isBlocked: true }) }).blockLabelKey, 'community.chat.unblock');
  });

  it('asks before blocking or unblocking and sends only isBlocked', () => {
    assert.deepEqual(moderationPrompt(false), {
      titleKey: 'community.chat.block.confirm.title',
      messageKey: 'community.chat.block.confirm.message',
      actionKey: 'community.chat.block.confirm.action',
      destructive: true,
      body: { isBlocked: true },
    });
    assert.deepEqual(moderationPrompt(true), {
      titleKey: 'community.chat.unblock.confirm.title',
      messageKey: 'community.chat.unblock.confirm.message',
      actionKey: 'community.chat.unblock.confirm.action',
      destructive: false,
      body: { isBlocked: false },
    });
  });
});
