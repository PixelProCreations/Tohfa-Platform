/** The paths, query and bodies of the audit requests (docs/openapi.yaml tag Audits). None takes an Idempotency-Key. */
import type { ListAuditsParams } from './audits.types';

export const AUDITS_PATH = '/v1/admin/audits';

export type AuditAction = 'cancel' | 'start' | 'complete' | 'red-flag' | 'clear-red-flag' | 'report';

export function auditPath(id: string, action?: AuditAction): string {
  const base = `${AUDITS_PATH}/${encodeURIComponent(id)}`;
  return action === undefined ? base : `${base}/${action}`;
}

/** `status` is one comma-separated value on the wire. */
export function listAuditsQuery(params: ListAuditsParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query[key] = Array.isArray(value) ? value.join(',') : String(value);
  }
  return query;
}

export function reasonBody(reason: string): { reason: string } {
  return { reason: reason.trim() };
}
