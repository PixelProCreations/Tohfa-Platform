/**
 * View decisions of the Communities list, Community details, Create/Edit community and Q&A chat
 * views (BR-59s, BR-59u), taken from the Super Admin mobile screens (origin/Dev:
 * CommunitiesListScreen.tsx, CommunityDetailsScreen.tsx, CreateCommunityScreen.tsx,
 * QuestionAnswerChatScreen.tsx). The row / body / thread mapping itself is the foundation's
 * (communities.logic.ts); this file holds only what those screens decide inline.
 *
 * Pure: no Angular. Covered by test/community-communities-views.test.ts.
 */
import { canManageLearning, canModerateCommunities, canSendAnswer, searchParam, type Can, type GroupSwatch } from './community.logic';
import type { CommunityFormInput } from './communities.logic';
import type { CommunityStringKey } from './community.strings';
import type { CommunityDto, ListCommunitiesParams, ModerateBody, NumberedPage, QaQuestionDetailDto } from './community.types';

export { canManageLearning, canModerateCommunities, canSendAnswer };

// ─── Communities list ───────────────────────────────────────────────────────

export const STATUS_FILTERS = ['All', 'Active', 'Archived'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** A community has no membership method or discoverability: drawn, disabled, never sent. */
export const MEMBERSHIP_FILTERS = ['All', 'Open', 'Invitation-only'] as const;
export const DISCOVERABILITY_FILTERS = ['All', 'Discoverable', 'Hidden'] as const;

/** GET /admin/communities params: the server searches and filters by archive state. */
export function communitiesListParams(search: string, status: StatusFilter): ListCommunitiesParams {
  const q = searchParam(search);
  const out: ListCommunitiesParams = {};
  if (q !== undefined) out.q = q;
  if (status !== 'All') out.isArchived = status === 'Archived';
  return out;
}

/** Mobile draws two thumbnail tones: ochre for the ochre/brand swatches, slate for the rest. */
export function listThumb(swatch: GroupSwatch): 'ochre' | 'info' {
  return swatch === 'ochre' || swatch === 'brand' ? 'ochre' : 'info';
}

// ─── Async section state (mobile SectionList / queryViewState) ──────────────

export type SectionState = 'denied' | 'loading' | 'error' | 'empty' | 'ready';

export interface SectionStateInput {
  allowed: boolean;
  count: number;
  loading: boolean;
  error: unknown;
}

/** Loaded rows always win: a failed "Load more" keeps what is on screen. */
export function sectionState(input: SectionStateInput): SectionState {
  if (!input.allowed) return 'denied';
  if (input.count > 0) return 'ready';
  if (input.loading) return 'loading';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'empty';
}

// ─── Numbered paging (mobile useNumberedList) ───────────────────────────────

/** Appends a page. An empty page closes the list (total = loaded) so Load more cannot loop. */
export function mergePage<T>(prev: readonly T[], page: NumberedPage<T>): { items: T[]; total: number } {
  const items = [...prev, ...page.items];
  return { items, total: page.items.length === 0 ? items.length : page.total };
}

export function pagerHasMore(loaded: number, total: number | undefined): boolean {
  return total !== undefined && loaded < total;
}

/** mobile allPagesLoaded: true only once the server's total is known and reached. */
export function pagerComplete(loaded: number, total: number | undefined): boolean {
  return total !== undefined && loaded >= total;
}

// ─── Community details ──────────────────────────────────────────────────────

export type DetailTabId = 'overview' | 'members' | 'groups' | 'knowledge' | 'discussions' | 'announcements' | 'settings';

/** The seven jump tabs mobile draws; each scrolls to its section on the one page. */
export const DETAIL_TABS: readonly { id: DetailTabId; labelKey: DetailTabLabel }[] = [
  { id: 'overview', labelKey: 'TAB_OVERVIEW' },
  { id: 'members', labelKey: 'TAB_MEMBERS' },
  { id: 'groups', labelKey: 'TAB_GROUPS' },
  { id: 'knowledge', labelKey: 'TAB_KNOWLEDGE' },
  { id: 'discussions', labelKey: 'TAB_DISCUSSIONS' },
  { id: 'announcements', labelKey: 'TAB_ANNOUNCEMENTS' },
  { id: 'settings', labelKey: 'TAB_SETTINGS' },
];
export type DetailTabLabel =
  | 'TAB_OVERVIEW'
  | 'TAB_MEMBERS'
  | 'TAB_GROUPS'
  | 'TAB_KNOWLEDGE'
  | 'TAB_DISCUSSIONS'
  | 'TAB_ANNOUNCEMENTS'
  | 'TAB_SETTINGS';

/** Archive is the only lifecycle change and there is no unarchive. */
export function detailsArchiveDisabled(input: { allowed: boolean; dto: CommunityDto | undefined; pending: boolean }): boolean {
  return !input.allowed || input.dto === undefined || input.dto.isArchived || input.pending;
}

/**
 * Mobile branches the details menu on the shell's role prop (`role === 'SUPER_ADMIN'`): the Super
 * Admin sees the lifecycle rows (three drawn-disabled, Archive live), any other role "Create post".
 * Kept as a mirror of that branch, keyed on a permission rather than a role; Archive itself is still gated on community.group.moderate and the
 * server decides independently.
 */
export function detailsMenuVariant(can: ((code: string) => boolean) | undefined): 'superAdmin' | 'other' {
  // No role check in the UI (CLAUDE.md 2.1): learning.content.review is the Super-Admin-only grant
  // in docs/rbac.json, the same stand-in the content footer uses (community-content.logic).
  return can !== undefined && can('learning.content.review') ? 'superAdmin' : 'other';
}

// ─── Create / edit community ────────────────────────────────────────────────

/** The designed category dropdown (mobile COMMUNITY_CATEGORIES without its 'Select' placeholder). */
export const COMMUNITY_CATEGORIES = [
  'Regional Farmer Communities',
  'Crop & Soil Specialization',
  'Organic & Bio-Dynamic',
  'Women in Farming',
  'Youth & Agritech',
  'General Farming Forum',
] as const;

/** The dropdown options; an edited community's own category is kept even if it is not designed. */
export function categoryOptions(current: string): string[] {
  const designed: string[] = [...COMMUNITY_CATEGORIES];
  if (current === 'Select' || current.trim() === '' || designed.includes(current)) return designed;
  return [current, ...designed];
}

export type CommunityFormGate = 'form' | 'denied' | 'noId' | 'error' | 'loading';

/** Create opens at once; an edit is held back until the community is in hand (never a blank PATCH). */
export function communityFormGate(input: {
  isEditing: boolean;
  allowed: boolean;
  communityId: string | undefined;
  loaded: boolean;
  error: unknown;
}): CommunityFormGate {
  if (!input.isEditing) return 'form';
  if (input.loaded && input.communityId !== undefined) return 'form';
  if (!input.allowed) return 'denied';
  if (input.communityId === undefined) return 'noId';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'loading';
}

export function formFromDto(dto: CommunityDto | undefined): CommunityFormInput {
  return {
    name: dto?.name ?? '',
    description: dto?.description ?? '',
    category: dto?.category ?? 'Select',
    rules: dto?.rules ?? '',
  };
}

export function communitySaveSuccessKey(isEditing: boolean): CommunityStringKey {
  return isEditing ? 'community.community.updated' : 'community.community.created';
}

// ─── Q&A chat ───────────────────────────────────────────────────────────────

export type ChatState = 'denied' | 'noThread' | 'error' | 'loading' | 'ready';

export function chatState(input: { allowed: boolean; questionId: string | undefined; hasThread: boolean; error: unknown }): ChatState {
  if (!input.allowed) return 'denied';
  if (input.questionId === undefined) return 'noThread';
  if (input.hasThread) return 'ready';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'loading';
}

export interface ChatControls {
  sendDisabled: boolean;
  blockDisabled: boolean;
  archiveDisabled: boolean;
  /** The question's community, which View Details / Edit Community / Archive act on. */
  communityId: string | undefined;
  blockLabelKey: CommunityStringKey;
}

export function chatControls(input: {
  can: Can;
  dto: QaQuestionDetailDto | undefined;
  input: string;
  posting: boolean;
  moderating: boolean;
  archiving: boolean;
}): ChatControls {
  const communityId = input.dto?.communityId ?? undefined;
  const mayModerate = canModerateCommunities(input.can);
  return {
    sendDisabled: !canSendAnswer(input.can) || input.dto === undefined || input.input.trim() === '' || input.posting,
    blockDisabled: !mayModerate || input.dto === undefined || input.moderating,
    archiveDisabled: !mayModerate || communityId === undefined || input.archiving,
    communityId,
    blockLabelKey: input.dto?.isBlocked === true ? 'community.chat.unblock' : 'community.chat.block',
  };
}

export interface ModerationPrompt {
  titleKey: CommunityStringKey;
  messageKey: CommunityStringKey;
  actionKey: CommunityStringKey;
  destructive: boolean;
  body: ModerateBody;
}

/** The confirm prompt for Block / Unblock Chat on a question that is currently `isBlocked`. */
export function moderationPrompt(isBlocked: boolean): ModerationPrompt {
  const next = !isBlocked;
  if (next) {
    return {
      titleKey: 'community.chat.block.confirm.title',
      messageKey: 'community.chat.block.confirm.message',
      actionKey: 'community.chat.block.confirm.action',
      destructive: true,
      body: { isBlocked: true },
    };
  }
  return {
    titleKey: 'community.chat.unblock.confirm.title',
    messageKey: 'community.chat.unblock.confirm.message',
    actionKey: 'community.chat.unblock.confirm.action',
    destructive: false,
    body: { isBlocked: false },
  };
}
