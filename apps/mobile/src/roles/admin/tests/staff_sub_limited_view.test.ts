/**
 * BR-84r (owner decision): a caller WITHOUT admin.staff.manage (the Sub
 * Warehouse Admin) sees only a floor staff member's name, designation and
 * attendance. The server answers such a caller with the limited shapes
 * (`WarehouseStaffLimited`, `StaffAttendanceLimited`, `StaffRollCallItemLimited`,
 * the limited summary / history rows): the other keys are absent, not null.
 *
 * Pinned here, on the pure layer the screens use:
 *   - a limited DTO maps to a view model with NO invented fields (no '' staff
 *     code, no fake status / joined-on / phone / warehouse / timestamps);
 *   - the Staff Detail section decision (staffDetailSections) gates every
 *     staff-code / status / warehouse / joined-on / phone line and the
 *     personal, bank, emergency, document, photo and activity sections on BOTH
 *     admin.staff.manage AND the data being present in the response;
 *   - Main / Super with the full DTO still get every section, exactly as before;
 *   - limited roll call, attendance, summary and history rows map without
 *     crashing, with stable React keys derived from data that is present;
 *   - the screens are wired to those decisions (source-reading checks).
 *
 * Pure: plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type {
  AttendanceHistoryDto,
  AttendanceLimitedDto,
  AttendanceSummaryDto,
  RollCallDto,
} from '../api/attendance';
import { isFullAttendanceDto, isFullRollCallItem } from '../api/attendance';
import type { StaffDetailDto, StaffDto, StaffLimitedDto } from '../api/staff';
import { isFullStaffDto } from '../api/staff';
import { t } from '../i18n';
import { makeCan } from '../permissions/can';
import { DEMO_ROLE_PERMISSIONS } from '../permissions/demoGrants';
import { SUPER_ADMIN_PERMISSIONS } from '../permissions/superAdminGrants';
import { activeStaffCount } from '../screens/warehouse/warehouse-admin/overviewFigures';
import {
  filterRollCall,
  makeWarehouseNameOf,
  staffBasicInfoRows,
  staffDetailSections,
  staffRowA11yLabel,
  staffRowMeta,
  toAttendanceChanges,
  toHistoryEntry,
  toRollCallRows,
  toStaffMember,
  toSummaryRows,
} from '../screens/warehouse/staff-attendance/mappers';
import { mergeStaffAccounts } from '../screens/warehouse/staff-attendance/staffAccountsMerge';

const subCan = makeCan(DEMO_ROLE_PERMISSIONS.SUB_WH_ADMIN);
const mainCan = makeCan(DEMO_ROLE_PERMISSIONS.MAIN_WH_ADMIN);
const superCan = makeCan(SUPER_ADMIN_PERMISSIONS);

const WH_A = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-10-14T20:00:00.000Z');
const nameOf = makeWarehouseNameOf({}, [{ warehouseId: WH_A, warehouseName: 'Coonoor' }]);

const LIMITED: StaffLimitedDto = { id: STAFF_ID, fullName: 'Ravi Kumar', designation: 'Loader' };

const FULL: StaffDto = {
  id: STAFF_ID,
  staffCode: 'STF-0001',
  warehouseId: WH_A,
  fullName: 'Ravi Kumar',
  designation: 'Loader',
  phone: '+919876543210',
  joinedOn: '2026-08-12',
  status: 'ACTIVE',
  createdAt: '2026-08-12T04:00:00.000Z',
  updatedAt: null,
};

const FULL_DETAIL: StaffDetailDto = {
  ...FULL,
  dateOfBirth: '1990-01-02',
  gender: 'MALE',
  preferredLanguage: 'ta',
  bloodGroup: 'O_POS',
  altPhone: null,
  email: 'ravi@example.com',
  addressLine: '1 Main Road',
  state: 'Tamil Nadu',
  district: 'Nilgiris',
  city: 'Coonoor',
  pinCode: '643101',
  idProofType: 'AADHAAR',
  idProofNumberLast4: '1234',
  employeeId: 'EMP-1',
  employmentType: 'FULL_TIME',
  department: 'Stores',
  photoUrl: 'https://files.example/photo.jpg',
  documents: [{ id: 'doc-1', docType: 'ID_PROOF', mimeType: 'image/jpeg', fileUrl: 'https://files.example/d.jpg', createdAt: '2026-08-12T04:00:00.000Z' }],
  bankAccount: { accountHolderName: 'Ravi', bankName: 'SBI', accountNumberLast4: '9876', ifsc: 'SBIN0001234', branchName: 'Coonoor', accountType: 'SAVINGS' },
  emergencyContact: { name: 'Lakshmi', relationship: 'SPOUSE', phone: '+919800000000', altPhone: null, address: null },
};

const MISSING_FOR_LIMITED = ['staffCode', 'phone', 'joinedOn', 'joinedOnText', 'status', 'warehouseId', 'warehouseName', 'createdAtText', 'updatedAtText'] as const;

describe('BR-84r: the API layer tells a limited DTO from a full one', () => {
  it('BR-84r: isFullStaffDto is false for WarehouseStaffLimited, true for the full shape', () => {
    expect(isFullStaffDto(LIMITED)).toBe(false);
    expect(isFullStaffDto(FULL)).toBe(true);
    expect(isFullStaffDto(FULL_DETAIL)).toBe(true);
  });

  it('BR-84r: isFullAttendanceDto / isFullRollCallItem recognise the limited rows', () => {
    const limited: AttendanceLimitedDto = { staffId: STAFF_ID, staffName: 'Ravi', designation: 'Loader', workDate: '2026-10-14', status: 'PRESENT', checkIn: null, checkOut: null, note: null };
    expect(isFullAttendanceDto(limited)).toBe(false);
    expect(isFullRollCallItem({ staffId: STAFF_ID, staffName: 'Ravi', designation: 'Loader', attendance: null })).toBe(false);
  });
});

describe('BR-84r: a limited staff DTO maps without invented fields', () => {
  it('BR-84r: a limited staff DTO maps without invented fields (no staffCode/phone/joinedOn/status)', () => {
    const member = toStaffMember(LIMITED, nameOf);
    expect(member.id).toBe(STAFF_ID);
    expect(member.name).toBe('Ravi Kumar');
    expect(member.designation).toBe('Loader');
    for (const key of MISSING_FOR_LIMITED) expect(member[key]).toBeUndefined();
    // Nothing fabricated: no blank strings and no "Another warehouse" placeholder.
    for (const value of Object.values(member)) {
      expect(value).not.toBe('');
      expect(value).not.toBe(t('staff.warehouse.other'));
    }
  });

  it('BR-84r: the full DTO still maps every field exactly as before', () => {
    const member = toStaffMember(FULL, nameOf);
    expect(member.staffCode).toBe('STF-0001');
    expect(member.phone).toBe('+919876543210');
    expect(member.joinedOn).toBe('2026-08-12');
    expect(member.status).toBe('ACTIVE');
    expect(member.warehouseId).toBe(WH_A);
    expect(member.warehouseName).toBe('Coonoor');
    expect(member.updatedAtText).toBeNull();
    expect(typeof member.createdAtText).toBe('string');
  });
});

describe('BR-84r: Staff Detail sections are gated on manage AND the data being present', () => {
  const ALL_OFF = {
    staffCode: false,
    status: false,
    warehouse: false,
    joinedOn: false,
    phone: false,
    hrNote: false,
    profileDetails: false,
    photo: false,
    documents: false,
    activity: false,
  };

  it('BR-84r: Sub sees no bank, emergency, document, personal sections', () => {
    const member = toStaffMember(LIMITED, nameOf);
    expect(staffDetailSections(member, LIMITED, subCan)).toEqual(ALL_OFF);
  });

  it('BR-84r: without admin.staff.manage nothing extra is drawn even if a full DTO arrived', () => {
    const member = toStaffMember(FULL_DETAIL, nameOf);
    expect(staffDetailSections(member, FULL_DETAIL, subCan)).toEqual(ALL_OFF);
  });

  it('BR-84r: Main/Super with full DTO still get every section', () => {
    const member = toStaffMember(FULL_DETAIL, nameOf);
    const ALL_ON = Object.fromEntries(Object.keys(ALL_OFF).map((k) => [k, true]));
    expect(staffDetailSections(member, FULL_DETAIL, mainCan)).toEqual(ALL_ON);
    expect(staffDetailSections(member, FULL_DETAIL, superCan)).toEqual(ALL_ON);
  });

  it('BR-84r: a manage holder looking at a limited answer gets no blank sections either', () => {
    const member = toStaffMember(LIMITED, nameOf);
    expect(staffDetailSections(member, LIMITED, mainCan)).toEqual(ALL_OFF);
  });

  it('BR-84r: a full list row (detail not loaded yet) shows the basic lines but no profile sections', () => {
    const member = toStaffMember(FULL, nameOf);
    const s = staffDetailSections(member, undefined, mainCan);
    expect(s.staffCode && s.status && s.warehouse && s.joinedOn && s.phone && s.hrNote && s.activity).toBe(true);
    expect(s.profileDetails || s.photo || s.documents).toBe(false);
  });

  it('BR-84r: Sub basic information lists name and designation only', () => {
    const member = toStaffMember(LIMITED, nameOf);
    const rows = staffBasicInfoRows(member, staffDetailSections(member, LIMITED, subCan));
    expect(rows.map((r) => r.labelKey)).toEqual(['staff.field.name', 'staff.field.designation']);
    expect(rows.map((r) => r.value)).toEqual(['Ravi Kumar', 'Loader']);
  });

  it('BR-84r: Main basic information keeps every line, phone "none" included', () => {
    const member = toStaffMember({ ...FULL, phone: null }, nameOf);
    const rows = staffBasicInfoRows(member, staffDetailSections(member, undefined, mainCan));
    expect(rows.map((r) => r.labelKey)).toEqual([
      'staff.field.name',
      'staff.field.staffCode',
      'staff.field.designation',
      'staff.field.status',
      'staff.field.warehouse',
      'staff.field.joinedOn',
      'staff.field.phone',
    ]);
    expect(rows.find((r) => r.labelKey === 'staff.field.phone')?.value).toBe(t('staff.common.none'));
    expect(rows.every((r) => r.value !== '')).toBe(true);
  });

  it('BR-84r: a roster row of a limited member reads its designation, never a blank staff code', () => {
    const limited = toStaffMember(LIMITED, nameOf);
    expect(staffRowMeta(limited, false)).toBe('Loader');
    expect(staffRowMeta(limited, true)).toBe('Loader');
    expect(staffRowA11yLabel(limited)).toBe('Ravi Kumar');
    const full = toStaffMember(FULL, nameOf);
    expect(staffRowMeta(full, false)).toBe(t('staff.list.meta', { code: 'STF-0001', designation: 'Loader' }));
    expect(staffRowMeta(full, true)).toBe(t('staff.list.metaWithWarehouse', { code: 'STF-0001', designation: 'Loader', warehouse: 'Coonoor' }));
    expect(staffRowA11yLabel(full)).toBe(t('staff.list.rowA11y', { name: 'Ravi Kumar', code: 'STF-0001' }));
  });
});

describe('BR-84r: limited attendance rows map without invented fields', () => {
  const limitedRollCall: RollCallDto = {
    date: '2026-10-14',
    items: [
      { staffId: 'a', staffName: 'Arun', designation: 'Picker', attendance: { status: 'PRESENT', checkIn: '2026-10-14T03:30:00.000Z', checkOut: null, note: null } },
      { staffId: 'b', staffName: 'Bala', designation: 'Loader', attendance: null },
    ],
    summary: { present: 1, absent: 0, leave: 0, notMarked: 1, total: 2 },
  };

  it('BR-84r: a limited roll call maps with no staff code or warehouse, and search does not crash', () => {
    const rows = toRollCallRows(limitedRollCall, nameOf, NOW);
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.staffCode).toBeUndefined();
      expect(r.warehouseId).toBeUndefined();
      expect(r.warehouseName).toBeUndefined();
    }
    expect(rows[0]?.status).toBe('PRESENT');
    expect(rows[0]?.checkIn).toBe('2026-10-14T03:30:00.000Z');
    expect(rows[1]?.status).toBeNull();
    expect(filterRollCall(rows, 'All', 'loader').map((r) => r.staffId)).toEqual(['b']);
    expect(filterRollCall(rows, 'All', 'arun').map((r) => r.staffId)).toEqual(['a']);
    expect(filterRollCall(rows, 'All', 'STF')).toEqual([]);
  });

  it('BR-84r: a limited attendance row gets a stable key from staff and day, not an invented id', () => {
    const a: AttendanceLimitedDto = { staffId: 'a', staffName: 'Arun', designation: 'Picker', workDate: '2026-10-14', status: 'ABSENT', checkIn: null, checkOut: null, note: null };
    const b: AttendanceLimitedDto = { ...a, workDate: '2026-10-13' };
    const ea = toHistoryEntry(a, NOW);
    const eb = toHistoryEntry(b, NOW);
    expect(ea.id).toBe('a:2026-10-14');
    expect(eb.id).not.toBe(ea.id);
    expect(toHistoryEntry(a, NOW).id).toBe(ea.id);
    expect(ea.name).toBe('Arun');
    expect(ea.status).toBe('ABSENT');
  });

  it('BR-84r: a full attendance row keeps its server id', () => {
    const full = {
      id: 'att-1',
      staffId: 'a',
      staffCode: 'STF-0001',
      staffName: 'Arun',
      designation: 'Picker',
      warehouseId: WH_A,
      workDate: '2026-10-14',
      status: 'PRESENT' as const,
      checkIn: null,
      checkOut: null,
      note: null,
      markedBy: 'u-1',
      createdAt: '2026-10-14T04:00:00.000Z',
      updatedAt: null,
    };
    expect(toHistoryEntry(full, NOW).id).toBe('att-1');
  });

  it('BR-84r: limited history changes get distinct, defined keys', () => {
    const dto: AttendanceHistoryDto = {
      items: [
        { action: 'CREATED', fromStatus: null, fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: null, toCheckOut: null, toNote: null, createdAt: '2026-10-14T04:00:00.000Z' },
        { action: 'UPDATED', fromStatus: 'PRESENT', fromCheckIn: null, fromCheckOut: null, fromNote: null, toStatus: 'PRESENT', toCheckIn: '2026-10-14T04:00:00.000Z', toCheckOut: null, toNote: null, createdAt: '2026-10-14T04:00:00.000Z' },
      ],
    };
    const changes = toAttendanceChanges(dto, NOW);
    expect(changes).toHaveLength(2);
    const ids = changes.map((c) => c.id);
    for (const id of ids) {
      expect(typeof id).toBe('string');
      expect(id).not.toBe('');
    }
    expect(new Set(ids).size).toBe(2);
    expect(changes.map((c) => c.action)).toEqual(['CREATED', 'UPDATED']);
  });

  it('BR-84r: a limited summary maps to the same counts', () => {
    const dto: AttendanceSummaryDto = {
      from: '2026-10-01',
      to: '2026-10-14',
      totals: { present: 3, absent: 1, leave: 0, marked: 4 },
      byStaff: [{ staffId: 'a', staffName: 'Arun', designation: 'Picker', present: 3, absent: 1, leave: 0, marked: 4 }],
    };
    expect(toSummaryRows(dto)).toEqual([{ staffId: 'a', name: 'Arun', designation: 'Picker', present: 3, absent: 1, leave: 0, marked: 4 }]);
  });

  it('BR-84r: the warehouse staff count does not drop limited roll-call rows', () => {
    // The roll call is requested narrowed to the warehouse; a limited row carries no warehouse or status to check.
    expect(activeStaffCount(limitedRollCall, WH_A)).toBe(2);
  });
});

describe('BR-84r: the merged Staff list handles limited members', () => {
  it('BR-84r: a limited member gets no status badge, survives the status filter the server applied, and search does not crash', () => {
    const member = toStaffMember(LIMITED, nameOf);
    const rows = mergeStaffAccounts({ staff: [member], admins: [], filters: { q: 'load', status: 'ACTIVE', type: 'ALL', warehouseId: undefined }, labelOf: (k) => k });
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row?.kind).toBe('staff');
    if (row?.kind === 'staff') {
      expect(row.statusKey).toBeNull();
      expect(row.tone).toBeNull();
      expect(row.phone).toBeUndefined();
    }
    expect(mergeStaffAccounts({ staff: [member], admins: [], filters: { q: 'stf-', status: 'All', type: 'ALL', warehouseId: undefined }, labelOf: (k) => k })).toEqual([]);
  });
});

describe('BR-84r: the screens are wired to the limited-view decisions', () => {
  const dir = path.join(__dirname, '..', 'screens', 'warehouse', 'staff-attendance');
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');

  it('BR-84r: Staff Detail draws its sections from staffDetailSections, never unconditionally', () => {
    const src = read('StaffDetailScreen.tsx');
    expect(src).toMatch(/staffDetailSections\(/);
    expect(src).toMatch(/staffBasicInfoRows\(/);
    // No direct staff-code / phone / joined-on / warehouse lines that bypass the decision.
    expect(src).not.toMatch(/value:\s*member\.staffCode/);
    expect(src).not.toMatch(/member\.phone\s*\?\?/);
    expect(src).not.toMatch(/value:\s*member\.joinedOnText/);
    // Profile (personal, bank, emergency), photo, documents, HR note and activity each sit behind a section flag.
    expect(src).toMatch(/sections\.profileDetails/);
    expect(src).toMatch(/sections\.photo/);
    expect(src).toMatch(/sections\.documents/);
    expect(src).toMatch(/sections\.hrNote/);
    expect(src).toMatch(/sections\.activity/);
    expect(src).toMatch(/sections\.status/);
  });

  it('BR-84r: the roster rows use staffRowMeta and hide a status the response did not carry', () => {
    const staffScreen = read('StaffScreen.tsx');
    expect(staffScreen).toMatch(/staffRowMeta\(/);
    expect(staffScreen).toMatch(/staffRowA11yLabel\(/);
    // The status badge is drawn only behind a presence check.
    expect(staffScreen).toMatch(/staff\.status !== undefined \? <StatusBadge label=\{staffStatusLabel\(staff\.status\)\}/);
    const listScreen = read('StaffListScreen.tsx');
    expect(listScreen).toMatch(/staff\.status\s*===\s*undefined|staff\.status\s*!==\s*undefined/);
    expect(listScreen).toMatch(/staff\.warehouseName\s*!==\s*undefined|staff\.warehouseName\s*===\s*undefined/);
  });

  it('BR-84r: the roll call shows a warehouse only when the row carries one', () => {
    const src = read('AttendanceScreen.tsx');
    expect(src).toMatch(/row\.warehouseName\s*!==\s*undefined/);
  });
});
