import { Router } from 'express';
import { requireAuth } from '../../auth/requireAuth.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope } from '../../rbac/requirePermission.js';
import { createInputBody, createInputSuggestionBody, inputIdParams, listInputsQuery, updateInputBody } from './inputs.schema.js';
import { inputsService } from './inputs.service.js';

export const adminInputsRouter: Router = Router();
export const inputsRouter: Router = Router();

// Admin routes (/v1/admin/inputs)
adminInputsRouter.get(
  '/',
  requireAuth,
  requirePermission('inputs.catalog.view'),
  validate({ query: listInputsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listInputsQuery);
    res.json(await inputsService.listAdmin(query));
  }),
);

// BR-312: registered BEFORE '/:id', otherwise "summary" reaches the uuid validator and fails as a 422.
adminInputsRouter.get(
  '/summary',
  requireAuth,
  requirePermission('inputs.catalog.view'),
  asyncHandler(async (_req, res) => {
    res.json(await inputsService.summaryAdmin());
  }),
);

adminInputsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('inputs.catalog.view'),
  validate({ params: inputIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', inputIdParams);
    res.json(await inputsService.getAdmin(id));
  }),
);

adminInputsRouter.post(
  '/',
  requireAuth,
  requirePermission('inputs.catalog.manage'),
  validate({ body: createInputBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createInputBody);
    res.status(201).json(await inputsService.create(scope, body));
  }),
);

adminInputsRouter.patch(
  '/:id',
  requireAuth,
  requirePermission('inputs.catalog.manage'),
  validate({ params: inputIdParams, body: updateInputBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', inputIdParams);
    const body = getValidated(req, 'body', updateInputBody);
    res.json(await inputsService.update(scope, id, body));
  }),
);

adminInputsRouter.delete(
  '/:id',
  requireAuth,
  requirePermission('inputs.catalog.manage'),
  validate({ params: inputIdParams }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const { id } = getValidated(req, 'params', inputIdParams);
    await inputsService.remove(scope, id);
    res.status(204).end();
  }),
);

// Farmer / app read routes (/v1/inputs — APPROVED only, through the PublicInput allow-list, BR-304)
inputsRouter.get(
  '/',
  requireAuth,
  requirePermission('inputs.catalog.view'),
  validate({ query: listInputsQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listInputsQuery);
    res.json(await inputsService.listPublic(query));
  }),
);

// BR-305: a farmer's requests for a missing input. Registered BEFORE '/:id', otherwise
// GET /suggestions would reach the uuid validator of the detail route and fail as a 422.
inputsRouter.post(
  '/suggestions',
  requireAuth,
  requirePermission('inputs.catalog.suggest'),
  validate({ body: createInputSuggestionBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createInputSuggestionBody);
    res.status(201).json(await inputsService.suggest(scope, body));
  }),
);

inputsRouter.get(
  '/suggestions',
  requireAuth,
  requirePermission('inputs.catalog.suggest'),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    res.json(await inputsService.listSuggestions(scope));
  }),
);

inputsRouter.get(
  '/:id',
  requireAuth,
  requirePermission('inputs.catalog.view'),
  validate({ params: inputIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', inputIdParams);
    res.json(await inputsService.getPublic(id));
  }),
);
