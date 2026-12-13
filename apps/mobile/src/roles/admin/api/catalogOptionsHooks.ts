/**
 * Live data for Farm Data > Plants / Livestock / Assets (the admin-managed master lists). Thin wrappers over
 * ./hooks.ts; requests and keys live in ./catalogOptions.ts, decisions in screens/produce/catalogOptionLogic.ts
 * (tested), since hooks cannot be rendered in this app's plain-Node vitest.
 *
 * The list hook takes `{ enabled }` so a screen skips a request its `can()` denies. The server still decides
 * (root CLAUDE.md 2.1).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CATALOG_OPTIONS_MODULE,
  catalogOptionKeys,
  createCatalogOption,
  listCatalogOptions,
  updateCatalogOption,
  type CatalogOptionListParams,
  type CreateCatalogOptionBody,
  type UpdateCatalogOptionBody,
} from './catalogOptions';
import { useAdminQuery } from './hooks';
import { adminKeys } from './queryKeys';

export interface CatalogOptionHookOptions {
  enabled?: boolean | undefined;
}

/** Every option of one kind (and species, for breeds), retired ones included. */
export function useCatalogOptionList(params: CatalogOptionListParams, options: CatalogOptionHookOptions = {}) {
  return useAdminQuery(catalogOptionKeys.list(params), (signal) => listCatalogOptions(params, signal), options);
}

const CATALOG_INVALIDATES = [adminKeys.module(CATALOG_OPTIONS_MODULE)] as const;

/**
 * Refetches the master lists on error too, like the diary taxonomy writes: a 409 because another admin added the
 * same name meanwhile, or a request that timed out after the server committed, must not leave a stale list.
 */
function useCatalogOptionMutation<V, R>(mutationFn: (vars: V) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      for (const queryKey of CATALOG_INVALIDATES) void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/** POST /admin/catalog-options. */
export function useCreateCatalogOption() {
  return useCatalogOptionMutation((body: CreateCatalogOptionBody) => createCatalogOption(body));
}

/** PATCH /admin/catalog-options/{id}: name / nameTa / sortOrder / isActive (isActive=false retires). */
export function useUpdateCatalogOption() {
  return useCatalogOptionMutation((vars: { id: string; body: UpdateCatalogOptionBody }) => updateCatalogOption(vars.id, vars.body));
}
