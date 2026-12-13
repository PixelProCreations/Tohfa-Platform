import { z } from 'zod';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import { farmCropStatuses } from '../crops/crops.schema.js';

// Real calendar dates only: the regex alone let 2026-02-30 through to Postgres, which answered 500.
const isoDate = z
  .string()
  .refine(isCalendarDate, { message: 'Must be a real calendar date in YYYY-MM-DD format' });

export const milestoneStatusEnum = z.enum(['PENDING', 'COMPLETED', 'SKIPPED']);
export type MilestoneStatus = z.infer<typeof milestoneStatusEnum>;

export const farmCropIdParams = z
  .object({
    farmCropId: z.string().uuid('farmCropId must be a UUID'),
  })
  .strict();
export type FarmCropIdParams = z.infer<typeof farmCropIdParams>;

export const milestoneIdParams = z
  .object({
    farmCropId: z.string().uuid('farmCropId must be a UUID'),
    id: z.string().uuid('id must be a UUID'),
  })
  .strict();
export type MilestoneIdParams = z.infer<typeof milestoneIdParams>;

export const updateMilestoneBody = z
  .object({
    status: milestoneStatusEnum.optional(),
    completedOn: isoDate.nullable().optional(),
    targetDate: isoDate.nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field must be supplied' });
export type UpdateMilestoneBody = z.infer<typeof updateMilestoneBody>;

export const listTemplatesQuery = z
  .object({
    cropMasterId: z.string().uuid('cropMasterId must be a UUID').optional(),
  })
  .strict();
export type ListTemplatesQuery = z.infer<typeof listTemplatesQuery>;

export const cropMilestoneResponse = z.object({
  id: z.string().uuid(),
  farmerId: z.string().uuid(),
  farmCropId: z.string().uuid(),
  templateId: z.string().uuid().nullable(),
  stageCode: z.string(),
  stageName: z.string(),
  /** BR-264: Tamil stage name copied from the template at initialisation; null when none. */
  stageNameTa: z.string().nullable(),
  sequenceOrder: z.number().int(),
  status: milestoneStatusEnum,
  targetDate: z.string().nullable(),
  completedOn: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
});
export type CropMilestoneResponse = z.infer<typeof cropMilestoneResponse>;

/** BR-254: the crop's status AFTER the call, so the app can refresh the crop without another request. */
const cropStatus = z.enum(farmCropStatuses);

/** PATCH answers the milestone plus the crop's status after the update (BR-254). */
export const cropMilestoneUpdateResponse = cropMilestoneResponse.extend({ cropStatus });
export type CropMilestoneUpdateResponse = z.infer<typeof cropMilestoneUpdateResponse>;

export const cropMilestonesListResponse = z.object({
  items: z.array(cropMilestoneResponse),
  totalCount: z.number().int(),
  completedCount: z.number().int(),
  progressPct: z.number(),
  cropStatus,
});
export type CropMilestonesListResponse = z.infer<typeof cropMilestonesListResponse>;

export const cropMilestoneTemplateResponse = z.object({
  id: z.string().uuid(),
  cropMasterId: z.string().uuid().nullable(),
  stageCode: z.string(),
  stageName: z.string(),
  /** BR-264: Tamil stage name; null when none. */
  stageNameTa: z.string().nullable(),
  description: z.string().nullable(),
  sequenceOrder: z.number().int(),
  expectedDaysAfterPlanting: z.number().int().nullable(),
});
export type CropMilestoneTemplateResponse = z.infer<typeof cropMilestoneTemplateResponse>;
