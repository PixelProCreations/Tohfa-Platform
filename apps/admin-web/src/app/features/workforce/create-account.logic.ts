/**
 * Web-only glue of the Create account view (mobile CreateStaffAccountScreen.tsx): the immutable form
 * edits its sections emit, the upload row texts, the zone label and the "Account Status" box. The
 * form model, validation, request building and server-error mapping are NOT here: they are the
 * mobile ports in workforce-staff-account.logic.ts, -details, -login and -uploads.logic.ts.
 *
 * No Angular import, so plain Node can load it.
 */
import type { StaffStatus } from './workforce-staff.api';
import type { AccountFormField, StaffBankForm, StaffDetailsForm, StaffEmergencyForm } from './workforce-staff-details.logic';
import type { LoginDetailsForm } from './workforce-staff-login.logic';
import type { StaffUploadSlot, UploadSlotState } from './workforce-staff-uploads.logic';
import { applicationRoleSelectable, type AccountAccess, type AccountForm, type ApplicationRole, type OptionRow } from './workforce-staff-account.logic';
import { staffStatusLabel } from './workforce-staff.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';
import type { PermissionCheck } from './workforce.logic';

/** Required / optional pill of a field label (mobile `Mark`). */
export type FieldMark = 'required' | 'optional' | 'none';

/** One change a section asks for: the new form, and the field whose inline error it clears. */
export interface FormEdit {
  update: (form: AccountForm) => AccountForm;
  clear?: AccountFormField | undefined;
}

/** The record's status options (mobile STATUS_OPTIONS). */
export const CREATE_STATUS_OPTIONS: readonly StaffStatus[] = ['ACTIVE', 'INACTIVE'];

export function editForm(patch: Partial<AccountForm>, clear?: AccountFormField): FormEdit {
  return { update: (f) => ({ ...f, ...patch }), clear };
}

export function editDetails(patch: Partial<StaffDetailsForm>, clear?: AccountFormField): FormEdit {
  return { update: (f) => ({ ...f, details: { ...f.details, ...patch } }), clear };
}

export function editBank(patch: Partial<StaffBankForm>, clear?: AccountFormField): FormEdit {
  return { update: (f) => ({ ...f, details: { ...f.details, bank: { ...f.details.bank, ...patch } } }), clear };
}

export function editEmergency(patch: Partial<StaffEmergencyForm>, clear?: AccountFormField): FormEdit {
  return { update: (f) => ({ ...f, details: { ...f.details, emergency: { ...f.details.emergency, ...patch } } }), clear };
}

export function editLogin(patch: Partial<LoginDetailsForm>, clear?: AccountFormField): FormEdit {
  return { update: (f) => ({ ...f, login: { ...f.login, ...patch } }), clear };
}

/** Mobile setAccess: a role chosen for the other kind of account no longer applies. */
export function withAccess(form: AccountForm, access: AccountAccess, can: PermissionCheck): AccountForm {
  const role = form.role !== null && applicationRoleSelectable(form.role, access, can) ? form.role : null;
  return { ...form, access, role };
}

/** Mobile role sheet pick: a zone belongs to a Farmer Admin only; another role never keeps one. */
export function withRole(form: AccountForm, role: ApplicationRole): AccountForm {
  return { ...form, role, zoneId: role === 'FARMER_ADMIN' ? form.zoneId : null };
}

/** Mobile uploadStatusText: never "uploaded" unless the upload finished (BR-299). */
export function uploadStatusText(state: UploadSlotState): string {
  if (state.status === 'uploading') return st('staffAccountCreate.upload.uploading', { name: state.fileName });
  if (state.status === 'uploaded') return st('staffAccountCreate.upload.uploaded', { name: state.fileName });
  if (state.status === 'failed') return st(state.errorKey);
  return st('staffAccountCreate.upload.notUploaded');
}

/** Mobile uploadControl action label: Try again / Replace / Choose photo / Choose file. */
export function uploadActionKey(slot: StaffUploadSlot, state: UploadSlotState): StaffStringKey {
  if (state.status === 'failed') return 'staffAccountCreate.upload.retry';
  if (state.status === 'uploaded') return 'staffAccountCreate.upload.replace';
  return slot === 'photo' ? 'staffAccountCreate.upload.choosePhoto' : 'staffAccountCreate.upload.chooseFile';
}

/** Mobile zoneLabel: the name, "(inactive)" for an inactive zone, the dash when unknown. */
export function zoneLabel(zones: readonly { id: string; name: string; isActive: boolean }[], id: string, dash: string): string {
  const zone = zones.find((z) => z.id === id);
  if (zone === undefined) return dash;
  return zone.isActive ? zone.name : st('staffAccountCreate.zoneInactive', { name: zone.name });
}

/** Mobile statusBoxText / statusBoxHelper of the "Account Status" box. */
export function accountStatusBox(access: AccountAccess, status: StaffStatus): { text: string; helper: string } {
  return access === 'login'
    ? { text: st('staffAccess.create.statusLogin'), helper: st('staffAccess.create.statusLoginHelp') }
    : { text: staffStatusLabel(status), helper: st('staffAccess.create.statusRecordHelp') };
}

/** The `{ problem: { code, errors } }` the auth interceptor rejects with, or null for anything else. */
export function problemOf(err: unknown): { code: string; errors: Record<string, string[]> | undefined } | null {
  const problem = (err as { problem?: { code?: unknown; errors?: unknown } } | null)?.problem;
  if (problem === undefined || typeof problem.code !== 'string') return null;
  const errors = typeof problem.errors === 'object' && problem.errors !== null ? (problem.errors as Record<string, string[]>) : undefined;
  return { code: problem.code, errors };
}

/** The picker rows of an id list (warehouses, zones), labelled by `labelOf`. */
export function idRows(ids: readonly string[], selected: string | null | undefined, labelOf: (id: string) => string): OptionRow<string>[] {
  return ids.map((value) => ({ value, label: labelOf(value), selected: value === selected, disabled: false }));
}

/** The text of a field's inline error, undefined when it has none. */
export function fieldErrorText(errors: Partial<Record<AccountFormField, StaffStringKey>>, field: AccountFormField): string | undefined {
  const key = errors[field];
  return key === undefined ? undefined : st(key);
}

/** A file the admin chose for an upload slot (the web stand-in for mobile's picker result). */
export interface UploadPick {
  slot: StaffUploadSlot;
  file: File;
}

/**
 * The "Work Location" field (mobile CreateStaffAccountScreen): the viewer's own warehouse when the
 * scope is confined, the dash without warehouse.all.view, else the active-warehouse picker.
 */
export type WarehouseFieldState =
  | { kind: 'confined'; name: string }
  | { kind: 'unavailable' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'picker'; rows: OptionRow<string>[] };

/** The Farmer Admin "Zone" field (mobile zoneField, BR-112): drawn only for that login role. */
export type ZoneFieldState =
  | { kind: 'hidden' }
  | { kind: 'noPermission' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'picker'; rows: OptionRow<string>[] };
