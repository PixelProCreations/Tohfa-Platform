import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { AppError } from '../../http/problem.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import {
  createArticleBody,
  createGroupBody,
  createGroupPostBody,
  createGroupPostCommentBody,
  createTrainingBody,
  createVideoBody,
  groupPostParams,
  learningIdParams,
  learningTypeParams,
  listAdminArticlesQuery,
  listAdminGroupsQuery,
  listAdminTrainingsQuery,
  listAdminVideosQuery,
  listArticlesQuery,
  listGroupPostsQuery,
  listGroupsQuery,
  listTrainingsQuery,
  listVideosQuery,
  reviewContentBody,
  submitReviewBody,
  updateArticleBody,
  updateGroupBody,
  updateTrainingBody,
  updateVideoBody,
} from './learning-hub.schema.js';
import { learningHubService } from './learning-hub.service.js';

// ── Farmer Routes (Mounted under /v1/farmers/me) ─────────────────────────────
export const farmerLearningRouter: Router = Router();

// GET /v1/farmers/me/learning/articles
farmerLearningRouter.get(
  '/learning/articles',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ query: listArticlesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listArticlesQuery);
    res.json(await learningHubService.listArticles(query));
  }),
);

// GET /v1/farmers/me/learning/articles/:id
farmerLearningRouter.get(
  '/learning/articles/:id',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getArticle(id));
  }),
);

// GET /v1/farmers/me/learning/videos
farmerLearningRouter.get(
  '/learning/videos',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ query: listVideosQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listVideosQuery);
    res.json(await learningHubService.listVideos(query));
  }),
);

// GET /v1/farmers/me/learning/trainings
farmerLearningRouter.get(
  '/learning/trainings',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ query: listTrainingsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listTrainingsQuery);
    res.json(await learningHubService.listTrainings(query, scope.farmerId));
  }),
);

// POST /v1/farmers/me/learning/trainings/:id/enroll
farmerLearningRouter.post(
  '/learning/trainings/:id/enroll',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.enrollTraining(scope, id));
  }),
);

// DELETE /v1/farmers/me/learning/trainings/:id/enroll
farmerLearningRouter.delete(
  '/learning/trainings/:id/enroll',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.unenrollTraining(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/farmers/me/learning/groups
farmerLearningRouter.get(
  '/learning/groups',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ query: listGroupsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listGroupsQuery);
    res.json(await learningHubService.listGroups(query, scope.farmerId));
  }),
);

// GET /v1/farmers/me/learning/groups/:id
farmerLearningRouter.get(
  '/learning/groups/:id',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    // A FARMER role without a resolved farmer profile has no membership to report. Refuse it
    // the same way the join/leave/enrol paths do, rather than reading with an undefined farmer.
    if (!scope.farmerId) {
      throw new AppError('FORBIDDEN', { detail: 'Only farmers can view community group details' });
    }
    res.json(await learningHubService.getFarmerGroup(scope.farmerId, id));
  }),
);

// POST /v1/farmers/me/learning/groups/:id/join
farmerLearningRouter.post(
  '/learning/groups/:id/join',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.joinGroup(scope, id));
  }),
);

// DELETE /v1/farmers/me/learning/groups/:id/leave
farmerLearningRouter.delete(
  '/learning/groups/:id/leave',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.leaveGroup(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/farmers/me/learning/groups/:id/posts
farmerLearningRouter.get(
  '/learning/groups/:id/posts',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ params: learningIdParams, query: listGroupPostsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const query = getValidated(req, 'query', listGroupPostsQuery);
    res.json(
      await learningHubService.listGroupPosts(
        { farmerId: scope.farmerId, userId: scope.userId },
        id,
        query,
      ),
    );
  }),
);

// POST /v1/farmers/me/learning/groups/:id/posts
farmerLearningRouter.post(
  '/learning/groups/:id/posts',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: learningIdParams, body: createGroupPostBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const body = getValidated(req, 'body', createGroupPostBody);
    const created = await learningHubService.createGroupPost(scope, id, body);
    res.status(201).json(created);
  }),
);

// DELETE /v1/farmers/me/learning/groups/:id/posts/:postId
farmerLearningRouter.delete(
  '/learning/groups/:id/posts/:postId',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: groupPostParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    await learningHubService.deleteGroupPost(scope, id, postId);
    res.status(204).end();
  }),
);

// GET /v1/farmers/me/learning/groups/:id/posts/:postId/comments
farmerLearningRouter.get(
  '/learning/groups/:id/posts/:postId/comments',
  requireAuth,
  requirePermission('farmer.learning.view'),
  validate({ params: groupPostParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    res.json(
      await learningHubService.listGroupPostComments(
        { farmerId: scope.farmerId, userId: scope.userId },
        id,
        postId,
      ),
    );
  }),
);

// POST /v1/farmers/me/learning/groups/:id/posts/:postId/comments
farmerLearningRouter.post(
  '/learning/groups/:id/posts/:postId/comments',
  requireAuth,
  requirePermission('farmer.learning.participate_own'),
  validate({ params: groupPostParams, body: createGroupPostCommentBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    const body = getValidated(req, 'body', createGroupPostCommentBody);
    const created = await learningHubService.createGroupPostComment(scope, id, postId, body);
    res.status(201).json(created);
  }),
);

// ── Admin Routes (Mounted under /v1/admin) ───────────────────────────────────
export const adminLearningRouter: Router = Router();

// GET /v1/admin/learning-hub (BR-learn-admin)
adminLearningRouter.get(
  '/learning-hub',
  requireAuth,
  requirePermission('farmer.learning.manage'),
  validate({ query: listAdminArticlesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAdminArticlesQuery);
    res.json(await learningHubService.listAdminArticles(query));
  }),
);

// GET /v1/admin/learning-hub/:id (BR-learn-admin)
adminLearningRouter.get(
  '/learning-hub/:id',
  requireAuth,
  requirePermission('farmer.learning.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getAdminArticle(id));
  }),
);

// GET /v1/admin/learning/articles
adminLearningRouter.get(
  '/learning/articles',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ query: listAdminArticlesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAdminArticlesQuery);
    res.json(await learningHubService.listAdminArticles(query));
  }),
);

// GET /v1/admin/learning/articles/:id
adminLearningRouter.get(
  '/learning/articles/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getAdminArticle(id));
  }),
);

// POST /v1/admin/learning/articles
adminLearningRouter.post(
  '/learning/articles',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ body: createArticleBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createArticleBody);
    const created = await learningHubService.createArticle(scope, body);
    res.status(201).json(created);
  }),
);

// PATCH /v1/admin/learning/articles/:id
adminLearningRouter.patch(
  '/learning/articles/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, body: updateArticleBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const patch = getValidated(req, 'body', updateArticleBody);
    res.json(await learningHubService.updateArticle(scope, id, patch));
  }),
);

// DELETE /v1/admin/learning/articles/:id
adminLearningRouter.delete(
  '/learning/articles/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.deleteArticle(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/admin/learning/videos
adminLearningRouter.get(
  '/learning/videos',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ query: listAdminVideosQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAdminVideosQuery);
    res.json(await learningHubService.listAdminVideos(query));
  }),
);

// GET /v1/admin/learning/videos/:id
adminLearningRouter.get(
  '/learning/videos/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getAdminVideo(id));
  }),
);

// POST /v1/admin/learning/videos
adminLearningRouter.post(
  '/learning/videos',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ body: createVideoBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createVideoBody);
    const created = await learningHubService.createVideo(scope, body);
    res.status(201).json(created);
  }),
);

// PATCH /v1/admin/learning/videos/:id
adminLearningRouter.patch(
  '/learning/videos/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, body: updateVideoBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const patch = getValidated(req, 'body', updateVideoBody);
    res.json(await learningHubService.updateVideo(scope, id, patch));
  }),
);

// DELETE /v1/admin/learning/videos/:id
adminLearningRouter.delete(
  '/learning/videos/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.deleteVideo(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/admin/learning/trainings
adminLearningRouter.get(
  '/learning/trainings',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ query: listAdminTrainingsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAdminTrainingsQuery);
    res.json(await learningHubService.listAdminTrainings(query));
  }),
);

// GET /v1/admin/learning/trainings/:id
adminLearningRouter.get(
  '/learning/trainings/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getAdminTraining(id));
  }),
);

// POST /v1/admin/learning/trainings
adminLearningRouter.post(
  '/learning/trainings',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ body: createTrainingBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createTrainingBody);
    const created = await learningHubService.createTraining(scope, body);
    res.status(201).json(created);
  }),
);

// PATCH /v1/admin/learning/trainings/:id
adminLearningRouter.patch(
  '/learning/trainings/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, body: updateTrainingBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const patch = getValidated(req, 'body', updateTrainingBody);
    res.json(await learningHubService.updateTraining(scope, id, patch));
  }),
);

// DELETE /v1/admin/learning/trainings/:id
adminLearningRouter.delete(
  '/learning/trainings/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.deleteTraining(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/admin/learning/groups
adminLearningRouter.get(
  '/learning/groups',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ query: listAdminGroupsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listAdminGroupsQuery);
    res.json(await learningHubService.listAdminGroups(query));
  }),
);

// GET /v1/admin/learning/groups/:id
adminLearningRouter.get(
  '/learning/groups/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.getAdminGroup(id));
  }),
);

// POST /v1/admin/learning/groups
adminLearningRouter.post(
  '/learning/groups',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ body: createGroupBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createGroupBody);
    const created = await learningHubService.createGroup(scope, body);
    res.status(201).json(created);
  }),
);

// PATCH /v1/admin/learning/groups/:id
adminLearningRouter.patch(
  '/learning/groups/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, body: updateGroupBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const patch = getValidated(req, 'body', updateGroupBody);
    res.json(await learningHubService.updateGroup(scope, id, patch));
  }),
);

// POST /v1/admin/learning/groups/:id/archive
adminLearningRouter.post(
  '/learning/groups/:id/archive',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    res.json(await learningHubService.archiveGroup(scope, id));
  }),
);

// DELETE /v1/admin/learning/groups/:id
adminLearningRouter.delete(
  '/learning/groups/:id',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    await learningHubService.deleteGroup(scope, id);
    res.status(204).end();
  }),
);

// GET /v1/admin/learning/groups/:id/posts
adminLearningRouter.get(
  '/learning/groups/:id/posts',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, query: listGroupPostsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const query = getValidated(req, 'query', listGroupPostsQuery);
    res.json(await learningHubService.listGroupPosts({ userId: scope.userId }, id, query));
  }),
);

// POST /v1/admin/learning/groups/:id/posts
adminLearningRouter.post(
  '/learning/groups/:id/posts',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningIdParams, body: createGroupPostBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', learningIdParams);
    const body = getValidated(req, 'body', createGroupPostBody);
    const created = await learningHubService.createAdminGroupPost(scope, id, body);
    res.status(201).json(created);
  }),
);

// DELETE /v1/admin/learning/groups/:id/posts/:postId
adminLearningRouter.delete(
  '/learning/groups/:id/posts/:postId',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: groupPostParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    await learningHubService.deleteAdminGroupPost(scope, id, postId);
    res.status(204).end();
  }),
);

// GET /v1/admin/learning/groups/:id/posts/:postId/comments
adminLearningRouter.get(
  '/learning/groups/:id/posts/:postId/comments',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: groupPostParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    res.json(await learningHubService.listGroupPostComments({ userId: scope.userId }, id, postId));
  }),
);

// POST /v1/admin/learning/groups/:id/posts/:postId/comments
adminLearningRouter.post(
  '/learning/groups/:id/posts/:postId/comments',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: groupPostParams, body: createGroupPostCommentBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id, postId } = getValidated(req, 'params', groupPostParams);
    const body = getValidated(req, 'body', createGroupPostCommentBody);
    const created = await learningHubService.createAdminGroupPostComment(scope, id, postId, body);
    res.status(201).json(created);
  }),
);

// ── Content Review Workflow (BR-59t) ──────────────────────────────────────────

// POST /v1/admin/learning/:type/:id/submit-review
adminLearningRouter.post(
  '/learning/:type/:id/submit-review',
  requireAuth,
  requirePermission('learning.admin.manage'),
  validate({ params: learningTypeParams, body: submitReviewBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { type, id } = getValidated(req, 'params', learningTypeParams);
    const body = getValidated(req, 'body', submitReviewBody);
    res.json(await learningHubService.submitReview(scope, type, id, body));
  }),
);

// POST /v1/admin/learning/:type/:id/review
adminLearningRouter.post(
  '/learning/:type/:id/review',
  requireAuth,
  requirePermission('learning.content.review'),
  validate({ params: learningTypeParams, body: reviewContentBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { type, id } = getValidated(req, 'params', learningTypeParams);
    const body = getValidated(req, 'body', reviewContentBody);
    res.json(await learningHubService.reviewContent(scope, type, id, body));
  }),
);
