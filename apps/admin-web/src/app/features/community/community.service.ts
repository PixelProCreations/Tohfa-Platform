/**
 * Community & Knowledge API, wired exactly as the Super Admin mobile module does (origin/Dev:
 * apps/mobile/src/roles/admin/api/learning.ts, communities.ts, qa.ts, announcements.ts and
 * shell/uploads/signedUpload.ts). Every path is declared in docs/openapi.yaml; the permission each
 * needs is in community.types.ts's header. Query params come from the pure builders in
 * community.logic.ts so the exact mobile param sets are unit-tested.
 *
 * No write here moves money, so none carries an Idempotency-Key (mobile sends none; root CLAUDE.md
 * 2.4). Auth headers and problem+json -> ApiError come from auth.interceptor (it decorates only
 * `/v1` URLs). Every method returns a cold Observable: nothing is sent until a view subscribes.
 */
import { HttpClient, HttpEventType, HttpHeaders, HttpParams, type HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { filter, map, type Observable } from 'rxjs';
import {
  announcementsQuery,
  communitiesQuery,
  communityMembersQuery,
  communityPageQuery,
  groupPostsQuery,
  learningListQuery,
  qaQuestionsQuery,
} from './community.logic';
import { uploadProgressPct } from './community-uploads.logic';
import type {
  AdminAnnouncementDto,
  AdminGroupPostCommentDto,
  AdminGroupPostCommentsResponse,
  AdminGroupPostDto,
  AdminGroupPostsPage,
  AnswerBody,
  AskQuestionBody,
  CommunitiesPage,
  CommunityCropMasterRow,
  CommunityCurrentUser,
  CommunityDto,
  CommunityGroupsPage,
  CommunityMembersPage,
  CommunityPageParams,
  CreateAdminGroupPostBody,
  CreateAnnouncementBody,
  CreateCommunityBody,
  CreateLearningArticleBody,
  CreateLearningGroupBody,
  CreateLearningTrainingBody,
  CreateLearningVideoBody,
  CursorPage,
  LearningArticleDto,
  LearningArticlesPage,
  LearningContentType,
  LearningGroupDto,
  LearningGroupsPage,
  LearningReviewedContent,
  LearningTrainingDto,
  LearningTrainingsPage,
  LearningVideoDto,
  LearningVideosPage,
  ListAnnouncementsParams,
  ListCommunitiesParams,
  ListCommunityMembersParams,
  ListLearningArticlesParams,
  ListLearningGroupsParams,
  ListLearningHubArticlesParams,
  ListLearningTrainingsParams,
  ListLearningVideosParams,
  ListQaQuestionsParams,
  ModerateBody,
  QaAnswerDto,
  QaQuestionDetailDto,
  QaQuestionSummaryDto,
  QaQuestionsPage,
  ReviewLearningContentBody,
  SignUploadRequest,
  SignedUploadTarget,
  UpdateAnnouncementBody,
  UpdateCommunityBody,
  UpdateLearningArticleBody,
  UpdateLearningGroupBody,
  UpdateLearningTrainingBody,
  UpdateLearningVideoBody,
  UpdateQuestionBody,
} from './community.types';

const LEARNING = '/v1/admin/learning';
const ARTICLES = `${LEARNING}/articles`;
const VIDEOS = `${LEARNING}/videos`;
const TRAININGS = `${LEARNING}/trainings`;
const GROUPS = `${LEARNING}/groups`;
const HUB = '/v1/admin/learning-hub';
const COMMUNITIES = '/v1/admin/communities';
const QUESTIONS = '/v1/admin/qa/questions';
const ANSWERS = '/v1/admin/qa/answers';
const ANNOUNCEMENTS = '/v1/admin/announcements';

/** `base/{id}` with the id encoded, never interpolated raw. */
function at(base: string, id: string): string {
  return `${base}/${encodeURIComponent(id)}`;
}

function params(fromObject: Record<string, string>): HttpParams {
  return new HttpParams({ fromObject });
}

/** One step of a direct upload: progress while bytes move, then done. */
export type UploadStep = { kind: 'progress'; pct: number } | { kind: 'done' };

@Injectable({ providedIn: 'root' })
export class CommunityService {
  private readonly http = inject(HttpClient);

  // ── Articles (learning.admin.manage) ────────────────────────────────────

  /** One page of articles, published and unpublished (BR-59l). */
  listArticles(p: ListLearningArticlesParams = {}): Observable<LearningArticlesPage> {
    return this.http.get<LearningArticlesPage>(ARTICLES, { params: params(learningListQuery('articles', p)) });
  }
  createArticle(body: CreateLearningArticleBody): Observable<LearningArticleDto> {
    return this.http.post<LearningArticleDto>(ARTICLES, body);
  }
  /** With its full body; 404 on an unknown id (BR-59m). */
  getArticle(id: string): Observable<LearningArticleDto> {
    return this.http.get<LearningArticleDto>(at(ARTICLES, id));
  }
  /** Edit, including publish / unpublish (BR-59d). */
  updateArticle(id: string, body: UpdateLearningArticleBody): Observable<LearningArticleDto> {
    return this.http.patch<LearningArticleDto>(at(ARTICLES, id), body);
  }
  /** 204. */
  deleteArticle(id: string): Observable<void> {
    return this.http.delete<void>(at(ARTICLES, id));
  }

  // ── Videos ──────────────────────────────────────────────────────────────

  listVideos(p: ListLearningVideosParams = {}): Observable<LearningVideosPage> {
    return this.http.get<LearningVideosPage>(VIDEOS, { params: params(learningListQuery('videos', p)) });
  }
  createVideo(body: CreateLearningVideoBody): Observable<LearningVideoDto> {
    return this.http.post<LearningVideoDto>(VIDEOS, body);
  }
  getVideo(id: string): Observable<LearningVideoDto> {
    return this.http.get<LearningVideoDto>(at(VIDEOS, id));
  }
  updateVideo(id: string, body: UpdateLearningVideoBody): Observable<LearningVideoDto> {
    return this.http.patch<LearningVideoDto>(at(VIDEOS, id), body);
  }
  deleteVideo(id: string): Observable<void> {
    return this.http.delete<void>(at(VIDEOS, id));
  }

  // ── Trainings ───────────────────────────────────────────────────────────

  listTrainings(p: ListLearningTrainingsParams = {}): Observable<LearningTrainingsPage> {
    return this.http.get<LearningTrainingsPage>(TRAININGS, { params: params(learningListQuery('trainings', p)) });
  }
  createTraining(body: CreateLearningTrainingBody): Observable<LearningTrainingDto> {
    return this.http.post<LearningTrainingDto>(TRAININGS, body);
  }
  getTraining(id: string): Observable<LearningTrainingDto> {
    return this.http.get<LearningTrainingDto>(at(TRAININGS, id));
  }
  /** Capacity below the enrolled count is 409 CONFLICT (BR-59h). */
  updateTraining(id: string, body: UpdateLearningTrainingBody): Observable<LearningTrainingDto> {
    return this.http.patch<LearningTrainingDto>(at(TRAININGS, id), body);
  }
  deleteTraining(id: string): Observable<void> {
    return this.http.delete<void>(at(TRAININGS, id));
  }

  // ── Groups ──────────────────────────────────────────────────────────────

  listGroups(p: ListLearningGroupsParams = {}): Observable<LearningGroupsPage> {
    return this.http.get<LearningGroupsPage>(GROUPS, { params: params(learningListQuery('groups', p)) });
  }
  createGroup(body: CreateLearningGroupBody): Observable<LearningGroupDto> {
    return this.http.post<LearningGroupDto>(GROUPS, body);
  }
  getGroup(id: string): Observable<LearningGroupDto> {
    return this.http.get<LearningGroupDto>(at(GROUPS, id));
  }
  updateGroup(id: string, body: UpdateLearningGroupBody): Observable<LearningGroupDto> {
    return this.http.patch<LearningGroupDto>(at(GROUPS, id), body);
  }
  /** Only while the group has no members; with members it is 409 CONFLICT -> archive instead (BR-59q). */
  deleteGroup(id: string): Observable<void> {
    return this.http.delete<void>(at(GROUPS, id));
  }
  /** The soft-delete that works whatever the membership (BR-59q). */
  archiveGroup(id: string): Observable<LearningGroupDto> {
    return this.http.post<LearningGroupDto>(`${at(GROUPS, id)}/archive`, {});
  }

  // ── Group feed ──────────────────────────────────────────────────────────

  listGroupPosts(groupId: string, p: { page?: number; limit?: number } = {}): Observable<AdminGroupPostsPage> {
    return this.http.get<AdminGroupPostsPage>(`${at(GROUPS, groupId)}/posts`, { params: params(groupPostsQuery(p)) });
  }
  /** Text and/or a GROUP_POST_MEDIA upload id. */
  createGroupPost(groupId: string, body: CreateAdminGroupPostBody): Observable<AdminGroupPostDto> {
    return this.http.post<AdminGroupPostDto>(`${at(GROUPS, groupId)}/posts`, body);
  }
  /** Soft-delete for moderation (204). */
  deleteGroupPost(groupId: string, postId: string): Observable<void> {
    return this.http.delete<void>(at(`${at(GROUPS, groupId)}/posts`, postId));
  }
  listGroupPostComments(groupId: string, postId: string): Observable<AdminGroupPostCommentsResponse> {
    return this.http.get<AdminGroupPostCommentsResponse>(`${at(`${at(GROUPS, groupId)}/posts`, postId)}/comments`);
  }
  createGroupPostComment(groupId: string, postId: string, body: string): Observable<AdminGroupPostCommentDto> {
    return this.http.post<AdminGroupPostCommentDto>(`${at(`${at(GROUPS, groupId)}/posts`, postId)}/comments`, { body });
  }

  // ── Review workflow (BR-59t) ────────────────────────────────────────────

  /** learning.admin.manage; never moves isPublished. */
  submitForReview(type: LearningContentType, id: string, note?: string): Observable<LearningReviewedContent> {
    return this.http.post<LearningReviewedContent>(`${at(`${LEARNING}/${type}`, id)}/submit-review`, note === undefined ? {} : { note });
  }
  /** learning.content.review (Super Admin); never moves isPublished. */
  review(type: LearningContentType, id: string, body: ReviewLearningContentBody): Observable<LearningReviewedContent> {
    return this.http.post<LearningReviewedContent>(`${at(`${LEARNING}/${type}`, id)}/review`, body);
  }

  // ── /admin/learning-hub (farmer.learning.manage) ────────────────────────
  // SPEC GAP (as mobile notes): openapi declares a bare object and no query params; the route
  // answers LearningArticlesListResponse from the article handler, so it is typed that way.

  listHubArticles(p: ListLearningHubArticlesParams = {}): Observable<LearningArticlesPage> {
    return this.http.get<LearningArticlesPage>(HUB, { params: params(learningListQuery('hub', p)) });
  }
  getHubArticle(id: string): Observable<LearningArticleDto> {
    return this.http.get<LearningArticleDto>(at(HUB, id));
  }

  // ── Communities (community.group.moderate, BR-59s) ──────────────────────

  listCommunities(p: ListCommunitiesParams = {}): Observable<CommunitiesPage> {
    return this.http.get<CommunitiesPage>(COMMUNITIES, { params: params(communitiesQuery(p)) });
  }
  createCommunity(body: CreateCommunityBody): Observable<CommunityDto> {
    return this.http.post<CommunityDto>(COMMUNITIES, body);
  }
  getCommunity(id: string): Observable<CommunityDto> {
    return this.http.get<CommunityDto>(at(COMMUNITIES, id));
  }
  updateCommunity(id: string, body: UpdateCommunityBody): Observable<CommunityDto> {
    return this.http.patch<CommunityDto>(at(COMMUNITIES, id), body);
  }
  /** The only lifecycle change (no unarchive, deactivate or block). */
  archiveCommunity(id: string): Observable<CommunityDto> {
    return this.http.post<CommunityDto>(`${at(COMMUNITIES, id)}/archive`, {});
  }
  listCommunityGroups(id: string, p: CommunityPageParams = {}): Observable<CommunityGroupsPage> {
    return this.http.get<CommunityGroupsPage>(`${at(COMMUNITIES, id)}/groups`, { params: params(communityPageQuery(p)) });
  }
  listCommunityMembers(id: string, p: ListCommunityMembersParams = {}): Observable<CommunityMembersPage> {
    return this.http.get<CommunityMembersPage>(`${at(COMMUNITIES, id)}/members`, { params: params(communityMembersQuery(p)) });
  }

  // ── Q&A (BR-59u) ────────────────────────────────────────────────────────

  /** learning.admin.manage; blocked rows unmasked. */
  listQuestions(p: ListQaQuestionsParams = {}): Observable<QaQuestionsPage> {
    return this.http.get<QaQuestionsPage>(QUESTIONS, { params: params(qaQuestionsQuery(p)) });
  }
  /** farmer.learning.qa_participate. */
  askQuestion(body: AskQuestionBody): Observable<QaQuestionSummaryDto> {
    return this.http.post<QaQuestionSummaryDto>(QUESTIONS, body);
  }
  /** With every answer, unmasked, with block reasons. */
  getQuestion(id: string): Observable<QaQuestionDetailDto> {
    return this.http.get<QaQuestionDetailDto>(at(QUESTIONS, id));
  }
  /** The caller's OWN question only (server-enforced). */
  updateQuestion(id: string, body: UpdateQuestionBody): Observable<QaQuestionSummaryDto> {
    return this.http.patch<QaQuestionSummaryDto>(at(QUESTIONS, id), body);
  }
  /** community.group.moderate (204). */
  deleteQuestion(id: string): Observable<void> {
    return this.http.delete<void>(at(QUESTIONS, id));
  }
  /** farmer.learning.qa_participate; any participant may answer. */
  postAnswer(questionId: string, content: string): Observable<QaAnswerDto> {
    const body: AnswerBody = { content };
    return this.http.post<QaAnswerDto>(`${at(QUESTIONS, questionId)}/answers`, body);
  }
  /** The caller's OWN answer only. */
  updateAnswer(id: string, content: string): Observable<QaAnswerDto> {
    const body: AnswerBody = { content };
    return this.http.patch<QaAnswerDto>(at(ANSWERS, id), body);
  }
  /** community.group.moderate (204). */
  deleteAnswer(id: string): Observable<void> {
    return this.http.delete<void>(at(ANSWERS, id));
  }
  /** Block / unblock with an optional reason (community.group.moderate). */
  moderateQuestion(id: string, body: ModerateBody): Observable<QaQuestionSummaryDto> {
    return this.http.patch<QaQuestionSummaryDto>(`${at(QUESTIONS, id)}/moderate`, body);
  }
  moderateAnswer(id: string, body: ModerateBody): Observable<QaAnswerDto> {
    return this.http.patch<QaAnswerDto>(`${at(ANSWERS, id)}/moderate`, body);
  }

  // ── Announcements (BR-213) ──────────────────────────────────────────────

  /** Cursor paged, newest first. */
  listAnnouncements(p: ListAnnouncementsParams = {}): Observable<CursorPage<AdminAnnouncementDto>> {
    return this.http.get<CursorPage<AdminAnnouncementDto>>(ANNOUNCEMENTS, { params: params(announcementsQuery(p)) });
  }
  /** ZONE and ROLE are not authorable (422). */
  createAnnouncement(body: CreateAnnouncementBody): Observable<AdminAnnouncementDto> {
    return this.http.post<AdminAnnouncementDto>(ANNOUNCEMENTS, body);
  }
  /** A retired one is 409. */
  updateAnnouncement(id: string, body: UpdateAnnouncementBody): Observable<AdminAnnouncementDto> {
    return this.http.patch<AdminAnnouncementDto>(at(ANNOUNCEMENTS, id), body);
  }
  /** Idempotent on the server. */
  retireAnnouncement(id: string, reason?: string): Observable<AdminAnnouncementDto> {
    return this.http.post<AdminAnnouncementDto>(`${at(ANNOUNCEMENTS, id)}/retire`, reason === undefined ? {} : { reason });
  }

  // ── Uploads (BR-269) ────────────────────────────────────────────────────

  /** POST /v1/uploads/sign; build the body with community-uploads.logic signUploadBody. */
  signUpload(body: SignUploadRequest): Observable<SignedUploadTarget> {
    return this.http.post<SignedUploadTarget>('/v1/uploads/sign', body);
  }

  /**
   * PUT (or POST) the file's bytes to the signed target, emitting progress then `done`.
   *
   * HttpClient rather than fetch because only XHR (HttpClient's backend) reports upload progress.
   * `target.uploadUrl` is ABSOLUTE (blob storage, or the API's /v1/uploads/mock stand-in on
   * http://localhost:3000), so the auth interceptor, which decorates only URLs starting with
   * `/v1`, adds no bearer token or correlation id: the signature in the URL is the credential and
   * storage must not receive the session token. The target's own `method` and `headers` are sent
   * as given, with the file's type as Content-Type unless the target names one. Resumable
   * (chunked) targets are not implemented: mobile only resumes on its native uploader, and the
   * sign endpoint returns a single-shot PUT for these purposes.
   */
  putToSignedTarget(target: SignedUploadTarget, file: Blob): Observable<UploadStep> {
    let headers = new HttpHeaders(target.headers ?? {});
    if (!headers.has('Content-Type') && file.type !== '') headers = headers.set('Content-Type', file.type);
    return this.http
      .request(target.method, target.uploadUrl, { body: file, headers, reportProgress: true, observe: 'events', responseType: 'text' })
      .pipe(
        filter((e: HttpEvent<string>) => e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response),
        map((e: HttpEvent<string>): UploadStep =>
          e.type === HttpEventType.UploadProgress ? { kind: 'progress', pct: uploadProgressPct(e.loaded, e.total ?? file.size) } : { kind: 'done' },
        ),
      );
  }

  // ── Supporting reads ────────────────────────────────────────────────────

  /** GET /admin/crop-master (admin.crop_taxonomy.manage): the "Related crops" options. */
  cropMaster(): Observable<{ items: CommunityCropMasterRow[] }> {
    return this.http.get<{ items: CommunityCropMasterRow[] }>('/v1/admin/crop-master');
  }

  /** GET /auth/me: the signed-in admin, whose fullName is the author of new content. */
  me(): Observable<CommunityCurrentUser> {
    return this.http.get<CommunityCurrentUser>('/v1/auth/me');
  }
}
