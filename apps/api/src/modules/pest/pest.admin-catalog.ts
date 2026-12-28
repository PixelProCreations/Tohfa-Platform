/**
 * pest.admin-catalog — wiring only, for the admin reference tools.
 *
 *   adminPestLibraryRouter       -> /v1/admin/pest-library       (BR-308)
 *   adminTreatmentGuidesRouter   -> /v1/admin/treatment-guides   (BR-309)
 *   adminWeatherRiskNotesRouter  -> /v1/admin/weather-risk-notes (BR-310)
 *
 * Reads use `pest.library.view`, writes `pest.library.manage`. The weather
 * notes list is on `pest.library.manage` too: it shows admin user ids and
 * retired notes, and `pest.library.view` is also granted to farmers and
 * warehouse admins, who read notes through /v1/weather-risk-notes instead.
 *
 * Middleware order is fixed: requireAuth -> requirePermission -> validate ->
 * asyncHandler. Rules live in pest.admin-catalog.service.ts, SQL in
 * pest.admin-catalog.repo.ts, schemas in pest.admin-catalog.schema.ts (they are
 * re-exported here so existing imports of this file keep working).
 */
import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { pestAdminCatalogService } from './pest.admin-catalog.service.js';
import {
  adminListPestLibraryQuery,
  createAdminPestBody,
  createTreatmentGuideBody,
  createWeatherRiskNoteBody,
  listTreatmentGuidesQuery,
  pestIdParams,
  treatmentGuideIdParams,
  updateAdminPestBody,
  updateTreatmentGuideBody,
  updateWeatherRiskNoteBody,
  weatherRiskNoteIdParams,
} from './pest.admin-catalog.schema.js';

export {
  adminListPestLibraryQuery,
  createAdminPestBody,
  createTreatmentGuideBody,
  listTreatmentGuidesQuery,
  pestIdParams,
  pestSummaryResponse,
  treatmentMethods,
} from './pest.admin-catalog.schema.js';
export type { AdminTreatmentGuide as TreatmentGuideView } from './pest.admin-catalog.repo.js';

const VIEW = 'pest.library.view';
const MANAGE = 'pest.library.manage';

// ---------------------------------------------------------------------------
// /v1/admin/pest-library (BR-308)
// ---------------------------------------------------------------------------

export const adminPestLibraryRouter: Router = Router();

adminPestLibraryRouter.get(
  '/',
  requireAuth,
  requirePermission(VIEW),
  validate({ query: adminListPestLibraryQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', adminListPestLibraryQuery);
    res.json(await pestAdminCatalogService.listPests(query));
  }),
);

// BR-312: registered BEFORE '/:id', otherwise "summary" reaches the uuid validator and fails as a 422.
adminPestLibraryRouter.get(
  '/summary',
  requireAuth,
  requirePermission(VIEW),
  asyncHandler(async (_req, res) => {
    res.json(await pestAdminCatalogService.summary());
  }),
);

adminPestLibraryRouter.get(
  '/:id',
  requireAuth,
  requirePermission(VIEW),
  validate({ params: pestIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', pestIdParams);
    res.json(await pestAdminCatalogService.getPest(id));
  }),
);

adminPestLibraryRouter.post(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ body: createAdminPestBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createAdminPestBody);
    res.status(201).json(await pestAdminCatalogService.createPest(scope, body));
  }),
);

adminPestLibraryRouter.patch(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: pestIdParams, body: updateAdminPestBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', pestIdParams);
    const body = getValidated(req, 'body', updateAdminPestBody);
    res.json(await pestAdminCatalogService.updatePest(scope, id, body));
  }),
);

// ---------------------------------------------------------------------------
// /v1/admin/treatment-guides (BR-309)
// ---------------------------------------------------------------------------

export const adminTreatmentGuidesRouter: Router = Router();

adminTreatmentGuidesRouter.get(
  '/',
  requireAuth,
  requirePermission(VIEW),
  validate({ query: listTreatmentGuidesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listTreatmentGuidesQuery);
    res.json(await pestAdminCatalogService.listGuides(query));
  }),
);

adminTreatmentGuidesRouter.post(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ body: createTreatmentGuideBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createTreatmentGuideBody);
    res.status(201).json(await pestAdminCatalogService.createGuide(scope, body));
  }),
);

adminTreatmentGuidesRouter.patch(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: treatmentGuideIdParams, body: updateTreatmentGuideBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', treatmentGuideIdParams);
    const body = getValidated(req, 'body', updateTreatmentGuideBody);
    res.json(await pestAdminCatalogService.updateGuide(scope, id, body));
  }),
);

// ---------------------------------------------------------------------------
// /v1/admin/weather-risk-notes (BR-310)
// ---------------------------------------------------------------------------

export const adminWeatherRiskNotesRouter: Router = Router();

adminWeatherRiskNotesRouter.get(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  asyncHandler(async (_req, res) => {
    res.json(await pestAdminCatalogService.listWeatherNotes());
  }),
);

adminWeatherRiskNotesRouter.post(
  '/',
  requireAuth,
  requirePermission(MANAGE),
  validate({ body: createWeatherRiskNoteBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createWeatherRiskNoteBody);
    res.status(201).json(await pestAdminCatalogService.createWeatherNote(scope, body));
  }),
);

adminWeatherRiskNotesRouter.patch(
  '/:id',
  requireAuth,
  requirePermission(MANAGE),
  validate({ params: weatherRiskNoteIdParams, body: updateWeatherRiskNoteBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', weatherRiskNoteIdParams);
    const body = getValidated(req, 'body', updateWeatherRiskNoteBody);
    res.json(await pestAdminCatalogService.updateWeatherNote(scope, id, body));
  }),
);
