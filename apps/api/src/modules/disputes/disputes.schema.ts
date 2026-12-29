import { z } from 'zod';
import { isCalendarDate } from '../certifications/certifications.schema.js';

export const disputeStatuses = [
  'OPEN',
  'UNDER_MEDIATION',
  'RESOLVED',
  'ESCALATED',
  'DISMISSED',
] as const;
export type DisputeStatus = (typeof disputeStatuses)[number];
export const disputeStatusEnum = z.enum(disputeStatuses);

export const mediationActions = ['start_mediation', 'resolve', 'escalate', 'dismiss'] as const;
export type MediationAction = (typeof mediationActions)[number];

const moneyInput = z
  .string()
  .regex(/^[0-9]{1,10}(\.[0-9]{1,2})?$/, 'Must be a valid decimal Money string');
const isoDate = z
  .string()
  .refine(isCalendarDate, { message: 'Must be YYYY-MM-DD' });

const dateRangeOk = (v: { from?: string | undefined; to?: string | undefined }) =>
  v.from === undefined || v.to === undefined || v.from <= v.to;
const DATE_RANGE_ERR = { message: '"from" must be earlier than or equal to "to"', path: ['to'] };

export const disputeIdParams = z
  .object({ id: z.string().uuid('id must be a UUID') })
  .strict();
export type DisputeIdParams = z.infer<typeof disputeIdParams>;

export const listAdminDisputesQuery = z
  .object({
    status: disputeStatusEnum.optional(),
    farmerId: z.string().uuid().optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(dateRangeOk, DATE_RANGE_ERR);
export type ListAdminDisputesQuery = z.infer<typeof listAdminDisputesQuery>;

export const listFarmerDisputesQuery = z
  .object({
    status: disputeStatusEnum.optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListFarmerDisputesQuery = z.infer<typeof listFarmerDisputesQuery>;

export const createFarmerDisputeBody = z
  .object({
    purchaseOrderId: z.string().uuid().optional(),
    orderId: z.string().uuid().optional(),
    subject: z.string().trim().min(3).max(200),
    description: z.string().trim().min(5).max(2000),
    claimAmount: moneyInput.optional(),
    evidenceUrls: z.array(z.string().trim().min(1).max(1000)).max(10).default([]),
  })
  .strict();
export type CreateFarmerDisputeBody = z.infer<typeof createFarmerDisputeBody>;

export const mediateDisputeBody = z
  .object({
    action: z.enum(mediationActions),
    resolutionSummary: z.string().trim().min(3).max(2000).optional(),
    resolutionAmount: moneyInput.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    // BR-331l: starting mediation decides nothing, so there is nothing to summarise yet.
    if (body.action !== 'start_mediation' && body.resolutionSummary === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resolutionSummary'], message: 'Required for this action' });
    }
    if (body.action !== 'resolve' && body.resolutionAmount !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['resolutionAmount'], message: 'Only allowed when resolving' });
    }
  });
export type MediateDisputeBody = z.infer<typeof mediateDisputeBody>;

export const createDisputeNoteBody = z
  .object({
    note: z.string().trim().min(1).max(2000),
    isInternal: z.boolean().default(true),
  })
  .strict();
export type CreateDisputeNoteBody = z.infer<typeof createDisputeNoteBody>;
