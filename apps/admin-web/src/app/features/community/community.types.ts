/**
 * Wire types of the Community & Knowledge module, copied field for field from the Super Admin
 * mobile API clients (origin/Dev: apps/mobile/src/roles/admin/api/learning.ts, communities.ts,
 * qa.ts, announcements.ts, shell/uploads/signedUpload.ts) and checked against docs/openapi.yaml.
 * Types only: no Angular, no logic, so the pure *.logic.ts files and node:test can import them.
 *
 *   Learning Hub   /admin/learning/{articles|videos|trainings|groups}[/{id}]   learning.admin.manage   (BR-59)
 *                  /admin/learning/groups/{id}/archive | /posts | /comments     learning.admin.manage   (BR-59q)
 *                  /admin/learning/{type}/{id}/submit-review                    learning.admin.manage   (BR-59t)
 *                  /admin/learning/{type}/{id}/review                           learning.content.review (BR-59t)
 *                  /admin/learning-hub[/{id}]                                   farmer.learning.manage
 *   Communities    /admin/communities[/{id}[/archive|/groups|/members]]         community.group.moderate (BR-59s)
 *   Q&A            /admin/qa/questions | /admin/qa/answers                      see qa.ts (BR-59u)
 *   Announcements  /admin/announcements[/{id}[/retire]]                         announcement.*.create (BR-213)
 *   Uploads        /uploads/sign                                                upload.signed_url.create (BR-269)
 *
 * Absent is not false: every field the server may omit is optional here and a screen shows the
 * dash for it (mobile ADMIN_NO_VALUE), never a guess.
 */

// ─── Paging ─────────────────────────────────────────────────────────────────

/** `{ items, total, page, limit }`: every Learning Hub / Communities / Q&A list (page/limit paging). */
export interface NumberedPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/** The cursor page of GET /admin/announcements (mobile shell/api/pagination Page). */
export interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

// ─── Learning Hub enums ─────────────────────────────────────────────────────

export type LearningLanguage = 'en' | 'ta';
export type LearningTrainingMode = 'IN_FIELD' | 'ONLINE_WEBINAR';
/** BR-59t: an axis INDEPENDENT of `isPublished`. */
export type LearningReviewStatus = 'NOT_SUBMITTED' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
/** The `{type}` path segment of the review endpoints. */
export type LearningContentType = 'articles' | 'videos' | 'trainings' | 'groups';
/** GET /admin/learning/groups `sort` (BR-59n). */
export type LearningGroupSort = 'members' | 'name';

// ─── Learning Hub DTOs ──────────────────────────────────────────────────────

/** BR-59t review fields on every admin read; optional because absent is not NOT_SUBMITTED. */
export interface LearningReviewFields {
  reviewStatus?: LearningReviewStatus;
  submittedForReviewAt?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

/** LearningCropRef (BR-59r). */
export interface LearningCropRef {
  id: string;
  name: string;
  nameTa: string | null;
}

/** BR-269: one extra article photo. `url` is a short-lived signed read URL: show it, never store it. */
export interface LearningArticleImageDto {
  id: string;
  url: string;
  sortOrder: number;
}

/** LearningArticleSummary: a list row (snippet only; the body comes from the detail read). */
export interface LearningArticleSummaryDto extends LearningReviewFields {
  id: string;
  title: string;
  snippet?: string | null;
  /** Free text, e.g. "4 min read"; never parsed. */
  readTime: string;
  author: string;
  tag: string;
  language: LearningLanguage;
  isPublished: boolean;
  crops: LearningCropRef[];
  /** BR-269; absent = no cover. */
  coverImageUrl?: string | null;
  /** BR-269; absent = none. */
  images?: LearningArticleImageDto[];
  createdAt: string;
  updatedAt: string;
}

/** LearningArticle: the summary plus the full body (BR-59m). */
export interface LearningArticleDto extends LearningArticleSummaryDto {
  content: string;
}

/** LearningVideo (the list returns the full object). */
export interface LearningVideoDto extends LearningReviewFields {
  id: string;
  title: string;
  description?: string | null;
  /** Always https:// (BR-59j). */
  videoUrl: string;
  /** Free text, e.g. "6:10". */
  duration: string;
  author: string;
  language: LearningLanguage;
  isFeatured: boolean;
  isPublished: boolean;
  crops: LearningCropRef[];
  createdAt: string;
  updatedAt: string;
}

/** LearningTraining. */
export interface LearningTrainingDto extends LearningReviewFields {
  id: string;
  title: string;
  description?: string | null;
  /** YYYY-MM-DD. */
  trainingDate: string;
  startTime: string;
  endTime?: string | null;
  mode: LearningTrainingMode;
  location: string;
  instructor: string;
  /** null = no limit (BR-59h). */
  capacity?: number | null;
  enrolledCount: number;
  /** Farmer-perspective; never a fact for an admin. */
  isEnrolled?: boolean;
  language: LearningLanguage;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

/** LearningGroup. */
export interface LearningGroupDto extends LearningReviewFields {
  id: string;
  name: string;
  description?: string | null;
  category: string;
  memberCount: number;
  /** Farmer-perspective; never a fact for an admin. */
  isJoined?: boolean;
  /** BR-59q; absent on a create response. */
  isArchived?: boolean;
  archivedAt?: string | null;
  /** BR-59s; null = no community, absent on an older response. */
  communityId?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the two review writes answer: the updated row of the addressed resource. */
export type LearningReviewedContent = LearningArticleSummaryDto | LearningVideoDto | LearningTrainingDto | LearningGroupDto;

export type LearningArticlesPage = NumberedPage<LearningArticleSummaryDto>;
export type LearningVideosPage = NumberedPage<LearningVideoDto>;
export type LearningTrainingsPage = NumberedPage<LearningTrainingDto>;
export type LearningGroupsPage = NumberedPage<LearningGroupDto>;

// ─── Group feed (posts & comments) ──────────────────────────────────────────
// SPEC GAP: docs/openapi.yaml types these responses as a bare `type: object`; the shapes below
// follow the mobile client (learning.ts), which follows the implementation.

export type GroupAuthorRole = 'FARMER' | 'ADMIN';

export interface AdminGroupPostMediaDto {
  uploadId: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AdminGroupPostDto {
  id: string;
  groupId: string;
  authorFarmerId: string | null;
  authorRole: GroupAuthorRole;
  authorName: string;
  isSelf: boolean;
  body: string;
  media: AdminGroupPostMediaDto | null;
  commentsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminGroupPostCommentDto {
  id: string;
  postId: string;
  authorFarmerId: string | null;
  authorRole: GroupAuthorRole;
  authorName: string;
  isSelf: boolean;
  body: string;
  createdAt: string;
}

export type AdminGroupPostsPage = NumberedPage<AdminGroupPostDto>;

export interface AdminGroupPostCommentsResponse {
  items: AdminGroupPostCommentDto[];
  total: number;
}

export interface CreateAdminGroupPostBody {
  body?: string;
  mediaUploadId?: string;
}

export interface CreateAdminGroupPostCommentBody {
  body: string;
}

// ─── Learning Hub request bodies ────────────────────────────────────────────

/** CreateLearningArticleRequest. */
export interface CreateLearningArticleBody {
  /** 1-200. */
  title: string;
  /** 1-20000. */
  content: string;
  /** <= 300. */
  snippet?: string | null;
  /** 1-20. */
  readTime: string;
  /** 1-120. */
  author: string;
  /** 1-80. */
  tag: string;
  language?: LearningLanguage;
  isPublished?: boolean;
  /** BR-59r: complete set; omitted = unchanged on update, [] clears. */
  cropIds?: string[];
  /** BR-269: omitted = unchanged, null = clear (update), id = set. */
  coverImageUploadId?: string | null;
  /** BR-269: complete ordered set (max 6); omitted = unchanged, [] clears. */
  imageUploadIds?: string[];
}
export type UpdateLearningArticleBody = Partial<CreateLearningArticleBody>;

/** CreateLearningVideoRequest. */
export interface CreateLearningVideoBody {
  title: string;
  description?: string | null;
  videoUrl: string;
  duration: string;
  author: string;
  language?: LearningLanguage;
  isFeatured?: boolean;
  isPublished?: boolean;
  cropIds?: string[];
}
export type UpdateLearningVideoBody = Partial<CreateLearningVideoBody>;

/** CreateLearningTrainingRequest. */
export interface CreateLearningTrainingBody {
  title: string;
  description?: string | null;
  trainingDate: string;
  startTime: string;
  endTime?: string | null;
  mode: LearningTrainingMode;
  location: string;
  instructor: string;
  capacity?: number | null;
  language?: LearningLanguage;
  isPublished?: boolean;
}
/** Lowering capacity below enrolled is 409 (BR-59h); null removes the limit. */
export type UpdateLearningTrainingBody = Partial<CreateLearningTrainingBody>;

/** CreateLearningGroupRequest. */
export interface CreateLearningGroupBody {
  /** 1-120. */
  name: string;
  description?: string | null;
  /** 1-80. */
  category: string;
  /** BR-59s. */
  communityId?: string | null;
}
export type UpdateLearningGroupBody = Partial<CreateLearningGroupBody>;

/** POST .../submit-review: an optional note. */
export interface SubmitReviewBody {
  note?: string;
}

/** ReviewContentRequest: the decision and an optional note (<= 1000). */
export interface ReviewLearningContentBody {
  status: 'APPROVED' | 'REJECTED';
  note?: string;
}

// ─── Learning Hub list params ───────────────────────────────────────────────

export interface LearningPageParams {
  page?: number | undefined;
  limit?: number | undefined;
}

export interface LearningReviewFilter {
  reviewStatus?: LearningReviewStatus | undefined;
}

/** GET /admin/learning/articles (BR-59n). */
export interface ListLearningArticlesParams extends LearningPageParams, LearningReviewFilter {
  language?: LearningLanguage | undefined;
  tag?: string | undefined;
  isPublished?: boolean | undefined;
  /** 1-80 characters. */
  q?: string | undefined;
}

/** GET /admin/learning/videos: the article set without `tag`. */
export type ListLearningVideosParams = Omit<ListLearningArticlesParams, 'tag'>;
/** GET /admin/learning/trainings: same as videos. */
export type ListLearningTrainingsParams = ListLearningVideosParams;

/** GET /admin/learning/groups: no language, no isPublished. */
export interface ListLearningGroupsParams extends LearningPageParams, LearningReviewFilter {
  category?: string | undefined;
  communityId?: string | undefined;
  q?: string | undefined;
  sort?: LearningGroupSort | undefined;
}

/** GET /admin/learning-hub: mobile sends the article set without reviewStatus. */
export type ListLearningHubArticlesParams = Omit<ListLearningArticlesParams, 'reviewStatus'>;

// ─── Communities (BR-59s) ───────────────────────────────────────────────────

export interface CommunityDto {
  id: string;
  name: string;
  description?: string | null;
  category: string;
  rules?: string | null;
  isArchived: boolean;
  archivedAt?: string | null;
  groupCount: number;
  /** Derived: distinct farmers across the community's groups. */
  memberCount: number;
  /** A user id; no name is sent, so a screen shows the dash. */
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityMemberGroupDto {
  id: string;
  name: string;
}

export interface CommunityMemberDto {
  farmerId: string;
  farmerName: string;
  phone: string;
  village?: string | null;
  joinedAt: string;
  groupCount: number;
  groups: CommunityMemberGroupDto[];
}

export type CommunitiesPage = NumberedPage<CommunityDto>;
export type CommunityMembersPage = NumberedPage<CommunityMemberDto>;
export type CommunityGroupsPage = NumberedPage<LearningGroupDto>;

export interface CreateCommunityBody {
  /** 1-120. */
  name: string;
  /** <= 2000. */
  description?: string | null;
  /** 1-100. */
  category: string;
  /** <= 4000. */
  rules?: string | null;
}
export type UpdateCommunityBody = Partial<CreateCommunityBody>;

export type CommunitySort = 'name' | 'members' | 'groups' | 'createdAt';

export interface CommunityPageParams {
  page?: number | undefined;
  limit?: number | undefined;
}

export interface ListCommunitiesParams extends CommunityPageParams {
  category?: string | undefined;
  isArchived?: boolean | undefined;
  q?: string | undefined;
  sort?: CommunitySort | undefined;
}

export interface ListCommunityMembersParams extends CommunityPageParams {
  q?: string | undefined;
}

// ─── Q&A (BR-59u) ───────────────────────────────────────────────────────────

export interface QaAuthorDto {
  id: string;
  displayName: string;
  role: 'FARMER' | 'ADMIN';
}

export interface QaAnswerDto {
  id: string;
  questionId: string;
  content: string;
  author: QaAuthorDto;
  isBlocked: boolean;
  blockReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QaQuestionSummaryDto {
  id: string;
  communityId?: string | null;
  contentType?: LearningContentType | null;
  contentId?: string | null;
  title: string;
  content: string;
  author: QaAuthorDto;
  answerCount: number;
  isBlocked: boolean;
  blockReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QaQuestionDetailDto extends QaQuestionSummaryDto {
  answers: QaAnswerDto[];
}

export type QaQuestionsPage = NumberedPage<QaQuestionSummaryDto>;

export interface AskQuestionBody {
  communityId?: string | null;
  contentType?: LearningContentType | null;
  contentId?: string | null;
  /** 1-200. */
  title: string;
  /** 1-10000. */
  content: string;
}

export interface UpdateQuestionBody {
  title?: string;
  content?: string;
}

/** PostAnswerRequest / UpdateAnswerRequest: 1-10000. */
export interface AnswerBody {
  content: string;
}

/** ModerateContentRequest; blockReason <= 500. */
export interface ModerateBody {
  isBlocked?: boolean;
  blockReason?: string | null;
  softDelete?: boolean;
}

export interface ListQaQuestionsParams {
  page?: number | undefined;
  limit?: number | undefined;
  communityId?: string | undefined;
  contentType?: LearningContentType | undefined;
  contentId?: string | undefined;
  q?: string | undefined;
  authorUserId?: string | undefined;
}

// ─── Announcements (BR-213) ─────────────────────────────────────────────────

export type AnnouncementTarget = 'SYSTEM_WIDE' | 'WAREHOUSE' | 'ZONE' | 'ROLE';
/** Only these two can be authored (ZONE / ROLE are 422). */
export type AuthorableAnnouncementTarget = 'SYSTEM_WIDE' | 'WAREHOUSE';
export type AnnouncementType = 'GENERAL' | 'MAINTENANCE' | 'ALERT' | 'PROMOTION';
export type AnnouncementStatus = 'SCHEDULED' | 'ACTIVE' | 'EXPIRED' | 'RETIRED';

export interface AdminAnnouncementDto {
  id: string;
  target: AnnouncementTarget;
  warehouseId: string | null;
  zoneId: string | null;
  roleId: string | null;
  type: AnnouncementType;
  title: string;
  body: string;
  locale: 'en' | 'ta';
  startsAt: string;
  endsAt: string | null;
  status: AnnouncementStatus;
  retiredAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string | null;
}

export interface CreateAnnouncementBody {
  target: AuthorableAnnouncementTarget;
  warehouseId?: string;
  type?: AnnouncementType;
  title: string;
  body: string;
  locale?: 'en' | 'ta';
  startsAt?: string;
  endsAt?: string | null;
}

export interface UpdateAnnouncementBody {
  type?: AnnouncementType;
  title?: string;
  body?: string;
  locale?: 'en' | 'ta';
  startsAt?: string;
  endsAt?: string | null;
}

export interface RetireAnnouncementBody {
  reason?: string;
}

export interface ListAnnouncementsParams {
  cursor?: string | undefined;
  limit?: number | undefined;
  target?: AnnouncementTarget | undefined;
  status?: AnnouncementStatus | undefined;
  type?: AnnouncementType | undefined;
  warehouseId?: string | undefined;
}

// ─── Uploads (BR-269) ───────────────────────────────────────────────────────

/** The two purposes this module signs. */
export type CommunityUploadPurpose = 'ARTICLE_IMAGE' | 'GROUP_POST_MEDIA';

/** SignUploadRequest. */
export interface SignUploadRequest {
  purpose: CommunityUploadPurpose;
  contentType: string;
  /** 1 .. 26214400. */
  sizeBytes: number;
  /** <= 200. */
  fileName?: string;
}

/** SignedUploadTarget. `uploadUrl` is absolute; `id` is what parent endpoints take. */
export interface SignedUploadTarget {
  id: string;
  uploadUrl: string;
  fileUrl: string;
  storageKey: string;
  method: 'PUT' | 'POST';
  headers?: Record<string, string>;
  expiresAt: string;
  resumable?: boolean;
}

// ─── Crop master & current user ─────────────────────────────────────────────

/** The fields of a GET /admin/crop-master `CropMaster` row the "Related crops" picker reads. */
export interface CommunityCropMasterRow {
  id: string;
  name: string;
  nameTa: string | null;
  isActive: boolean;
}

/** The fields of GET /auth/me (`CurrentUser`) this module reads: the author name. */
export interface CommunityCurrentUser {
  id: string;
  fullName: string;
}
