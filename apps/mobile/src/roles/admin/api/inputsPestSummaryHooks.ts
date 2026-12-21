/**
 * TanStack Query hooks for the Inputs & Pest Management home (BR-312). Requests live in
 * ./inputsPestSummary.ts. Both take `{ enabled }` so the screen skips a request its
 * `can(...)` denies; the server still decides (root CLAUDE.md 2.1).
 *
 * The keys sit under the same module prefixes as the lists, so any input or pest write
 * (`invalidates: [adminKeys.module('inputs')]`) also refreshes the home.
 */
import { getAdminInputsSummary, getAdminPestLibrarySummary } from './inputsPestSummary';
import { useAdminQuery, type AdminQueryOptions } from './hooks';
import { adminKeys } from './queryKeys';
import { INPUTS_MODULE } from './inputsHooks';

/** pest.admin-catalog hooks use this module name; kept literal so this file needs no UI or pest hook import. */
const PEST_MODULE = 'pestLibrary';

export function useAdminInputsSummary(options: AdminQueryOptions = {}) {
  return useAdminQuery(
    adminKeys.scoped(INPUTS_MODULE, undefined, { resource: 'summary' }),
    (signal) => getAdminInputsSummary(signal),
    options,
  );
}

export function useAdminPestLibrarySummary(options: AdminQueryOptions = {}) {
  return useAdminQuery(
    adminKeys.scoped(PEST_MODULE, undefined, { resource: 'summary' }),
    (signal) => getAdminPestLibrarySummary(signal),
    options,
  );
}
