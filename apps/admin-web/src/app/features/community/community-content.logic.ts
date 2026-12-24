/**
 * Pure decisions of the Community & Knowledge content screens: home, knowledge library, content
 * detail, content pending review and article details. No Angular; tested by
 * test/community-content.test.ts.
 *
 * Each mirrors the Super Admin mobile screen (origin/Dev: apps/mobile/src/roles/admin/screens/
 * community/), which is final: CommunityKnowledgeHomeScreen.tsx, KnowledgeLibraryScreen.tsx,
 * ContentItemDetailScreen.tsx, ContentPendingReviewScreen.tsx, ArticleDetailsScreen.tsx, plus the
 * shared queryViewState and pagination.nextNumberedPage. Row mapping, publish / review actions and
 * the meta cards are already ported in community.logic.ts and are reused, not repeated.
 */
import {
  NO_VALUE,
  bad,
  canManageLearning,
  canModerateCommunities,
  canReviewLearning,
  contentTypeOf,
  editRouteOf,
  joinMeta,
  libraryOpenView,
  sumTotalsText,
  totalText,
  totalWithActiveText,
  type BuiltBody,
  type Can,
  type CommunityNavTarget,
  type CommunityStatus,
  type ContentKind,
  type LibraryRowView,
  type LibraryTypeBadge,
  type ReviewAction,
} from './community.logic';
import { COMMUNITY_CONTENT_STRINGS as S } from './community-content.strings';
import { ct, type CommunityStringKey } from './community.strings';
import type { ListQaQuestionsParams, NumberedPage } from './community.types';

// ─── Paging ─────────────────────────────────────────────────────────────────

/**
 * The page after `last`, or undefined when there is none (mobile pagination.nextNumberedPage). An
 * empty page ends the walk whatever `total` says, so a `total` that outruns the rows cannot loop.
 */
export function nextPageNumber(last: NumberedPage<unknown>): number | undefined {
  if (last.items.length === 0) return undefined;
  return last.page * last.limit < last.total ? last.page + 1 : undefined;
}

/** Mobile queryViewState: loaded rows always win; then loading, then a failure, then empty. */
export type AsyncViewState = 'loading' | 'error' | 'empty' | 'ready';

export function asyncViewState(input: { loading: boolean; error: unknown; count: number }): AsyncViewState {
  if (input.count > 0) return 'ready';
  if (input.loading) return 'loading';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'empty';
}

// ─── Home (CommunityKnowledgeHomeScreen) ────────────────────────────────────

/** The server totals the home tiles read; undefined = not (yet) answered, drawn as the dash. */
export interface HomeTotals {
  communities: number | undefined;
  groups: number | undefined;
  /** countLoadedWhere(groups, !isArchived): null while pages remain. */
  activeGroups: number | null;
  articles: number | undefined;
  videos: number | undefined;
  discussions: number | undefined;
  /** PENDING_REVIEW totals of articles, videos, trainings, groups (BR-59t). */
  pending: readonly (number | undefined)[];
}

export type HomeTileTone = 'normal' | 'warning' | 'danger';

export interface HomeTileView {
  id: string;
  label: string;
  value: string;
  /** Material symbol ligature (mobile's tile icon). */
  icon: string;
  tone: HomeTileTone;
  /** Where a press goes; null = mobile's tile has no onPress. */
  target: CommunityNavTarget | null;
}

/** Each of the four resources' own PENDING_REVIEW total; one row per page is enough. */
export const PENDING_REVIEW_QUERY = { reviewStatus: 'PENDING_REVIEW', limit: 1 } as const;

/** The eight designed tiles. Only Groups, Communities, content, Discussions and Pending carry data. */
export function homeTiles(t: HomeTotals): HomeTileView[] {
  return [
    { id: 'communities', label: S.tileCommunities, value: totalText(t.communities), icon: 'groups', tone: 'normal', target: { view: 'all_communities' } },
    {
      id: 'groups',
      label: S.tileGroups,
      value: totalWithActiveText(t.groups, t.activeGroups),
      icon: 'groups',
      tone: 'normal',
      target: { view: 'all_groups' },
    },
    {
      id: 'content',
      // "guides" was dropped from the label by the owner (mobile note, 2026-11-23).
      label: ct('community.home.contentItems', { articles: totalText(t.articles), videos: totalText(t.videos) }),
      value: sumTotalsText(t.articles, t.videos),
      icon: 'assignment',
      tone: 'normal',
      target: { view: 'knowledge_library' },
    },
    {
      id: 'announcements',
      label: S.tileAnnouncements,
      value: NO_VALUE,
      icon: 'receipt_long',
      tone: 'normal',
      target: { view: 'create_content', type: 'Announcement' },
    },
    { id: 'discussions', label: S.tileDiscussions, value: totalText(t.discussions), icon: 'assignment', tone: 'normal', target: null },
    { id: 'reports', label: S.tileOpenReports, value: NO_VALUE, icon: 'warning', tone: 'warning', target: null },
    { id: 'pending', label: S.tilePendingReview, value: sumTotalsText(...t.pending), icon: 'assignment', tone: 'normal', target: null },
    { id: 'unverified', label: S.tileUnverifiedCrop, value: NO_VALUE, icon: 'warning', tone: 'danger', target: null },
  ];
}

/** The header "+" (mobile onNavigateCreateContent('Article')). */
export const HOME_HEADER_CREATE_TARGET: CommunityNavTarget = { view: 'create_content', type: 'Article' };

export interface QuickAction {
  label: string;
  icon: string;
  target: CommunityNavTarget;
}

/** Mobile's three quick-action cards, in order. */
export const HOME_QUICK_ACTIONS: readonly QuickAction[] = [
  { label: S.quickKnowledgeLibrary, icon: 'menu_book', target: { view: 'knowledge_library' } },
  { label: S.quickAllGroups, icon: 'groups', target: { view: 'all_groups' } },
  { label: S.quickCommunity, icon: 'groups', target: { view: 'all_communities' } },
];

/** The "Most viewed" card's five-field meta line: no counter exists, so every field is the dash. */
export const MOST_VIEWED_META = joinMeta([NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE]);

// ─── Knowledge library (KnowledgeLibraryScreen) ─────────────────────────────

export type LibraryTab = 'Articles' | 'Videos' | 'Trainings' | 'Groups' | 'Communities';

export const LIBRARY_TABS: readonly { id: LibraryTab; label: string }[] = [
  { id: 'Articles', label: S.tabArticles },
  { id: 'Videos', label: S.tabVideos },
  { id: 'Trainings', label: S.tabTrainings },
  { id: 'Groups', label: S.tabGroups },
  { id: 'Communities', label: S.tabCommunities },
];

export type LibraryTypeFilter = 'All' | LibraryTypeBadge;
export type LibraryStatusFilter = 'All' | Exclude<CommunityStatus, 'unknown'>;

/** "Announcement" is not a content type in the spec, so it is not offered (mobile note). */
export const LIBRARY_TYPE_FILTERS: readonly { value: LibraryTypeFilter; label: string }[] = [
  { value: 'All', label: S.filterAll },
  { value: 'Article', label: S.badgeArticle },
  { value: 'Video', label: S.badgeVideo },
  { value: 'Training', label: S.badgeTraining },
  { value: 'Group Post', label: S.badgeGroupPost },
];

export const LIBRARY_STATUS_FILTERS: readonly { value: LibraryStatusFilter; label: string }[] = [
  { value: 'All', label: S.filterAll },
  { value: 'Published', label: S.statusPublished },
  { value: 'Draft', label: S.statusDraft },
  { value: 'Active', label: S.statusActive },
  { value: 'Archived', label: S.statusArchived },
];

const TYPE_BADGE_LABEL: Record<LibraryTypeBadge, string> = {
  Article: S.badgeArticle,
  Video: S.badgeVideo,
  Training: S.badgeTraining,
  'Group Post': S.badgeGroupPost,
};

export function typeBadgeLabel(badge: LibraryTypeBadge): string {
  return TYPE_BADGE_LABEL[badge];
}

/** The four content tabs read /admin/learning/* (learning.admin.manage); Communities reads /admin/communities. */
export function libraryTabAllowed(tab: LibraryTab, can: Can): boolean {
  return tab === 'Communities' ? canModerateCommunities(can) : canManageLearning(can);
}

/** The chips narrow the LOADED rows (no server filter), comparing canonical values, not labels. */
export function filterLibraryRows(rows: readonly LibraryRowView[], type: LibraryTypeFilter, status: LibraryStatusFilter): LibraryRowView[] {
  return rows.filter((r) => (type === 'All' || r.typeBadge === type) && (status === 'All' || r.status === status));
}

export function libraryFiltersActive(type: LibraryTypeFilter, status: LibraryStatusFilter): boolean {
  return type !== 'All' || status !== 'All';
}

/** Where a row opens (CommunityKnowledgeFlow onSelectItem), carrying which resource and id. */
export function libraryRowTarget(r: Pick<LibraryRowView, 'id' | 'kind' | 'reviewStatus'>, canReview: boolean): CommunityNavTarget {
  return { view: libraryOpenView(r, canReview), kind: r.kind, id: r.id };
}

// ─── Content detail / pending review ────────────────────────────────────────

/** The Edit target (CommunityKnowledgeFlow openEdit); null when Edit is unavailable. */
export function contentEditTarget(kind: ContentKind | undefined, id: string | undefined, allowed: boolean): CommunityNavTarget | null {
  const view = editRouteOf(kind);
  if (!allowed || id === undefined || kind === undefined || view === null) return null;
  return { view, kind, id, edit: true };
}

/**
 * Which footer the detail draws. Mobile switches on role === 'SUPER_ADMIN' (Approval + Publish +
 * Cancel vs View chat + review + Cancel); the web may not branch on a role (apps/admin-web
 * CLAUDE.md), so it uses the Super-Admin-only grant the reviewer footer exists for.
 */
export function detailFooterVariant(can: Can): 'reviewer' | 'standard' {
  return canReviewLearning(can) ? 'reviewer' : 'standard';
}

/** GET /admin/qa/questions filter for the questions asked about one item; null = nothing to ask. */
export function qaQueryForContent(kind: ContentKind | undefined, id: string | undefined): ListQaQuestionsParams | null {
  if (kind === undefined || id === undefined) return null;
  return { contentType: contentTypeOf(kind), contentId: id };
}

export type RepliesState = 'denied' | 'loading' | 'content-error' | 'replies-error' | 'empty' | 'ready';

/** The Replies panel, in the exact order mobile tests its conditions. */
export function repliesState(input: {
  allowed: boolean;
  contentLoading: boolean;
  contentError: unknown;
  repliesLoading: boolean;
  repliesError: unknown;
  count: number;
}): RepliesState {
  const failed = (e: unknown): boolean => e !== null && e !== undefined;
  if (!input.allowed) return 'denied';
  if (input.contentLoading || (input.count === 0 && input.repliesLoading)) return 'loading';
  if (failed(input.contentError)) return 'content-error';
  if (input.count === 0 && failed(input.repliesError)) return 'replies-error';
  return input.count === 0 ? 'empty' : 'ready';
}

/** The Publish / Unpublish PATCH body: isPublished alone (BR-59d / BR-59l). */
export function publishBody(next: boolean): { isPublished: boolean } {
  return { isPublished: next };
}

export function publishSuccessKey(next: boolean): CommunityStringKey {
  return next ? 'community.publish.published' : 'community.publish.unpublished';
}

/** What pressing the review button does (useReviewActions.onPress); nothing while a write is in flight. */
export function reviewPressOutcome(action: ReviewAction, busy: boolean): 'submit' | 'open-decide' | 'none' {
  if (action.disabled || busy) return 'none';
  if (action.kind === 'submit') return 'submit';
  if (action.kind === 'decide') return 'open-decide';
  return 'none';
}

/** "created day · actor": no learning row records who created it, so the actor is the dash. */
export function versionHistoryLine(createdText: string): string {
  return joinMeta([createdText, NO_VALUE]);
}

export function versionHistoryState(input: { allowed: boolean; loading: boolean; error: unknown }): 'denied' | 'loading' | 'error' | 'gap' {
  if (!input.allowed) return 'denied';
  if (input.loading) return 'loading';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'gap';
}

// ─── Article details (ArticleDetailsScreen) ─────────────────────────────────

/** The edit popup's PATCH: the trimmed title alone, 1..200 characters. */
export function buildArticleTitleBody(title: string): BuiltBody<{ title: string }> {
  const trimmed = title.trim();
  if (trimmed === '' || trimmed.length > 200) return bad('community.validation.articleTitle');
  return { ok: true, body: { title: trimmed } };
}

export type ArticleStatusChip = 'Approved' | 'Pending Review' | 'Draft';

/** Drawn disabled: an article's only state is isPublished; approval is not edited here. */
export const ARTICLE_STATUS_CHIPS: readonly { value: ArticleStatusChip; label: string }[] = [
  { value: 'Approved', label: S.chipApproved },
  { value: 'Pending Review', label: S.chipPendingReview },
  { value: 'Draft', label: S.chipDraft },
];

/** The one status the server knows: not published is a draft. */
export function articleChipSelected(chip: ArticleStatusChip, isPublished: boolean | undefined): boolean {
  return chip === 'Draft' && isPublished === false;
}

/** The "Recent messages" panel; with an article in hand it is the "not built yet" gap. */
export function articleThreadsState(input: {
  allowed: boolean;
  hasId: boolean;
  pending: boolean;
  error: unknown;
  hasData: boolean;
}): 'denied' | 'loading' | 'error' | 'gap' {
  if (!input.allowed) return 'denied';
  const state = asyncViewState({ loading: input.pending && input.hasId, error: input.error, count: input.hasData ? 1 : 0 });
  if (state === 'loading' || state === 'error') return state;
  return 'gap';
}
