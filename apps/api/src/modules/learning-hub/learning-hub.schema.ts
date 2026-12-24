import { z } from 'zod';
import { isCalendarDate } from '../certifications/certifications.schema.js';

export const languageEnum = z.enum(['en', 'ta']);
export type Language = z.infer<typeof languageEnum>;

export const trainingModeEnum = z.enum(['IN_FIELD', 'ONLINE_WEBINAR']);
export type TrainingMode = z.infer<typeof trainingModeEnum>;

/**
 * Field-length limits. Chosen to match the closest existing fields in this repo
 * (calendar events: title 200 / description 2000 / time 20 / location 200;
 * farm-diary worker name 120; certifications issuer 160/number 80) so a client
 * cannot park megabytes of text in a row that is served to every farmer.
 * Article bodies have no precedent: 20000 characters is a long-form article.
 */
const L = {
  title: 200,
  description: 2000,
  content: 20_000,
  snippet: 300,
  shortLabel: 20, // readTime, duration, startTime, endTime
  person: 120, // author, instructor, group name
  tag: 80, // tag, category
  location: 200,
  url: 2048,
  /** The largest value the INT `capacity` column can hold. */
  capacity: 2_147_483_647,
  /**
   * Upper bound on the `cropIds` set (BR-59r). This is a request-size guard of
   * the same kind as the text limits above, not a business threshold: the whole
   * Nilgiris crop taxonomy is in the low dozens, so a body naming 100 crops is a
   * client bug or an attempt to make the server do pointless work, never a real
   * article. If the taxonomy ever outgrows it, raise it here.
   */
  cropIds: 100,
} as const;

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

/**
 * Zod keeps running `.refine` after `.url()` has failed, so the parse must not
 * throw on a string that is not a URL at all (that would surface as a 500).
 */
function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Video links are rendered by the mobile app and opened in a player/browser, so
 * only https is accepted: `javascript:`, `data:` and `file:` URLs would be a
 * stored-XSS / local-file vector, and plain http is a mixed-content downgrade.
 */
const httpsUrl = z
  .string()
  .trim()
  .max(L.url)
  .url()
  .refine(isHttpsUrl, { message: 'Must be an https:// URL' });

const calendarDate = z
  .string()
  .refine(isCalendarDate, { message: 'Must be a real calendar date in YYYY-MM-DD format' });

const capacity = z.coerce.number().int().positive().max(L.capacity).nullable().optional();

export const learningIdParams = z.object({
  id: z.string().uuid(),
}).strict();
export type LearningIdParams = z.infer<typeof learningIdParams>;

export const LEARNING_CONTENT_TYPES = ['articles', 'videos', 'trainings', 'groups'] as const;
export type LearningContentType = (typeof LEARNING_CONTENT_TYPES)[number];

export const LEARNING_REVIEW_STATUSES = ['NOT_SUBMITTED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'] as const;
export type LearningReviewStatus = (typeof LEARNING_REVIEW_STATUSES)[number];

export const learningTypeParams = z.object({
  type: z.enum(LEARNING_CONTENT_TYPES),
  id: z.string().uuid(),
}).strict();
export type LearningTypeParams = z.infer<typeof learningTypeParams>;

export const submitReviewBody = z.preprocess(
  (val) => val ?? {},
  z.object({
    note: z.string().trim().max(1000).optional(),
  }).strict(),
);
export type SubmitReviewBody = z.infer<typeof submitReviewBody>;

export const reviewContentBody = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().max(1000).optional(),
}).strict();
export type ReviewContentBody = z.infer<typeof reviewContentBody>;

/**
 * BR-59r: the crops a piece of learning content is about.
 *
 * OMITTED vs EMPTY — the contract every PATCH in this module already follows
 * (`patch.x !== undefined` in the repo): omitting `cropIds` leaves the existing
 * tags untouched, sending `[]` clears them all. Duplicates within one request
 * are collapsed; an id that is not a live `crop_master` row is a 422, never a
 * silent drop.
 */
const cropIds = z.array(z.string().uuid()).max(L.cropIds).optional();

/**
 * BR-269: an article has at most one cover photo plus this many more. The total (7) is a
 * product decision of the article form (owner request 2026-12-09), kept here beside the other
 * request-size limits because it is checked on the request body, not a business threshold that
 * varies by deployment.
 */
export const ARTICLE_EXTRA_IMAGES_MAX = 6;

/**
 * BR-269: the cover photo. `uuid` sets or replaces it, `null` removes it (PATCH) or means "none"
 * (create), absent leaves it unchanged (PATCH) / none (create).
 */
const coverImageUploadId = z.string().uuid().nullable().optional();

/**
 * BR-269: the extra photos, in display order. Replaces the whole extra set (`[]` clears it);
 * absent leaves it unchanged. No id twice. Whether an id is also the cover is checked by the
 * service against the RESULTING set (a PATCH may change only one of the two fields).
 */
const imageUploadIds = z
  .array(z.string().uuid())
  .max(ARTICLE_EXTRA_IMAGES_MAX, { message: `At most ${ARTICLE_EXTRA_IMAGES_MAX} photos besides the cover` })
  .refine((ids) => new Set(ids).size === ids.length, { message: 'The same photo is listed twice' })
  .optional();

/** BR-269: one extra photo as served: `id` is its upload id (send it back to keep the photo). */
export const learningArticleImage = z.object({
  id: z.string().uuid(),
  url: z.string(),
  sortOrder: z.number().int().min(0),
}).strict();
export type LearningArticleImage = z.infer<typeof learningArticleImage>;

/**
 * The chip the mobile app renders. `nameTa` is carried because the app is
 * bilingual and the farmer-facing surfaces switch on the active locale; it is
 * null for a crop whose Tamil name has not been entered yet.
 */
export const learningCropRef = z.object({
  id: z.string().uuid(),
  name: z.string(),
  nameTa: z.string().nullable(),
});
export type LearningCropRef = z.infer<typeof learningCropRef>;

export const queryBoolean = z
  .union([
    z.boolean(),
    z.enum(['true', 'false']).transform((v) => v === 'true'),
  ])
  .optional();

// ── Articles ─────────────────────────────────────────────────────────────────

export const listArticlesQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
  tag: z.string().trim().max(L.tag).optional(),
}).strict();
export type ListArticlesQuery = z.infer<typeof listArticlesQuery>;

export const listAdminArticlesQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
  tag: z.string().trim().max(L.tag).optional(),
  isPublished: queryBoolean,
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  q: z.string().trim().min(1).max(80).optional(),
}).strict();
export type ListAdminArticlesQuery = z.infer<typeof listAdminArticlesQuery>;

export const createArticleBody = z.object({
  title: requiredText(L.title),
  content: requiredText(L.content),
  snippet: optionalText(L.snippet),
  readTime: requiredText(L.shortLabel),
  author: requiredText(L.person),
  tag: requiredText(L.tag),
  language: languageEnum.default('en'),
  isPublished: z.boolean().default(true),
  cropIds,
  coverImageUploadId,
  imageUploadIds,
}).strict();
export type CreateArticleBody = z.infer<typeof createArticleBody>;

export const updateArticleBody = z.object({
  title: requiredText(L.title).optional(),
  content: requiredText(L.content).optional(),
  snippet: optionalText(L.snippet),
  readTime: requiredText(L.shortLabel).optional(),
  author: requiredText(L.person).optional(),
  tag: requiredText(L.tag).optional(),
  language: languageEnum.optional(),
  isPublished: z.boolean().optional(),
  cropIds,
  coverImageUploadId,
  imageUploadIds,
}).strict();
export type UpdateArticleBody = z.infer<typeof updateArticleBody>;

export const learningArticleResponse = z.object({
  id: z.string().uuid(),
  title: z.string(),
  content: z.string(),
  snippet: z.string().nullable(),
  readTime: z.string(),
  author: z.string(),
  tag: z.string(),
  language: languageEnum,
  isPublished: z.boolean(),
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  submittedForReviewAt: z.string().nullable().optional(),
  reviewedBy: z.string().uuid().nullable().optional(),
  reviewedAt: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  crops: z.array(learningCropRef),
  /** BR-269: signed read URL of the cover photo (short-lived), or null. Never a storage key. */
  coverImageUrl: z.string().nullable(),
  /** BR-269: the extra photos (not the cover), in order, each with a signed read URL. */
  images: z.array(learningArticleImage),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningArticleResponse = z.infer<typeof learningArticleResponse>;

/** List rows carry the snippet only; the full body is served by the detail endpoint. */
export const learningArticleSummaryResponse = learningArticleResponse.omit({ content: true });
export type LearningArticleSummaryResponse = z.infer<typeof learningArticleSummaryResponse>;

// ── Videos ───────────────────────────────────────────────────────────────────

export const listVideosQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
}).strict();
export type ListVideosQuery = z.infer<typeof listVideosQuery>;

export const listAdminVideosQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
  isPublished: queryBoolean,
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  q: z.string().trim().min(1).max(80).optional(),
}).strict();
export type ListAdminVideosQuery = z.infer<typeof listAdminVideosQuery>;

export const createVideoBody = z.object({
  title: requiredText(L.title),
  description: optionalText(L.description),
  videoUrl: httpsUrl,
  duration: requiredText(L.shortLabel),
  author: requiredText(L.person),
  language: languageEnum.default('en'),
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  cropIds,
}).strict();
export type CreateVideoBody = z.infer<typeof createVideoBody>;

export const updateVideoBody = z.object({
  title: requiredText(L.title).optional(),
  description: optionalText(L.description),
  videoUrl: httpsUrl.optional(),
  duration: requiredText(L.shortLabel).optional(),
  author: requiredText(L.person).optional(),
  language: languageEnum.optional(),
  isFeatured: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  cropIds,
}).strict();
export type UpdateVideoBody = z.infer<typeof updateVideoBody>;

export const learningVideoResponse = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  videoUrl: z.string(),
  duration: z.string(),
  author: z.string(),
  language: languageEnum,
  isFeatured: z.boolean(),
  isPublished: z.boolean(),
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  submittedForReviewAt: z.string().nullable().optional(),
  reviewedBy: z.string().uuid().nullable().optional(),
  reviewedAt: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  crops: z.array(learningCropRef),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningVideoResponse = z.infer<typeof learningVideoResponse>;

// ── Trainings ────────────────────────────────────────────────────────────────

export const listTrainingsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
}).strict();
export type ListTrainingsQuery = z.infer<typeof listTrainingsQuery>;

export const listAdminTrainingsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  language: languageEnum.optional(),
  isPublished: queryBoolean,
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  q: z.string().trim().min(1).max(80).optional(),
}).strict();
export type ListAdminTrainingsQuery = z.infer<typeof listAdminTrainingsQuery>;

export const createTrainingBody = z.object({
  title: requiredText(L.title),
  description: optionalText(L.description),
  trainingDate: calendarDate,
  startTime: requiredText(L.shortLabel),
  endTime: optionalText(L.shortLabel),
  mode: trainingModeEnum,
  location: requiredText(L.location),
  instructor: requiredText(L.person),
  capacity,
  language: languageEnum.default('en'),
  isPublished: z.boolean().default(true),
}).strict();
export type CreateTrainingBody = z.infer<typeof createTrainingBody>;

export const updateTrainingBody = z.object({
  title: requiredText(L.title).optional(),
  description: optionalText(L.description),
  trainingDate: calendarDate.optional(),
  startTime: requiredText(L.shortLabel).optional(),
  endTime: optionalText(L.shortLabel),
  mode: trainingModeEnum.optional(),
  location: requiredText(L.location).optional(),
  instructor: requiredText(L.person).optional(),
  capacity,
  language: languageEnum.optional(),
  isPublished: z.boolean().optional(),
}).strict();
export type UpdateTrainingBody = z.infer<typeof updateTrainingBody>;

export const learningTrainingResponse = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  trainingDate: z.string(),
  startTime: z.string(),
  endTime: z.string().nullable(),
  mode: trainingModeEnum,
  location: z.string(),
  instructor: z.string(),
  capacity: z.number().nullable(),
  enrolledCount: z.number(),
  isEnrolled: z.boolean().optional(),
  language: languageEnum,
  isPublished: z.boolean(),
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  submittedForReviewAt: z.string().nullable().optional(),
  reviewedBy: z.string().uuid().nullable().optional(),
  reviewedAt: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningTrainingResponse = z.infer<typeof learningTrainingResponse>;

// ── Groups ───────────────────────────────────────────────────────────────────

export const listGroupsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().trim().max(L.tag).optional(),
  q: z.string().trim().min(1).max(80).optional(),
}).strict();
export type ListGroupsQuery = z.infer<typeof listGroupsQuery>;

export const groupSortEnum = z.enum(['members', 'name']);
export type GroupSort = z.infer<typeof groupSortEnum>;

export const listAdminGroupsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.string().trim().max(L.tag).optional(),
  communityId: z.string().uuid().optional(),
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  q: z.string().trim().min(1).max(80).optional(),
  sort: groupSortEnum.optional(),
}).strict();
export type ListAdminGroupsQuery = z.infer<typeof listAdminGroupsQuery>;

export const createGroupBody = z.object({
  name: requiredText(L.person),
  description: optionalText(L.description),
  category: requiredText(L.tag),
  communityId: z.string().uuid().nullable().optional(),
}).strict();
export type CreateGroupBody = z.infer<typeof createGroupBody>;

export const updateGroupBody = z.object({
  name: requiredText(L.person).optional(),
  description: optionalText(L.description),
  category: requiredText(L.tag).optional(),
  communityId: z.string().uuid().nullable().optional(),
}).strict();
export type UpdateGroupBody = z.infer<typeof updateGroupBody>;

export const learningGroupResponse = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  memberCount: z.number(),
  isJoined: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  archivedAt: z.string().nullable().optional(),
  communityId: z.string().uuid().nullable().optional(),
  /**
   * BR-270: farmer group reads only (list, detail, community detail). The name of the group's
   * community while that community is active (not archived, not deleted); null otherwise.
   */
  communityName: z.string().nullable().optional(),
  reviewStatus: z.enum(LEARNING_REVIEW_STATUSES).optional(),
  submittedForReviewAt: z.string().nullable().optional(),
  reviewedBy: z.string().uuid().nullable().optional(),
  reviewedAt: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LearningGroupResponse = z.infer<typeof learningGroupResponse>;

// ── Group Feed Posts & Comments ──────────────────────────────────────────────

export const groupPostParams = z.object({
  id: z.string().uuid(),
  postId: z.string().uuid(),
}).strict();
export type GroupPostParams = z.infer<typeof groupPostParams>;

export const listGroupPostsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type ListGroupPostsQuery = z.infer<typeof listGroupPostsQuery>;

export const createGroupPostBody = z.object({
  body: z.string().trim().max(L.description).default(''),
  mediaUploadId: z.string().uuid().optional(),
}).strict().refine(
  (data) => data.body.length > 0 || data.mediaUploadId !== undefined,
  { message: 'Post text or media attachment is required' },
);
export type CreateGroupPostBody = z.infer<typeof createGroupPostBody>;

export const createGroupPostCommentBody = z.object({
  body: requiredText(1000),
}).strict();
export type CreateGroupPostCommentBody = z.infer<typeof createGroupPostCommentBody>;

export const groupPostMediaResponse = z.object({
  uploadId: z.string().uuid(),
  url: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
});
export type GroupPostMediaResponse = z.infer<typeof groupPostMediaResponse>;

export const groupPostResponse = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  authorFarmerId: z.string().uuid().nullable(),
  authorRole: z.enum(['FARMER', 'ADMIN']),
  authorName: z.string(),
  isSelf: z.boolean(),
  body: z.string(),
  media: groupPostMediaResponse.nullable(),
  commentsCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type GroupPostResponse = z.infer<typeof groupPostResponse>;

export const groupPostCommentResponse = z.object({
  id: z.string().uuid(),
  postId: z.string().uuid(),
  authorFarmerId: z.string().uuid().nullable(),
  authorRole: z.enum(['FARMER', 'ADMIN']),
  authorName: z.string(),
  isSelf: z.boolean(),
  body: z.string(),
  createdAt: z.string(),
});
export type GroupPostCommentResponse = z.infer<typeof groupPostCommentResponse>;
