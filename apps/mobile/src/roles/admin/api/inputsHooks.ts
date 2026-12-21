/**
 * TanStack Query hooks for the admin approved inputs catalogue (BR-235, BR-304, BR-305).
 * Requests live in ./inputs.ts. The list hook takes `{ enabled }` so a screen skips a request its
 * `can('inputs.catalog.view')` denies; the server still decides (root CLAUDE.md 2.1).
 */
import {
  createAdminInput,
  deleteAdminInput,
  getAdminInput,
  listAdminInputs,
  updateAdminInput,
  type ApprovedInputDto,
  type CreateApprovedInputBody,
  type ListAdminInputsQuery,
  type UpdateApprovedInputBody,
} from './inputs';
import { useAdminMutation, useAdminQuery, useCursorList, type AdminQueryOptions } from './hooks';
import { adminKeys } from './queryKeys';

export const INPUTS_MODULE = 'inputs';

/** Stable identity mapper: useCursorList memoises on it. */
const asIs = (item: ApprovedInputDto): ApprovedInputDto => item;

/** Cursor-paged admin list; `query` filters by status / category / search (cursor is managed here). */
export function useAdminInputs(query: Omit<ListAdminInputsQuery, 'cursor'> = {}, options: AdminQueryOptions = {}) {
  return useCursorList<ApprovedInputDto, ApprovedInputDto>(
    adminKeys.scoped(INPUTS_MODULE, undefined, {
      resource: 'list',
      status: query.status ?? null,
      category: query.category ?? null,
      search: query.search ?? null,
      limit: query.limit ?? null,
    }),
    (cursor, signal) => listAdminInputs({ ...query, ...(cursor === undefined ? {} : { cursor }) }, signal),
    asIs,
    options,
  );
}

export function useAdminInput(inputId: string | undefined, enabled = true) {
  return useAdminQuery<ApprovedInputDto>(
    adminKeys.scoped(INPUTS_MODULE, undefined, { resource: 'detail', inputId: inputId ?? null }),
    (signal) => getAdminInput(inputId!, signal),
    { enabled: enabled && Boolean(inputId) },
  );
}

export function useCreateAdminInput() {
  return useAdminMutation<CreateApprovedInputBody, ApprovedInputDto>({
    mutationFn: (body) => createAdminInput(body),
    invalidates: [adminKeys.module(INPUTS_MODULE)],
  });
}

/** PATCH /admin/inputs/{id}: edits, and approve / reject of a farmer request (BR-305). */
export function useUpdateAdminInput(inputId: string) {
  return useAdminMutation<UpdateApprovedInputBody, ApprovedInputDto>({
    mutationFn: (body) => updateAdminInput(inputId, body),
    invalidates: [adminKeys.module(INPUTS_MODULE)],
  });
}

export function useDeleteAdminInput() {
  return useAdminMutation<string, void>({
    mutationFn: (inputId) => deleteAdminInput(inputId),
    invalidates: [adminKeys.module(INPUTS_MODULE)],
  });
}
