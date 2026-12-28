/** Query strings of the Inputs & Pest calls: absent values are left out (the strict server schemas reject blanks). */
import type { ListAdminInputsQuery } from './inputs-pest.types';

export function listParams(query: object): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query) as [string, unknown][]) {
    if (value !== undefined && value !== null && value !== '') out[key] = String(value);
  }
  return out;
}

export function inputsListParams(query: Omit<ListAdminInputsQuery, 'cursor'>, cursor?: string): Record<string, string> {
  return listParams({ ...query, cursor });
}
