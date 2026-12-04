import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../../audit/auditLog.js';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import { pestService } from './pest.service.js';

export const pestIdParams = z.object({ id: z.string().uuid('id must be a UUID') }).strict();

export const adminListPestLibraryQuery = z
  .object({
    category: z.string().trim().min(1).max(80).optional(),
    cropId: z.string().uuid().optional(),
    search: z.string().trim().min(1).max(120).optional(),
    cursor: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const createAdminPestBody = z
  .object({
    name: z.string().trim().min(2).max(160),
    scientificName: z.string().trim().min(1).max(200).optional(),
    category: z.string().trim().min(1).max(80),
    riskLevel: z.string().trim().min(1).max(40).default('Medium'),
    crops: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
    season: z.string().trim().min(1).max(80).optional(),
    symptoms: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    organicTreatments: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    prevention: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    recommendedTreatment: z.string().trim().min(1).max(500).optional(),
    intervalDays: z.number().int().min(0).max(365).optional(),
    phiDays: z.number().int().min(0).max(365).optional(),
  })
  .strict();

export const treatmentMethods = [
  'organic',
  'chemical',
  'biological',
  'cultural',
  'preventive',
  'curative',
  'integrated_pest_management',
  'nutritional',
  'organic_treatment',
] as const;

export const listTreatmentGuidesQuery = z
  .object({
    pestId: z.string().uuid().optional(),
    cropId: z.string().uuid().optional(),
    method: z.enum(treatmentMethods).optional(),
    cursor: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const createTreatmentGuideBody = z
  .object({
    pestId: z.string().uuid().optional(),
    cropId: z.string().uuid().optional(),
    cropName: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(2).max(200),
    method: z.enum(treatmentMethods),
    summary: z.string().trim().min(3).max(2000),
    dosage: z.string().trim().min(1).max(200).optional(),
    applicationSteps: z.array(z.string().trim().min(1).max(500)).max(25).default([]),
    phiDays: z.number().int().min(0).max(365).optional(),
    safetyNotes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export interface TreatmentGuideView {
  id: string;
  pestId: string | null;
  cropId: string | null;
  cropName: string | null;
  title: string;
  method: string;
  summary: string;
  dosage: string | null;
  applicationSteps: string[];
  phiDays: number | null;
  safetyNotes: string | null;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
}

interface PestRow {
  id: string;
  name: string;
  scientific_name: string | null;
  category: string;
  risk_level: string;
  crops: string[] | null;
  season: string | null;
  symptoms: string[] | null;
  organic_treatments: string[] | null;
  prevention: string[] | null;
  recommended_treatment: string | null;
  interval_days: number | null;
  phi_days: number | null;
  created_at: Date;
}

interface GuideRow {
  id: string;
  pest_library_id: string | null;
  crop_id: string | null;
  crop_name: string | null;
  title: string;
  method: string;
  summary: string;
  dosage: string | null;
  application_steps: unknown;
  phi_days: number | null;
  safety_notes: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: Date;
}

function mapPest(r: PestRow) {
  return {
    id: r.id,
    name: r.name,
    scientificName: r.scientific_name,
    category: r.category,
    riskLevel: r.risk_level,
    crops: r.crops ?? [],
    season: r.season,
    symptoms: r.symptoms ?? [],
    organicTreatments: r.organic_treatments ?? [],
    prevention: r.prevention ?? [],
    recommendedTreatment: r.recommended_treatment,
    intervalDays: r.interval_days,
    phiDays: r.phi_days,
    createdAt: r.created_at.toISOString(),
  };
}

function mapGuide(r: GuideRow): TreatmentGuideView {
  return {
    id: r.id,
    pestId: r.pest_library_id,
    cropId: r.crop_id,
    cropName: r.crop_name,
    title: r.title,
    method: r.method,
    summary: r.summary,
    dosage: r.dosage,
    applicationSteps: Array.isArray(r.application_steps)
      ? r.application_steps.filter((s): s is string => typeof s === 'string')
      : [],
    phiDays: r.phi_days,
    safetyNotes: r.safety_notes,
    isActive: r.is_active,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
  };
}

export async function listAdminPests(
  db: Executor,
  query: z.infer<typeof adminListPestLibraryQuery>,
) {
  const params: unknown[] = [];
  const conds: string[] = [];

  if (query.category !== undefined) {
    params.push(query.category.toLowerCase());
    conds.push(`lower(pl.category) = $${params.length}`);
  }
  if (query.search !== undefined) {
    params.push(`%${query.search}%`);
    conds.push(`(pl.name ILIKE $${params.length} OR pl.scientific_name ILIKE $${params.length})`);
  }
  if (query.cropId !== undefined) {
    params.push(query.cropId);
    conds.push(
      `EXISTS (SELECT 1 FROM crop_master cm WHERE cm.id = $${params.length}::uuid AND cm.name = ANY(pl.crops))`,
    );
  }
  if (query.cursor !== undefined) {
    params.push(query.cursor);
    conds.push(`pl.id > $${params.length}::uuid`);
  }

  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  params.push(query.limit + 1);

  const res = await db.query<PestRow>(
    `SELECT * FROM pest_library pl ${whereSql} ORDER BY pl.id ASC LIMIT $${params.length}`,
    params,
  );
  const hasMore = res.rows.length > query.limit;
  const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
  return {
    items: rows.map(mapPest),
    page: {
      nextCursor: hasMore && rows.length > 0 ? rows[rows.length - 1]!.id : null,
      hasMore,
    },
  };
}

export async function createAdminPest(
  scope: ResolvedScope,
  body: z.infer<typeof createAdminPestBody>,
) {
  return withTransaction(async (tx) => {
    const dup = await tx.query<{ id: string }>(
      `SELECT id FROM pest_library WHERE lower(name) = lower($1) LIMIT 1`,
      [body.name],
    );
    if (dup.rows[0]) {
      throw new AppError('CONFLICT', { detail: `Pest entry "${body.name}" already exists.` });
    }

    const res = await tx.query<PestRow>(
      `INSERT INTO pest_library (
         name, scientific_name, category, risk_level, crops, season,
         symptoms, organic_treatments, prevention, recommended_treatment, interval_days, phi_days
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        body.name,
        body.scientificName ?? null,
        body.category,
        body.riskLevel,
        body.crops,
        body.season ?? null,
        body.symptoms,
        body.organicTreatments,
        body.prevention,
        body.recommendedTreatment ?? null,
        body.intervalDays ?? null,
        body.phiDays ?? null,
      ],
    );
    const created = mapPest(res.rows[0]!);
    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'pest.library.manage',
      entityType: 'pest_library',
      entityId: created.id,
      after: { id: created.id, name: created.name, category: created.category, riskLevel: created.riskLevel },
    });
    return created;
  });
}

export async function listTreatmentGuides(
  db: Executor,
  query: z.infer<typeof listTreatmentGuidesQuery>,
) {
  const params: unknown[] = [];
  const conds: string[] = ['tg.is_active = true'];

  if (query.pestId !== undefined) {
    params.push(query.pestId);
    conds.push(`tg.pest_library_id = $${params.length}::uuid`);
  }
  if (query.cropId !== undefined) {
    params.push(query.cropId);
    conds.push(`tg.crop_id = $${params.length}::uuid`);
  }
  if (query.method !== undefined) {
    params.push(query.method);
    conds.push(`tg.method = $${params.length}`);
  }
  if (query.cursor !== undefined) {
    params.push(query.cursor);
    conds.push(`tg.id > $${params.length}::uuid`);
  }

  params.push(query.limit + 1);
  const res = await db.query<GuideRow>(
    `SELECT * FROM treatment_guides tg WHERE ${conds.join(' AND ')} ORDER BY tg.id ASC LIMIT $${params.length}`,
    params,
  );
  const hasMore = res.rows.length > query.limit;
  const rows = hasMore ? res.rows.slice(0, query.limit) : res.rows;
  return {
    items: rows.map(mapGuide),
    page: {
      nextCursor: hasMore && rows.length > 0 ? rows[rows.length - 1]!.id : null,
      hasMore,
    },
  };
}

export async function createTreatmentGuide(
  scope: ResolvedScope,
  body: z.infer<typeof createTreatmentGuideBody>,
) {
  return withTransaction(async (tx) => {
    const res = await tx.query<GuideRow>(
      `INSERT INTO treatment_guides (
         pest_library_id, crop_id, crop_name, title, method, summary,
         dosage, application_steps, phi_days, safety_notes, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)
       RETURNING *`,
      [
        body.pestId ?? null,
        body.cropId ?? null,
        body.cropName ?? null,
        body.title,
        body.method,
        body.summary,
        body.dosage ?? null,
        JSON.stringify(body.applicationSteps),
        body.phiDays ?? null,
        body.safetyNotes ?? null,
        scope.userId,
      ],
    );
    const created = mapGuide(res.rows[0]!);
    await writeAuditLog(tx, {
      actorId: scope.userId,
      actorRole: scope.roleCode,
      actionCode: 'pest.library.manage',
      entityType: 'treatment_guide',
      entityId: created.id,
      after: { id: created.id, title: created.title, method: created.method, pestId: created.pestId },
    });
    return created;
  });
}

export const adminPestLibraryRouter: Router = Router();
export const adminTreatmentGuidesRouter: Router = Router();

adminPestLibraryRouter.get(
  '/',
  requireAuth,
  requirePermission('pest.library.view'),
  validate({ query: adminListPestLibraryQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', adminListPestLibraryQuery);
    res.json(await listAdminPests(pool, query));
  }),
);

adminPestLibraryRouter.get(
  '/:id',
  requireAuth,
  requirePermission('pest.library.view'),
  validate({ params: pestIdParams }),
  asyncHandler(async (req, res) => {
    const { id } = getValidated(req, 'params', pestIdParams);
    res.json(await pestService.getPestLibraryEntry(id));
  }),
);

adminPestLibraryRouter.post(
  '/',
  requireAuth,
  requirePermission('pest.library.manage'),
  validate({ body: createAdminPestBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createAdminPestBody);
    res.status(201).json(await createAdminPest(scope, body));
  }),
);

adminTreatmentGuidesRouter.get(
  '/',
  requireAuth,
  requirePermission('pest.library.view'),
  validate({ query: listTreatmentGuidesQuery }),
  asyncHandler(async (req, res) => {
    const query = getValidated(req, 'query', listTreatmentGuidesQuery);
    res.json(await listTreatmentGuides(pool, query));
  }),
);

adminTreatmentGuidesRouter.post(
  '/',
  requireAuth,
  requirePermission('pest.library.manage'),
  validate({ body: createTreatmentGuideBody }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const body = getValidated(req, 'body', createTreatmentGuideBody);
    res.status(201).json(await createTreatmentGuide(scope, body));
  }),
);
