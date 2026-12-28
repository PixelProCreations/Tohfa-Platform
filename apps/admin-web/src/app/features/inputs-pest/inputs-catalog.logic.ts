/**
 * Pure decisions behind the approved inputs views (BR-235, BR-304, BR-305), ported from the Super Admin mobile
 * inputFormLogic.ts (origin/Dev). No Angular, so test/inputs-pest-catalog.logic.test.ts runs it in plain Node.
 *
 * The server is the authority (422 on every rule below); the form checks first so the admin is told which field is
 * wrong. The limits mirror apps/api inputs.schema.ts: schema limits, not business thresholds.
 */
import {
  INPUT_STATUSES,
  INPUT_TYPES,
  INPUT_UNITS,
  type ApprovedInputDto,
  type CreateApprovedInputBody,
  type InputStatus,
  type InputType,
  type InputUnit,
  type ListAdminInputsQuery,
  type UpdateApprovedInputBody,
} from './inputs-pest.types';
import { formatAdminDay } from '../notifications/notifications.logic';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';

// ─── List ────────────────────────────────────────────────────────────────────

/** The filter modal's chips (existing labels). */
export type InputStatusFilter = 'All' | 'Approved' | 'Pending' | 'Inactive';

const FILTER_TO_STATUS: Record<InputStatusFilter, InputStatus | undefined> = {
  All: undefined,
  Approved: 'APPROVED',
  Pending: 'PENDING',
  Inactive: 'INACTIVE',
};

/** The chip -> the `status` query param (`All` sends none). */
export function statusFilterToStatus(filter: InputStatusFilter): InputStatus | undefined {
  return FILTER_TO_STATUS[filter];
}

/** GET /admin/inputs query for the list: status from the chip, search trimmed, empties omitted. */
export function listInputsQuery(filter: InputStatusFilter, search: string): Omit<ListAdminInputsQuery, 'cursor'> {
  const status = statusFilterToStatus(filter);
  const q = search.trim();
  return {
    ...(status ? { status } : {}),
    ...(q ? { search: q } : {}),
  };
}

/** Server status -> the label the existing badge styles compare against. Never defaulted. */
const STATUS_LABEL: Record<InputStatus, 'Approved' | 'Pending' | 'Inactive'> = {
  APPROVED: 'Approved',
  PENDING: 'Pending',
  INACTIVE: 'Inactive',
};

export function isInputStatus(value: unknown): value is InputStatus {
  return typeof value === 'string' && (INPUT_STATUSES as readonly string[]).includes(value);
}

/** i18n key for a server status, or null when the value is not one the app knows. */
export function inputStatusKey(status: string | null | undefined): InputsPestStringKey | null {
  return isInputStatus(status) ? (`inputsCatalog.status.${status}` as InputsPestStringKey) : null;
}

export function inputTypeKey(type: string | null | undefined): InputsPestStringKey | null {
  return type && (INPUT_TYPES as readonly string[]).includes(type) ? (`inputsCatalog.inputType.${type}` as InputsPestStringKey) : null;
}

export function inputUnitKey(unit: string | null | undefined): InputsPestStringKey | null {
  return unit && (INPUT_UNITS as readonly string[]).includes(unit) ? (`inputsCatalog.unit.${unit}` as InputsPestStringKey) : null;
}

/**
 * The list/detail row shape the existing screens render (`CatalogInputItem`), built from
 * the server row. Missing values are NO_VALUE, the status label comes only from the
 * server status, and `dto` carries the real row on to the detail and edit screens.
 */
export interface InputRowView {
  id: string;
  name: string;
  code: string;
  category: string;
  manufacturer: string;
  applicableCrops: string;
  status: string;
  statusCode: InputStatus | undefined;
  updatedDate: string;
  /** No user display name in the API (updatedBy is a uuid), so it is the dash. */
  updatedBy: string;
  referenceNote: string | undefined;
  hasEdit: boolean;
  crops: string[];
  approvedDate: string | undefined;
  requestedDate: string;
  dto: ApprovedInputDto;
}

export function dtoToRow(dto: ApprovedInputDto, canManage: boolean): InputRowView {
  const statusCode = isInputStatus(dto.status) ? dto.status : undefined;
  return {
    id: dto.id,
    name: dto.name || NO_VALUE,
    code: dto.code || NO_VALUE,
    category: dto.category || NO_VALUE,
    manufacturer: dto.manufacturer || NO_VALUE,
    applicableCrops: dto.applicableCrops.length > 0 ? dto.applicableCrops.join(', ') : NO_VALUE,
    status: statusCode ? STATUS_LABEL[statusCode] : NO_VALUE,
    statusCode,
    updatedDate: formatAdminDay(dto.updatedAt) || NO_VALUE,
    updatedBy: NO_VALUE,
    referenceNote: dto.referenceNote || undefined,
    hasEdit: canManage,
    crops: dto.applicableCrops,
    approvedDate: dto.approvedAt ? formatAdminDay(dto.approvedAt) || undefined : undefined,
    requestedDate: formatAdminDay(dto.createdAt) || NO_VALUE,
    dto,
  };
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

/** A non-negative decimal with at most two places, as typed. */
const DECIMAL_2 = /^(\d+(\.\d{0,2})?|\.\d{1,2})$/;
const ANY_NUMBER = /^-?\d*(\.\d*)?$/;
const INTEGER = /^\d+$/;

/** Server limits (apps/api inputs.schema.ts): N/P/K 0-100 each, two decimals; PHI 0-365 whole days. */
export const NPK_MAX = 100;
export const PHI_MAX = 365;

export type NumberCheck = { ok: true; value: number | null } | { ok: false; error: InputsPestStringKey };

/** '' -> null; otherwise a 0-100 number with at most two decimals. */
export function checkNpk(text: string): NumberCheck {
  const s = text.trim();
  if (s === '') return { ok: true, value: null };
  if (!DECIMAL_2.test(s)) {
    if (ANY_NUMBER.test(s) && s !== '-' && s !== '.') {
      return s.startsWith('-')
        ? { ok: false, error: 'inputsCatalog.form.error.npkRange' }
        : { ok: false, error: 'inputsCatalog.form.error.npkDecimals' };
    }
    return { ok: false, error: 'inputsCatalog.form.error.npkNumber' };
  }
  const value = Number(s);
  if (value > NPK_MAX) return { ok: false, error: 'inputsCatalog.form.error.npkRange' };
  return { ok: true, value };
}

/** '' -> null; otherwise a whole number of days 0-365. */
export function checkPhi(text: string): NumberCheck {
  const s = text.trim();
  if (s === '') return { ok: true, value: null };
  if (!INTEGER.test(s)) return { ok: false, error: 'inputsCatalog.form.error.phi' };
  const value = Number(s);
  if (value > PHI_MAX) return { ok: false, error: 'inputsCatalog.form.error.phi' };
  return { ok: true, value };
}

/**
 * N + P + K of the valid entries, summed in hundredths so 0.1 + 0.2 shows 0.3; null when
 * no valid value is entered (the hint is hidden then).
 */
export function npkTotal(n: string, p: string, k: string): number | null {
  let hundredths = 0;
  let any = false;
  for (const text of [n, p, k]) {
    const c = checkNpk(text);
    if (c.ok && c.value !== null) {
      hundredths += Math.round(c.value * 100);
      any = true;
    }
  }
  return any ? hundredths / 100 : null;
}

/** The total as shown in the hint: up to two decimals, no trailing zeros. */
export function formatNpkTotal(total: number): string {
  return String(Math.round(total * 100) / 100);
}

// ─── Form ────────────────────────────────────────────────────────────────────

export interface InputFormValues {
  name: string;
  code: string;
  category: string;
  manufacturer: string;
  registrationId: string;
  /** "Description" on screen; the server's referenceNote. */
  description: string;
  composition: string;
  /** Comma-separated text, as the picker shows it. */
  applicableCrops: string;
  dosage: string;
  /** The dosage unit picker (free text appended to dosage). */
  unit: string;
  applicationMethod: string;
  inputType: InputType | '';
  defaultUnit: InputUnit | '';
  phiDays: string;
  nitrogenPct: string;
  phosphorusPct: string;
  potassiumPct: string;
}

export type InputFormField = keyof InputFormValues | 'npkTotal';
export type InputFormErrors = Partial<Record<InputFormField, InputsPestStringKey>>;

/** The dosage-unit picker options the form already had (unchanged). */
export const DOSAGE_UNIT_OPTIONS = ['mL / litre', 'g / litre', 'kg / acre', 'litre / acre'] as const;

/** "a, b ,, c" -> ['a', 'b', 'c']. */
export function parseCrops(text: string): string[] {
  return text
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

/** dosage + unit -> the server's single dosage text; '' when no dosage is typed. */
export function joinDosage(dosage: string, unit: string): string {
  const d = dosage.trim();
  if (!d) return '';
  const u = unit.trim();
  return u ? `${d} ${u}` : d;
}

/** The server's dosage text -> dosage + a trailing unit, when it ends with one of the picker's units. */
export function splitDosage(dosage: string | null | undefined, units: readonly string[] = DOSAGE_UNIT_OPTIONS): { dosage: string; unit: string } {
  const text = (dosage ?? '').trim();
  if (!text) return { dosage: '', unit: '' };
  for (const u of units) {
    const suffix = ` ${u}`;
    if (text.length > suffix.length && text.toLowerCase().endsWith(suffix.toLowerCase())) {
      return { dosage: text.slice(0, text.length - suffix.length).trim(), unit: u };
    }
  }
  return { dosage: text, unit: '' };
}

const numText = (v: number | null | undefined): string => (v === null || v === undefined ? '' : String(v));

export const EMPTY_INPUT_FORM: InputFormValues = {
  name: '',
  code: '',
  category: '',
  manufacturer: '',
  registrationId: '',
  description: '',
  composition: '',
  applicableCrops: '',
  dosage: '',
  unit: '',
  applicationMethod: '',
  inputType: '',
  defaultUnit: '',
  phiDays: '',
  nitrogenPct: '',
  phosphorusPct: '',
  potassiumPct: '',
};

/** Form values from the real row (edit), or empty (create). Never a placeholder value. */
export function formValuesFromDto(dto: ApprovedInputDto | null | undefined): InputFormValues {
  if (!dto) return { ...EMPTY_INPUT_FORM };
  const { dosage, unit } = splitDosage(dto.dosage);
  return {
    name: dto.name ?? '',
    code: dto.code ?? '',
    category: dto.category ?? '',
    manufacturer: dto.manufacturer ?? '',
    registrationId: dto.registrationId ?? '',
    description: dto.referenceNote ?? '',
    composition: dto.composition ?? '',
    applicableCrops: dto.applicableCrops.join(', '),
    dosage,
    unit,
    applicationMethod: dto.applicationMethod ?? '',
    inputType: dto.inputType ?? '',
    defaultUnit: dto.defaultUnit ?? '',
    phiDays: numText(dto.phiDays),
    nitrogenPct: numText(dto.nitrogenPct),
    phosphorusPct: numText(dto.phosphorusPct),
    potassiumPct: numText(dto.potassiumPct),
  };
}

/** Server limits for the text fields the form checks (apps/api inputs.schema.ts). */
const NAME_MIN = 2;
const CODE_MIN = 2;
const CODE_MAX = 60;
const CATEGORY_MIN = 2;

/**
 * Field errors (i18n keys); empty object = valid. The same rules for create and edit:
 * name, code, category and manufacturer cannot be empty on either (the server refuses a
 * missing one on create and cannot clear them on edit).
 */
export function validateInputForm(v: InputFormValues): InputFormErrors {
  const errors: InputFormErrors = {};
  if (v.name.trim().length < NAME_MIN) errors.name = 'inputsCatalog.form.error.name';
  const code = v.code.trim();
  if (code.length < CODE_MIN || code.length > CODE_MAX) errors.code = 'inputsCatalog.form.error.code';
  if (v.category.trim().length < CATEGORY_MIN) errors.category = 'inputsCatalog.form.error.category';
  if (!v.manufacturer.trim()) errors.manufacturer = 'inputsCatalog.form.error.manufacturer';
  const phi = checkPhi(v.phiDays);
  if (!phi.ok) errors.phiDays = phi.error;
  let npkValid = true;
  for (const field of ['nitrogenPct', 'phosphorusPct', 'potassiumPct'] as const) {
    const c = checkNpk(v[field]);
    if (!c.ok) {
      errors[field] = c.error;
      npkValid = false;
    }
  }
  if (npkValid) {
    const total = npkTotal(v.nitrogenPct, v.phosphorusPct, v.potassiumPct);
    if (total !== null && total > NPK_MAX) errors.npkTotal = 'inputsCatalog.form.error.npkTotal';
  }
  return errors;
}

/** The comparable server value of each mapped field, with '' / [] meaning "not set". */
interface Normalised {
  name: string;
  code: string;
  category: string;
  manufacturer: string;
  registrationId: string;
  referenceNote: string;
  composition: string;
  applicableCrops: string[];
  dosage: string;
  applicationMethod: string;
  inputType: InputType | '';
  defaultUnit: InputUnit | '';
  phiDays: number | null;
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
}

function valueOf(c: NumberCheck): number | null {
  return c.ok ? c.value : null;
}

function normalise(v: InputFormValues): Normalised {
  return {
    name: v.name.trim(),
    code: v.code.trim(),
    category: v.category.trim(),
    manufacturer: v.manufacturer.trim(),
    registrationId: v.registrationId.trim(),
    referenceNote: v.description.trim(),
    composition: v.composition.trim(),
    applicableCrops: parseCrops(v.applicableCrops),
    dosage: joinDosage(v.dosage, v.unit),
    applicationMethod: v.applicationMethod.trim(),
    inputType: v.inputType,
    defaultUnit: v.defaultUnit,
    phiDays: valueOf(checkPhi(v.phiDays)),
    nitrogenPct: valueOf(checkNpk(v.nitrogenPct)),
    phosphorusPct: valueOf(checkNpk(v.phosphorusPct)),
    potassiumPct: valueOf(checkNpk(v.potassiumPct)),
  };
}

/**
 * POST body: the four required fields, then only the optional fields that are set.
 *
 * `status: 'APPROVED'` is always sent: this form is only reachable with `inputs.catalog.manage`
 * (Super Admin / Tohfa Admin), and the server default is PENDING, which would file an admin's
 * own new input under the farmer Requests filter (BR-305). Category and manufacturer are
 * required for APPROVED and validateInputForm already blocks the save without them.
 */
export function buildCreateInputBody(v: InputFormValues): CreateApprovedInputBody {
  const n = normalise(v);
  return {
    code: n.code,
    name: n.name,
    category: n.category,
    manufacturer: n.manufacturer,
    status: 'APPROVED',
    ...(n.registrationId ? { registrationId: n.registrationId } : {}),
    ...(n.composition ? { composition: n.composition } : {}),
    ...(n.applicableCrops.length > 0 ? { applicableCrops: n.applicableCrops } : {}),
    ...(n.dosage ? { dosage: n.dosage } : {}),
    ...(n.applicationMethod ? { applicationMethod: n.applicationMethod } : {}),
    ...(n.inputType ? { inputType: n.inputType } : {}),
    ...(n.defaultUnit ? { defaultUnit: n.defaultUnit } : {}),
    ...(n.phiDays !== null ? { phiDays: n.phiDays } : {}),
    ...(n.nitrogenPct !== null ? { nitrogenPct: n.nitrogenPct } : {}),
    ...(n.phosphorusPct !== null ? { phosphorusPct: n.phosphorusPct } : {}),
    ...(n.potassiumPct !== null ? { potassiumPct: n.potassiumPct } : {}),
    ...(n.referenceNote ? { referenceNote: n.referenceNote } : {}),
  };
}

const NULLABLE_TEXT = ['registrationId', 'referenceNote', 'composition', 'dosage', 'applicationMethod'] as const;
const NULLABLE_NUMBER = ['phiDays', 'nitrogenPct', 'phosphorusPct', 'potassiumPct'] as const;
const REQUIRED_TEXT = ['name', 'code', 'category', 'manufacturer'] as const;

/**
 * PATCH body: only the fields that changed against the values the form opened with. A
 * cleared optional field is `null` (clears it on the server); the required four are never
 * null (validateInputForm blocks an empty one before this is called).
 */
export function buildUpdateInputBody(initial: InputFormValues, current: InputFormValues): UpdateApprovedInputBody {
  const a = normalise(initial);
  const b = normalise(current);
  const body: UpdateApprovedInputBody = {};
  for (const f of REQUIRED_TEXT) {
    if (a[f] !== b[f] && b[f]) body[f] = b[f];
  }
  for (const f of NULLABLE_TEXT) {
    if (a[f] !== b[f]) body[f] = b[f] ? b[f] : null;
  }
  if (a.inputType !== b.inputType) body.inputType = b.inputType ? b.inputType : null;
  if (a.defaultUnit !== b.defaultUnit) body.defaultUnit = b.defaultUnit ? b.defaultUnit : null;
  for (const f of NULLABLE_NUMBER) {
    if (a[f] !== b[f]) body[f] = b[f];
  }
  if (a.applicableCrops.join('\u0000') !== b.applicableCrops.join('\u0000')) body.applicableCrops = b.applicableCrops;
  return body;
}

// ─── Review (BR-305) ─────────────────────────────────────────────────────────

export interface ReviewValues {
  category: string;
  manufacturer: string;
  reason: string;
}

export type ReviewErrors = Partial<Record<keyof ReviewValues, InputsPestStringKey>>;

export type ReviewResult =
  | { ok: true; body: UpdateApprovedInputBody }
  | { ok: false; errors: ReviewErrors };

/** Review fields prefilled from the row: empty when null, never a placeholder. */
export function reviewValuesFromDto(dto: ApprovedInputDto | null | undefined): ReviewValues {
  return {
    category: dto?.category ?? '',
    manufacturer: dto?.manufacturer ?? '',
    reason: '',
  };
}

/**
 * BR-305 rules 4 and 5: approve = {status: APPROVED, category, manufacturer}; reject =
 * {status: INACTIVE, statusReason, category, manufacturer}. The row must end up with both a
 * category and a manufacturer either way, and a rejection needs a reason.
 */
export function buildReviewBody(kind: 'approve' | 'reject', v: ReviewValues): ReviewResult {
  const category = v.category.trim();
  const manufacturer = v.manufacturer.trim();
  const reason = v.reason.trim();
  const errors: ReviewErrors = {};
  if (category.length < CATEGORY_MIN) errors.category = 'inputsCatalog.review.error.category';
  if (!manufacturer) errors.manufacturer = 'inputsCatalog.review.error.manufacturer';
  if (kind === 'reject' && !reason) errors.reason = 'inputsCatalog.review.error.reason';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return kind === 'approve'
    ? { ok: true, body: { status: 'APPROVED', category, manufacturer } }
    : { ok: true, body: { status: 'INACTIVE', statusReason: reason, category, manufacturer } };
}

/** Approve / Reject are shown only for a PENDING row and only with inputs.catalog.manage. */
export function canReview(status: string | null | undefined, canManage: boolean): boolean {
  return canManage && status === 'PENDING';
}

// ─── Views ───────────────────────────────────────────────────────────────────

/** Errors shown while typing; the "required" ones wait for a save attempt. */
const LIVE_FIELDS = ['phiDays', 'nitrogenPct', 'phosphorusPct', 'potassiumPct', 'npkTotal'] as const;

export function visibleErrors(v: InputFormValues, submitAttempted: boolean): InputFormErrors {
  const all = validateInputForm(v);
  if (submitAttempted) return all;
  const live: InputFormErrors = {};
  for (const field of LIVE_FIELDS) {
    const error = all[field];
    if (error !== undefined) live[field] = error;
  }
  return live;
}

/** The line above the list: a dash until something is loaded. */
export function recordsText(count: number | undefined, hasMore: boolean): string {
  if (count === undefined) return NO_VALUE;
  return ipt(hasMore ? 'inputsCatalog.list.countMore' : 'inputsCatalog.list.count', { count });
}

export interface DetailRow {
  label: string;
  value: string;
}

const row = (key: InputsPestStringKey, value: string | number | null | undefined): DetailRow => ({
  label: ipt(key),
  value: value === null || value === undefined || value === '' ? NO_VALUE : String(value),
});

const keyText = (key: InputsPestStringKey | null): string | null => (key === null ? null : ipt(key));

export function basicRows(dto: ApprovedInputDto): DetailRow[] {
  return [
    row('ip.input.name', dto.name),
    row('inputsCatalog.detail.code', dto.code),
    row('ip.detail.category', dto.category),
    row('ip.input.manufacturer', dto.manufacturer),
    row('ip.detail.registration', dto.registrationId),
    row('ip.detail.recordStatus', keyText(inputStatusKey(dto.status))),
    row('inputsCatalog.detail.statusReason', dto.statusReason),
    row('inputsCatalog.detail.requestNote', dto.referenceNote),
    row('inputsCatalog.detail.requestedAt', formatAdminDay(dto.createdAt)),
    row('inputsCatalog.detail.approvedAt', dto.approvedAt === null ? null : formatAdminDay(dto.approvedAt)),
  ];
}

export function compositionRows(dto: ApprovedInputDto): DetailRow[] {
  const total = npkTotal(numText(dto.nitrogenPct), numText(dto.phosphorusPct), numText(dto.potassiumPct));
  return [
    row('ip.detail.composition', dto.composition),
    row('ip.detail.crops', dto.applicableCrops.join(', ')),
    row('ip.input.dosage', dto.dosage),
    row('ip.input.method', dto.applicationMethod),
    row('inputsCatalog.detail.inputType', keyText(inputTypeKey(dto.inputType))),
    row('inputsCatalog.detail.defaultUnit', keyText(inputUnitKey(dto.defaultUnit))),
    row('inputsCatalog.detail.phiDays', dto.phiDays),
    row('inputsCatalog.detail.nitrogen', dto.nitrogenPct),
    row('inputsCatalog.detail.phosphorus', dto.phosphorusPct),
    row('inputsCatalog.detail.potassium', dto.potassiumPct),
    row('inputsCatalog.detail.npkTotal', total === null ? null : formatNpkTotal(total)),
  ];
}
