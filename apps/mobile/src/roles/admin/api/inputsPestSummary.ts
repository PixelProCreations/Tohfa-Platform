/**
 * Admin Inputs & Pest Management home summary (BR-312; docs/openapi.yaml `InputsSummary`,
 * `PestLibrarySummary`):
 *   GET /v1/admin/inputs/summary             inputs.catalog.view
 *   GET /v1/admin/pest-library/summary       pest.library.view
 *
 * Exact integer counts and the latest rows, computed on the server, so the home never counts
 * client-side from a limited page. No UI imports.
 */
import type { InputStatus } from './inputs';
import { adminGet } from './http';

export interface InputsSummaryRecentDto {
  id: string;
  code: string;
  name: string;
  status: InputStatus;
  updatedAt: string;
}

export interface InputsSummaryDto {
  total: number;
  approved: number;
  pending: number;
  /** INACTIVE only: an input has no expiry date, so nothing is inferred from time. */
  inactive: number;
  /** The two most recently changed rows, newest first. */
  recent: InputsSummaryRecentDto[];
  /** The newest PENDING row (a farmer request), or null when none waits. */
  latestPending: { id: string; name: string; createdAt: string } | null;
}

export interface PestSummaryRecentDto {
  id: string;
  name: string;
  category: string;
  riskLevel: string;
  cropCount: number;
  updatedAt: string;
}

export interface PestLibrarySummaryDto {
  /** Active pest library entries. */
  pests: number;
  /** Active treatment guides. */
  guides: number;
  recentPests: PestSummaryRecentDto[];
}

export function getAdminInputsSummary(signal?: AbortSignal): Promise<InputsSummaryDto> {
  return adminGet<InputsSummaryDto>('/v1/admin/inputs/summary', undefined, signal);
}

export function getAdminPestLibrarySummary(signal?: AbortSignal): Promise<PestLibrarySummaryDto> {
  return adminGet<PestLibrarySummaryDto>('/v1/admin/pest-library/summary', undefined, signal);
}
