/**
 * Farm Diary — admin taxonomy management (BR-45). Mounted at /v1/admin/diary.
 *
 * Middleware order is FIXED: requireAuth -> requirePermission -> validate ->
 * asyncHandler(handler). `admin.diary_taxonomy.manage` is granted only to
 * SUPER_ADMIN/TOHFA_ADMIN in docs/rbac.json, so FARMER/CUSTOMER are rejected
 * with 403 by requirePermission before any handler runs (BR-45a). The audit
 * row for every mutation is written by the service inside the same
 * transaction (BR-45c).
 *
 * Shares farm-diary.schema.ts / farm-diary.service.ts / farm-diary.repo.ts
 * with the farmer-facing router.
 */
import { Router } from 'express';
import { requireActor, requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, resolveScope } from '../../rbac/requirePermission.js';
import {
  adminFarmerDiaryParams,
  adminFarmerEntryParams,
  categoryKeyForSubParams,
  categoryKeyParams,
  createDiaryActivitiesBody,
  createDiaryCategoryBody,
  createDiaryEntryBody,
  createDiarySubActivityBody,
  listDiaryEntriesQuery,
  subActivityKeyParams,
  updateDiaryCategoryBody,
  updateDiaryEntryBody,
  updateDiarySubActivityBody,
} from './farm-diary.schema.js';
import { adminFarmerDiaryService, diaryTaxonomyAdminService } from './farm-diary.service.js';

export const adminDiaryTaxonomyRouter: Router = Router();
export const adminFarmerDiaryRouter: Router = Router();

// GET /v1/admin/farmers/:farmerId/diary — zone-scoped read-only farmer diary (BR-228)
adminFarmerDiaryRouter.get(
  '/:farmerId/diary',
  requireAuth,
  requirePermission('farmer.profile.view_all'),
  validate({ params: adminFarmerDiaryParams, query: listDiaryEntriesQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const canListenVoiceNote = resolveScope(requireActor(req.actor), 'farmer.diary.voice_note.listen') !== null;
    const { farmerId } = getValidated(req, 'params', adminFarmerDiaryParams);
    const query = getValidated(req, 'query', listDiaryEntriesQuery);
    res.json(await adminFarmerDiaryService.listEntries(scope, farmerId, query, { canListenVoiceNote }));
  }),
);

// GET /v1/admin/farmers/:farmerId/diary/entries
adminFarmerDiaryRouter.get(
  '/:farmerId/diary/entries',
  requireAuth,
  requirePermission('farmer.profile.view_all'),
  validate({ params: adminFarmerDiaryParams, query: listDiaryEntriesQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const canListenVoiceNote = resolveScope(requireActor(req.actor), 'farmer.diary.voice_note.listen') !== null;
    const { farmerId } = getValidated(req, 'params', adminFarmerDiaryParams);
    const query = getValidated(req, 'query', listDiaryEntriesQuery);
    res.json(await adminFarmerDiaryService.listEntries(scope, farmerId, query, { canListenVoiceNote }));
  }),
);

// GET /v1/admin/farmers/:farmerId/diary/entries/:entryId
adminFarmerDiaryRouter.get(
  '/:farmerId/diary/entries/:entryId',
  requireAuth,
  requirePermission('farmer.profile.view_all'),
  validate({ params: adminFarmerEntryParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const canListenVoiceNote = resolveScope(requireActor(req.actor), 'farmer.diary.voice_note.listen') !== null;
    const { farmerId, entryId } = getValidated(req, 'params', adminFarmerEntryParams);
    res.json(await adminFarmerDiaryService.getEntry(scope, farmerId, entryId, { canListenVoiceNote }));
  }),
);

// POST /v1/admin/farmers/:farmerId/diary/entries — create diary entry on behalf (BR-237)
adminFarmerDiaryRouter.post(
  '/:farmerId/diary/entries',
  requireAuth,
  requirePermission('farmer.farm_records.manage'),
  validate({ params: adminFarmerDiaryParams, body: createDiaryEntryBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { farmerId } = getValidated(req, 'params', adminFarmerDiaryParams);
    const body = getValidated(req, 'body', createDiaryEntryBody);
    res.status(201).json(await adminFarmerDiaryService.createEntry(scope, farmerId, body));
  }),
);

// PATCH /v1/admin/farmers/:farmerId/diary/entries/:entryId — edit diary entry on behalf (BR-237)
adminFarmerDiaryRouter.patch(
  '/:farmerId/diary/entries/:entryId',
  requireAuth,
  requirePermission('farmer.farm_records.manage'),
  validate({ params: adminFarmerEntryParams, body: updateDiaryEntryBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const canListenVoiceNote = resolveScope(requireActor(req.actor), 'farmer.diary.voice_note.listen') !== null;
    const { farmerId, entryId } = getValidated(req, 'params', adminFarmerEntryParams);
    const body = getValidated(req, 'body', updateDiaryEntryBody);
    res.json(await adminFarmerDiaryService.updateEntry(scope, farmerId, entryId, body, { canListenVoiceNote }));
  }),
);

// GET /v1/admin/diary/categories
adminDiaryTaxonomyRouter.get(
  '/categories',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.json(await diaryTaxonomyAdminService.listCategories(scope));
  }),
);

// POST /v1/admin/diary/categories
adminDiaryTaxonomyRouter.post(
  '/categories',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  validate({ body: createDiaryCategoryBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createDiaryCategoryBody);
    res.status(201).json(await diaryTaxonomyAdminService.createCategory(scope, body));
  }),
);

// PATCH /v1/admin/diary/categories/:key — includes isActive=false to deactivate
adminDiaryTaxonomyRouter.patch(
  '/categories/:key',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  validate({ params: categoryKeyParams, body: updateDiaryCategoryBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { key } = getValidated(req, 'params', categoryKeyParams);
    const body = getValidated(req, 'body', updateDiaryCategoryBody);
    res.json(await diaryTaxonomyAdminService.updateCategory(scope, key, body));
  }),
);

// POST /v1/admin/diary/categories/:categoryKey/sub-activities
adminDiaryTaxonomyRouter.post(
  '/categories/:categoryKey/sub-activities',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  validate({ params: categoryKeyForSubParams, body: createDiarySubActivityBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { categoryKey } = getValidated(req, 'params', categoryKeyForSubParams);
    const body = getValidated(req, 'body', createDiarySubActivityBody);
    res.status(201).json(await diaryTaxonomyAdminService.createSubActivity(scope, categoryKey, body));
  }),
);

// POST /v1/admin/diary/activities — a category (found or created) and its activities, with
// optional crop links, in one transaction (BR-258)
adminDiaryTaxonomyRouter.post(
  '/activities',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  validate({ body: createDiaryActivitiesBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createDiaryActivitiesBody);
    res.status(201).json(await diaryTaxonomyAdminService.createActivities(scope, body));
  }),
);

// PATCH /v1/admin/diary/sub-activities/:key — includes isActive=false to deactivate
adminDiaryTaxonomyRouter.patch(
  '/sub-activities/:key',
  requireAuth,
  requirePermission('admin.diary_taxonomy.manage'),
  validate({ params: subActivityKeyParams, body: updateDiarySubActivityBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { key } = getValidated(req, 'params', subActivityKeyParams);
    const body = getValidated(req, 'body', updateDiarySubActivityBody);
    res.json(await diaryTaxonomyAdminService.updateSubActivity(scope, key, body));
  }),
);
