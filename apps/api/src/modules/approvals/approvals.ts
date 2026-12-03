import { Router } from 'express';
import { parseMoney } from '@tohfa/shared-types';
import { z } from 'zod';
import { requireAuth } from '../../auth/requireAuth.js';
import { pool, type Executor } from '../../db/pool.js';
import { asyncHandler } from '../../http/asyncHandler.js';
import { getValidated, validate } from '../../http/validate.js';
import { requirePermission, requireScope, type ResolvedScope } from '../../rbac/requirePermission.js';
import { warehouseScopeFilter } from '../../rbac/warehouseScope.js';

export const approvalTypes = [
  'payout',
  'listing',
  'application',
  'return',
  'expense',
  'document',
] as const;
export type ApprovalType = (typeof approvalTypes)[number];

export const listApprovalsQuery = z
  .object({
    types: z
      .string()
      .transform((raw) =>
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(approvalTypes)).min(1))
      .optional(),
    status: z.enum(['pending', 'all']).default('pending'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type ListApprovalsQuery = z.infer<typeof listApprovalsQuery>;

export interface ApprovalInboxItem {
  type: ApprovalType;
  id: string;
  title: string;
  status: string;
  submittedBy: string | null;
  submittedAt: string;
  amount?: string | null;
}

export interface ApprovalsInboxResponse {
  items: ApprovalInboxItem[];
  totals: Record<ApprovalType, number>;
}

interface RawApprovalRow {
  type: ApprovalType;
  id: string;
  title: string;
  status: string;
  submitted_by: string | null;
  submitted_at: Date;
  amount: string | null;
}

export async function getApprovalsInbox(
  db: Executor,
  scope: ResolvedScope,
  query: ListApprovalsQuery,
): Promise<ApprovalsInboxResponse> {
  const selectedTypes = new Set<ApprovalType>(query.types ?? approvalTypes);
  const onlyPending = query.status === 'pending';

  const listingWh = warehouseScopeFilter(scope, 'z.warehouse_id', 1);
  const returnWh = warehouseScopeFilter(scope, 'o.warehouse_id', 1);
  const expenseWh = warehouseScopeFilter(scope, 'e.warehouse_id', 1);

  const [payoutsRes, listingsRes, appsRes, returnsRes, expensesRes, docsRes] = await Promise.all([
    selectedTypes.has('payout')
      ? db.query<RawApprovalRow>(
          `SELECT 'payout'::text AS type,
                  p.id,
                  'Payout ' || p.payout_number AS title,
                  p.status::text AS status,
                  u.full_name AS submitted_by,
                  p.created_at AS submitted_at,
                  p.amount::text AS amount
             FROM payouts p
             LEFT JOIN farmers f ON f.id = p.farmer_id
             LEFT JOIN users u ON u.id = f.user_id
            WHERE ${onlyPending ? `p.status IN ('REQUESTED', 'PENDING_APPROVAL')` : 'TRUE'}
         ORDER BY p.created_at DESC
            LIMIT $1`,
          [query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),

    selectedTypes.has('listing')
      ? db.query<RawApprovalRow>(
          `SELECT 'listing'::text AS type,
                  l.id,
                  l.listing_number || ' — ' || cm.name AS title,
                  l.status::text AS status,
                  u.full_name AS submitted_by,
                  l.created_at AS submitted_at,
                  NULL::text AS amount
             FROM produce_listings l
             JOIN crop_master cm ON cm.id = l.crop_id
             LEFT JOIN farmers f ON f.id = l.farmer_id
             LEFT JOIN zones z ON z.id = f.zone_id
             LEFT JOIN users u ON u.id = f.user_id
            WHERE l.deleted_at IS NULL
              AND ${listingWh.sql}
              AND ${onlyPending ? `l.status = 'PENDING_APPROVAL'` : 'TRUE'}
         ORDER BY l.created_at DESC
            LIMIT $${listingWh.params.length + 1}`,
          [...listingWh.params, query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),

    selectedTypes.has('application')
      ? db.query<RawApprovalRow>(
          `SELECT 'application'::text AS type,
                  fa.id,
                  'Farmer application — ' || fa.full_name AS title,
                  fa.status::text AS status,
                  fa.full_name AS submitted_by,
                  COALESCE(fa.submitted_at, fa.created_at) AS submitted_at,
                  NULL::text AS amount
             FROM farmer_applications fa
            WHERE fa.deleted_at IS NULL
              AND ${
                onlyPending
                  ? `fa.status IN ('SUBMITTED', 'DOCS_REVIEW', 'FARM_VERIFICATION', 'AUDIT', 'INFO_REQUESTED') AND fa.is_draft = false`
                  : 'fa.is_draft = false'
              }
         ORDER BY submitted_at DESC
            LIMIT $1`,
          [query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),

    selectedTypes.has('return')
      ? db.query<RawApprovalRow>(
          `SELECT 'return'::text AS type,
                  r.id,
                  'Return for ' || o.order_number AS title,
                  r.status::text AS status,
                  u.full_name AS submitted_by,
                  r.created_at AS submitted_at,
                  NULL::text AS amount
             FROM return_requests r
             JOIN orders o ON o.id = r.order_id
             LEFT JOIN customers c ON c.id = r.customer_id
             LEFT JOIN users u ON u.id = c.user_id
            WHERE ${returnWh.sql}
              AND ${onlyPending ? `r.status IN ('PENDING', 'INSPECTED')` : 'TRUE'}
         ORDER BY r.created_at DESC
            LIMIT $${returnWh.params.length + 1}`,
          [...returnWh.params, query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),

    selectedTypes.has('expense')
      ? db.query<RawApprovalRow>(
          `SELECT 'expense'::text AS type,
                  e.id,
                  'Expense: ' || e.category AS title,
                  e.status AS status,
                  u.full_name AS submitted_by,
                  e.created_at AS submitted_at,
                  e.amount::text AS amount
             FROM expenses e
             LEFT JOIN users u ON u.id = e.recorded_by
            WHERE e.deleted_at IS NULL
              AND ${expenseWh.sql}
              AND ${onlyPending ? `e.status = 'RECORDED'` : 'TRUE'}
         ORDER BY e.created_at DESC
            LIMIT $${expenseWh.params.length + 1}`,
          [...expenseWh.params, query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),

    selectedTypes.has('document')
      ? db.query<RawApprovalRow>(
          `SELECT 'document'::text AS type,
                  fd.id,
                  'Document: ' || fd.doc_type AS title,
                  fd.verification_status::text AS status,
                  u.full_name AS submitted_by,
                  fd.created_at AS submitted_at,
                  NULL::text AS amount
             FROM farmer_documents fd
             LEFT JOIN farmers f ON f.id = fd.farmer_id
             LEFT JOIN users u ON u.id = f.user_id
            WHERE fd.deleted_at IS NULL
              AND ${onlyPending ? `fd.verification_status = 'UNVERIFIED'` : 'TRUE'}
         ORDER BY fd.created_at DESC
            LIMIT $1`,
          [query.limit],
        )
      : Promise.resolve({ rows: [] as RawApprovalRow[] }),
  ]);

  const totals: Record<ApprovalType, number> = {
    payout: payoutsRes.rows.length,
    listing: listingsRes.rows.length,
    application: appsRes.rows.length,
    return: returnsRes.rows.length,
    expense: expensesRes.rows.length,
    document: docsRes.rows.length,
  };

  const merged = [
    ...payoutsRes.rows,
    ...listingsRes.rows,
    ...appsRes.rows,
    ...returnsRes.rows,
    ...expensesRes.rows,
    ...docsRes.rows,
  ]
    .sort((a, b) => b.submitted_at.getTime() - a.submitted_at.getTime())
    .slice(0, query.limit)
    .map(
      (r): ApprovalInboxItem => ({
        type: r.type,
        id: r.id,
        title: r.title,
        status: r.status,
        submittedBy: r.submitted_by,
        submittedAt: r.submitted_at.toISOString(),
        ...(r.amount !== null ? { amount: parseMoney(r.amount) } : {}),
      }),
    );

  return { items: merged, totals };
}

export const adminApprovalsRouter: Router = Router();

adminApprovalsRouter.get(
  '/',
  requireAuth,
  requirePermission('admin.approvals.view'),
  validate({ query: listApprovalsQuery }),
  asyncHandler(async (req, res) => {
    const scope = requireScope(req.scope);
    const query = getValidated(req, 'query', listApprovalsQuery);
    res.json(await getApprovalsInbox(pool, scope, query));
  }),
);
