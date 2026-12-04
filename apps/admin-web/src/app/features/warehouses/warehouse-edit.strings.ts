/**
 * UI strings for the Edit Warehouse screens (designs 16–19). Field labels, placeholders and error
 * texts shared with the Add wizard are read from WAREHOUSE_ADD_STRINGS so both flows say the same
 * thing; only what the edit design adds lives here (root CLAUDE.md §2.7).
 */
import { WAREHOUSE_ADD_STRINGS as A } from './warehouse-add.strings';
import type { WizardStep } from './warehouse-draft';
import type { EditStorageType, WarehouseType } from './warehouse-edit-draft';

export const WAREHOUSE_EDIT_STRINGS = {
  TABS_LABEL: 'Edit warehouse sections',
  TAB: A.STEP,
  HEAD: {
    details: { title: 'Edit Warehouse Details', subtitle: 'Update warehouse basic details, location, image and description.' },
    contact: { title: 'Edit Warehouse Contact', subtitle: 'Update warehouse contact details, emergency contact and additional information.' },
    storage: {
      title: 'Edit Warehouse Storage',
      subtitle: 'Manage storage configuration, temperature control, humidity and handling requirements.',
    },
    operations: { title: 'Edit Warehouse Operations', subtitle: 'Manage warehouse operating schedule, goods receiving and closure days.' },
  } satisfies Record<WizardStep, { title: string; subtitle: string }>,

  // ---------- Summary card ----------
  PHOTO_PLACEHOLDER: 'Warehouse photo',
  META_ID: 'Warehouse ID',
  META_CODE: 'Warehouse Code',
  META_TYPE: 'Type',
  metaPair: (label: string, value: string): string => `${label} : ${value}`,
  TYPE: 'Warehouse Type',
  TYPES: { MAIN: 'Main Warehouse', SUB: 'Sub Warehouse' } satisfies Record<WarehouseType, string>,
  STATUS_BADGE: { ACTIVE: 'Active', INACTIVE: 'Inactive' } as const,

  // ---------- Details ----------
  IMAGE_CURRENT: 'Current warehouse image',
  IMAGE_CHANGE: 'Change Image',
  IMAGE_HINT: 'JPG, PNG (Max 5MB)',
  LOCATION_OPTIONAL: 'Location (Optional)',
  LOCATION_NOT_SET: 'Not set',
  SET_LOCATION: 'Set Location',
  LOCATING: A.LOCATING,
  joinPlace: (parts: readonly string[]): string => parts.filter((p) => p.trim() !== '').join(', '),
  DESCRIPTION_PLACEHOLDER: A.DESCRIPTION_PLACEHOLDER,

  /**
   * Reference list, not from the API (docs/openapi.yaml has no states/districts endpoint). The Add
   * wizard's list with the district spelled as the edit design shows it ("Nilgiris").
   */
  STATE_DISTRICTS: {
    ...A.STATE_DISTRICTS,
    'Tamil Nadu': ['Nilgiris', ...(A.STATE_DISTRICTS['Tamil Nadu'] ?? []).filter((d) => d !== 'The Nilgiris')],
  } as Readonly<Record<string, readonly string[]>>,

  // ---------- Storage ----------
  STORAGE_TYPES: { GENERAL_COLD: 'General + Cold Storage', ...A.STORAGE_TYPES } satisfies Record<EditStorageType, string>,
  STAT_LOCATIONS_HINT: 'Active locations',
  STAT_EMPTY: '—',
  TEMPERATURE: 'Temperature Controlled Storage',
  MIN: 'Min',
  MAX: 'Max',
  MIN_TEMP_SR: 'Minimum temperature',
  MAX_TEMP_SR: 'Maximum temperature',
  MIN_HUMIDITY_SR: 'Minimum humidity',
  MAX_HUMIDITY_SR: 'Maximum humidity',
  CAPACITY_READ_ONLY: 'Your role cannot change the warehouse capacity.',

  // ---------- Operations ----------
  NO_HOLIDAYS: 'No upcoming holidays',

  // ---------- Footer, load and save ----------
  BTN_CANCEL: 'Cancel',
  BTN_SAVE: 'Save Changes',
  SAVING: 'Saving…',
  LOADING: 'Loading warehouse…',
  LOAD_NOT_FOUND: 'This warehouse was not found, or you do not have access to it.',
  LOAD_ERROR: 'The warehouse could not be loaded. Try again.',
  RETRY: 'Retry',
  BACK: 'Back to Warehouse',
  FIX_ERRORS: 'Please correct the highlighted fields before saving.',
  SAVED: 'Changes saved.',
  SAVE_ERROR: 'The changes could not be saved. Try again.',
  SAVE_FORBIDDEN: 'You do not have permission to change this warehouse.',
  SAVE_NOT_FOUND: 'This warehouse no longer exists, or you do not have access to it.',
  SAVE_INVALID: 'Some values were rejected. Check the highlighted fields.',

  // ---------- Leave ----------
  LEAVE_TITLE: 'Discard unsaved changes?',
  LEAVE_BODY: 'Changes on every tab that have not been saved will be lost.',
  LEAVE_STAY: 'Keep editing',
  LEAVE_DISCARD: 'Discard changes',
  LEAVE_CONFIRM: 'You have unsaved warehouse changes. Leave this page and discard them?',
} as const;
