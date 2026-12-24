import { changedFields, writeAuditLog } from '../../audit/auditLog.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { CROP_IMAGE_READ_URL_TTL_MINUTES, resolveImageUpload } from '../crops/cropImage.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';
import {
  learningHubRepo,
  type ArticleImageRow,
  type ArticleImageSet,
  type ArticleRow,
  type ArticleSummaryRow,
  type EnrollmentRow,
  type GroupPostCommentRow,
  type GroupPostRow,
  type GroupRow,
  type LearningHubRepo,
  type ReviewStatus,
  type TrainingRow,
  type VideoRow,
} from './learning-hub.repo.js';
import type {
  CreateArticleBody,
  CreateGroupBody,
  CreateGroupPostBody,
  CreateGroupPostCommentBody,
  CreateTrainingBody,
  CreateVideoBody,
  GroupPostCommentResponse,
  GroupPostResponse,
  LearningArticleResponse,
  LearningArticleSummaryResponse,
  LearningContentType,
  LearningGroupResponse,
  LearningTrainingResponse,
  LearningVideoResponse,
  ListAdminArticlesQuery,
  ListAdminGroupsQuery,
  ListAdminTrainingsQuery,
  ListAdminVideosQuery,
  ListArticlesQuery,
  ListGroupPostsQuery,
  ListGroupsQuery,
  ListTrainingsQuery,
  ListVideosQuery,
  ReviewContentBody,
  SubmitReviewBody,
  UpdateArticleBody,
  UpdateGroupBody,
  UpdateTrainingBody,
  UpdateVideoBody,
} from './learning-hub.schema.js';
import { ARTICLE_EXTRA_IMAGES_MAX } from './learning-hub.schema.js';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface LearningHubServiceDeps {
  repo: LearningHubRepo;
  db: Executor;
  runTx: TransactionRunner;
  storage?: Pick<BlobStorage, 'generateReadUrl'>;
  uploads?: Pick<UploadsRepo, 'findById'>;
  /**
   * BR-269: where an article photo's bytes are checked (and, if they still carry EXIF, rewritten)
   * when it is attached. Defaults to the process-wide storage, like `storage`.
   */
  imageStorage?: Pick<BlobStorage, 'download' | 'upload'>;
}

const GROUP_POST_MEDIA_READ_TTL_MINUTES = 15;

/** BR-269: article photo URLs live exactly as long as a crop image URL (BR-263). */
const ARTICLE_IMAGE_READ_URL_TTL_MINUTES = CROP_IMAGE_READ_URL_TTL_MINUTES;

/** The article fields the row mappers fill; the signed photo URLs are added by the service. */
type ArticleImageFields = Pick<LearningArticleResponse, 'coverImageUrl' | 'images'>;

/** BR-269: an article's photos split into the cover and the extras (in display order). */
function splitArticleImages(images: ArticleImageRow[] | undefined): { cover: ArticleImageRow | null; extras: ArticleImageRow[] } {
  const sorted = [...(images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  return { cover: sorted.find((i) => i.isCover) ?? null, extras: sorted.filter((i) => !i.isCover) };
}

/**
 * BR-269: what the audit row records for an article. The photos are recorded by UPLOAD ID
 * (`coverImageUploadId`, `imageUploadIds`), never as signed URLs (a short-lived credential) and
 * never as the raw `images` join rows.
 */
function articleAuditView(row: ArticleRow): Record<string, unknown> {
  const { images, ...rest } = row;
  const { cover, extras } = splitArticleImages(images);
  return { ...rest, coverImageUploadId: cover?.uploadId ?? null, imageUploadIds: extras.map((e) => e.uploadId) };
}

function mapReviewFields(row: {
  review_status?: ReviewStatus | undefined;
  submitted_for_review_at?: string | null | undefined;
  reviewed_by?: string | null | undefined;
  reviewed_at?: string | null | undefined;
  review_note?: string | null | undefined;
}) {
  return {
    reviewStatus: row.review_status ?? 'NOT_SUBMITTED',
    submittedForReviewAt: row.submitted_for_review_at ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,
  };
}

function mapArticle(row: ArticleRow): Omit<LearningArticleResponse, keyof ArticleImageFields> {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    snippet: row.snippet,
    readTime: row.read_time,
    author: row.author,
    tag: row.tag,
    language: row.language,
    isPublished: row.is_published,
    crops: row.crops ?? [],
    ...mapReviewFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapArticleSummary(row: ArticleSummaryRow): Omit<LearningArticleSummaryResponse, keyof ArticleImageFields> {
  return {
    id: row.id,
    title: row.title,
    snippet: row.snippet,
    readTime: row.read_time,
    author: row.author,
    tag: row.tag,
    language: row.language,
    isPublished: row.is_published,
    crops: row.crops ?? [],
    ...mapReviewFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapVideo(row: VideoRow): LearningVideoResponse {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    videoUrl: row.video_url,
    duration: row.duration,
    author: row.author,
    language: row.language,
    isFeatured: row.is_featured,
    isPublished: row.is_published,
    crops: row.crops ?? [],
    ...mapReviewFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTraining(row: TrainingRow): LearningTrainingResponse {
  const result: LearningTrainingResponse = {
    id: row.id,
    title: row.title,
    description: row.description,
    trainingDate: row.training_date,
    startTime: row.start_time,
    endTime: row.end_time,
    mode: row.mode,
    location: row.location,
    instructor: row.instructor,
    capacity: row.capacity,
    enrolledCount: Number(row.enrolled_count ?? 0),
    isEnrolled: row.is_enrolled,
    language: row.language,
    isPublished: row.is_published,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.review_status !== undefined) {
    Object.assign(result, mapReviewFields(row));
  }
  return result;
}

function mapAdminTraining(row: TrainingRow): LearningTrainingResponse {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    trainingDate: row.training_date,
    startTime: row.start_time,
    endTime: row.end_time,
    mode: row.mode,
    location: row.location,
    instructor: row.instructor,
    capacity: row.capacity,
    enrolledCount: Number(row.enrolled_count ?? 0),
    language: row.language,
    isPublished: row.is_published,
    ...mapReviewFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEnrollmentResponse(row: EnrollmentRow) {
  return { trainingId: row.training_id, farmerId: row.farmer_id, enrolledAt: row.enrolled_at };
}

function mapGroup(row: GroupRow): LearningGroupResponse {
  const result: LearningGroupResponse = {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    memberCount: Number(row.member_count ?? 0),
    isJoined: row.is_joined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.community_id !== undefined) {
    result.communityId = row.community_id;
  }
  if (row.archived_at !== undefined) {
    result.archivedAt = row.archived_at;
    result.isArchived = Boolean(row.archived_at);
  }
  if (row.review_status !== undefined) {
    Object.assign(result, mapReviewFields(row));
  }
  return result;
}

/**
 * BR-270: the farmer group item (farmer list, farmer detail, community detail). The farmer shape
 * plus the group's community, always present: `communityId` (null for a standalone group) and
 * `communityName` (null unless that community is active), so the app can show "part of X".
 */
export function mapFarmerGroup(row: GroupRow): LearningGroupResponse {
  return {
    ...mapGroup(row),
    communityId: row.community_id ?? null,
    communityName: row.community_name ?? null,
  };
}

function mapAdminGroup(row: GroupRow): LearningGroupResponse {
  const result: LearningGroupResponse = {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    memberCount: Number(row.member_count ?? 0),
    isArchived: Boolean(row.archived_at),
    archivedAt: row.archived_at ?? null,
    ...mapReviewFields(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.community_id !== undefined) {
    result.communityId = row.community_id;
  }
  return result;
}

interface FeedViewer {
  farmerId?: string | undefined;
  userId?: string | undefined;
}

function isRowByViewer(
  row: { farmer_id: string | null; author_user_id: string | null },
  viewer: FeedViewer,
): boolean {
  if (viewer.farmerId !== undefined && row.farmer_id === viewer.farmerId) return true;
  if (viewer.userId !== undefined && row.author_user_id === viewer.userId) return true;
  return false;
}

async function mapGroupPost(
  row: GroupPostRow,
  viewer: FeedViewer,
  readUrlFor: (key: string) => Promise<string>,
): Promise<GroupPostResponse> {
  const media =
    row.media_upload_id !== null && row.media_storage_key !== null
      ? {
          uploadId: row.media_upload_id,
          url: await readUrlFor(row.media_storage_key),
          mimeType: row.media_mime_type ?? 'application/octet-stream',
          sizeBytes: Number(row.media_size_bytes ?? 0),
        }
      : null;

  return {
    id: row.id,
    groupId: row.group_id,
    authorFarmerId: row.farmer_id,
    authorRole: row.author_role,
    authorName: row.author_name,
    isSelf: isRowByViewer(row, viewer),
    body: row.body,
    media,
    commentsCount: Number(row.comments_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapGroupPostComment(
  row: GroupPostCommentRow,
  viewer: FeedViewer,
): GroupPostCommentResponse {
  return {
    id: row.id,
    postId: row.post_id,
    authorFarmerId: row.farmer_id,
    authorRole: row.author_role,
    authorName: row.author_name,
    isSelf: isRowByViewer(row, viewer),
    body: row.body,
    createdAt: row.created_at,
  };
}

/**
 * The before/after/changed fields of a review audit row. An article is recorded through
 * `articleAuditView` (photos by upload id, BR-269), every other type as its row.
 */
function reviewAuditViews(
  type: LearningContentType,
  before: ArticleRow | VideoRow | TrainingRow | GroupRow,
  updated: ArticleRow | VideoRow | TrainingRow | GroupRow,
): { before: Record<string, unknown>; after: Record<string, unknown>; changedFields: string[] } {
  const b = type === 'articles' ? articleAuditView(before as ArticleRow) : (before as unknown as Record<string, unknown>);
  const a = type === 'articles' ? articleAuditView(updated as ArticleRow) : (updated as unknown as Record<string, unknown>);
  return { before: b, after: a, changedFields: changedFields(b, a) };
}

export class LearningHubService {
  constructor(private readonly deps: LearningHubServiceDeps) {}

  /**
   * BR-59r: turns the request's `cropIds` into the set to store.
   *
   * Returns `undefined` when the caller omitted the field — the signal to leave
   * the existing tags untouched, the same contract every other optional field
   * in this module's PATCH bodies follows. `[]` means clear.
   *
   * Duplicates inside one request are collapsed (the join table's primary key
   * would reject them, and an admin picking the same chip twice means one tag,
   * not an error). An id that is not a live `crop_master` row is a 422 naming
   * the offenders: dropping it silently would show the admin a saved form with
   * fewer chips than they picked and no explanation.
   */
  private async resolveCropIds(db: Executor, cropIds: string[] | undefined): Promise<string[] | undefined> {
    if (cropIds === undefined) return undefined;
    const unique = [...new Set(cropIds)];
    if (unique.length === 0) return [];

    const live = new Set(await this.deps.repo.findLiveCropIds(db, unique));
    const unknown = unique.filter((id) => !live.has(id));
    if (unknown.length > 0) {
      throw new AppError('VALIDATION_FAILED', {
        detail: `Unknown or deleted crop id(s): ${unknown.join(', ')}`,
      });
    }
    return unique;
  }

  // ── Article photos (BR-269) ────────────────────────────────────────────────

  /**
   * BR-269: signs an article's photos into short-lived read URLs. The cover becomes
   * `coverImageUrl`; the extras become `images` in display order with a 0-based `sortOrder`
   * among the extras and `id` = the upload id (what a PATCH sends back to keep the photo).
   * The storage key never leaves this function.
   */
  private async signArticleImages(images: ArticleImageRow[] | undefined): Promise<ArticleImageFields> {
    const storage = this.deps.storage ?? defaultBlobStorage;
    const { cover, extras } = splitArticleImages(images);
    const [coverImageUrl, urls] = await Promise.all([
      cover === null ? Promise.resolve(null) : storage.generateReadUrl(cover.storageKey, ARTICLE_IMAGE_READ_URL_TTL_MINUTES),
      Promise.all(extras.map((e) => storage.generateReadUrl(e.storageKey, ARTICLE_IMAGE_READ_URL_TTL_MINUTES))),
    ]);
    return {
      coverImageUrl,
      images: extras.map((e, i) => ({ id: e.uploadId, url: urls[i]!, sortOrder: i })),
    };
  }

  private async toArticle(row: ArticleRow): Promise<LearningArticleResponse> {
    return { ...mapArticle(row), ...(await this.signArticleImages(row.images)) };
  }

  private async toArticleSummary(row: ArticleSummaryRow): Promise<LearningArticleSummaryResponse> {
    return { ...mapArticleSummary(row), ...(await this.signArticleImages(row.images)) };
  }

  /**
   * BR-269: turns the request's `coverImageUploadId` / `imageUploadIds` into the photo set to
   * store, or `undefined` when the request mentions neither (leave the photos alone).
   *
   * The RESULTING set is what is checked: an omitted field keeps its current value, so a PATCH
   * that only sets the cover is checked against the extras already stored. The cover may not also
   * be an extra; the extras are at most ARTICLE_EXTRA_IMAGES_MAX and never repeat (the schema
   * says so too; repeated here so a caller that is not an HTTP request is held to it as well).
   *
   * An upload that is NOT already one of this article's photos must pass the BR-263 attach checks
   * for purpose ARTICLE_IMAGE (the caller's own, image type, bytes present and really an image,
   * EXIF stripped). A photo already on the article is kept without re-checking whose it is, so a
   * second admin can reorder or keep photos a colleague attached.
   */
  private async resolveArticleImages(
    tx: Executor,
    scope: ResolvedScope,
    current: ArticleImageRow[] | undefined,
    request: { coverImageUploadId?: string | null | undefined; imageUploadIds?: string[] | undefined },
  ): Promise<ArticleImageSet | undefined> {
    if (request.coverImageUploadId === undefined && request.imageUploadIds === undefined) return undefined;

    const { cover: currentCover, extras: currentExtras } = splitArticleImages(current);
    const coverUploadId = request.coverImageUploadId !== undefined ? request.coverImageUploadId : (currentCover?.uploadId ?? null);
    const extraUploadIds = request.imageUploadIds ?? currentExtras.map((e) => e.uploadId);

    const refuse = (field: string, detail: string): AppError =>
      new AppError('VALIDATION_FAILED', { detail, errors: { [`body.${field}`]: [detail] } });
    if (extraUploadIds.length > ARTICLE_EXTRA_IMAGES_MAX) {
      throw refuse('imageUploadIds', `At most ${ARTICLE_EXTRA_IMAGES_MAX} photos besides the cover.`);
    }
    if (new Set(extraUploadIds).size !== extraUploadIds.length) {
      throw refuse('imageUploadIds', 'The same photo is listed twice.');
    }
    if (coverUploadId !== null && extraUploadIds.includes(coverUploadId)) {
      // Report it on the field the request actually changed.
      const field = request.imageUploadIds === undefined ? 'coverImageUploadId' : 'imageUploadIds';
      throw refuse(field, 'The cover photo cannot also be one of the other photos.');
    }

    const attached = new Set((current ?? []).map((i) => i.uploadId));
    const attachDeps = { uploads: this.deps.uploads ?? uploadsRepo, storage: this.deps.imageStorage ?? defaultBlobStorage };
    if (request.coverImageUploadId !== undefined && request.coverImageUploadId !== null && !attached.has(request.coverImageUploadId)) {
      await resolveImageUpload(tx, attachDeps, scope.userId, request.coverImageUploadId, {
        purpose: UploadPurpose.ARTICLE_IMAGE,
        field: 'coverImageUploadId',
      });
    }
    for (const uploadId of request.imageUploadIds ?? []) {
      if (attached.has(uploadId)) continue;
      await resolveImageUpload(tx, attachDeps, scope.userId, uploadId, {
        purpose: UploadPurpose.ARTICLE_IMAGE,
        field: 'imageUploadIds',
      });
    }
    return { coverUploadId, extraUploadIds };
  }

  // ── Articles ───────────────────────────────────────────────────────────────
  async listArticles(query: ListArticlesQuery) {
    // Farmer read: published only. The photos come in the same row (one query per page), so a
    // farmer can never be handed the photos of an article they cannot read (BR-269).
    const { rows, total } = await this.deps.repo.findArticles(this.deps.db, {
      ...query,
      publishedOnly: true,
    });
    return {
      items: await Promise.all(rows.map((row) => this.toArticleSummary(row))),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getArticle(id: string) {
    const row = await this.deps.repo.findArticleById(this.deps.db, id, true);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning article not found' });
    }
    return this.toArticle(row);
  }

  async createArticle(scope: ResolvedScope, body: CreateArticleBody) {
    return this.deps.runTx(async (tx) => {
      // Validated before the INSERT so a bad crop id costs one SELECT, not a
      // write that has to be rolled back.
      const cropIds = await this.resolveCropIds(tx, body.cropIds);
      const imageSet = await this.resolveArticleImages(tx, scope, [], body);
      const created = await this.deps.repo.createArticle(tx, body);
      let row = cropIds === undefined
        ? created
        : { ...created, crops: await this.deps.repo.replaceArticleCrops(tx, created.id, cropIds) };
      if (imageSet !== undefined) {
        row = { ...row, images: await this.deps.repo.replaceArticleImages(tx, created.id, imageSet) };
      }
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.article.create',
        entityType: 'learning_article',
        entityId: row.id,
        after: articleAuditView(row),
      });
      return this.toArticle(row);
    });
  }

  async updateArticle(scope: ResolvedScope, id: string, patch: UpdateArticleBody) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findArticleById(tx, id, false);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning article not found' });
      }
      const cropIds = await this.resolveCropIds(tx, patch.cropIds);
      const imageSet = await this.resolveArticleImages(tx, scope, before.images, patch);
      const updated = await this.deps.repo.updateArticle(tx, id, patch);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: 'Learning article not found' });
      }
      // Omitted cropIds leaves the tags alone; `[]` clears them (BR-59r).
      let after = cropIds === undefined
        ? updated
        : { ...updated, crops: await this.deps.repo.replaceArticleCrops(tx, id, cropIds) };
      // Omitted photo fields leave the photos alone (BR-269).
      if (imageSet !== undefined) {
        after = { ...after, images: await this.deps.repo.replaceArticleImages(tx, id, imageSet) };
      }
      const beforeView = articleAuditView(before);
      const afterView = articleAuditView(after);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.article.update',
        entityType: 'learning_article',
        entityId: after.id,
        before: beforeView,
        after: afterView,
        changedFields: changedFields(beforeView, afterView),
      });
      return this.toArticle(after);
    });
  }

  async deleteArticle(scope: ResolvedScope, id: string) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findArticleById(tx, id, false);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning article not found' });
      }
      // BR-269: the photo rows cascade with the article; the uploaded files are left to the
      // upload cleanup.
      await this.deps.repo.deleteArticle(tx, id);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.article.delete',
        entityType: 'learning_article',
        entityId: id,
        before: articleAuditView(before),
      });
    });
  }

  // ── Videos ─────────────────────────────────────────────────────────────────
  async listVideos(query: ListVideosQuery) {
    const { rows, total } = await this.deps.repo.findVideos(this.deps.db, {
      ...query,
      publishedOnly: true,
    });
    return {
      items: rows.map(mapVideo),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async createVideo(scope: ResolvedScope, body: CreateVideoBody) {
    return this.deps.runTx(async (tx) => {
      const cropIds = await this.resolveCropIds(tx, body.cropIds);
      const created = await this.deps.repo.createVideo(tx, body);
      const row = cropIds === undefined
        ? created
        : { ...created, crops: await this.deps.repo.replaceVideoCrops(tx, created.id, cropIds) };
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.video.create',
        entityType: 'learning_video',
        entityId: row.id,
        after: row,
      });
      return mapVideo(row);
    });
  }

  async updateVideo(scope: ResolvedScope, id: string, patch: UpdateVideoBody) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findVideoById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning video not found' });
      }
      const cropIds = await this.resolveCropIds(tx, patch.cropIds);
      const updated = await this.deps.repo.updateVideo(tx, id, patch);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: 'Learning video not found' });
      }
      // Omitted cropIds leaves the tags alone; `[]` clears them (BR-59r).
      const after = cropIds === undefined
        ? updated
        : { ...updated, crops: await this.deps.repo.replaceVideoCrops(tx, id, cropIds) };
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.video.update',
        entityType: 'learning_video',
        entityId: after.id,
        before,
        after,
        changedFields: changedFields(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>),
      });
      return mapVideo(after);
    });
  }

  async deleteVideo(scope: ResolvedScope, id: string) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findVideoById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning video not found' });
      }
      await this.deps.repo.deleteVideo(tx, id);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.video.delete',
        entityType: 'learning_video',
        entityId: id,
        before,
      });
    });
  }

  // ── Trainings ──────────────────────────────────────────────────────────────
  async listTrainings(query: ListTrainingsQuery, farmerId?: string) {
    const { rows, total } = await this.deps.repo.findTrainings(this.deps.db, {
      ...query,
      publishedOnly: true,
      farmerId,
    });
    return {
      items: rows.map(mapTraining),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async createTraining(scope: ResolvedScope, body: CreateTrainingBody) {
    return this.deps.runTx(async (tx) => {
      const created = await this.deps.repo.createTraining(tx, body);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.training.create',
        entityType: 'learning_training',
        entityId: created.id,
        after: created,
      });
      return mapTraining(created);
    });
  }

  async updateTraining(scope: ResolvedScope, id: string, patch: UpdateTrainingBody) {
    return this.deps.runTx(async (tx) => {
      // Same lock enrolment takes: an enrolment cannot slip in between the
      // headcount check below and the capacity UPDATE.
      const locked = await this.deps.repo.lockTraining(tx, id);
      if (!locked) {
        throw new AppError('NOT_FOUND', { detail: 'Learning training not found' });
      }
      const before = await this.deps.repo.findTrainingById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning training not found' });
      }
      if (typeof patch.capacity === 'number') {
        const enrolled = await this.deps.repo.countTrainingEnrollments(tx, id);
        if (patch.capacity < enrolled) {
          throw new AppError('CONFLICT', {
            detail: `Capacity cannot be lowered to ${patch.capacity}: ${enrolled} farmers are already enrolled`,
          });
        }
      }
      const updated = await this.deps.repo.updateTraining(tx, id, patch);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: 'Learning training not found' });
      }
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.training.update',
        entityType: 'learning_training',
        entityId: updated.id,
        before,
        after: updated,
        changedFields: changedFields(before as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>),
      });
      return mapTraining(updated);
    });
  }

  async deleteTraining(scope: ResolvedScope, id: string) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findTrainingById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning training not found' });
      }
      await this.deps.repo.deleteTraining(tx, id);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.training.delete',
        entityType: 'learning_training',
        entityId: id,
        before,
      });
    });
  }

  async enrollTraining(scope: ResolvedScope, trainingId: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can enroll in trainings' });
    }

    return this.deps.runTx(async (tx) => {
      const training = await this.deps.repo.lockTraining(tx, trainingId);
      if (!training || !training.is_published) {
        throw new AppError('NOT_FOUND', { detail: 'Training workshop not found' });
      }

      // A replay returns the original enrolment and writes nothing: no new row,
      // no audit entry, and no capacity check (the seat is already theirs).
      const existing = await this.deps.repo.findEnrollment(tx, trainingId, farmerId);
      if (existing) return toEnrollmentResponse(existing);

      if (training.capacity !== null) {
        const count = await this.deps.repo.countTrainingEnrollments(tx, trainingId);
        if (count >= training.capacity) {
          throw new AppError('TRAINING_FULL', { detail: 'Training has reached full capacity' });
        }
      }

      const enrollment = await this.deps.repo.enrollFarmerInTraining(tx, trainingId, farmerId);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.training.enroll',
        entityType: 'learning_training_enrollment',
        entityId: enrollment.id,
        after: enrollment,
      });

      return toEnrollmentResponse(enrollment);
    });
  }

  async unenrollTraining(scope: ResolvedScope, trainingId: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can unenroll from trainings' });
    }

    return this.deps.runTx(async (tx) => {
      const training = await this.deps.repo.findTrainingById(tx, trainingId);
      if (!training) {
        throw new AppError('NOT_FOUND', { detail: 'Training workshop not found' });
      }

      // Only a real removal is audited; leaving a training you are not in is a no-op.
      const removed = await this.deps.repo.unenrollFarmerFromTraining(tx, trainingId, farmerId);
      if (!removed) return;
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.training.unenroll',
        entityType: 'learning_training_enrollment',
        entityId: null,
        before: { trainingId, farmerId },
      });
    });
  }

  // ── Groups ─────────────────────────────────────────────────────────────────
  async listGroups(query: ListGroupsQuery, farmerId?: string) {
    const { rows, total } = await this.deps.repo.findGroups(this.deps.db, {
      ...query,
      farmerId,
    });
    return {
      items: rows.map(mapFarmerGroup),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async createGroup(scope: ResolvedScope, body: CreateGroupBody) {
    return this.deps.runTx(async (tx) => {
      const created = await this.deps.repo.createGroup(tx, body);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group.create',
        entityType: 'learning_group',
        entityId: created.id,
        after: created,
      });
      return mapGroup(created);
    });
  }

  async updateGroup(scope: ResolvedScope, id: string, patch: UpdateGroupBody) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findGroupById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
      }
      const updated = await this.deps.repo.updateGroup(tx, id, patch);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
      }
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group.update',
        entityType: 'learning_group',
        entityId: updated.id,
        before,
        after: updated,
        changedFields: changedFields(before as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>),
      });
      return mapGroup(updated);
    });
  }

  async deleteGroup(scope: ResolvedScope, id: string) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findGroupById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
      }
      const memberCount = await this.deps.repo.countGroupMembers(tx, id);
      if (memberCount > 0) {
        throw new AppError('CONFLICT', {
          detail: 'Cannot delete group with active members. Archive it instead.',
        });
      }
      await this.deps.repo.deleteGroup(tx, id);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group.delete',
        entityType: 'learning_group',
        entityId: id,
        before,
      });
    });
  }

  async archiveGroup(scope: ResolvedScope, id: string) {
    return this.deps.runTx(async (tx) => {
      const before = await this.deps.repo.findGroupById(tx, id);
      if (!before) {
        throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
      }
      const updated = await this.deps.repo.archiveGroup(tx, id);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group.archive',
        entityType: 'learning_group',
        entityId: id,
        before,
        after: updated,
      });
      return mapAdminGroup(updated!);
    });
  }

  async joinGroup(scope: ResolvedScope, groupId: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can join community groups' });
    }

    return this.deps.runTx(async (tx) => {
      const group = await this.deps.repo.findGroupById(tx, groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
      }

      const { membership, created } = await this.deps.repo.joinGroup(tx, groupId, farmerId);
      // A replayed join returns the existing membership and is not audited.
      if (created) {
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'learning.group.join',
          entityType: 'learning_group_membership',
          entityId: membership.id,
          after: membership,
        });
      }

      return {
        groupId: membership.group_id,
        farmerId: membership.farmer_id,
        joinedAt: membership.joined_at,
      };
    });
  }

  async leaveGroup(scope: ResolvedScope, groupId: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can leave community groups' });
    }

    return this.deps.runTx(async (tx) => {
      const group = await this.deps.repo.findGroupById(tx, groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
      }

      const removed = await this.deps.repo.leaveGroup(tx, groupId, farmerId);
      if (!removed) return;
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group.leave',
        entityType: 'learning_group_membership',
        entityId: null,
        before: { groupId, farmerId },
      });
    });
  }

  // ── Admin Reads & Farmer Group Detail ──────────────────────────────────────
  async listAdminArticles(query: ListAdminArticlesQuery) {
    const { rows, total } = await this.deps.repo.findArticles(this.deps.db, {
      ...query,
      publishedOnly: false,
    });
    return {
      items: await Promise.all(rows.map((row) => this.toArticleSummary(row))),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getAdminArticle(id: string) {
    const row = await this.deps.repo.findArticleById(this.deps.db, id, false);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning article not found' });
    }
    return this.toArticle(row);
  }

  async listAdminVideos(query: ListAdminVideosQuery) {
    const { rows, total } = await this.deps.repo.findVideos(this.deps.db, {
      ...query,
      publishedOnly: false,
    });
    return {
      items: rows.map(mapVideo),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getAdminVideo(id: string) {
    const row = await this.deps.repo.findVideoById(this.deps.db, id);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning video not found' });
    }
    return mapVideo(row);
  }

  async listAdminTrainings(query: ListAdminTrainingsQuery) {
    const { rows, total } = await this.deps.repo.findTrainings(this.deps.db, {
      ...query,
      publishedOnly: false,
    });
    return {
      items: rows.map(mapAdminTraining),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getAdminTraining(id: string) {
    const row = await this.deps.repo.findTrainingById(this.deps.db, id);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning training not found' });
    }
    return mapAdminTraining(row);
  }

  async listAdminGroups(query: ListAdminGroupsQuery) {
    const { rows, total } = await this.deps.repo.findGroups(this.deps.db, {
      ...query,
    });
    return {
      items: rows.map(mapAdminGroup),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getAdminGroup(id: string) {
    const row = await this.deps.repo.findGroupById(this.deps.db, id);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
    }
    return mapAdminGroup(row);
  }

  async getFarmerGroup(farmerId: string, id: string) {
    const row = await this.deps.repo.findGroupById(this.deps.db, id, farmerId);
    if (!row) {
      throw new AppError('NOT_FOUND', { detail: 'Learning group not found' });
    }
    return mapFarmerGroup(row);
  }

  private mediaReadUrl(key: string): Promise<string> {
    const storage = this.deps.storage ?? defaultBlobStorage;
    return storage.generateReadUrl(key, GROUP_POST_MEDIA_READ_TTL_MINUTES);
  }

  private async assertGroupMemberWritable(
    tx: Executor,
    scope: ResolvedScope,
    groupId: string,
  ): Promise<string> {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can participate in group discussions' });
    }
    const group = await this.deps.repo.findGroupById(tx, groupId, farmerId);
    if (!group) {
      throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
    }
    if (group.archived_at) {
      throw new AppError('CONFLICT', { detail: 'This group has been archived.' });
    }
    const isMember = await this.deps.repo.isGroupMember(tx, groupId, farmerId);
    if (!isMember) {
      throw new AppError('FORBIDDEN', { detail: 'Join the group before posting or commenting.' });
    }
    return farmerId;
  }

  private async validateMediaUploadId(
    tx: Executor,
    scope: ResolvedScope,
    mediaUploadId: string | undefined,
  ): Promise<void> {
    if (mediaUploadId === undefined) return;
    const uploads = this.deps.uploads ?? uploadsRepo;
    const upload = await uploads.findById(tx, mediaUploadId);
    if (!upload) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'mediaUploadId does not reference an existing upload.',
      });
    }
    if (upload.uploaded_by !== scope.userId) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'mediaUploadId does not reference an upload you own.',
      });
    }
    if (uploadPurposeOfStorageKey(upload.storage_key) !== UploadPurpose.GROUP_POST_MEDIA) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: 'mediaUploadId must be an upload signed with purpose GROUP_POST_MEDIA.',
      });
    }
  }

  async listGroupPosts(viewer: FeedViewer, groupId: string, query: ListGroupPostsQuery) {
    const group = await this.deps.repo.findGroupById(this.deps.db, groupId, viewer.farmerId);
    if (!group) {
      throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
    }
    const { rows, total } = await this.deps.repo.findGroupPosts(this.deps.db, groupId, query);
    const items = await Promise.all(
      rows.map((row) => mapGroupPost(row, viewer, (key) => this.mediaReadUrl(key))),
    );
    return { items, total, page: query.page, limit: query.limit };
  }

  async createGroupPost(scope: ResolvedScope, groupId: string, body: CreateGroupPostBody) {
    return this.deps.runTx(async (tx) => {
      const farmerId = await this.assertGroupMemberWritable(tx, scope, groupId);
      await this.validateMediaUploadId(tx, scope, body.mediaUploadId);

      const created = await this.deps.repo.createGroupPost(tx, {
        groupId,
        farmerId,
        authorUserId: scope.userId,
        body: body.body,
        mediaUploadId: body.mediaUploadId ?? null,
      });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post.create',
        entityType: 'learning_group_post',
        entityId: created.id,
        after: { groupId, farmerId, hasMedia: created.media_upload_id !== null },
      });

      return mapGroupPost(created, { farmerId, userId: scope.userId }, (key) => this.mediaReadUrl(key));
    });
  }

  async createAdminGroupPost(scope: ResolvedScope, groupId: string, body: CreateGroupPostBody) {
    return this.deps.runTx(async (tx) => {
      const group = await this.deps.repo.findGroupById(tx, groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
      }
      if (group.archived_at) {
        throw new AppError('CONFLICT', { detail: 'This group has been archived.' });
      }
      await this.validateMediaUploadId(tx, scope, body.mediaUploadId);

      const created = await this.deps.repo.createGroupPost(tx, {
        groupId,
        farmerId: null,
        authorUserId: scope.userId,
        body: body.body,
        mediaUploadId: body.mediaUploadId ?? null,
      });

      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post.admin_create',
        entityType: 'learning_group_post',
        entityId: created.id,
        after: { groupId, hasMedia: created.media_upload_id !== null },
      });

      return mapGroupPost(created, { userId: scope.userId }, (key) => this.mediaReadUrl(key));
    });
  }

  async deleteGroupPost(scope: ResolvedScope, groupId: string, postId: string) {
    const farmerId = scope.farmerId;
    if (!farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can manage their group posts' });
    }
    return this.deps.runTx(async (tx) => {
      const post = await this.deps.repo.findGroupPostById(tx, groupId, postId);
      if (!post) {
        throw new AppError('NOT_FOUND', { detail: 'Group post not found' });
      }
      if (post.farmer_id !== farmerId) {
        throw new AppError('FORBIDDEN', { detail: 'You can only delete your own posts.' });
      }
      await this.deps.repo.softDeleteGroupPost(tx, groupId, postId);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post.delete',
        entityType: 'learning_group_post',
        entityId: postId,
        before: { groupId, farmerId },
      });
    });
  }

  async deleteAdminGroupPost(scope: ResolvedScope, groupId: string, postId: string) {
    return this.deps.runTx(async (tx) => {
      const post = await this.deps.repo.findGroupPostById(tx, groupId, postId);
      if (!post) {
        throw new AppError('NOT_FOUND', { detail: 'Group post not found' });
      }
      await this.deps.repo.softDeleteGroupPost(tx, groupId, postId);
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post.admin_delete',
        entityType: 'learning_group_post',
        entityId: postId,
        before: { groupId, authorFarmerId: post.farmer_id },
      });
    });
  }

  async listGroupPostComments(viewer: FeedViewer, groupId: string, postId: string) {
    const post = await this.deps.repo.findGroupPostById(this.deps.db, groupId, postId);
    if (!post) {
      throw new AppError('NOT_FOUND', { detail: 'Group post not found' });
    }
    const rows = await this.deps.repo.findGroupPostComments(this.deps.db, postId);
    return {
      items: rows.map((row) => mapGroupPostComment(row, viewer)),
      total: rows.length,
    };
  }

  async createGroupPostComment(
    scope: ResolvedScope,
    groupId: string,
    postId: string,
    body: CreateGroupPostCommentBody,
  ) {
    return this.deps.runTx(async (tx) => {
      const farmerId = await this.assertGroupMemberWritable(tx, scope, groupId);
      const post = await this.deps.repo.findGroupPostById(tx, groupId, postId);
      if (!post) {
        throw new AppError('NOT_FOUND', { detail: 'Group post not found' });
      }
      const created = await this.deps.repo.createGroupPostComment(tx, {
        postId,
        farmerId,
        authorUserId: scope.userId,
        body: body.body,
      });
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post_comment.create',
        entityType: 'learning_group_post_comment',
        entityId: created.id,
        after: { groupId, postId, farmerId },
      });
      return mapGroupPostComment(created, { farmerId, userId: scope.userId });
    });
  }

  async createAdminGroupPostComment(
    scope: ResolvedScope,
    groupId: string,
    postId: string,
    body: CreateGroupPostCommentBody,
  ) {
    return this.deps.runTx(async (tx) => {
      const group = await this.deps.repo.findGroupById(tx, groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', { detail: 'Community group not found' });
      }
      if (group.archived_at) {
        throw new AppError('CONFLICT', { detail: 'This group has been archived.' });
      }
      const post = await this.deps.repo.findGroupPostById(tx, groupId, postId);
      if (!post) {
        throw new AppError('NOT_FOUND', { detail: 'Group post not found' });
      }
      const created = await this.deps.repo.createGroupPostComment(tx, {
        postId,
        farmerId: null,
        authorUserId: scope.userId,
        body: body.body,
      });
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: 'learning.group_post_comment.admin_create',
        entityType: 'learning_group_post_comment',
        entityId: created.id,
        after: { groupId, postId },
      });
      return mapGroupPostComment(created, { userId: scope.userId });
    });
  }

  // ── Content Review Workflow (BR-59t) ──────────────────────────────────────
  async submitReview(
    scope: ResolvedScope,
    type: LearningContentType,
    id: string,
    body?: SubmitReviewBody,
  ): Promise<LearningArticleResponse | LearningVideoResponse | LearningTrainingResponse | LearningGroupResponse> {
    return this.deps.runTx(async (tx) => {
      let before: ArticleRow | VideoRow | TrainingRow | GroupRow | null = null;
      if (type === 'articles') before = await this.deps.repo.findArticleById(tx, id, false);
      else if (type === 'videos') before = await this.deps.repo.findVideoById(tx, id);
      else if (type === 'trainings') before = await this.deps.repo.findTrainingById(tx, id);
      else if (type === 'groups') before = await this.deps.repo.findGroupById(tx, id);

      if (!before) {
        throw new AppError('NOT_FOUND', { detail: `${type.slice(0, -1)} not found` });
      }

      const updated = await this.deps.repo.submitReview(tx, type, id, body?.note);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: `${type.slice(0, -1)} not found` });
      }

      const singular = type === 'articles' ? 'article' : type === 'videos' ? 'video' : type === 'trainings' ? 'training' : 'group';
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: `learning.${singular}.submit_review`,
        entityType: `learning_${singular}`,
        entityId: id,
        ...reviewAuditViews(type, before, updated),
      });

      if (type === 'articles') return this.toArticle(updated as ArticleRow);
      if (type === 'videos') return mapVideo(updated as VideoRow);
      if (type === 'trainings') return mapAdminTraining(updated as TrainingRow);
      return mapAdminGroup(updated as GroupRow);
    });
  }

  async reviewContent(
    scope: ResolvedScope,
    type: LearningContentType,
    id: string,
    body: ReviewContentBody,
  ): Promise<LearningArticleResponse | LearningVideoResponse | LearningTrainingResponse | LearningGroupResponse> {
    return this.deps.runTx(async (tx) => {
      let before: ArticleRow | VideoRow | TrainingRow | GroupRow | null = null;
      if (type === 'articles') before = await this.deps.repo.findArticleById(tx, id, false);
      else if (type === 'videos') before = await this.deps.repo.findVideoById(tx, id);
      else if (type === 'trainings') before = await this.deps.repo.findTrainingById(tx, id);
      else if (type === 'groups') before = await this.deps.repo.findGroupById(tx, id);

      if (!before) {
        throw new AppError('NOT_FOUND', { detail: `${type.slice(0, -1)} not found` });
      }

      const updated = await this.deps.repo.reviewContent(tx, type, id, body.status, scope.userId, body.note);
      if (!updated) {
        throw new AppError('NOT_FOUND', { detail: `${type.slice(0, -1)} not found` });
      }

      const singular = type === 'articles' ? 'article' : type === 'videos' ? 'video' : type === 'trainings' ? 'training' : 'group';
      await writeAuditLog(tx, {
        actorId: scope.userId,
        actorRole: scope.roleCode,
        actionCode: `learning.${singular}.review`,
        entityType: `learning_${singular}`,
        entityId: id,
        ...reviewAuditViews(type, before, updated),
      });

      if (type === 'articles') return this.toArticle(updated as ArticleRow);
      if (type === 'videos') return mapVideo(updated as VideoRow);
      if (type === 'trainings') return mapAdminTraining(updated as TrainingRow);
      return mapAdminGroup(updated as GroupRow);
    });
  }
}

export function createLearningHubService(deps: LearningHubServiceDeps): LearningHubService {
  return new LearningHubService(deps);
}

export const learningHubService = new LearningHubService({
  repo: learningHubRepo,
  db: pool,
  runTx: withTransaction,
});
