/**
 * Communities (BR-59s), Q&A (BR-59u) and announcements (BR-213) logic of the Community & Knowledge
 * module. Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile test origin/Dev: apps/mobile/src/roles/admin/tests/
 * community_wiring_logic.test.ts so the web makes the same decisions as mobile's
 * screens/community/communitiesLogic.ts, qaLogic.ts and announcementLogic.ts.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CommunityDto, CommunityMemberDto, LearningGroupDto, QaQuestionDetailDto } from '../src/app/features/community/community.types';
import { COMMUNITY_STRINGS } from '../src/app/features/community/community.strings';
import { NO_VALUE } from '../src/app/features/community/community.logic';
import {
  ANNOUNCEMENT_AUDIENCES,
  COMMUNITY_MODERATE,
  announcementTypeFor,
  audienceTarget,
  buildAnnouncementBody,
  buildAnswerBody,
  buildCommunityBody,
  canModerate,
  canModerateCommunities,
  canPublishAnnouncement,
  canSendAnswer,
  communityCountText,
  communityDetailView,
  communityGroupRow,
  communityNameOf,
  communityOptions,
  communityRow,
  contentTypeLabel,
  memberRow,
  qaThreadView,
  questionRow,
  threadSubtitle,
} from '../src/app/features/community/communities.logic';

const DASH = NO_VALUE;
const ID = '6f0c6a53-9d1e-4f6e-8a55-1f6b2d0f5a11';

function makeCan(codes: readonly string[]): (code: string) => boolean {
  return (code) => codes.includes(code);
}

function community(over: Partial<CommunityDto> = {}): CommunityDto {
  return {
    id: ID,
    name: 'Nilgiris Tea Growers',
    description: 'Tea',
    category: 'Regional Farmer Communities',
    rules: null,
    isArchived: false,
    archivedAt: null,
    groupCount: 3,
    memberCount: 41,
    createdBy: null,
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    ...over,
  };
}

describe('communities (BR-59s)', () => {
  it('BR-59s: a create body carries name, description, category and rules, trimmed, with an empty rule as null', () => {
    assert.deepEqual(buildCommunityBody({ name: ' Tea ', description: ' D ', category: 'Regional', rules: '  ' }), {
      ok: true,
      body: { name: 'Tea', description: 'D', category: 'Regional', rules: null },
    });
    const withRules = buildCommunityBody({ name: 'Tea', description: 'D', category: 'Regional', rules: ' Be kind ' });
    assert.ok(withRules.ok && withRules.body.rules === 'Be kind');
  });

  it('BR-59s: the spec bounds and the unchosen dropdown are refused before anything is sent', () => {
    const ok = { name: 'N', description: 'D', category: 'C', rules: '' };
    assert.deepEqual(buildCommunityBody({ ...ok, name: '' }), { ok: false, errorKey: 'community.validation.communityName' });
    assert.deepEqual(buildCommunityBody({ ...ok, name: 'x'.repeat(121) }), { ok: false, errorKey: 'community.validation.communityName' });
    assert.deepEqual(buildCommunityBody({ ...ok, description: '' }), { ok: false, errorKey: 'community.validation.communityDescription' });
    assert.deepEqual(buildCommunityBody({ ...ok, description: 'x'.repeat(2001) }), { ok: false, errorKey: 'community.validation.communityDescription' });
    assert.deepEqual(buildCommunityBody({ ...ok, category: 'Select' }), { ok: false, errorKey: 'community.validation.communityCategory' });
    assert.deepEqual(buildCommunityBody({ ...ok, rules: 'x'.repeat(4001) }), { ok: false, errorKey: 'community.validation.communityRules' });
  });

  it('BR-59s: a row shows the server name and status, the dash for what no field answers, and the real member count', () => {
    const row = communityRow(community(), 0);
    assert.equal(row.name, 'Nilgiris Tea Growers');
    assert.equal(row.status, 'Active');
    assert.equal(row.subtitle, `${DASH} · ${DASH} · 41 farmers`);
    assert.equal(communityRow(community({ isArchived: true }), 1).status, 'Archived');
  });

  it('BR-59s: the detail view fills what the server counted and dashes the rest', () => {
    const view = communityDetailView(community());
    assert.equal(view.name, 'Nilgiris Tea Growers');
    assert.equal(view.statusText, COMMUNITY_STRINGS['community.status.Active']);
    assert.deepEqual(view.summary.map((r) => r.label), ['Members', 'Groups', 'Knowledge posts', 'Open discussions', 'Announcements', 'Created']);
    assert.deepEqual(view.summary.map((r) => r.value), ['41', '3', DASH, DASH, DASH, '10 Oct 2026']);
    assert.equal(view.bannerSubtitle, `${DASH} · ${DASH} · 41 farmers`);
    const empty = communityDetailView(undefined);
    assert.equal(empty.name, DASH);
    assert.equal(empty.statusText, DASH);
    assert.ok(empty.summary.every((r) => r.value === DASH));
  });

  it('the count caption: server total, and an active sub-count that is a dash until every page is in', () => {
    assert.equal(communityCountText(8, null), `8 communities (${DASH} active)`);
    assert.equal(communityCountText(8, 7), '8 communities (7 active)');
    assert.equal(communityCountText(undefined, null), `${DASH} communities (${DASH} active)`);
  });

  it('BR-59s: a member row is a derived farmer, never an account', () => {
    const dto: CommunityMemberDto = {
      farmerId: 'f1',
      farmerName: 'Ravi',
      phone: '+919876543210',
      village: null,
      joinedAt: '2026-10-10T03:30:00.000Z',
      groupCount: 2,
      groups: [{ id: 'g1', name: 'G' }],
    };
    assert.deepEqual(memberRow(dto), { id: 'f1', name: 'Ravi', subtitle: `+919876543210 · ${DASH} · 2 groups` });
  });

  it('a group inside a community shows its category and the server member count', () => {
    const g: LearningGroupDto = {
      id: 'g1',
      name: 'Tea pruning',
      category: 'Crops',
      memberCount: 12,
      createdAt: '2026-10-10T03:30:00.000Z',
      updatedAt: '2026-10-10T03:30:00.000Z',
    };
    assert.deepEqual(communityGroupRow(g), { id: 'g1', name: 'Tea pruning', subtitle: 'Crops · 12 farmers' });
  });

  it('BR-59s: the group form offers active communities only, and an unknown parent is the dash', () => {
    const options = communityOptions([community(), community({ id: 'c2', name: 'Old', isArchived: true })]);
    assert.deepEqual(options, [{ id: ID, name: 'Nilgiris Tea Growers' }]);
    assert.equal(communityNameOf(ID, options), 'Nilgiris Tea Growers');
    assert.equal(communityNameOf('c2', options), DASH);
    assert.equal(communityNameOf(null, options), DASH);
  });

  it('community.group.moderate is the permission, not the learning one', () => {
    assert.equal(canModerate(makeCan([COMMUNITY_MODERATE])), true);
    assert.equal(canModerateCommunities(makeCan([COMMUNITY_MODERATE])), true);
    assert.equal(canModerate(makeCan(['learning.admin.manage'])), false);
    assert.equal(canModerate(undefined), false);
  });
});

describe('Q&A (BR-59u)', () => {
  function thread(over: Partial<QaQuestionDetailDto> = {}): QaQuestionDetailDto {
    return {
      id: 'q1',
      communityId: ID,
      contentType: 'articles',
      contentId: 'a1',
      title: 'Is neem oil safe?',
      content: 'On tomato flowers?',
      author: { id: 'u1', displayName: 'Selvi', role: 'FARMER' },
      answerCount: 1,
      isBlocked: false,
      blockReason: null,
      createdAt: '2026-10-10T03:30:00.000Z',
      updatedAt: '2026-10-10T03:30:00.000Z',
      answers: [
        {
          id: 'an1',
          questionId: 'q1',
          content: 'Spray in the evening.',
          author: { id: 'u2', displayName: 'Admin', role: 'ADMIN' },
          isBlocked: false,
          blockReason: null,
          createdAt: '2026-10-11T03:30:00.000Z',
          updatedAt: '2026-10-11T03:30:00.000Z',
        },
      ],
      ...over,
    };
  }

  it('BR-59u: the thread is the question first, then every answer, each on its author’s side', () => {
    const rows = qaThreadView(thread());
    assert.deepEqual(
      rows.map((r) => [r.kind, r.author, r.side]),
      [
        ['question', 'Selvi', 'farmer'],
        ['answer', 'Admin', 'admin'],
      ],
    );
    assert.equal(rows[0]?.title, 'Is neem oil safe?');
    assert.equal(rows[1]?.title, null);
    assert.equal(rows[1]?.timestamp, '11 Oct 2026');
  });

  it('BR-59u: a farmer’s answer is a farmer bubble — the side follows the author, not the viewer', () => {
    const rows = qaThreadView(
      thread({
        answers: [
          {
            id: 'an2',
            questionId: 'q1',
            content: 'Dilute it first.',
            author: { id: 'u3', displayName: 'Muthu', role: 'FARMER' },
            isBlocked: false,
            createdAt: '2026-10-11T03:30:00.000Z',
            updatedAt: '2026-10-11T03:30:00.000Z',
          },
        ],
      }),
    );
    assert.equal(rows[1]?.side, 'farmer');
    assert.equal(rows[1]?.author, 'Muthu');
  });

  it('BR-59u: a blocked message keeps its text for the moderator and says why it is blocked', () => {
    const rows = qaThreadView(thread({ isBlocked: true, blockReason: 'off-topic' }));
    assert.equal(rows[0]?.content, 'On tomato flowers?');
    assert.equal(rows[0]?.blockedNote, 'Blocked: off-topic');
    assert.equal(rows[1]?.blockedNote, null);
    assert.equal(qaThreadView(thread({ isBlocked: true, blockReason: '  ' }))[0]?.blockedNote, 'Blocked');
  });

  it('an absent author name is the dash', () => {
    assert.equal(qaThreadView(thread({ author: { id: 'u1', displayName: '  ', role: 'FARMER' } }))[0]?.author, DASH);
  });

  it('BR-59u: a reply body is trimmed, must be non-empty and at most 10000 characters', () => {
    assert.deepEqual(buildAnswerBody('  Use compost.  '), { ok: true, body: { content: 'Use compost.' } });
    assert.deepEqual(buildAnswerBody('   '), { ok: false, errorKey: 'community.validation.answer' });
    assert.deepEqual(buildAnswerBody('x'.repeat(10001)), { ok: false, errorKey: 'community.validation.answer' });
  });

  it('BR-59u: replying needs farmer.learning.qa_participate and nothing else', () => {
    assert.equal(canSendAnswer(makeCan(['farmer.learning.qa_participate'])), true);
    assert.equal(canSendAnswer(makeCan(['learning.admin.manage'])), false);
    assert.equal(canSendAnswer(undefined), false);
  });

  it('the header subtitle is the question title and its content type, or the dash', () => {
    assert.equal(threadSubtitle(thread()), 'Is neem oil safe? · Article');
    assert.equal(threadSubtitle(thread({ contentType: null })), 'Is neem oil safe?');
    assert.equal(threadSubtitle(undefined), DASH);
    assert.equal(contentTypeLabel('groups'), 'Group Post');
    assert.equal(contentTypeLabel('other'), undefined);
  });

  it('a question row reports replied only from a real answer count', () => {
    const row = questionRow(thread({ answerCount: 0 }));
    assert.equal(row.replied, false);
    assert.equal(row.meta, '0 answers');
    assert.equal(row.sender, 'Selvi');
    assert.equal(questionRow(thread()).replied, true);
  });
});

describe('announcements (BR-213)', () => {
  const base = { title: ' Rain alert ', summary: 'Heavy rain', description: 'Cover the nursery.', category: 'Weather Alert', audience: 'All' };

  it('BR-213: only the audience that maps to a target that can be authored is offered live', () => {
    assert.deepEqual(
      ANNOUNCEMENT_AUDIENCES.filter((a) => a.target !== null).map((a) => a.target),
      ['SYSTEM_WIDE'],
    );
    const targets = ANNOUNCEMENT_AUDIENCES.map((a) => a.target as string | null);
    assert.ok(!targets.includes('ZONE') && !targets.includes('ROLE') && !targets.includes('SYSTEM'));
    assert.equal(audienceTarget('All'), 'SYSTEM_WIDE');
    assert.equal(audienceTarget('Field Officers'), null);
    assert.equal(audienceTarget('nope'), null);
  });

  it('BR-213: publishes SYSTEM_WIDE — never "SYSTEM" — with the title, both texts and the mapped type', () => {
    const built = buildAnnouncementBody(base);
    assert.deepEqual(built, {
      ok: true,
      body: { target: 'SYSTEM_WIDE', type: 'ALERT', title: 'Rain alert', body: 'Heavy rain\n\nCover the nursery.' },
    });
    assert.ok(!JSON.stringify(built).includes('"SYSTEM"'));
    const noSummary = buildAnnouncementBody({ ...base, summary: '' });
    assert.ok(noSummary.ok && noSummary.body.body === 'Cover the nursery.');
  });

  it('BR-213: an audience with no live target sends nothing', () => {
    assert.deepEqual(buildAnnouncementBody({ ...base, audience: 'All Farmers' }), { ok: false, errorKey: 'community.validation.announcementAudience' });
  });

  it('BR-213: the spec bounds are checked before anything is sent', () => {
    assert.deepEqual(buildAnnouncementBody({ ...base, title: '' }), { ok: false, errorKey: 'community.validation.announcementTitle' });
    assert.deepEqual(buildAnnouncementBody({ ...base, title: 'x'.repeat(201) }), { ok: false, errorKey: 'community.validation.announcementTitle' });
    assert.deepEqual(buildAnnouncementBody({ ...base, description: '' }), { ok: false, errorKey: 'community.validation.announcementBody' });
    assert.deepEqual(buildAnnouncementBody({ ...base, description: 'x'.repeat(5000) }), { ok: false, errorKey: 'community.validation.announcementBody' });
    assert.deepEqual(buildAnnouncementBody({ ...base, category: 'Select' }), { ok: false, errorKey: 'community.validation.category' });
  });

  it('the category maps onto the API type: only a weather alert is an ALERT', () => {
    assert.equal(announcementTypeFor('Weather Alert'), 'ALERT');
    assert.equal(announcementTypeFor('General Announcement'), 'GENERAL');
    assert.equal(announcementTypeFor('Scheme & Policy'), 'GENERAL');
  });

  it('BR-213: publishing a system-wide announcement needs announcement.system_wide.create', () => {
    assert.equal(canPublishAnnouncement(makeCan(['announcement.system_wide.create'])), true);
    assert.equal(canPublishAnnouncement(makeCan(['announcement.warehouse.create'])), false);
    assert.equal(canPublishAnnouncement(undefined), false);
  });
});
