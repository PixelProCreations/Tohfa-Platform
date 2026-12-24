/**
 * Generated from the warehouses reference module. See CLAUDE.md.
 *
 * `GET /v1/farmers/me/earnings` (BR-354) takes no input: the farmer id comes from the resolved
 * scope. The response mirrors `FarmerEarningsSummary` in docs/openapi.yaml.
 */
import { z } from 'zod';

const money = z.string().regex(/^-?[0-9]{1,10}(\.[0-9]{1,2})?$/);

export const farmerEarningsSummaryResponse = z
  .object({
    month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/),
    thisMonth: money,
    lastMonth: money,
    percentChange: z.number().nullable(),
    currency: z.literal('INR'),
  })
  .strict();

export type FarmerEarningsSummary = z.infer<typeof farmerEarningsSummaryResponse>;
