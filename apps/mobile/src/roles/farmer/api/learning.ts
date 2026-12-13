import { api } from '../../../shell/api/client';

// ---------------------------------------------------------------------------
// Learning Hub / Community API — farmer-facing endpoints.
// Wraps /farmers/me/learning/* for articles, videos, trainings, and groups.
// ---------------------------------------------------------------------------

export interface LearningArticleDto {
  id: string;
  title: string;
  content?: string;
  snippet: string;
  readTime: string | number;
  author: string;
  tag: string;
  language: string;
  isPublished: boolean;
  crops: string[];
  /**
   * BR-269: the cover photo's short-lived signed URL, null when there is none.
   * Optional because a server from before BR-269 omits it: absent = no cover.
   */
  coverImageUrl?: string | null;
  /** BR-269: the extra photos (cover excluded), ordered by sortOrder. Absent = none. */
  images?: LearningArticleImageDto[];
  createdAt: string;
  updatedAt: string;
}

/** BR-269: one extra photo of an article. Duplicated from the admin types (cross-role rule). */
export interface LearningArticleImageDto {
  id: string;
  url: string;
  sortOrder: number;
}

export interface LearningVideoDto {
  id: string;
  title: string;
  description: string;
  videoUrl: string;
  duration: string | number;
  author: string;
  language: string;
  isFeatured: boolean;
  isPublished: boolean;
  crops: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LearningTrainingDto {
  id: string;
  title: string;
  description: string;
  trainingDate: string;
  startTime: string;
  endTime: string;
  mode: 'IN_FIELD' | 'ONLINE_WEBINAR';
  location: string | null;
  instructor: string;
  capacity: number;
  enrolledCount: number;
  isEnrolled: boolean;
  language: string;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LearningGroupDto {
  id: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  isJoined: boolean;
  isArchived: boolean;
  communityId: string | null;
  /**
   * BR-270: non-null only while the community is active. communityId can still
   * be set on a group whose community is archived, and opening that id would
   * 404, so the app links a community only when this is non-null.
   */
  communityName: string | null;
  createdAt: string;
  updatedAt: string;
}

/** BR-270: a community — a read-only container of learning groups. */
export interface LearningCommunityDto {
  id: string;
  name: string;
  description: string | null;
  groupCount: number;
  /** Distinct farmers across its groups (a count only). */
  memberCount: number;
  /** The caller belongs to at least one of its groups. */
  isMember: boolean;
}

/** BR-270: a community with its groups, each in the farmer group list's shape. */
export interface LearningCommunityDetailDto extends LearningCommunityDto {
  groups: LearningGroupDto[];
}

export interface PaginatedLearningCommunitiesResponse {
  items: LearningCommunityDto[];
  total: number;
  page: number;
  limit: number;
}

interface ListResponse<T> {
  items: T[];
  total: number;
}

// ── Articles ────────────────────────────────────────────────────────────────

export async function listArticles(signal?: AbortSignal): Promise<ListResponse<LearningArticleDto>> {
  return api.get<ListResponse<LearningArticleDto>>('/farmers/me/learning/articles', signal);
}

export async function getArticle(id: string, signal?: AbortSignal): Promise<LearningArticleDto> {
  return api.get<LearningArticleDto>(`/farmers/me/learning/articles/${id}`, signal);
}

// ── Videos ──────────────────────────────────────────────────────────────────

export async function listVideos(signal?: AbortSignal): Promise<ListResponse<LearningVideoDto>> {
  return api.get<ListResponse<LearningVideoDto>>('/farmers/me/learning/videos', signal);
}

// ── Trainings ───────────────────────────────────────────────────────────────

export async function listTrainings(signal?: AbortSignal): Promise<ListResponse<LearningTrainingDto>> {
  return api.get<ListResponse<LearningTrainingDto>>('/farmers/me/learning/trainings', signal);
}

export async function enrollTraining(id: string): Promise<void> {
  return api.post<void>(`/farmers/me/learning/trainings/${id}/enroll`, {});
}

export async function unenrollTraining(id: string): Promise<void> {
  return api.delete<void>(`/farmers/me/learning/trainings/${id}/enroll`);
}

// ── Groups ──────────────────────────────────────────────────────────────────

export async function listGroups(signal?: AbortSignal): Promise<ListResponse<LearningGroupDto>> {
  return api.get<ListResponse<LearningGroupDto>>('/farmers/me/learning/groups', signal);
}

export async function getGroup(id: string, signal?: AbortSignal): Promise<LearningGroupDto> {
  return api.get<LearningGroupDto>(`/farmers/me/learning/groups/${id}`, signal);
}

export async function joinGroup(id: string): Promise<void> {
  return api.post<void>(`/farmers/me/learning/groups/${id}/join`, {});
}

export async function leaveGroup(id: string): Promise<void> {
  return api.delete<void>(`/farmers/me/learning/groups/${id}/leave`);
}

// ── Communities (BR-270) ────────────────────────────────────────────────────

/** Active communities with at least one group. Server defaults: page 1, limit 20 (max 100). */
export async function listCommunities(
  params: { page?: number; limit?: number } = {},
  signal?: AbortSignal,
): Promise<PaginatedLearningCommunitiesResponse> {
  const qs = new URLSearchParams();
  if (params.page !== undefined) qs.set('page', String(params.page));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  const suffix = qs.toString();
  const path = `/farmers/me/learning/communities${suffix ? `?${suffix}` : ''}`;
  return api.get<PaginatedLearningCommunitiesResponse>(path, signal);
}

/** One community and its groups. 404 when it is missing or archived. */
export async function getCommunity(id: string, signal?: AbortSignal): Promise<LearningCommunityDetailDto> {
  return api.get<LearningCommunityDetailDto>(`/farmers/me/learning/communities/${id}`, signal);
}

// ── Group Feed Posts & Comments ──────────────────────────────────────────────

export interface GroupPostMediaDto {
  uploadId: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface GroupPostDto {
  id: string;
  groupId: string;
  authorFarmerId: string | null;
  authorRole?: 'FARMER' | 'ADMIN';
  authorName: string;
  isSelf: boolean;
  body: string;
  media: GroupPostMediaDto | null;
  commentsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GroupPostCommentDto {
  id: string;
  postId: string;
  authorFarmerId: string | null;
  authorRole?: 'FARMER' | 'ADMIN';
  authorName: string;
  isSelf: boolean;
  body: string;
  createdAt: string;
}

export interface PaginatedGroupPostsResponse {
  items: GroupPostDto[];
  total: number;
  page: number;
  limit: number;
}

export interface CreateGroupPostInput {
  body?: string;
  mediaUploadId?: string;
}

export async function listGroupPosts(
  groupId: string,
  params: { page?: number; limit?: number } = {},
  signal?: AbortSignal,
): Promise<PaginatedGroupPostsResponse> {
  const qs = new URLSearchParams();
  if (params.page !== undefined) qs.set('page', String(params.page));
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  const suffix = qs.toString();
  const path = `/farmers/me/learning/groups/${groupId}/posts${suffix ? `?${suffix}` : ''}`;
  return api.get<PaginatedGroupPostsResponse>(path, signal);
}

export async function createGroupPost(
  groupId: string,
  input: CreateGroupPostInput,
): Promise<GroupPostDto> {
  return api.post<GroupPostDto>(`/farmers/me/learning/groups/${groupId}/posts`, input);
}

export async function deleteGroupPost(groupId: string, postId: string): Promise<void> {
  return api.delete<void>(`/farmers/me/learning/groups/${groupId}/posts/${postId}`);
}

export async function listGroupPostComments(
  groupId: string,
  postId: string,
  signal?: AbortSignal,
): Promise<ListResponse<GroupPostCommentDto>> {
  return api.get<ListResponse<GroupPostCommentDto>>(
    `/farmers/me/learning/groups/${groupId}/posts/${postId}/comments`,
    signal,
  );
}

export async function createGroupPostComment(
  groupId: string,
  postId: string,
  body: string,
): Promise<GroupPostCommentDto> {
  return api.post<GroupPostCommentDto>(
    `/farmers/me/learning/groups/${groupId}/posts/${postId}/comments`,
    { body },
  );
}
