/**
 * Pure decisions for the Communities (BR-59s), Q&A chat (BR-59u) and announcement (BR-213) parts of
 * Community & Knowledge, ported rule for rule from the Super Admin mobile module (origin/Dev:
 * apps/mobile/src/roles/admin/screens/community/communitiesLogic.ts, qaLogic.ts,
 * announcementLogic.ts). No Angular; covered by test/community-communities.logic.test.ts.
 *
 * Communities: a community has a name, description, category, rules, an archived flag and two
 * server counts (`groupCount`, derived `memberCount`). Discoverability, membership method,
 * language, posting permissions, knowledge-post / announcement counts and a cover image have no
 * field: those slots stay drawn and carry the dash.
 *
 * Q&A: anyone holding farmer.learning.qa_participate answers, so a bubble's side follows the
 * AUTHOR's role, never the viewer. Moderation reads are unmasked (the admin sees blocked text and why).
 *
 * Announcements: only SYSTEM_WIDE can be authored from this form ("All"); the four role audiences
 * would be ROLE, which the API refuses, so they stay listed but send nothing. Two owner-flagged
 * judgement calls carried over from mobile: a "Weather Alert" category is type ALERT and every
 * other category GENERAL; the API's single `body` is the summary, a blank line, then the description.
 */
import {
  COMMUNITY_MODERATE,
  NO_VALUE,
  archiveStatus,
  bad,
  canModerateCommunities,
  canPublishAnnouncement,
  canSendAnswer,
  chosen,
  dayText,
  groupSwatch,
  joinMeta,
  orDash,
  statusLabel,
  subCountText,
  totalText,
  typeBadgeOf,
  type BuiltBody,
  type Can,
  type CommunityStatus,
  type ContentKind,
  type GroupSwatch,
} from './community.logic';
import { ct } from './community.strings';
import type {
  AnnouncementType,
  CommunityDto,
  CommunityMemberDto,
  CreateAnnouncementBody,
  CreateCommunityBody,
  LearningGroupDto,
  QaAnswerDto,
  QaQuestionDetailDto,
  QaQuestionSummaryDto,
} from './community.types';

export { COMMUNITY_MODERATE, canModerateCommunities, canPublishAnnouncement, canSendAnswer };

/** Blocking a question or archiving its community needs the moderate permission (mobile qaLogic.canModerate). */
export function canModerate(can: Can): boolean {
  return canModerateCommunities(can);
}

// ═══ Communities (communitiesLogic.ts) ══════════════════════════════════════

export interface CommunityFormInput {
  name: string;
  description: string;
  category: string;
  rules: string;
}

/** CreateCommunityRequest / UpdateCommunityRequest; an empty rule is null (clears on update). */
export function buildCommunityBody(input: CommunityFormInput): BuiltBody<CreateCommunityBody> {
  const name = input.name.trim();
  const description = input.description.trim();
  const category = chosen(input.category);
  const rules = input.rules.trim();
  if (name === '' || name.length > 120) return bad('community.validation.communityName');
  if (description === '' || description.length > 2000) return bad('community.validation.communityDescription');
  if (category === '' || category.length > 100) return bad('community.validation.communityCategory');
  if (rules.length > 4000) return bad('community.validation.communityRules');
  return { ok: true, body: { name, description, category, rules: rules === '' ? null : rules } };
}

export interface CommunityRowView {
  id: string;
  name: string;
  status: CommunityStatus;
  statusText: string;
  swatch: GroupSwatch;
  /** "discoverability · membership · members": two dashes and the derived member count. */
  subtitle: string;
}

export function communityRow(dto: CommunityDto, index: number): CommunityRowView {
  const status = archiveStatus(dto.isArchived);
  return {
    id: dto.id,
    name: orDash(dto.name),
    status,
    statusText: statusLabel(status),
    swatch: groupSwatch(index),
    subtitle: joinMeta([NO_VALUE, NO_VALUE, ct('community.groups.members', { count: String(dto.memberCount) })]),
  };
}

/** "N communities (M active)"; M is countLoadedWhere's null-until-complete answer. */
export function communityCountText(total: number | undefined, active: number | null): string {
  return ct('community.communities.count', { total: totalText(total), active: subCountText(active) });
}

export interface CommunityDetailRow {
  /** The designed row label, as mobile draws it. */
  label: string;
  value: string;
}

export interface CommunityDetailView {
  name: string;
  status: CommunityStatus;
  statusText: string;
  bannerSubtitle: string;
  /** The six overview rows, in the designed order. */
  summary: CommunityDetailRow[];
}

/** Mobile's hard-coded overview labels (CommunityDetailsScreen); kept verbatim. */
export const COMMUNITY_SUMMARY_LABELS = ['Members', 'Groups', 'Knowledge posts', 'Open discussions', 'Announcements', 'Created'] as const;

/** Members and Groups are the server's counts; the next three have no per-community figure. */
export function communityDetailView(dto: CommunityDto | undefined): CommunityDetailView {
  const values =
    dto === undefined
      ? COMMUNITY_SUMMARY_LABELS.map(() => NO_VALUE)
      : [String(dto.memberCount), String(dto.groupCount), NO_VALUE, NO_VALUE, NO_VALUE, dayText(dto.createdAt)];
  const summary = COMMUNITY_SUMMARY_LABELS.map((label, index) => ({ label, value: values[index] ?? NO_VALUE }));
  if (dto === undefined) {
    return { name: NO_VALUE, status: 'unknown', statusText: NO_VALUE, bannerSubtitle: joinMeta([NO_VALUE, NO_VALUE, NO_VALUE]), summary };
  }
  const status = archiveStatus(dto.isArchived);
  return {
    name: orDash(dto.name),
    status,
    statusText: statusLabel(status),
    bannerSubtitle: joinMeta([NO_VALUE, NO_VALUE, ct('community.groups.members', { count: String(dto.memberCount) })]),
    summary,
  };
}

export interface MemberRowView {
  id: string;
  name: string;
  subtitle: string;
}

/** One derived member: a farmer in at least one of the community's groups. */
export function memberRow(dto: CommunityMemberDto): MemberRowView {
  return {
    id: dto.farmerId,
    name: orDash(dto.farmerName),
    subtitle: joinMeta([orDash(dto.phone), orDash(dto.village), ct('community.members.groupCount', { count: String(dto.groupCount) })]),
  };
}

export interface CommunityGroupRowView {
  id: string;
  name: string;
  subtitle: string;
}

export function communityGroupRow(dto: LearningGroupDto): CommunityGroupRowView {
  return {
    id: dto.id,
    name: orDash(dto.name),
    subtitle: joinMeta([orDash(dto.category), ct('community.groups.members', { count: String(dto.memberCount) })]),
  };
}

export interface CommunityOption {
  id: string;
  name: string;
}

/** The group form's parent selector: the returned communities minus archived ones. */
export function communityOptions(items: readonly CommunityDto[]): CommunityOption[] {
  return items.filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.name }));
}

/** The chosen parent's name, or the dash when it is not among the loaded options. */
export function communityNameOf(id: string | null, options: readonly CommunityOption[]): string {
  if (id === null) return NO_VALUE;
  const found = options.find((o) => o.id === id);
  return found === undefined ? NO_VALUE : orDash(found.name);
}

// ═══ Q&A (qaLogic.ts) ═══════════════════════════════════════════════════════

const ANSWER_MAX = 10000;

/** PostAnswerRequest: 1-10000 characters, trimmed. */
export function buildAnswerBody(text: string): BuiltBody<{ content: string }> {
  const content = text.trim();
  if (content === '' || content.length > ANSWER_MAX) return bad('community.validation.answer');
  return { ok: true, body: { content } };
}

const CONTENT_KIND: Readonly<Record<string, ContentKind>> = {
  articles: 'article',
  videos: 'video',
  trainings: 'training',
  groups: 'group',
};

/** "Article", "Video", ... for the content a question hangs off; undefined for a community question. */
export function contentTypeLabel(contentType: string | null | undefined): string | undefined {
  if (contentType === undefined || contentType === null) return undefined;
  const kind = CONTENT_KIND[contentType];
  return kind === undefined ? undefined : typeBadgeOf(kind);
}

/** The header subtitle: the question title, then what it is about; the dash without a thread. */
export function threadSubtitle(thread: QaQuestionSummaryDto | undefined): string {
  if (thread === undefined) return NO_VALUE;
  const title = thread.title.trim();
  const label = contentTypeLabel(thread.contentType);
  const parts = [title === '' ? undefined : title, label].filter((part): part is string => part !== undefined);
  return parts.length === 0 ? NO_VALUE : parts.join(' · ');
}

export interface MessageView {
  id: string;
  kind: 'question' | 'answer';
  author: string;
  /** The author's role, not the viewer's. */
  side: 'farmer' | 'admin';
  /** The question's title; null on an answer. */
  title: string | null;
  content: string;
  timestamp: string;
  /** "Blocked: <reason>" for a blocked message, else null. */
  blockedNote: string | null;
}

function blockedNote(isBlocked: boolean, reason: string | null | undefined): string | null {
  if (!isBlocked) return null;
  const trimmed = reason === undefined || reason === null ? '' : reason.trim();
  return trimmed === '' ? ct('community.chat.blockedNoReason') : ct('community.chat.blocked', { reason: trimmed });
}

function answerView(answer: QaAnswerDto): MessageView {
  return {
    id: answer.id,
    kind: 'answer',
    author: orDash(answer.author.displayName),
    side: answer.author.role === 'ADMIN' ? 'admin' : 'farmer',
    title: null,
    content: answer.content,
    timestamp: dayText(answer.createdAt),
    blockedNote: blockedNote(answer.isBlocked, answer.blockReason),
  };
}

/** The thread in reading order: the question, then every answer as the server ordered them. */
export function qaThreadView(thread: QaQuestionDetailDto): MessageView[] {
  const question: MessageView = {
    id: thread.id,
    kind: 'question',
    author: orDash(thread.author.displayName),
    side: thread.author.role === 'ADMIN' ? 'admin' : 'farmer',
    title: orDash(thread.title),
    content: thread.content,
    timestamp: dayText(thread.createdAt),
    blockedNote: blockedNote(thread.isBlocked, thread.blockReason),
  };
  return [question, ...thread.answers.map(answerView)];
}

export interface QuestionRowView {
  id: string;
  sender: string;
  title: string;
  preview: string;
  timestamp: string;
  /** True once at least one answer exists; "unread" has no field. */
  replied: boolean;
  /** "N answers". */
  meta: string;
}

export function questionRow(dto: QaQuestionSummaryDto): QuestionRowView {
  return {
    id: dto.id,
    sender: orDash(dto.author.displayName),
    title: orDash(dto.title),
    preview: orDash(dto.content),
    timestamp: dayText(dto.createdAt),
    replied: dto.answerCount > 0,
    meta: joinMeta([ct('community.discussions.answers', { count: String(dto.answerCount) })]),
  };
}

// ═══ Announcements (announcementLogic.ts) ═══════════════════════════════════

export interface AnnouncementAudience {
  /** The designed dropdown label (mobile literal). */
  label: string;
  /** The target it sends, or null when it cannot be authored (ROLE). */
  target: 'SYSTEM_WIDE' | null;
}

export const ANNOUNCEMENT_AUDIENCES: readonly AnnouncementAudience[] = [
  { label: 'All', target: 'SYSTEM_WIDE' },
  { label: 'All Farmers', target: null },
  { label: 'Sub-Warehouse Managers', target: null },
  { label: 'Buyers & Retailers', target: null },
  { label: 'Field Officers', target: null },
];

export function audienceTarget(label: string): 'SYSTEM_WIDE' | null {
  return ANNOUNCEMENT_AUDIENCES.find((a) => a.label === label)?.target ?? null;
}

/** The form category -> API type table. Change it here and nowhere else. */
const TYPE_BY_CATEGORY: Readonly<Record<string, AnnouncementType>> = {
  'Weather Alert': 'ALERT',
};

export function announcementTypeFor(category: string): AnnouncementType {
  return TYPE_BY_CATEGORY[category] ?? 'GENERAL';
}

export interface AnnouncementFormInput {
  title: string;
  summary: string;
  description: string;
  category: string;
  audience: string;
}

/** CreateAnnouncementRequest (BR-213): title 1-200, body 1-5000. */
export function buildAnnouncementBody(input: AnnouncementFormInput): BuiltBody<CreateAnnouncementBody> {
  const title = input.title.trim();
  const summary = input.summary.trim();
  const description = input.description.trim();
  const target = audienceTarget(input.audience);
  if (title === '' || title.length > 200) return bad('community.validation.announcementTitle');
  if (description === '') return bad('community.validation.announcementBody');
  if (input.category === 'Select' || input.category.trim() === '') return bad('community.validation.category');
  if (target === null) return bad('community.validation.announcementAudience');
  const body = summary === '' ? description : `${summary}\n\n${description}`;
  if (body.length > 5000) return bad('community.validation.announcementBody');
  return { ok: true, body: { target, type: announcementTypeFor(input.category), title, body } };
}
