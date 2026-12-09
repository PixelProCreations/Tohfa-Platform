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
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
  updatedAt: string;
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
