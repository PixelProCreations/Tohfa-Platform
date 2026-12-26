/**
 * Farmers' pest incidents as an admin sees them (docs/openapi.yaml tag Pest Management, BR-223):
 *   GET /admin/pest-incidents                 farmer.pest.review   (cursor-paged; the server scopes it to the admin's zones)
 *   GET /admin/pest-incidents/{detectionId}   farmer.pest.review
 */
import type { Page } from '../../../shell/api/pagination';
import { adminGet } from './http';

export type PestIncidentStatus = 'Ongoing' | 'Resolved' | 'Recurring';
export type PestIncidentSeverity = 'High' | 'Medium' | 'Low';

export interface PestIncidentDto {
  id: string;
  pestName: string;
  scientificName: string | null;
  cropLabel: string | null;
  severity: PestIncidentSeverity;
  status: PestIncidentStatus;
  /** YYYY-MM-DD. */
  detectedOn: string;
  notes: string | null;
  photoUploadId: string | null;
  resolvedAt: string | null;
  createdAt: string;
  farmName: string;
  plotName: string;
  tohfaFarmerId: string;
  farmerName: string;
  zoneName: string | null;
  adminRecommendedTreatment: string | null;
  adminReviewNote: string | null;
  reviewedAt: string | null;
}

export interface PestIncidentDetailDto extends PestIncidentDto {
  treatmentLogs: { id: string; treatment: string; appliedOn: string }[];
}

export interface PestIncidentsPage extends Page<PestIncidentDto> {
  summary: { total: number; ongoing: number; recurring: number; resolved: number };
}

export interface ListPestIncidentsParams {
  status?: PestIncidentStatus | undefined;
  severity?: PestIncidentSeverity | undefined;
  q?: string | undefined;
  cursor?: string | undefined;
}

export function listPestIncidents(params: ListPestIncidentsParams, signal?: AbortSignal): Promise<PestIncidentsPage> {
  return adminGet<PestIncidentsPage>('/admin/pest-incidents', { ...params }, signal);
}

export function getPestIncident(id: string, signal?: AbortSignal): Promise<PestIncidentDetailDto> {
  return adminGet<PestIncidentDetailDto>(`/admin/pest-incidents/${encodeURIComponent(id)}`, undefined, signal);
}
