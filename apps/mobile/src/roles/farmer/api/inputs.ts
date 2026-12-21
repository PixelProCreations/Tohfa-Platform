import { api } from '../../../shell/api/client';

// ---------------------------------------------------------------------------
// Approved inputs catalogue, as the farmer sees it (BR-235, BR-304), and the
// farmer's own requests for an input that is missing from it (BR-305).
//
// GET  /inputs               APPROVED rows only (inputs.catalog.view), paged
// POST /inputs/suggestions   creates a PENDING row (inputs.catalog.suggest)
// GET  /inputs/suggestions   the caller's own requests
//
// The admin sets every value here. The farmer app never adds an input of its
// own to this list: when the server has none, the picker says so.
// ---------------------------------------------------------------------------

/** docs/openapi.yaml InputType. */
export const INPUT_TYPES = ['FERTILIZER', 'MANURE', 'BIO_INPUT', 'PESTICIDE', 'OTHER'] as const;
export type InputType = (typeof INPUT_TYPES)[number];

/** docs/openapi.yaml InputUnit (same values as the crop-input unit). */
export type InputUnit = 'KG' | 'LITRE' | 'GRAM' | 'ML' | 'BAG' | 'TONNE' | 'OTHER';

export type InputStatus = 'APPROVED' | 'PENDING' | 'INACTIVE';

/** docs/openapi.yaml InputCatalogPublic (the farmer allow-list). */
export interface ApprovedInput {
  id: string;
  code: string;
  name: string;
  category: string;
  subcategory: string | null;
  farmingType: string | null;
  manufacturer: string;
  registrationId: string | null;
  composition: string | null;
  applicableCrops: string[];
  /** Admin-written dosage guidance, shown as text. */
  dosage: string | null;
  applicationMethod: string | null;
  inputType: InputType | null;
  defaultUnit: InputUnit | null;
  phiDays: number | null;
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
  status: InputStatus;
  createdAt: string;
  updatedAt: string;
}

interface ApprovedInputsPage {
  items: ApprovedInput[];
  page: { nextCursor: string | null; hasMore: boolean };
}

/** The list endpoint's max page size (LimitParam). */
const PAGE_LIMIT = 100;

/**
 * GET /inputs, every page. The catalogue is admin-curated and small, so the
 * picker shows all of it rather than paging inside a modal.
 */
export async function listApprovedInputs(signal?: AbortSignal): Promise<ApprovedInput[]> {
  const items: ApprovedInput[] = [];
  let cursor: string | null = null;
  for (;;) {
    const params = new URLSearchParams();
    params.append('limit', String(PAGE_LIMIT));
    if (cursor !== null) params.append('cursor', cursor);
    const page: ApprovedInputsPage = await api.get<ApprovedInputsPage>(`/inputs?${params.toString()}`, signal);
    items.push(...page.items);
    if (!page.page?.hasMore || !page.page.nextCursor) return items;
    cursor = page.page.nextCursor;
  }
}

/** docs/openapi.yaml InputSuggestionCreateRequest (strict body). */
export interface CreateInputSuggestionRequest {
  name: string;
  inputType?: InputType | undefined;
  manufacturer?: string | undefined;
  composition?: string | undefined;
  /** Stored as the admin-only referenceNote; never returned. */
  note?: string | undefined;
}

/** docs/openapi.yaml InputSuggestion. */
export interface InputSuggestion {
  id: string;
  code: string;
  name: string;
  inputType: InputType | null;
  status: InputStatus;
  createdAt: string;
}

/**
 * POST /inputs/suggestions (BR-305). A live input with the same name is 409
 * CONFLICT; the caller shows a plain message for it.
 */
export async function createInputSuggestion(body: CreateInputSuggestionRequest): Promise<InputSuggestion> {
  return api.post<InputSuggestion>('/inputs/suggestions', body);
}

/** GET /inputs/suggestions: the caller's own requests, newest first. */
export async function listMyInputSuggestions(signal?: AbortSignal): Promise<InputSuggestion[]> {
  const { items } = await api.get<{ items: InputSuggestion[] }>('/inputs/suggestions', signal);
  return items;
}
