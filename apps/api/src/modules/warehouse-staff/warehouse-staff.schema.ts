/**
 * Module 14 (Warehouse Staff and Attendance): staff roster and daily attendance.
 *
 * Schemas here must match docs/openapi.yaml (/admin/warehouse-staff, /admin/staff-attendance).
 * Request schemas are `.strict()` so a stray field is a 422, not silently ignored.
 *
 * Dates are Asia/Kolkata calendar dates ("YYYY-MM-DD"); instants are ISO 8601 strings.
 */
import { z } from 'zod';
import { isCalendarDate } from '../certifications/certifications.schema.js';
import { adminLoginDetailsFields } from '../admin-accounts/admin-login-details.js';

// A real calendar date: a regex alone let 2026-02-30 through to Postgres, which answers 500.
export const isoDate = z
  .string()
  .refine(isCalendarDate, { message: 'Must be a real calendar date in YYYY-MM-DD format' });

const uuid = (name: string) => z.string().uuid(`${name} must be a UUID`);

/** Must match the CHECK on warehouse_staff.phone (db/migrations/0056_warehouse_staff.sql). */
const PHONE = /^\+?[0-9]{10,15}$/;

export const staffStatuses = ['ACTIVE', 'INACTIVE'] as const;
export const staffStatusEnum = z.enum(staffStatuses);
export type StaffStatus = z.infer<typeof staffStatusEnum>;

/** Matches the staff_attendance.status CHECK: the three statuses the designed screens show. */
export const attendanceStatuses = ['PRESENT', 'ABSENT', 'LEAVE'] as const;
export const attendanceStatusEnum = z.enum(attendanceStatuses);
export type AttendanceStatus = z.infer<typeof attendanceStatusEnum>;

const dateRange = (value: { from?: string | undefined; to?: string | undefined }): boolean =>
  value.from === undefined || value.to === undefined || value.from <= value.to;
const DATE_RANGE_MESSAGE = { message: '"from" must be earlier than or equal to "to"', path: ['to'] };

const fullName = z.string().trim().min(1).max(120);
const designation = z.string().trim().min(1).max(80);
const phone = z.string().regex(PHONE, 'Must be 10 to 15 digits, with an optional leading +');

// ---------------------------------------------------------------------------
// BR-295: personal, contact, employment, bank and emergency details
// ---------------------------------------------------------------------------
/** Each pattern matches the CHECK of the same column in db/migrations/0246_warehouse_staff_profile_details.sql. */
const PIN_CODE = /^[1-9][0-9]{5}$/;
const EMPLOYEE_ID = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,29}$/;
const ACCOUNT_NUMBER = /^[0-9]{9,18}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Input validation, not a business rule: the floor of the date_of_birth CHECK. "Not in the future" is checked by the service against its clock. */
export const MIN_DATE_OF_BIRTH = '1900-01-01';

/** Trimmed, never blank: a whitespace-only string is 422, never stored as ''. */
const text = (max: number) => z.string().trim().min(1, 'Must not be blank').max(max);

export const genders = ['MALE', 'FEMALE', 'OTHER'] as const;
export const maritalStatuses = ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED'] as const;
/** The app's supported locales. */
export const preferredLanguages = ['en', 'ta'] as const;
export const bloodGroups = ['A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG'] as const;
export const idProofTypes = ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT'] as const;
export const employmentTypes = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY'] as const;
export const bankAccountTypes = ['SAVINGS', 'CURRENT'] as const;
export const emergencyRelationships = ['SPOUSE', 'PARENT', 'SIBLING', 'CHILD', 'FRIEND', 'OTHER'] as const;

const dateOfBirth = isoDate.refine((value) => value >= MIN_DATE_OF_BIRTH, {
  message: `Must be on or after ${MIN_DATE_OF_BIRTH}`,
});

/**
 * The BR-295 scalars, all optional and nullable (omitted or null is stored NULL). The ID proof
 * NUMBER is not one of them: it is accepted separately (`idProofNumber`, BR-298) and only its last
 * 4 characters are ever stored, so it never travels as a plain column value.
 */
const staffProfileFields = {
  dateOfBirth: dateOfBirth.nullable().optional(),
  gender: z.enum(genders).nullable().optional(),
  maritalStatus: z.enum(maritalStatuses).nullable().optional(),
  guardianName: text(120).nullable().optional(),
  nationality: text(60).nullable().optional(),
  preferredLanguage: z.enum(preferredLanguages).nullable().optional(),
  bloodGroup: z.enum(bloodGroups).nullable().optional(),
  /** PII like `phone`: never logged or audited. */
  altPhone: phone.nullable().optional(),
  /** Stored lower-cased. Not unique: staff do not sign in. */
  email: z.string().trim().max(254).email('Must be a valid email address').toLowerCase().nullable().optional(),
  addressLine: text(300).nullable().optional(),
  state: text(80).nullable().optional(),
  district: text(80).nullable().optional(),
  city: text(80).nullable().optional(),
  /** Indian PIN code. */
  pinCode: z.string().trim().regex(PIN_CODE, 'Must be a 6-digit Indian PIN code').nullable().optional(),
  idProofType: z.enum(idProofTypes).nullable().optional(),
  /** The name as printed on the ID. */
  idProofName: text(120).nullable().optional(),
  /** Unique case-insensitively among ACTIVE staff across all warehouses (409 STAFF_EMPLOYEE_ID_TAKEN). */
  employeeId: z
    .string()
    .trim()
    .regex(EMPLOYEE_ID, 'Must be 1 to 30 letters, digits, "/", "_" or "-", starting with a letter or digit')
    .nullable()
    .optional(),
  employmentType: z.enum(employmentTypes).nullable().optional(),
  /** Free text: no department taxonomy is configured. */
  department: text(80).nullable().optional(),
};
export type StaffProfileField = keyof typeof staffProfileFields;
export const staffProfileFieldNames = Object.keys(staffProfileFields) as StaffProfileField[];

/**
 * BR-298: the FULL ID proof number as typed, the same field as BR-297's admin login detail (at most
 * 40 characters; spaces and hyphens removed and upper-cased here; letters and digits only). The
 * service checks it against its type and keeps the last 4 characters only. Never echoed in a message.
 */
const idProofNumber = adminLoginDetailsFields.idProofNumber;

/**
 * BR-299: the kinds of file a staff record can carry, one upload each. Matches the doc_type CHECK of
 * warehouse_staff_attachments (db/migrations/0250_warehouse_staff_photo_and_attachments.sql).
 */
export const staffAttachmentDocTypes = [
  'ID_PROOF',
  'ADDRESS_PROOF',
  'BANK_PROOF',
  'APPOINTMENT_LETTER',
  'EMPLOYMENT_AGREEMENT',
  'EDUCATION',
  'EXPERIENCE',
  'OTHER',
] as const;
export type StaffAttachmentDocType = (typeof staffAttachmentDocTypes)[number];

/** BR-299: a STAFF_DOCUMENT upload for one document type. */
const staffAttachmentInput = z
  .object({ docType: z.enum(staffAttachmentDocTypes), uploadId: uuid('uploadId') })
  .strict();

/**
 * BR-299: at most one file per document type (so the length cap is the number of types, a payload
 * guard rather than a business threshold), and one upload can back only one entry.
 */
const staffAttachmentsInput = z
  .array(staffAttachmentInput)
  .max(staffAttachmentDocTypes.length)
  .superRefine((items, ctx) => {
    const seenTypes = new Set<string>();
    const seenUploads = new Set<string>();
    items.forEach((item, index) => {
      if (seenTypes.has(item.docType)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each document type can be given only once.', path: [index, 'docType'] });
      } else if (seenUploads.has(item.uploadId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each upload can be attached only once.', path: [index, 'uploadId'] });
      }
      seenTypes.add(item.docType);
      seenUploads.add(item.uploadId);
    });
  });

/** Create-time bank account. Only the last 4 digits of `accountNumber` are stored (as BR-53 for farmers). */
export const createStaffBankAccountBody = z
  .object({
    accountHolderName: text(120),
    bankName: text(120),
    accountNumber: z.string().trim().regex(ACCOUNT_NUMBER, 'Must be 9 to 18 digits'),
    ifsc: z.string().trim().toUpperCase().regex(IFSC, 'Must be an 11-character IFSC, e.g. SBIN0001234'),
    branchName: text(120),
    accountType: z.enum(bankAccountTypes),
  })
  .strict();
export type CreateStaffBankAccountBody = z.infer<typeof createStaffBankAccountBody>;

export const createStaffEmergencyContactBody = z
  .object({
    name: text(120),
    relationship: z.enum(emergencyRelationships),
    phone,
    altPhone: phone.optional(),
    address: text(300).optional(),
  })
  .strict();
export type CreateStaffEmergencyContactBody = z.infer<typeof createStaffEmergencyContactBody>;

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------
export const staffIdParams = z.object({ id: uuid('id') }).strict();
export type StaffIdParams = z.infer<typeof staffIdParams>;

export const attendanceDateParams = z.object({ date: isoDate }).strict();
export type AttendanceDateParams = z.infer<typeof attendanceDateParams>;

export const staffDayParams = z.object({ staffId: uuid('staffId'), date: isoDate }).strict();
export type StaffDayParams = z.infer<typeof staffDayParams>;

// ---------------------------------------------------------------------------
// Staff: bodies and queries
// ---------------------------------------------------------------------------
export const createStaffBody = z
  .object({
    fullName,
    designation,
    phone: phone.optional(),
    joinedOn: isoDate,
    /** Required for an actor not assigned to a warehouse (Main, Super Admin, Tohfa Admin). */
    warehouseId: uuid('warehouseId').optional(),
    status: staffStatusEnum.default('ACTIVE'),
    ...staffProfileFields,
    /** BR-298: needs `idProofType`; only its last 4 characters are stored. */
    idProofNumber,
    /** BR-299: the id of the actor's own STAFF_PHOTO upload. */
    photoUploadId: uuid('photoUploadId').nullable().optional(),
    /** BR-299: the actor's own STAFF_DOCUMENT uploads, one per document type. Create-only. */
    documents: staffAttachmentsInput.optional(),
    bankAccount: createStaffBankAccountBody.nullable().optional(),
    emergencyContact: createStaffEmergencyContactBody.nullable().optional(),
  })
  .strict();
export type CreateStaffBody = z.infer<typeof createStaffBody>;

export const updateStaffBody = z
  .object({
    fullName: fullName.optional(),
    designation: designation.optional(),
    /** `null` clears the phone number. */
    phone: phone.nullable().optional(),
    joinedOn: isoDate.optional(),
    status: staffStatusEnum.optional(),
    /** `null` clears a field. Bank account and emergency contact have their own routes. */
    ...staffProfileFields,
    /**
     * BR-298: `null` clears it. Checked against `idProofType` from this body, else the stored one.
     * Changing or clearing `idProofType` without a new number clears the stored last 4.
     */
    idProofNumber,
    /** BR-299: a new STAFF_PHOTO upload sets or replaces the photo; `null` removes it. */
    photoUploadId: uuid('photoUploadId').nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field must be provided' });
export type UpdateStaffBody = z.infer<typeof updateStaffBody>;

export const listStaffQuery = z
  .object({
    warehouseId: uuid('warehouseId').optional(),
    status: staffStatusEnum.optional(),
    /** Case-insensitive match on name or staff code. */
    q: z.string().trim().min(1).max(100).optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export type ListStaffQuery = z.infer<typeof listStaffQuery>;

// ---------------------------------------------------------------------------
// Staff sub-resources (bank account, documents, emergency contact, BR-167)
// ---------------------------------------------------------------------------
export const staffBankAccountBody = z
  .object({
    accountHolderName: z.string().trim().min(1).max(120),
    accountNumber: z.string().trim().min(1).max(50),
    ifsc: z.string().trim().min(1).max(20),
    bankName: z.string().trim().min(1).max(100),
    branchName: z.string().trim().min(1).max(100),
  })
  .strict();
export type StaffBankAccountBody = z.infer<typeof staffBankAccountBody>;

export const staffBankAccountResponse = z
  .object({
    id: z.string().uuid(),
    staffId: z.string().uuid(),
    accountHolderName: z.string(),
    /** Null when the account was created through POST /admin/warehouse-staff (last 4 digits only, BR-295). */
    accountNumber: z.string().nullable(),
    accountNumberLast4: z.string().nullable(),
    accountType: z.enum(bankAccountTypes).nullable(),
    ifsc: z.string(),
    bankName: z.string(),
    branchName: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type StaffBankAccountResponse = z.infer<typeof staffBankAccountResponse>;

export const staffDocumentTypes = ['AADHAAR', 'PAN', 'DRIVING_LICENSE', 'PASSBOOK'] as const;
export const staffDocumentTypeEnum = z.enum(staffDocumentTypes);
export type StaffDocumentType = z.infer<typeof staffDocumentTypeEnum>;

export const staffDocumentBody = z
  .object({
    type: staffDocumentTypeEnum,
    documentNumber: z.string().trim().min(1).max(50),
    fileUrl: z.string().trim().url(),
  })
  .strict();
export type StaffDocumentBody = z.infer<typeof staffDocumentBody>;

export const staffDocumentResponse = z
  .object({
    id: z.string().uuid(),
    staffId: z.string().uuid(),
    type: staffDocumentTypeEnum,
    documentNumber: z.string(),
    fileUrl: z.string(),
    createdAt: z.string(),
  })
  .strict();
export type StaffDocumentResponse = z.infer<typeof staffDocumentResponse>;

export const listStaffDocumentsResponse = z
  .object({
    items: z.array(staffDocumentResponse),
  })
  .strict();
export type ListStaffDocumentsResponse = z.infer<typeof listStaffDocumentsResponse>;

export const staffEmergencyContactBody = z
  .object({
    name: z.string().trim().min(1).max(120),
    relationship: z.string().trim().min(1).max(50),
    mobile: phone,
  })
  .strict();
export type StaffEmergencyContactBody = z.infer<typeof staffEmergencyContactBody>;

export const staffEmergencyContactResponse = z
  .object({
    id: z.string().uuid(),
    staffId: z.string().uuid(),
    name: z.string(),
    relationship: z.string(),
    mobile: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type StaffEmergencyContactResponse = z.infer<typeof staffEmergencyContactResponse>;

// ---------------------------------------------------------------------------
// Attendance: bodies and queries
// ---------------------------------------------------------------------------
const instant = z.string().datetime({ offset: true, message: 'Must be an ISO 8601 date-time with an offset' });

const attendanceFields = {
  status: attendanceStatusEnum,
  checkIn: instant.optional(),
  checkOut: instant.optional(),
  note: z.string().trim().min(1).max(500).optional(),
};

type AttendanceFields = {
  status: AttendanceStatus;
  checkIn?: string | undefined;
  checkOut?: string | undefined;
};

/** Mirrors the three CHECKs on staff_attendance, so a bad body is a 422 and never a failed insert. */
function checkTimes(value: AttendanceFields, ctx: z.RefinementCtx): void {
  if (value.status !== 'PRESENT' && (value.checkIn !== undefined || value.checkOut !== undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'checkIn and checkOut can only be given for a PRESENT day',
      path: [value.checkIn !== undefined ? 'checkIn' : 'checkOut'],
    });
    return;
  }
  if (value.checkOut !== undefined && value.checkIn === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'checkOut needs a checkIn', path: ['checkOut'] });
    return;
  }
  if (value.checkIn !== undefined && value.checkOut !== undefined && Date.parse(value.checkOut) < Date.parse(value.checkIn)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'checkOut cannot be before checkIn', path: ['checkOut'] });
  }
}

export const markAttendanceBody = z.object(attendanceFields).strict().superRefine(checkTimes);
export type MarkAttendanceBody = z.infer<typeof markAttendanceBody>;

/** Upper bound on one bulk request: a payload-size guard, not a business rule. */
const MAX_BULK_ENTRIES = 200;

export const bulkAttendanceBody = z
  .object({
    entries: z
      .array(z.object({ staffId: uuid('staffId'), ...attendanceFields }).strict().superRefine(checkTimes))
      .min(1)
      .max(MAX_BULK_ENTRIES)
      .refine((entries) => new Set(entries.map((entry) => entry.staffId)).size === entries.length, {
        message: 'A staff member can appear only once in one request',
      }),
  })
  .strict();
export type BulkAttendanceBody = z.infer<typeof bulkAttendanceBody>;

export const rollCallQuery = z
  .object({ date: isoDate.optional(), warehouseId: uuid('warehouseId').optional() })
  .strict();
export type RollCallQuery = z.infer<typeof rollCallQuery>;

export const listAttendanceQuery = z
  .object({
    staffId: uuid('staffId').optional(),
    warehouseId: uuid('warehouseId').optional(),
    status: attendanceStatusEnum.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine(dateRange, DATE_RANGE_MESSAGE);
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuery>;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Either `month` (YYYY-MM) or `from` and `to`; the span cap is system_config, enforced by the service. */
export const attendanceSummaryQuery = z
  .object({
    staffId: uuid('staffId').optional(),
    warehouseId: uuid('warehouseId').optional(),
    month: z.string().regex(MONTH, 'Must be YYYY-MM').optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .strict()
  .refine(
    (value) => (value.month !== undefined) !== (value.from !== undefined || value.to !== undefined),
    { message: 'Give either month, or both from and to' },
  )
  .refine((value) => value.month !== undefined || (value.from !== undefined && value.to !== undefined), {
    message: 'from and to must be given together',
    path: ['to'],
  })
  .refine(dateRange, DATE_RANGE_MESSAGE);
export type AttendanceSummaryQuery = z.infer<typeof attendanceSummaryQuery>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------
const pageMeta = z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() });

export const staffResponse = z.object({
  id: z.string().uuid(),
  staffCode: z.string(),
  warehouseId: z.string().uuid(),
  fullName: z.string(),
  designation: z.string(),
  phone: z.string().nullable(),
  joinedOn: z.string(),
  status: staffStatusEnum,
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
});
export type StaffResponse = z.infer<typeof staffResponse>;

/** BR-295: the detail read (GET by id, and the POST / PATCH result). The list keeps `staffResponse`. */
export const staffDetailResponse = staffResponse.extend({
  dateOfBirth: z.string().nullable(),
  gender: z.enum(genders).nullable(),
  maritalStatus: z.enum(maritalStatuses).nullable(),
  guardianName: z.string().nullable(),
  nationality: z.string().nullable(),
  preferredLanguage: z.enum(preferredLanguages).nullable(),
  bloodGroup: z.enum(bloodGroups).nullable(),
  altPhone: z.string().nullable(),
  email: z.string().nullable(),
  addressLine: z.string().nullable(),
  state: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  pinCode: z.string().nullable(),
  idProofType: z.enum(idProofTypes).nullable(),
  idProofName: z.string().nullable(),
  /** BR-298: the last 4 characters only; the full number is never stored or answered. */
  idProofNumberLast4: z.string().regex(/^[A-Z0-9]{4}$/).nullable(),
  employeeId: z.string().nullable(),
  employmentType: z.enum(employmentTypes).nullable(),
  department: z.string().nullable(),
  /** BR-299: a 15-minute signed read URL of the photo (never the storage key), or null. */
  photoUrl: z.string().nullable(),
  /** BR-299: the files uploaded for this record, oldest first; each URL is signed for 15 minutes. */
  documents: z.array(
    z.object({
      id: z.string().uuid(),
      docType: z.enum(staffAttachmentDocTypes),
      mimeType: z.string(),
      fileUrl: z.string(),
      createdAt: z.string(),
    }),
  ),
  bankAccount: z
    .object({
      accountHolderName: z.string(),
      bankName: z.string(),
      /** Never the full number. Null only for a legacy row whose number does not end in 4 digits. */
      accountNumberLast4: z.string().nullable(),
      ifsc: z.string(),
      branchName: z.string(),
      /** Null for an account set through the older follow-up route, which has no type. */
      accountType: z.enum(bankAccountTypes).nullable(),
    })
    .nullable(),
  emergencyContact: z
    .object({
      name: z.string(),
      /** One of SPOUSE ... OTHER when written by POST; free text when written by the follow-up PUT route. */
      relationship: z.string(),
      phone: z.string(),
      altPhone: z.string().nullable(),
      address: z.string().nullable(),
    })
    .nullable(),
});
export type StaffDetailResponse = z.infer<typeof staffDetailResponse>;

/**
 * BR-84r (owner decision 2026-12-16): what a caller WITHOUT admin.staff.manage (a Sub Warehouse
 * Admin) gets of a staff member: id, name and designation, nothing else. One shape for a list row
 * and for the detail read. `.strict()` and built by an explicit pick() in the service, so a field
 * added to the internal model can never reach it (an allow-list, CLAUDE.md 2.5).
 */
export const staffLimitedResponse = z
  .object({
    id: z.string().uuid(),
    fullName: z.string(),
    designation: z.string(),
  })
  .strict();
export type StaffLimitedResponse = z.infer<typeof staffLimitedResponse>;

/** GET /admin/warehouse-staff/{id}: the full detail for a holder of admin.staff.manage, else the limited shape. */
export const staffDetailReadResponse = z.union([staffDetailResponse, staffLimitedResponse]);
export type StaffDetailReadResponse = z.infer<typeof staffDetailReadResponse>;

/** List rows: `staffResponse` for a holder of admin.staff.manage, else `staffLimitedResponse` (BR-84r). */
export const listStaffResponse = z.object({ items: z.array(z.union([staffResponse, staffLimitedResponse])), page: pageMeta });
export type ListStaffResponse = z.infer<typeof listStaffResponse>;

export const attendanceResponse = z.object({
  id: z.string().uuid(),
  staffId: z.string().uuid(),
  staffCode: z.string(),
  staffName: z.string(),
  designation: z.string(),
  warehouseId: z.string().uuid(),
  workDate: z.string(),
  status: attendanceStatusEnum,
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  note: z.string().nullable(),
  markedBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
});
export type AttendanceResponse = z.infer<typeof attendanceResponse>;

/**
 * BR-84r: one attendance row for a caller without admin.staff.manage: whose day (staff id, name,
 * designation) and the day's attendance. No row id, staff code, warehouse, marker or timestamps.
 */
export const attendanceLimitedResponse = z
  .object({
    staffId: z.string().uuid(),
    staffName: z.string(),
    designation: z.string(),
    workDate: z.string(),
    status: attendanceStatusEnum,
    checkIn: z.string().nullable(),
    checkOut: z.string().nullable(),
    note: z.string().nullable(),
  })
  .strict();
export type AttendanceLimitedResponse = z.infer<typeof attendanceLimitedResponse>;

/** A mark response or an attendance list row: full with admin.staff.manage, else limited (BR-84r). */
export const attendanceReadResponse = z.union([attendanceResponse, attendanceLimitedResponse]);
export type AttendanceReadResponse = z.infer<typeof attendanceReadResponse>;

export const listAttendanceResponse = z.object({
  items: z.array(attendanceReadResponse),
  /** Exact counts over EVERY row matching the filters, not only this page. */
  summary: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    leave: z.number().int(),
    total: z.number().int(),
  }),
  page: pageMeta,
});
export type ListAttendanceResponse = z.infer<typeof listAttendanceResponse>;

export const bulkAttendanceResponse = z.object({
  date: z.string(),
  items: z.array(attendanceReadResponse),
  created: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
});
export type BulkAttendanceResponse = z.infer<typeof bulkAttendanceResponse>;

export const rollCallItemResponse = z.object({
  staffId: z.string().uuid(),
  staffCode: z.string(),
  staffName: z.string(),
  designation: z.string(),
  warehouseId: z.string().uuid(),
  staffStatus: staffStatusEnum,
  /** Null: not marked yet ("Not Checked In" in the design). */
  attendance: z
    .object({
      id: z.string().uuid(),
      status: attendanceStatusEnum,
      checkIn: z.string().nullable(),
      checkOut: z.string().nullable(),
      note: z.string().nullable(),
    })
    .nullable(),
});
export type RollCallItemResponse = z.infer<typeof rollCallItemResponse>;

/** BR-84r: a roll-call row for a caller without admin.staff.manage. */
export const rollCallItemLimitedResponse = z
  .object({
    staffId: z.string().uuid(),
    staffName: z.string(),
    designation: z.string(),
    attendance: z
      .object({
        status: attendanceStatusEnum,
        checkIn: z.string().nullable(),
        checkOut: z.string().nullable(),
        note: z.string().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type RollCallItemLimitedResponse = z.infer<typeof rollCallItemLimitedResponse>;

export const rollCallResponse = z.object({
  date: z.string(),
  items: z.array(z.union([rollCallItemResponse, rollCallItemLimitedResponse])),
  summary: z.object({
    present: z.number().int(),
    absent: z.number().int(),
    leave: z.number().int(),
    notMarked: z.number().int(),
    total: z.number().int(),
  }),
});
export type RollCallResponse = z.infer<typeof rollCallResponse>;

const staffCounts = z.object({
  present: z.number().int(),
  absent: z.number().int(),
  leave: z.number().int(),
  /** present + absent + leave: the days that have a row. Unmarked days are not counted. */
  marked: z.number().int(),
});

export const staffSummaryRowResponse = staffCounts.extend({
  staffId: z.string().uuid(),
  staffCode: z.string(),
  staffName: z.string(),
  designation: z.string(),
  warehouseId: z.string().uuid(),
});

/** BR-84r: one staff member's counts for a caller without admin.staff.manage. */
export const staffSummaryRowLimitedResponse = staffCounts
  .extend({
    staffId: z.string().uuid(),
    staffName: z.string(),
    designation: z.string(),
  })
  .strict();

export const attendanceSummaryResponse = z.object({
  from: z.string(),
  to: z.string(),
  totals: staffCounts,
  byStaff: z.array(z.union([staffSummaryRowResponse, staffSummaryRowLimitedResponse])),
});
export type AttendanceSummaryResponse = z.infer<typeof attendanceSummaryResponse>;

const historyChangeFields = {
  action: z.enum(['CREATED', 'UPDATED']),
  fromStatus: attendanceStatusEnum.nullable(),
  fromCheckIn: z.string().nullable(),
  fromCheckOut: z.string().nullable(),
  fromNote: z.string().nullable(),
  toStatus: attendanceStatusEnum,
  toCheckIn: z.string().nullable(),
  toCheckOut: z.string().nullable(),
  toNote: z.string().nullable(),
  /** When the change was made: part of the attendance record itself. */
  createdAt: z.string(),
};

export const attendanceHistoryItemResponse = z.object({
  id: z.string().uuid(),
  ...historyChangeFields,
  changedBy: z.string().uuid(),
});

/** BR-84r: a change of the day for a caller without admin.staff.manage: no row id, no admin who made it. */
export const attendanceHistoryItemLimitedResponse = z.object(historyChangeFields).strict();

export const attendanceHistoryResponse = z.object({
  items: z.array(z.union([attendanceHistoryItemResponse, attendanceHistoryItemLimitedResponse])),
});
export type AttendanceHistoryResponse = z.infer<typeof attendanceHistoryResponse>;
