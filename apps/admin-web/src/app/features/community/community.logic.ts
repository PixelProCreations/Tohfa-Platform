/**
 * Everything the Community & Knowledge READ / edit screens decide about Learning Hub data, kept
 * pure (no Angular) so `npm run test:unit` covers it (test/community.logic.test.ts).
 *
 * Ported rule for rule from the Super Admin mobile module, which is the source of truth (origin/Dev:
 * apps/mobile/src/roles/admin/screens/community/communityLogic.ts + reviewLogic.ts). The governing
 * rule: a value the API cannot supply renders NO_VALUE (the dash) and the designed element stays;
 * a value is never guessed. In short (see the mobile file for the long version):
 *   - no author/creator identity: `author` / `instructor` are free text the admin typed;
 *   - no view, bookmark, comment, completion or engagement counts anywhere;
 *   - `readTime` and `duration` are free text, rendered verbatim, never parsed;
 *   - `isJoined` / `isEnrolled` are farmer-perspective and never read;
 *   - review state (BR-59t) and published state (BR-59l) are INDEPENDENT axes.
 *
 * Web-only additions, below the port: the permission constants with fail-closed helpers, the
 * query-param builders for every list, and the URL view routing that replaces mobile's
 * in-module stack (CommunityKnowledgeFlow.tsx) with query params on `/community`.
 */
import { NO_VALUE, formatAdminDay } from '../approvals/approvals.logic';
import { ct, type CommunityStringKey } from './community.strings';
import type {
  CreateLearningArticleBody,
  CreateLearningGroupBody,
  CreateLearningVideoBody,
  LearningArticleSummaryDto,
  LearningContentType,
  LearningCropRef,
  LearningGroupDto,
  LearningLanguage,
  LearningReviewStatus,
  LearningTrainingDto,
  LearningTrainingMode,
  LearningVideoDto,
  ListAnnouncementsParams,
  ListCommunitiesParams,
  ListCommunityMembersParams,
  ListLearningArticlesParams,
  ListLearningGroupsParams,
  ListLearningHubArticlesParams,
  ListLearningTrainingsParams,
  ListLearningVideosParams,
  ListQaQuestionsParams,
  CommunityPageParams,
  UpdateLearningArticleBody,
  UpdateLearningVideoBody,
} from './community.types';

/** The dash every value the API cannot supply renders as (mobile ADMIN_NO_VALUE). */
export { NO_VALUE };

// ═══ Permissions (docs/rbac.json) ═══════════════════════════════════════════

/** A permission check; `undefined` means "no checker", which fails closed. */
export type Can = ((code: string) => boolean) | undefined;

/** The module's entry gate: mobile SuperAdminMoreScreen `gateCode` of the Community tile. */
export const COMMUNITY_VIEW_PERMISSION = 'farmer.learning.view';
/** Every /admin/learning/* read and write, the group feed and the ARTICLE_IMAGE upload. */
export const LEARNING_MANAGE = 'learning.admin.manage';
/** POST /admin/learning/{type}/{id}/review (Super Admin only). */
export const LEARNING_REVIEW = 'learning.content.review';
/** GET /admin/crop-master, which feeds the "Related crops" picker (not the learning permission). */
export const CROP_TAXONOMY_MANAGE = 'admin.crop_taxonomy.manage';
/** Every /admin/communities route, Q&A moderation and deletes. */
export const COMMUNITY_MODERATE = 'community.group.moderate';
/** Asking and answering in Q&A; not admin-only. */
export const QA_PARTICIPATE = 'farmer.learning.qa_participate';
/** A SYSTEM_WIDE announcement (BR-213). */
export const ANNOUNCE_SYSTEM_WIDE = 'announcement.system_wide.create';

function has(can: Can, code: string): boolean {
  return can === undefined ? false : can(code);
}

export function canViewCommunity(can: Can): boolean {
  return has(can, COMMUNITY_VIEW_PERMISSION);
}
export function canManageLearning(can: Can): boolean {
  return has(can, LEARNING_MANAGE);
}
export function canReviewLearning(can: Can): boolean {
  return has(can, LEARNING_REVIEW);
}
export function canBrowseCrops(can: Can): boolean {
  return has(can, CROP_TAXONOMY_MANAGE);
}
export function canModerateCommunities(can: Can): boolean {
  return has(can, COMMUNITY_MODERATE);
}
export function canSendAnswer(can: Can): boolean {
  return has(can, QA_PARTICIPATE);
}
export function canPublishAnnouncement(can: Can): boolean {
  return has(can, ANNOUNCE_SYSTEM_WIDE);
}

// ═══ Ported: communityLogic.ts ══════════════════════════════════════════════

/** The separator the designed meta lines use between fields. */
const META_SEPARATOR = ' · ';

/** "English · Tamil" crop chip label; English alone without a Tamil name. */
export function cropChipLabel(crop: LearningCropRef): string {
  return crop.nameTa !== null && crop.nameTa !== '' ? `${crop.name}${META_SEPARATOR}${crop.nameTa}` : crop.name;
}

export type CropPickerState = 'denied' | 'loading' | 'error' | 'empty' | 'ready';

export interface CropPickerStateInput {
  /** Holds CROP_TAXONOMY_MANAGE, so the list was requested at all. */
  canBrowse: boolean;
  isPending: boolean;
  error: unknown;
  optionCount: number;
}

/** Why the crop list is, or is not, on screen. A failure is never reported as an empty list. */
export function cropPickerState(input: CropPickerStateInput): CropPickerState {
  if (!input.canBrowse) return 'denied';
  if (input.error !== null && input.error !== undefined) return 'error';
  if (input.isPending) return 'loading';
  return input.optionCount === 0 ? 'empty' : 'ready';
}

/** The crop list plus any tagged crop it did not return (so a tag can always be removed); each id once. */
export function mergeCropOptions(listed: readonly LearningCropRef[], tagged: readonly LearningCropRef[]): LearningCropRef[] {
  const seen = new Set<string>();
  const merged: LearningCropRef[] = [];
  for (const crop of [...listed, ...tagged]) {
    if (seen.has(crop.id)) continue;
    seen.add(crop.id);
    merged.push({ id: crop.id, name: crop.name, nameTa: crop.nameTa });
  }
  return merged;
}

export function dash(): string {
  return NO_VALUE;
}

/** A string the server may not have sent; blank counts as absent. */
export function orDash(value: string | null | undefined): string {
  if (value === undefined || value === null) return NO_VALUE;
  const trimmed = value.trim();
  return trimmed === '' ? NO_VALUE : trimmed;
}

/** A server-reported `total`; undefined (nothing loaded yet) is the dash. */
export function totalText(total: number | undefined): string {
  return total === undefined ? NO_VALUE : String(total);
}

/** Several totals added; one undefined dashes the whole sum rather than silently omitting a resource. */
export function sumTotalsText(...totals: readonly (number | undefined)[]): string {
  if (totals.length === 0 || totals.some((t) => t === undefined)) return NO_VALUE;
  return String(totals.reduce<number>((sum, t) => sum + (t ?? 0), 0));
}

/**
 * A count over the loaded rows, or null while pages remain (mobile hookHelpers.countLoadedWhere):
 * a partial number would be a claim the screen cannot support.
 */
export function countLoadedWhere<T>(rows: readonly T[], predicate: (row: T) => boolean, complete: boolean): number | null {
  if (!complete) return null;
  return rows.filter(predicate).length;
}

/** A count derived from loaded rows; null (pages remain) is the dash. */
export function subCountText(count: number | null | undefined): string {
  return count === undefined || count === null ? NO_VALUE : String(count);
}

/** The designed "8 (7 active)" tile value; either half may be the dash. */
export function totalWithActiveText(total: number | undefined, active: number | null): string {
  return ct('community.value.withActive', { total: totalText(total), active: subCountText(active) });
}

/** A YYYY-MM-DD or instant as "1 Nov 2026"; absent or unreadable is the dash. */
export function dayText(iso: string | null | undefined): string {
  if (iso === undefined || iso === null || iso.trim() === '') return NO_VALUE;
  const text = formatAdminDay(iso);
  return text === '' ? NO_VALUE : text;
}

/** Joins the fields of a designed meta line, dashes included, never dropped. */
export function joinMeta(parts: readonly string[]): string {
  return parts.join(META_SEPARATOR);
}

export function languageLabel(language: LearningLanguage | undefined): string {
  if (language === undefined) return NO_VALUE;
  return ct(`community.lang.${language}`);
}

export function trainingModeLabel(mode: LearningTrainingMode | undefined): string {
  if (mode === undefined) return NO_VALUE;
  return ct(`community.mode.${mode}`);
}

// ─── Review status (BR-59t) ─────────────────────────────────────────────────

export function reviewStatusOf(content: ContentDto | undefined): LearningReviewStatus | undefined {
  return content === undefined ? undefined : content.dto.reviewStatus;
}

/** Absent is the dash, never NOT_SUBMITTED. */
export function reviewStatusLabel(status: LearningReviewStatus | undefined): string {
  if (status === undefined) return NO_VALUE;
  return ct(`community.review.status.${status}`);
}

// ─── Status ─────────────────────────────────────────────────────────────────

/** The designed badge vocabulary. `unknown` draws the dash in the badge. */
export type CommunityStatus = 'Active' | 'Archived' | 'Published' | 'Draft' | 'unknown';

export function statusLabel(status: CommunityStatus): string {
  return status === 'unknown' ? NO_VALUE : ct(`community.status.${status}`);
}

/** BR-59l: the PUBLISHED axis only; review state is never folded into it. */
export function publishStatus(isPublished: boolean | undefined): CommunityStatus {
  if (isPublished === undefined) return 'unknown';
  return isPublished ? 'Published' : 'Draft';
}

/** BR-59q: absent `isArchived` (a create response) is unknown, not false. */
export function archiveStatus(isArchived: boolean | undefined): CommunityStatus {
  if (isArchived === undefined) return 'unknown';
  return isArchived ? 'Archived' : 'Active';
}

// ─── Groups list ────────────────────────────────────────────────────────────

/** The five swatch colours the design cycles through; decoration, not data. */
export const GROUP_SWATCHES = ['ochre', 'sage', 'purple', 'brand', 'info'] as const;
export type GroupSwatch = (typeof GROUP_SWATCHES)[number];

export function groupSwatch(index: number): GroupSwatch {
  const n = GROUP_SWATCHES.length;
  return GROUP_SWATCHES[((index % n) + n) % n] ?? 'ochre';
}

export interface GroupRowView {
  id: string;
  name: string;
  /** The parent community's NAME has no field on a group row: the dash; a screen may resolve it. */
  community: string;
  communityId: string | null;
  membersText: string;
  status: CommunityStatus;
  statusText: string;
  swatch: GroupSwatch;
  /** "<community> · N farmers". */
  subtitle: string;
}

export function toGroupRow(dto: LearningGroupDto, index: number): GroupRowView {
  const status = archiveStatus(dto.isArchived);
  const membersText = ct('community.groups.members', { count: String(dto.memberCount) });
  return {
    id: dto.id,
    name: orDash(dto.name),
    community: NO_VALUE,
    communityId: dto.communityId ?? null,
    membersText,
    status,
    statusText: statusLabel(status),
    swatch: groupSwatch(index),
    subtitle: joinMeta([NO_VALUE, membersText]),
  };
}

/** The group `sort` the design's two sort chips map onto (BR-59n). */
export function groupSortParam(sortBy: 'farmers' | 'alphabetical'): 'members' | 'name' {
  return sortBy === 'farmers' ? 'members' : 'name';
}

/** The API takes `q` up to 80 characters; longer is a 422, so it is not sent. */
export function searchParam(query: string): string | undefined {
  const trimmed = query.trim();
  if (trimmed === '' || trimmed.length > 80) return undefined;
  return trimmed;
}

/** The archived/active chip has no server filter on groups, so it narrows loaded rows. */
export function matchesStatusFilter(status: CommunityStatus, filter: 'All' | 'Active' | 'Archived'): boolean {
  if (filter === 'All') return true;
  return status === filter;
}

// ─── Knowledge library ──────────────────────────────────────────────────────

export type ContentKind = 'article' | 'video' | 'training' | 'group';
export const CONTENT_KINDS: readonly ContentKind[] = ['article', 'video', 'training', 'group'];

export type LibraryTypeBadge = 'Article' | 'Video' | 'Training' | 'Group Post';

const TYPE_BADGE: Record<ContentKind, LibraryTypeBadge> = {
  article: 'Article',
  video: 'Video',
  training: 'Training',
  group: 'Group Post',
};

export function typeBadgeOf(kind: ContentKind): LibraryTypeBadge {
  return TYPE_BADGE[kind];
}

/** The in-module form an item's Edit opens. */
export type EditRoute = 'create_content' | 'add_video' | 'create_group';

/** Which form edits an opened item, or null (a training has no form, so no Edit). */
export function editRouteOf(kind: ContentKind | undefined): EditRoute | null {
  if (kind === 'article') return 'create_content';
  if (kind === 'video') return 'add_video';
  if (kind === 'group') return 'create_group';
  return null;
}

export interface LibraryRowView {
  id: string;
  kind: ContentKind;
  title: string;
  typeBadge: LibraryTypeBadge;
  status: CommunityStatus;
  statusText: string;
  /** BR-59t; drives where a row opens, never the Published badge. */
  reviewStatus: LearningReviewStatus | undefined;
  /** The designed five-field meta line, dashes included. */
  subtitle: string;
}

export function articleRow(dto: LearningArticleSummaryDto): LibraryRowView {
  const status = publishStatus(dto.isPublished);
  return {
    id: dto.id,
    kind: 'article',
    title: orDash(dto.title),
    typeBadge: 'Article',
    status,
    statusText: statusLabel(status),
    reviewStatus: dto.reviewStatus,
    // tag · crop (none) · expert verification (none) · language · author
    subtitle: joinMeta([orDash(dto.tag), NO_VALUE, NO_VALUE, languageLabel(dto.language), orDash(dto.author)]),
  };
}

export function videoRow(dto: LearningVideoDto): LibraryRowView {
  const status = publishStatus(dto.isPublished);
  return {
    id: dto.id,
    kind: 'video',
    title: orDash(dto.title),
    typeBadge: 'Video',
    status,
    statusText: statusLabel(status),
    reviewStatus: dto.reviewStatus,
    subtitle: joinMeta([orDash(dto.duration), NO_VALUE, NO_VALUE, languageLabel(dto.language), orDash(dto.author)]),
  };
}

export function trainingRow(dto: LearningTrainingDto): LibraryRowView {
  const status = publishStatus(dto.isPublished);
  return {
    id: dto.id,
    kind: 'training',
    title: orDash(dto.title),
    typeBadge: 'Training',
    status,
    statusText: statusLabel(status),
    reviewStatus: dto.reviewStatus,
    subtitle: joinMeta([
      trainingModeLabel(dto.mode),
      orDash(dto.location),
      dayText(dto.trainingDate),
      languageLabel(dto.language),
      orDash(dto.instructor),
    ]),
  };
}

export function groupLibraryRow(dto: LearningGroupDto): LibraryRowView {
  const status = archiveStatus(dto.isArchived);
  return {
    id: dto.id,
    kind: 'group',
    title: orDash(dto.name),
    typeBadge: 'Group Post',
    status,
    statusText: statusLabel(status),
    reviewStatus: dto.reviewStatus,
    subtitle: joinMeta([ct('community.groups.members', { count: String(dto.memberCount) }), orDash(dto.category), NO_VALUE]),
  };
}

// ─── Content detail (the metadata cards) ────────────────────────────────────

export interface MetaRow {
  /** Catalogue key of the designed row label. */
  labelKey: CommunityStringKey;
  value: string;
}

export interface ContentDetailView {
  title: string;
  status: CommunityStatus;
  statusText: string;
  typeBadge: LibraryTypeBadge;
  subtitle: string;
  description: string;
  /** The article body; null when the resource has no body field (the section is not drawn). */
  body: string | null;
  /** The long card (ContentPendingReviewScreen). */
  metaRows: MetaRow[];
  /** The short card (ContentItemDetailScreen). */
  shortMetaRows: MetaRow[];
  /** The Video card, or null for a non-video. */
  videoRows: MetaRow[] | null;
  createdText: string;
}

/** The opened item, tagged with which of the four resources it came from. */
export type ContentDto =
  | { kind: 'article'; dto: LearningArticleSummaryDto & { content?: string } }
  | { kind: 'video'; dto: LearningVideoDto }
  | { kind: 'training'; dto: LearningTrainingDto }
  | { kind: 'group'; dto: LearningGroupDto };

function contentTypeLabel(kind: ContentKind): string {
  return ct(`community.type.${kind}`);
}

export function contentDetailView(content: ContentDto | undefined): ContentDetailView {
  if (content === undefined) {
    return {
      title: NO_VALUE,
      status: 'unknown',
      statusText: NO_VALUE,
      typeBadge: 'Article',
      subtitle: NO_VALUE,
      description: NO_VALUE,
      body: null,
      metaRows: longMetaRows(undefined),
      shortMetaRows: shortMetaRows(undefined),
      videoRows: null,
      createdText: NO_VALUE,
    };
  }

  const common = { metaRows: longMetaRows(content), shortMetaRows: shortMetaRows(content), createdText: dayText(content.dto.createdAt) };

  if (content.kind === 'article') {
    const dto = content.dto;
    const status = publishStatus(dto.isPublished);
    return {
      ...common,
      title: orDash(dto.title),
      status,
      statusText: statusLabel(status),
      typeBadge: 'Article',
      subtitle: joinMeta([orDash(dto.tag), NO_VALUE, languageLabel(dto.language), orDash(dto.author)]),
      description: orDash(dto.snippet ?? dto.content ?? null),
      body: orDash(dto.content ?? null),
      videoRows: null,
    };
  }

  if (content.kind === 'video') {
    const dto = content.dto;
    const status = publishStatus(dto.isPublished);
    return {
      ...common,
      title: orDash(dto.title),
      status,
      statusText: statusLabel(status),
      typeBadge: 'Video',
      subtitle: joinMeta([orDash(dto.duration), NO_VALUE, languageLabel(dto.language), orDash(dto.author)]),
      description: orDash(dto.description ?? null),
      body: null,
      videoRows: videoMetaRows(content),
    };
  }

  if (content.kind === 'training') {
    const dto = content.dto;
    const status = publishStatus(dto.isPublished);
    return {
      ...common,
      title: orDash(dto.title),
      status,
      statusText: statusLabel(status),
      typeBadge: 'Training',
      subtitle: joinMeta([trainingModeLabel(dto.mode), orDash(dto.location), languageLabel(dto.language), orDash(dto.instructor)]),
      description: orDash(dto.description ?? null),
      body: null,
      videoRows: null,
    };
  }

  const dto = content.dto;
  const status = archiveStatus(dto.isArchived);
  return {
    ...common,
    title: orDash(dto.name),
    status,
    statusText: statusLabel(status),
    typeBadge: 'Group Post',
    subtitle: joinMeta([orDash(dto.category), ct('community.groups.members', { count: String(dto.memberCount) }), NO_VALUE]),
    description: orDash(dto.description ?? null),
    body: null,
    videoRows: null,
  };
}

function idOf(content: ContentDto | undefined): string {
  return content === undefined ? NO_VALUE : orDash(content.dto.id);
}

function languageOf(content: ContentDto | undefined): string {
  if (content === undefined || content.kind === 'group') return NO_VALUE;
  return languageLabel(content.dto.language);
}

function authorOf(content: ContentDto | undefined): string {
  if (content === undefined) return NO_VALUE;
  if (content.kind === 'article' || content.kind === 'video') return orDash(content.dto.author);
  if (content.kind === 'training') return orDash(content.dto.instructor);
  return NO_VALUE;
}

function categoryOf(content: ContentDto | undefined): string {
  if (content === undefined) return NO_VALUE;
  if (content.kind === 'article') return orDash(content.dto.tag);
  if (content.kind === 'group') return orDash(content.dto.category);
  return NO_VALUE;
}

function featuredOf(content: ContentDto | undefined): string {
  if (content === undefined || content.kind !== 'video') return NO_VALUE;
  return ct(content.dto.isFeatured ? 'community.yes' : 'community.no');
}

function statusTextOf(content: ContentDto | undefined): string {
  if (content === undefined) return NO_VALUE;
  if (content.kind === 'group') return statusLabel(archiveStatus(content.dto.isArchived));
  return statusLabel(publishStatus(content.dto.isPublished));
}

/** The long card of ContentPendingReviewScreen: rows with no field in the spec stay, dashed. */
export function longMetaRows(content: ContentDto | undefined): MetaRow[] {
  return [
    { labelKey: 'community.meta.contentId', value: idOf(content) },
    { labelKey: 'community.meta.type', value: content === undefined ? NO_VALUE : contentTypeLabel(content.kind) },
    { labelKey: 'community.meta.status', value: statusTextOf(content) },
    { labelKey: 'community.meta.reviewStatus', value: reviewStatusLabel(reviewStatusOf(content)) },
    { labelKey: 'community.meta.category', value: categoryOf(content) },
    { labelKey: 'community.meta.relatedCrops', value: NO_VALUE },
    { labelKey: 'community.meta.farmingTypes', value: NO_VALUE },
    { labelKey: 'community.meta.season', value: NO_VALUE },
    { labelKey: 'community.meta.language', value: languageOf(content) },
    { labelKey: 'community.meta.author', value: authorOf(content) },
    // `reviewedBy` is a user id with no name beside it.
    { labelKey: 'community.meta.reviewer', value: NO_VALUE },
    { labelKey: 'community.meta.expertVerification', value: NO_VALUE },
    // isPublished is a flag, not a date: there is no publishedAt.
    { labelKey: 'community.meta.published', value: NO_VALUE },
    { labelKey: 'community.meta.expires', value: NO_VALUE },
    { labelKey: 'community.meta.visibility', value: NO_VALUE },
    { labelKey: 'community.meta.featured', value: featuredOf(content) },
  ];
}

/** The short card of ContentItemDetailScreen (Expires / Visibility removed: no such concept). */
export function shortMetaRows(content: ContentDto | undefined): MetaRow[] {
  return [
    { labelKey: 'community.meta.published', value: statusTextOf(content) },
    { labelKey: 'community.meta.reviewStatus', value: reviewStatusLabel(reviewStatusOf(content)) },
    { labelKey: 'community.meta.featured', value: featuredOf(content) },
  ];
}

/** The Video card: the link and the free-text duration, nothing else. */
export function videoMetaRows(content: ContentDto | undefined): MetaRow[] {
  const v = content !== undefined && content.kind === 'video' ? content.dto : undefined;
  return [
    { labelKey: 'community.meta.fileOrLink', value: v === undefined ? NO_VALUE : orDash(v.videoUrl) },
    { labelKey: 'community.meta.duration', value: v === undefined ? NO_VALUE : orDash(v.duration) },
  ];
}

// ─── The footer publish action ──────────────────────────────────────────────

export interface PublishAction {
  labelKey: CommunityStringKey;
  /** True when nothing can be sent; the button stays, drawn unavailable. */
  disabled: boolean;
  /** Why it cannot be sent; null when it can. */
  noteKey: CommunityStringKey | null;
  /** The `isPublished` value to PATCH; null when disabled. */
  nextIsPublished: boolean | null;
}

export const APPROVAL_ACTION: PublishAction = {
  labelKey: 'community.action.approval',
  disabled: true,
  noteKey: 'community.gap.approval.note',
  nextIsPublished: null,
};

/** Publish / Unpublish from the loaded item alone; absent `isPublished` and groups are disabled. */
export function publishAction(content: ContentDto | undefined): PublishAction {
  const blocked = (noteKey: CommunityStringKey): PublishAction => ({
    labelKey: 'community.action.publish',
    disabled: true,
    noteKey,
    nextIsPublished: null,
  });
  if (content === undefined) return blocked('community.gap.publish.unknown');
  if (content.kind === 'group') return blocked('community.gap.publish.group');
  const isPublished = content.dto.isPublished;
  if (isPublished === undefined) return blocked('community.gap.publish.unknown');
  return {
    labelKey: isPublished ? 'community.action.unpublish' : 'community.action.publish',
    disabled: false,
    noteKey: null,
    nextIsPublished: !isPublished,
  };
}

// ─── Article details ────────────────────────────────────────────────────────

export interface ArticleDetailView {
  title: string;
  status: CommunityStatus;
  statusText: string;
  subtitle: string;
  /** "Submitted <day>", from createdAt. */
  submittedText: string;
  readTime: string;
}

export function articleDetailView(dto: (LearningArticleSummaryDto & { content?: string }) | undefined): ArticleDetailView {
  if (dto === undefined) {
    return { title: NO_VALUE, status: 'unknown', statusText: NO_VALUE, subtitle: NO_VALUE, submittedText: NO_VALUE, readTime: NO_VALUE };
  }
  const status = publishStatus(dto.isPublished);
  return {
    title: orDash(dto.title),
    status,
    statusText: statusLabel(status),
    subtitle: joinMeta([orDash(dto.tag), NO_VALUE, languageLabel(dto.language), orDash(dto.author)]),
    submittedText: ct('community.article.submitted', { day: dayText(dto.createdAt) }),
    readTime: orDash(dto.readTime),
  };
}

// ─── Write bodies ───────────────────────────────────────────────────────────

/** What a form build gives the write, or the catalogue key of why it cannot (nothing is sent). */
export type BuiltBody<T> = { ok: true; body: T } | { ok: false; errorKey: CommunityStringKey };

export function bad(errorKey: CommunityStringKey): { ok: false; errorKey: CommunityStringKey } {
  return { ok: false, errorKey };
}

/** A designed dropdown still on "Select" is empty, not a value. */
export function chosen(value: string): string {
  return value === 'Select' ? '' : value.trim();
}

/** The app language a designed dropdown label stands for; anything else is not chosen. */
export function languageCode(label: string): LearningLanguage | undefined {
  if (label === 'English') return 'en';
  if (label === 'Tamil') return 'ta';
  return undefined;
}

/** The dropdown label for a stored code; the inverse of languageCode. */
export function languageFormLabel(language: LearningLanguage | undefined): string {
  if (language === 'en') return 'English';
  if (language === 'ta') return 'Tamil';
  return 'Select';
}

export interface ArticleFormInput {
  title: string;
  summary: string;
  body: string;
  category: string;
  readTime: string;
  /** The signed-in administrator's name; undefined until loaded. */
  author: string | undefined;
  /** BR-59r: undefined = send none (unchanged); an array is the complete set. */
  cropIds?: readonly string[] | undefined;
  /** BR-269: undefined = unchanged; null = clear (update); an id = set. */
  coverImageUploadId?: string | null | undefined;
  /** BR-269: undefined = unchanged; an array, even [], is the complete ordered set. */
  imageUploadIds?: readonly string[] | undefined;
}

function cropIdsField(cropIds: readonly string[] | undefined): { cropIds?: string[] } {
  return cropIds === undefined ? {} : { cropIds: [...new Set(cropIds)] };
}

function articlePhotoFields(input: ArticleFormInput): { coverImageUploadId?: string | null; imageUploadIds?: string[] } {
  return {
    ...(input.coverImageUploadId === undefined ? {} : { coverImageUploadId: input.coverImageUploadId }),
    ...(input.imageUploadIds === undefined ? {} : { imageUploadIds: [...input.imageUploadIds] }),
  };
}

/** CreateLearningArticleRequest (BR-59d); always isPublished: true (the footer's only save is Publish). */
export function buildArticleBody(input: ArticleFormInput): BuiltBody<CreateLearningArticleBody> {
  const title = input.title.trim();
  const category = chosen(input.category);
  const body = input.body.trim();
  const readTime = input.readTime.trim();
  if (title === '' || title.length > 200) return bad('community.validation.title');
  if (category === '') return bad('community.validation.category');
  if (body === '' || body.length > 20000) return bad('community.validation.body');
  if (readTime === '' || readTime.length > 20) return bad('community.validation.readTime');
  if (input.author === undefined) return bad('community.gap.author.unknown');
  const summary = input.summary.trim();
  return {
    ok: true,
    body: {
      title,
      content: body,
      snippet: summary === '' ? null : summary.slice(0, 300),
      readTime,
      author: input.author.slice(0, 120),
      tag: category.slice(0, 80),
      isPublished: true,
      ...cropIdsField(input.cropIds),
      ...articlePhotoFields(input),
    },
  };
}

/** UpdateLearningArticleRequest: the create body without `isPublished` (Publish / Unpublish moves it). */
export function buildArticleUpdateBody(input: ArticleFormInput): BuiltBody<UpdateLearningArticleBody> {
  const built = buildArticleBody(input);
  if (!built.ok) return built;
  const body: UpdateLearningArticleBody = { ...built.body };
  delete body.isPublished;
  return { ok: true, body };
}

export interface VideoFormInput {
  title: string;
  description: string;
  videoUrl: string;
  duration: string;
  language: string;
  author: string | undefined;
  cropIds?: readonly string[] | undefined;
}

/** True for an absolute https:// URL up to 2048 characters (BR-59j). */
export function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\/[^\s]+$/i.test(value)) return false;
  return value.length <= 2048;
}

/** CreateLearningVideoRequest (BR-59d, BR-59j). */
export function buildVideoBody(input: VideoFormInput): BuiltBody<CreateLearningVideoBody> {
  const title = input.title.trim();
  const videoUrl = input.videoUrl.trim();
  const duration = input.duration.trim();
  const language = languageCode(input.language);
  if (title === '' || title.length > 200) return bad('community.validation.title');
  if (language === undefined) return bad('community.validation.language');
  if (!isHttpsUrl(videoUrl)) return bad('community.validation.videoUrl');
  if (duration === '' || duration.length > 20) return bad('community.validation.duration');
  if (input.author === undefined) return bad('community.gap.author.unknown');
  const description = input.description.trim();
  return {
    ok: true,
    body: {
      title,
      description: description === '' ? null : description.slice(0, 2000),
      videoUrl,
      duration,
      author: input.author.slice(0, 120),
      language,
      isPublished: true,
      ...cropIdsField(input.cropIds),
    },
  };
}

/** UpdateLearningVideoRequest; `isPublished` is left alone. */
export function buildVideoUpdateBody(input: VideoFormInput): BuiltBody<UpdateLearningVideoBody> {
  const built = buildVideoBody(input);
  if (!built.ok) return built;
  const body: UpdateLearningVideoBody = { ...built.body };
  delete body.isPublished;
  return { ok: true, body };
}

export interface GroupFormInput {
  name: string;
  description: string;
  category: string;
  /** BR-59s: undefined = send none; null = no community (clears); an id files it there. */
  communityId?: string | null | undefined;
}

/** CreateLearningGroupRequest / UpdateLearningGroupRequest (BR-59d, BR-59s). */
export function buildGroupBody(input: GroupFormInput): BuiltBody<CreateLearningGroupBody> {
  const name = input.name.trim();
  const description = input.description.trim();
  const category = chosen(input.category);
  if (name === '' || name.length > 120) return bad('community.validation.groupName');
  if (description === '') return bad('community.validation.groupDescription');
  if (category === '') return bad('community.validation.groupCategory');
  return {
    ok: true,
    body: {
      name,
      description,
      category: category.slice(0, 80),
      ...(input.communityId === undefined ? {} : { communityId: input.communityId }),
    },
  };
}

// ═══ Ported: reviewLogic.ts (BR-59t) ════════════════════════════════════════

const TYPE_PATH: Record<ContentKind, LearningContentType> = {
  article: 'articles',
  video: 'videos',
  training: 'trainings',
  group: 'groups',
};

/** The `{type}` path segment the review endpoints address an item by. */
export function contentTypeOf(kind: ContentKind): LearningContentType {
  return TYPE_PATH[kind];
}

export interface ReviewAction {
  /** `submit` sends submit-for-review, `decide` opens approve / reject, `none` sends nothing. */
  kind: 'submit' | 'decide' | 'none';
  labelKey: CommunityStringKey;
  disabled: boolean;
}

/**
 * The review button, from the item's review status and the caller's grants alone (`isPublished`
 * is deliberately not an input). A `none` action's label is the status itself.
 */
export function reviewAction(content: ContentDto | undefined, can: Can): ReviewAction {
  const status = reviewStatusOf(content);
  const none: ReviewAction = {
    kind: 'none',
    labelKey: status === undefined ? 'community.action.review' : `community.review.status.${status}`,
    disabled: true,
  };
  if (content === undefined || status === undefined) return none;
  if ((status === 'NOT_SUBMITTED' || status === 'REJECTED') && canManageLearning(can)) {
    return { kind: 'submit', labelKey: 'community.action.submitReview', disabled: false };
  }
  if (status === 'PENDING_REVIEW' && canReviewLearning(can)) {
    return { kind: 'decide', labelKey: 'community.action.review', disabled: false };
  }
  return none;
}

/** The success line for a settled review write. */
export function reviewSuccessKey(kind: 'submit' | 'APPROVED' | 'REJECTED'): CommunityStringKey {
  if (kind === 'submit') return 'community.review.submitted';
  return kind === 'APPROVED' ? 'community.review.approved' : 'community.review.rejected';
}

// ═══ Web: query-param builders ══════════════════════════════════════════════
//
// Each returns only the params that are set, as strings, in the exact sets the mobile API clients
// send (an unknown key is never forwarded): booleans as 'true' / 'false', numbers stringified, and
// an empty string treated as unset. Feed them to `new HttpParams({ fromObject })`.

type QueryValue = string | number | boolean | undefined | null;

function pick(source: object, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const record = source as Record<string, QueryValue>;
  for (const key of keys) {
    const value = record[key];
    if (value === undefined || value === null) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    const text = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
    if (text === '') continue;
    out[key] = text;
  }
  return out;
}

/** Which Learning Hub list a query is for; `hub` is GET /admin/learning-hub. */
export type LearningListKind = 'articles' | 'videos' | 'trainings' | 'groups' | 'hub';

const LEARNING_LIST_KEYS: Record<LearningListKind, readonly string[]> = {
  articles: ['page', 'limit', 'language', 'tag', 'isPublished', 'reviewStatus', 'q'],
  videos: ['page', 'limit', 'language', 'isPublished', 'reviewStatus', 'q'],
  trainings: ['page', 'limit', 'language', 'isPublished', 'reviewStatus', 'q'],
  groups: ['page', 'limit', 'category', 'communityId', 'reviewStatus', 'q', 'sort'],
  hub: ['page', 'limit', 'language', 'tag', 'isPublished', 'q'],
};

export function learningListQuery(kind: 'articles', params: ListLearningArticlesParams): Record<string, string>;
export function learningListQuery(kind: 'videos', params: ListLearningVideosParams): Record<string, string>;
export function learningListQuery(kind: 'trainings', params: ListLearningTrainingsParams): Record<string, string>;
export function learningListQuery(kind: 'groups', params: ListLearningGroupsParams): Record<string, string>;
export function learningListQuery(kind: 'hub', params: ListLearningHubArticlesParams): Record<string, string>;
export function learningListQuery(kind: LearningListKind, params: object): Record<string, string> {
  return pick(params, LEARNING_LIST_KEYS[kind]);
}

/** GET /admin/communities. */
export function communitiesQuery(params: ListCommunitiesParams): Record<string, string> {
  return pick(params, ['page', 'limit', 'category', 'isArchived', 'q', 'sort']);
}

/** GET /admin/communities/{id}/groups (page / limit only). */
export function communityPageQuery(params: CommunityPageParams): Record<string, string> {
  return pick(params, ['page', 'limit']);
}

/** GET /admin/communities/{id}/members. */
export function communityMembersQuery(params: ListCommunityMembersParams): Record<string, string> {
  return pick(params, ['page', 'limit', 'q']);
}

/** GET /admin/learning/groups/{id}/posts. */
export function groupPostsQuery(params: { page?: number | undefined; limit?: number | undefined }): Record<string, string> {
  return pick(params, ['page', 'limit']);
}

/** GET /admin/qa/questions. */
export function qaQuestionsQuery(params: ListQaQuestionsParams): Record<string, string> {
  return pick(params, ['page', 'limit', 'communityId', 'contentType', 'contentId', 'q', 'authorUserId']);
}

/** GET /admin/announcements (cursor paged). */
export function announcementsQuery(params: ListAnnouncementsParams): Record<string, string> {
  return pick(params, ['cursor', 'limit', 'target', 'status', 'type', 'warehouseId']);
}

// ═══ Web: views on /community (replaces mobile's in-module stack) ════════════
//
// Query parameters:
//   view       the screen (CommunityView); missing or unknown is `home`
//   kind, id   the opened Learning Hub item (mobile `selectedContent`)
//   community  the selected community (mobile `selectedCommunityId`)
//   question   the open Q&A thread (mobile `selectedQuestionId`)
//   type       create_content's initial type (mobile `createContentType`)
//   edit       '1' when a form edits the opened item / community (mobile `editTarget` /
//              `isEditingCommunity`); absent means create, so create never inherits an edit.

/** The thirteen CommunityKnowledgeFlow routes. */
export const COMMUNITY_VIEWS = [
  'home',
  'knowledge_library',
  'content_item_detail',
  'content_pending_review',
  'qa_chat',
  'community_details',
  'all_communities',
  'create_community',
  'all_groups',
  'create_group',
  'create_content',
  'add_video',
  'article_details',
] as const;
export type CommunityView = (typeof COMMUNITY_VIEWS)[number];

export function parseCommunityView(raw: unknown): CommunityView {
  return typeof raw === 'string' && (COMMUNITY_VIEWS as readonly string[]).includes(raw) ? (raw as CommunityView) : 'home';
}

export function parseContentKind(raw: unknown): ContentKind | undefined {
  return typeof raw === 'string' && (CONTENT_KINDS as readonly string[]).includes(raw) ? (raw as ContentKind) : undefined;
}

/** CreateContentScreen's ContentTypeOption. */
export const CREATE_CONTENT_TYPES = ['Article', 'Farming Guide', 'Information', 'Announcement', 'Video'] as const;
export type CreateContentType = (typeof CREATE_CONTENT_TYPES)[number];

export function parseCreateContentType(raw: unknown): CreateContentType {
  return typeof raw === 'string' && (CREATE_CONTENT_TYPES as readonly string[]).includes(raw) ? (raw as CreateContentType) : 'Article';
}

/**
 * Where a Knowledge Library row opens (CommunityKnowledgeFlow): an item waiting on a decision opens
 * the review screen for a reviewer; everything else the ordinary detail.
 */
export function libraryOpenView(row: { reviewStatus: LearningReviewStatus | undefined }, canReview: boolean): CommunityView {
  return row.reviewStatus === 'PENDING_REVIEW' && canReview ? 'content_pending_review' : 'content_item_detail';
}

const PARENT: Record<CommunityView, CommunityView | null> = {
  home: null,
  knowledge_library: 'home',
  content_item_detail: 'knowledge_library',
  content_pending_review: 'knowledge_library',
  qa_chat: 'home',
  community_details: 'all_communities',
  all_communities: 'home',
  create_community: 'all_communities',
  all_groups: 'home',
  create_group: 'all_groups',
  create_content: 'knowledge_library',
  add_video: 'knowledge_library',
  article_details: 'home',
};

/**
 * The view Back falls to when there is no in-app history (a deep link or reload); null on `home`,
 * which leaves the module. With history, Back is the browser's, like mobile's stack pop.
 */
export function parentView(view: CommunityView): CommunityView | null {
  return PARENT[view];
}

/** A navigation target inside the module. */
export interface CommunityNavTarget {
  view: CommunityView;
  kind?: ContentKind | undefined;
  id?: string | undefined;
  community?: string | undefined;
  question?: string | undefined;
  type?: CreateContentType | undefined;
  edit?: boolean | undefined;
}

/** The `/community` query params of a target; `home` carries no `view` so the Dashboard link matches. */
export function communityQueryParams(target: CommunityNavTarget): Record<string, string> {
  const out: Record<string, string> = {};
  if (target.view !== 'home') out['view'] = target.view;
  if (target.kind !== undefined) out['kind'] = target.kind;
  if (target.id !== undefined && target.id !== '') out['id'] = target.id;
  if (target.community !== undefined && target.community !== '') out['community'] = target.community;
  if (target.question !== undefined && target.question !== '') out['question'] = target.question;
  if (target.type !== undefined) out['type'] = target.type;
  if (target.edit === true) out['edit'] = '1';
  return out;
}

/** The catalogue key of a view's header title (mobile's literal header text). */
export function viewTitleKey(view: CommunityView, editing = false): CommunityStringKey {
  if (editing && view === 'create_community') return 'ck.title.edit_community';
  if (editing && view === 'create_group') return 'ck.title.edit_group';
  if (editing && view === 'create_content') return 'community.edit.title';
  if (editing && view === 'add_video') return 'community.edit.video.title';
  return `ck.title.${view}`;
}
