/**
 * Admin-managed master lists (catalog options) that fill the farmer app's dropdowns: the API layer for
 * GET / POST / PATCH /admin/catalog-options (admin.catalog_options.manage) and the pure form / list logic the
 * Farm Data Plants, Livestock and Assets tabs use. Hooks cannot be rendered in plain Node, so useAdminQuery /
 * useMutation / useQueryClient are mocked and the hooks' own wiring is what is asserted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Problem } from '@tohfa/shared-types';

const http = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn(), adminPatch: vi.fn(), adminDelete: vi.fn() }));
vi.mock('../api/http', () => http);

type MutationConfig = { mutationFn: (v: unknown) => Promise<unknown>; onSettled?: () => void };
const captured = vi.hoisted(() => ({ queries: [] as Array<{ key: unknown; options: unknown }>, mutations: [] as MutationConfig[] }));
const queryClient = vi.hoisted(() => ({ invalidateQueries: vi.fn() }));
vi.mock('../api/hooks', () => ({
  useAdminQuery: (key: unknown, fetcher: (s: AbortSignal) => Promise<unknown>, options: unknown) => {
    captured.queries.push({ key, options });
    return { fetcher };
  },
  useAdminMutation: vi.fn(),
  useCursorList: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => queryClient,
  useMutation: (config: MutationConfig) => {
    captured.mutations.push(config);
    return { mutateAsync: vi.fn() };
  },
}));

import {
  CATALOG_OPTIONS_MODULE,
  catalogOptionKeys,
  createCatalogOption,
  listCatalogOptions,
  updateCatalogOption,
  type CatalogOptionDto,
} from '../api/catalogOptions';
import { useCatalogOptionList, useCreateCatalogOption, useUpdateCatalogOption } from '../api/catalogOptionsHooks';
import { adminKeys } from '../api/queryKeys';
import { ApiError } from '../../../shell/api/client';
import enJson from '../i18n/en.json';
import taJson from '../i18n/ta.json';
import { hasKey } from '../i18n';
import {
  ASSET_KINDS,
  ASSET_KIND_LABEL,
  CATALOG_ADD_LABEL,
  CATALOG_HEADING,
  CATALOG_KIND_LABEL,
  CATALOG_NAME_MAX,
  CATALOG_SORT_ORDER_MAX,
  buildCatalogCreateBody,
  buildCatalogPatchBody,
  catalogFormErrorKey,
  catalogFormValues,
  catalogScopeFor,
  filterCatalogOptions,
  validateCatalogForm,
} from '../screens/produce/catalogOptionLogic';

function option(over: Partial<CatalogOptionDto> = {}): CatalogOptionDto {
  return {
    id: 'opt-1',
    kind: 'PLANT_TYPE',
    parentId: null,
    code: 'TREE',
    name: 'Tree',
    nameTa: 'மரம்',
    sortOrder: 10,
    isActive: true,
    usageCount: 3,
    ...over,
  };
}

function apiError(status: number, code: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code } as unknown as Problem);
}

beforeEach(() => {
  vi.clearAllMocks();
  captured.queries.length = 0;
  captured.mutations.length = 0;
});

describe('BR-274: catalog options API wrappers', () => {
  it('lists with kind, parentId and includeInactive=true', async () => {
    http.adminGet.mockResolvedValue({ items: [] });
    await listCatalogOptions({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1' });
    expect(http.adminGet).toHaveBeenCalledWith(
      '/admin/catalog-options',
      { kind: 'LIVESTOCK_BREED', parentId: 'sp-1', includeInactive: true },
      undefined,
    );
  });

  it('lists a top-level kind without a parentId', async () => {
    http.adminGet.mockResolvedValue({ items: [] });
    await listCatalogOptions({ kind: 'TOOL' });
    expect(http.adminGet.mock.calls[0]![1]).toEqual({ kind: 'TOOL', includeInactive: true });
  });

  it('POSTs an allow-listed body: empty nameTa and missing sortOrder / parentId are left out', async () => {
    http.adminPost.mockResolvedValue(option());
    await createCatalogOption({ kind: 'PLANT_TYPE', name: 'Tree', nameTa: '' });
    expect(http.adminPost).toHaveBeenCalledWith('/admin/catalog-options', { kind: 'PLANT_TYPE', name: 'Tree' });
  });

  it('POSTs a breed with its species parentId, Tamil name and sort order', async () => {
    http.adminPost.mockResolvedValue(option());
    await createCatalogOption({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1', name: 'Gir', nameTa: 'கிர்', sortOrder: 0 });
    expect(http.adminPost).toHaveBeenCalledWith('/admin/catalog-options', {
      kind: 'LIVESTOCK_BREED',
      parentId: 'sp-1',
      name: 'Gir',
      nameTa: 'கிர்',
      sortOrder: 0,
    });
  });

  it('PATCHes /admin/catalog-options/{id} with exactly the body given', async () => {
    http.adminPatch.mockResolvedValue(option());
    await updateCatalogOption('opt/1', { isActive: false });
    expect(http.adminPatch).toHaveBeenCalledWith('/admin/catalog-options/opt%2F1', { isActive: false });
  });

  it('keys every list under one module, separated by kind and parent', () => {
    const a = catalogOptionKeys.list({ kind: 'TOOL' });
    const b = catalogOptionKeys.list({ kind: 'EQUIPMENT' });
    const c = catalogOptionKeys.list({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1' });
    expect(a.slice(0, 2)).toEqual(adminKeys.module(CATALOG_OPTIONS_MODULE));
    expect(a).not.toEqual(b);
    expect(c).not.toEqual(catalogOptionKeys.list({ kind: 'LIVESTOCK_BREED', parentId: 'sp-2' }));
  });
});

describe('BR-274: catalog options hooks', () => {
  it('the list hook passes enabled through and keys by kind and parent', async () => {
    http.adminGet.mockResolvedValue({ items: [] });
    const result = useCatalogOptionList({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1' }, { enabled: false }) as unknown as {
      fetcher: (s: AbortSignal) => Promise<unknown>;
    };
    expect(captured.queries[0]!.key).toEqual(catalogOptionKeys.list({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1' }));
    expect(captured.queries[0]!.options).toEqual({ enabled: false });
    await result.fetcher(new AbortController().signal);
    expect(http.adminGet.mock.calls[0]![1]).toEqual({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1', includeInactive: true });
  });

  it('create and update refetch the whole module once settled (success or failure)', async () => {
    useCreateCatalogOption();
    useUpdateCatalogOption();
    expect(captured.mutations).toHaveLength(2);
    http.adminPost.mockResolvedValue(option());
    http.adminPatch.mockResolvedValue(option());
    await captured.mutations[0]!.mutationFn({ kind: 'TOOL', name: 'Spade' });
    expect(http.adminPost).toHaveBeenCalledWith('/admin/catalog-options', { kind: 'TOOL', name: 'Spade' });
    await captured.mutations[1]!.mutationFn({ id: 'opt-1', body: { name: 'Hoe' } });
    expect(http.adminPatch).toHaveBeenCalledWith('/admin/catalog-options/opt-1', { name: 'Hoe' });
    for (const m of captured.mutations) m.onSettled?.();
    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: adminKeys.module(CATALOG_OPTIONS_MODULE) });
  });
});

describe('BR-274: catalog option logic', () => {
  it('maps each tab to its kind; Assets follows the selected asset kind; a selected species lists its breeds', () => {
    expect(catalogScopeFor('plants', 'TOOL', null)).toEqual({ kind: 'PLANT_TYPE' });
    expect(catalogScopeFor('livestock', 'TOOL', null)).toEqual({ kind: 'LIVESTOCK_SPECIES' });
    expect(catalogScopeFor('livestock', 'TOOL', { id: 'sp-1', name: 'Cow' })).toEqual({
      kind: 'LIVESTOCK_BREED',
      parent: { id: 'sp-1', name: 'Cow' },
    });
    for (const k of ASSET_KINDS) expect(catalogScopeFor('assets', k, null)).toEqual({ kind: k });
    expect(ASSET_KINDS).toEqual(['TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE']);
  });

  it('search matches the name or the Tamil name, case-insensitive, trimmed', () => {
    const items = [option({ id: 'a', name: 'Tree', nameTa: 'மரம்' }), option({ id: 'b', name: 'Shrub', nameTa: null })];
    expect(filterCatalogOptions(items, '').map((i) => i.id)).toEqual(['a', 'b']);
    expect(filterCatalogOptions(items, '  tRe ').map((i) => i.id)).toEqual(['a']);
    expect(filterCatalogOptions(items, 'மரம்').map((i) => i.id)).toEqual(['a']);
    expect(filterCatalogOptions(items, 'zzz')).toEqual([]);
  });

  it('validates the name (required, trimmed, at most 120), the Tamil name length and the sort order', () => {
    expect(CATALOG_NAME_MAX).toBe(120);
    expect(validateCatalogForm({ name: '   ', nameTa: '', sortOrder: '' })).toBe('produce.catalog.form.error.nameRequired');
    expect(validateCatalogForm({ name: 'x'.repeat(121), nameTa: '', sortOrder: '' })).toBe('produce.catalog.form.error.nameTooLong');
    expect(validateCatalogForm({ name: `  ${'x'.repeat(120)}  `, nameTa: '', sortOrder: '' })).toBeNull();
    expect(validateCatalogForm({ name: 'Tree', nameTa: 'x'.repeat(121), sortOrder: '' })).toBe('produce.catalog.form.error.nameTaTooLong');
    for (const bad of ['-1', '1.5', 'abc', '1e3']) {
      expect(validateCatalogForm({ name: 'Tree', nameTa: '', sortOrder: bad }), bad).toBe('produce.catalog.form.error.sortOrder');
    }
    expect(validateCatalogForm({ name: 'Tree', nameTa: '', sortOrder: ' 0 ' })).toBeNull();
    // The server's own ceiling (catalog-options schema: sortOrder int 0..100000).
    expect(CATALOG_SORT_ORDER_MAX).toBe(100_000);
    expect(validateCatalogForm({ name: 'Tree', nameTa: '', sortOrder: '100000' })).toBeNull();
    expect(validateCatalogForm({ name: 'Tree', nameTa: '', sortOrder: '100001' })).toBe('produce.catalog.form.error.sortOrder');
  });

  it('builds the POST body per kind: trimmed, optional fields only when filled, breed carries its species id', () => {
    expect(buildCatalogCreateBody({ kind: 'PLANT_TYPE' }, { name: '  Tree ', nameTa: ' ', sortOrder: '' })).toEqual({
      kind: 'PLANT_TYPE',
      name: 'Tree',
    });
    expect(buildCatalogCreateBody({ kind: 'MACHINERY' }, { name: 'Tractor', nameTa: ' டிராக்டர் ', sortOrder: '5' })).toEqual({
      kind: 'MACHINERY',
      name: 'Tractor',
      nameTa: 'டிராக்டர்',
      sortOrder: 5,
    });
    expect(
      buildCatalogCreateBody({ kind: 'LIVESTOCK_BREED', parent: { id: 'sp-1', name: 'Cow' } }, { name: 'Gir', nameTa: '', sortOrder: '' }),
    ).toEqual({ kind: 'LIVESTOCK_BREED', parentId: 'sp-1', name: 'Gir' });
  });

  it('builds the PATCH body from the changed fields only; a cleared Tamil name is sent as null', () => {
    const item = option({ name: 'Tree', nameTa: 'மரம்', sortOrder: 10 });
    expect(buildCatalogPatchBody(item, catalogFormValues(item))).toEqual({});
    expect(buildCatalogPatchBody(item, { ...catalogFormValues(item), name: ' Big tree ' })).toEqual({ name: 'Big tree' });
    expect(buildCatalogPatchBody(item, { ...catalogFormValues(item), nameTa: '' })).toEqual({ nameTa: null });
    expect(buildCatalogPatchBody(item, { ...catalogFormValues(item), sortOrder: '2' })).toEqual({ sortOrder: 2 });
    // A blank sort order on edit leaves the stored one alone.
    expect(buildCatalogPatchBody(item, { ...catalogFormValues(item), sortOrder: '' })).toEqual({});
    const noTamil = option({ nameTa: null });
    expect(buildCatalogPatchBody(noTamil, { ...catalogFormValues(noTamil), nameTa: '  ' })).toEqual({});
  });

  it('prefills the form from an option, empty for a new one', () => {
    expect(catalogFormValues(option({ name: 'Tree', nameTa: null, sortOrder: 0 }))).toEqual({ name: 'Tree', nameTa: '', sortOrder: '0' });
    expect(catalogFormValues(undefined)).toEqual({ name: '', nameTa: '', sortOrder: '' });
  });

  it('words a 409 as a duplicate name, a 422 as a validation failure, the rest through the admin catalogue', () => {
    expect(catalogFormErrorKey(apiError(409, 'CONFLICT'))).toBe('produce.catalog.form.error.duplicate');
    expect(catalogFormErrorKey(apiError(422, 'VALIDATION_FAILED'))).toBe('admin.error.VALIDATION_FAILED');
    expect(catalogFormErrorKey(new Error('boom'))).toBe('admin.error.generic');
  });
});

describe('BR-274: catalog option i18n', () => {
  const en = enJson as Record<string, string>;
  const ta = taJson as Record<string, string>;
  const catalogKeys = (m: Record<string, string>) => Object.keys(m).filter((k) => k.startsWith('produce.catalog.')).sort();

  it('every produce.catalog.* key is in both en.json and ta.json, non-empty, with the same {{placeholders}}', () => {
    expect(catalogKeys(en).length).toBeGreaterThan(40);
    expect(catalogKeys(ta)).toEqual(catalogKeys(en));
    const params = (v: string) => [...v.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
    for (const k of catalogKeys(en)) {
      expect(en[k]!.trim(), k).not.toBe('');
      expect(ta[k]!.trim(), k).not.toBe('');
      expect(params(ta[k]!), k).toEqual(params(en[k]!));
    }
  });

  it('every key the kind maps point at exists', () => {
    for (const map of [CATALOG_KIND_LABEL, CATALOG_ADD_LABEL, CATALOG_HEADING, ASSET_KIND_LABEL]) {
      for (const key of Object.values(map)) expect(hasKey(key), key).toBe(true);
    }
  });
});
