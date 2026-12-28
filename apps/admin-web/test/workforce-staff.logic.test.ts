/**
 * The staff part of Workforce & Staff, ported from the Super Admin mobile tests (origin/Dev
 * apps/mobile/src/roles/admin/tests/mappers_staffAttendance.test.ts staff parts,
 * staff_sub_limited_view.test.ts staff parts, staff_accounts_merge.test.ts,
 * staff_active_count.test.ts, api_staffAttendance.test.ts staff paths) plus web-only decisions
 * (query params, scope from the signed-in role, add-staff target, masking). Grants are read from
 * the real docs/rbac.json, never a role name.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  isFullStaffDto,
  rollCallQueryParams,
  monthSummaryQueryParams,
  staffDeactivatePath,
  staffListQueryParams,
  staffPath,
  type StaffDetailDto,
  type StaffDto,
  type StaffLimitedDto,
} from '../src/app/features/workforce/workforce-staff.api';
import {
  absentTotal,
  addStaffTarget,
  attendanceByStaff,
  buildCreateStaffBody,
  buildUpdateStaffBody,
  canDeactivateStaff,
  emptyStaffForm,
  formatIsoDate,
  makeWarehouseNameOf,
  parseIsoDate,
  staffBasicInfoRows,
  staffDetailSections,
  staffFormOf,
  staffHubShowsRoles,
  staffRowA11yLabel,
  staffRowMeta,
  staffScopeOf,
  staffStatusLabel,
  staffStatusTone,
  staffWarehouseFilter,
  toStaffMember,
  type StaffMember,
} from '../src/app/features/workforce/workforce-staff.logic';
import {
  ADMIN_DIRECTORY_MAX_PAGES,
  ADMIN_DIRECTORY_PAGE_LIMIT,
  STAFF_ACCOUNT_TYPE_FILTERS,
  activeAccountCount,
  adminAutoFetchAllowed,
  mergeStaffAccounts,
  mergedViewState,
  sourceCount,
  sourceNotices,
  staffAccountSources,
  staffAccountTypeLabelKey,
  staffCountsKey,
  type AdminDirectoryItem,
  type StaffAccountRow,
} from '../src/app/features/workforce/workforce-staff-merge.logic';
import { STAFF_STRINGS, st, type StaffStringKey } from '../src/app/features/workforce/workforce-staff.strings';
import { WORKFORCE_STRINGS } from '../src/app/features/workforce/workforce.strings';

const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const canOf = (role: string) => {
  const codes = new Set(rbac.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));
  return (code: string) => codes.has(code);
};
const subCan = canOf('SUB_WH_ADMIN');
const mainCan = canOf('MAIN_WH_ADMIN');
const saCan = canOf('SUPER_ADMIN');
const tohfaCan = canOf('TOHFA_ADMIN');
const none = () => false;
const labelOf = (key: StaffStringKey) => STAFF_STRINGS[key];

const WH_A = '11111111-1111-4111-8111-111111111111';
const WH_B = '22222222-2222-4222-8222-222222222222';
const STAFF_ID = '33333333-3333-4333-8333-333333333333';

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
const LIMITED: StaffLimitedDto = { id: STAFF_ID, fullName: 'Ravi Kumar', designation: 'Loader' };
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
const nameOf = makeWarehouseNameOf({}, [{ id: WH_A, name: 'Coonoor' }]);
const member = toStaffMember(FULL, nameOf);

describe('API paths and query params (mobile api/staff.ts)', () => {
  it('BR-83e: list sends only the server filters, in order, and drops a blank search', () => {
    assert.deepEqual(staffListQueryParams(), {});
    assert.deepEqual(staffListQueryParams({ warehouseId: WH_A, status: 'ACTIVE', q: ' Ravi ', cursor: 'c1', limit: 20 }), {
      warehouseId: WH_A,
      status: 'ACTIVE',
      q: 'Ravi',
      cursor: 'c1',
      limit: '20',
    });
    assert.deepEqual(staffListQueryParams({ q: '   ' }), {});
    assert.equal(staffListQueryParams({ q: 'x'.repeat(150) })['q']?.length, 100);
  });

  it('paths are under /v1 and encode the id; deactivate posts to /deactivate', () => {
    assert.equal(staffPath(STAFF_ID), `/v1/admin/warehouse-staff/${STAFF_ID}`);
    assert.equal(staffPath('a/b'), '/v1/admin/warehouse-staff/a%2Fb');
    assert.equal(staffDeactivatePath(STAFF_ID), `/v1/admin/warehouse-staff/${STAFF_ID}/deactivate`);
  });

  it('BR-84k / BR-84b: roll call sends date (+ warehouse); the month summary sends staff + month only', () => {
    assert.deepEqual(rollCallQueryParams('2026-10-14', undefined), { date: '2026-10-14' });
    assert.deepEqual(rollCallQueryParams('2026-10-14', WH_A), { date: '2026-10-14', warehouseId: WH_A });
    assert.deepEqual(monthSummaryQueryParams(STAFF_ID, '2026-10'), { staffId: STAFF_ID, month: '2026-10' });
  });
});

describe('permission gating (docs/rbac.json grants)', () => {
  it('BR-83h: deactivate is offered only for an ACTIVE member and only with admin.staff.manage', () => {
    assert.equal(canDeactivateStaff(mainCan, { status: 'ACTIVE' }), true);
    assert.equal(canDeactivateStaff(mainCan, { status: 'INACTIVE' }), false);
    assert.equal(canDeactivateStaff(subCan, { status: 'ACTIVE' }), false);
    assert.equal(canDeactivateStaff(mainCan, {}), false);
  });

  it('Roles / Assign Access shortcuts need manage AND role.definition.view (a Sub gets none)', () => {
    assert.equal(staffHubShowsRoles(saCan), true);
    assert.equal(staffHubShowsRoles(subCan), false);
  });

  it('Add Staff opens Create account only when the viewer may create an admin login, else the Add Staff form', () => {
    assert.equal(addStaffTarget(saCan), 'create');
    assert.equal(addStaffTarget(mainCan), 'edit');
    assert.equal(addStaffTarget(none), 'edit');
  });

  it('BR-83e: a confined scope always filters to its own warehouse; an unconfined one uses its selection', () => {
    assert.equal(staffWarehouseFilter({ warehouseId: WH_A }, WH_B), WH_A);
    assert.equal(staffWarehouseFilter({}, WH_B), WH_B);
    assert.equal(staffWarehouseFilter({}, undefined), undefined);
  });

  it('web: the scope is the active role assignment\'s warehouse (a Sub / an assigned Main), else all', () => {
    const roles = [
      { code: 'SUPER_ADMIN', warehouseId: null },
      { code: 'SUB_WH_ADMIN', warehouseId: WH_A },
    ];
    assert.deepEqual(staffScopeOf(roles, 'SUB_WH_ADMIN'), { warehouseId: WH_A });
    assert.deepEqual(staffScopeOf(roles, 'SUPER_ADMIN'), {});
    assert.deepEqual(staffScopeOf(roles, null), {});
    assert.deepEqual(staffScopeOf([], 'MAIN_WH_ADMIN'), {});
  });
});

describe('dates and labels', () => {
  it('formats calendar dates as mobile does and rejects impossible ones', () => {
    assert.equal(formatIsoDate('2026-10-15'), '15 Oct 2026');
    assert.equal(formatIsoDate('25/09/2026'), '');
    assert.equal(parseIsoDate('2026-02-30'), null);
  });

  it('status labels and tones', () => {
    assert.equal(staffStatusLabel('ACTIVE'), 'Active');
    assert.equal(staffStatusLabel('INACTIVE'), 'Inactive');
    assert.equal(staffStatusTone('ACTIVE'), 'success');
    assert.equal(staffStatusTone('INACTIVE'), 'danger');
  });
});

describe('mapping (BR-84r)', () => {
  it('maps a full record without inventing fields', () => {
    assert.equal(member.staffCode, 'STF-0001');
    assert.equal(member.warehouseName, 'Coonoor');
    assert.equal(member.joinedOnText, '12 Aug 2026');
    assert.equal(member.createdAtText, '12 Aug 2026');
    assert.equal(member.updatedAtText, null);
    assert.equal(Object.keys(member).includes('vehicleDetails'), false);
    assert.equal(Object.keys(member).includes('email'), false);
  });

  it('an unknown warehouse is "Another warehouse"; a confined scope names its own', () => {
    assert.equal(nameOf(WH_B), 'Another warehouse');
    assert.equal(makeWarehouseNameOf({ warehouseId: WH_B, warehouseName: 'Ooty' }, [])(WH_B), 'Ooty');
  });

  it('BR-84r: a limited DTO maps to id, name and designation only', () => {
    assert.equal(isFullStaffDto(LIMITED), false);
    assert.equal(isFullStaffDto(FULL_DETAIL), true);
    const limited = toStaffMember(LIMITED, nameOf);
    assert.deepEqual(limited, { id: STAFF_ID, name: 'Ravi Kumar', designation: 'Loader' });
  });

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

  it('BR-84r: a Sub sees no extra section, even if a full DTO arrived', () => {
    assert.deepEqual(staffDetailSections(toStaffMember(LIMITED, nameOf), LIMITED, subCan), ALL_OFF);
    assert.deepEqual(staffDetailSections(toStaffMember(FULL_DETAIL, nameOf), FULL_DETAIL, subCan), ALL_OFF);
  });

  it('BR-84r: Main / Super with the full detail get every section', () => {
    const m = toStaffMember(FULL_DETAIL, nameOf);
    const ALL_ON = Object.fromEntries(Object.keys(ALL_OFF).map((k) => [k, true]));
    assert.deepEqual(staffDetailSections(m, FULL_DETAIL, mainCan), ALL_ON);
    assert.deepEqual(staffDetailSections(m, FULL_DETAIL, saCan), ALL_ON);
  });

  it('BR-84r: a manage holder with a limited answer gets no blank sections; a list row (no detail yet) no profile', () => {
    assert.deepEqual(staffDetailSections(toStaffMember(LIMITED, nameOf), LIMITED, mainCan), ALL_OFF);
    const s = staffDetailSections(member, undefined, mainCan);
    assert.equal(s.staffCode && s.status && s.warehouse && s.joinedOn && s.phone && s.hrNote && s.activity, true);
    assert.equal(s.profileDetails || s.photo || s.documents, false);
  });

  it('BR-84r: basic information rows: name + designation for a Sub; every line (phone dash) for Main', () => {
    const limited = toStaffMember(LIMITED, nameOf);
    const subRows = staffBasicInfoRows(limited, staffDetailSections(limited, LIMITED, subCan));
    assert.deepEqual(subRows.map((r) => r.labelKey), ['staff.field.name', 'staff.field.designation']);
    const noPhone = toStaffMember({ ...FULL, phone: null }, nameOf);
    const rows = staffBasicInfoRows(noPhone, staffDetailSections(noPhone, undefined, mainCan));
    assert.deepEqual(rows.map((r) => r.labelKey), [
      'staff.field.name',
      'staff.field.staffCode',
      'staff.field.designation',
      'staff.field.status',
      'staff.field.warehouse',
      'staff.field.joinedOn',
      'staff.field.phone',
    ]);
    assert.equal(rows.find((r) => r.labelKey === 'staff.field.phone')?.value, WORKFORCE_STRINGS['staff.common.none']);
  });

  it('BR-84r: a roster row of a limited member reads its designation alone', () => {
    const limited = toStaffMember(LIMITED, nameOf);
    assert.equal(staffRowMeta(limited, true), 'Loader');
    assert.equal(staffRowA11yLabel(limited), 'Ravi Kumar');
    assert.equal(staffRowMeta(member, false), 'STF-0001 · Loader');
    assert.equal(staffRowMeta(member, true), 'STF-0001 · Loader · Coonoor');
    assert.equal(staffRowA11yLabel(member), 'Ravi Kumar, STF-0001');
  });
});

describe('hub figures', () => {
  it("absent tile is ABSENT + LEAVE, unknown when either is", () => {
    assert.equal(absentTotal({ absent: 2, leave: 1 }), 3);
    assert.equal(absentTotal(undefined), undefined);
    assert.equal(absentTotal({ absent: 2 }), undefined);
  });

  it("today's mark per staff id, null = not marked", () => {
    const marks = attendanceByStaff({
      date: '2026-10-14',
      items: [
        { staffId: 'a', attendance: null },
        { staffId: 'b', attendance: { status: 'PRESENT' } },
      ],
      summary: { present: 1, absent: 0, leave: 0, notMarked: 1, total: 2 },
    });
    assert.equal(marks.get('a'), null);
    assert.equal(marks.get('b'), 'PRESENT');
    assert.equal(marks.has('c'), false);
  });
});

describe('staff form bodies (BR-83)', () => {
  it('BR-83a: create trims, omits an empty phone and needs a warehouse', () => {
    const form = { ...emptyStaffForm('2026-10-15'), fullName: '  Ravi ', designation: ' Loader ' };
    assert.deepEqual(buildCreateStaffBody(form, undefined), { ok: false, errorKey: 'staff.form.error.warehouse' });
    assert.deepEqual(buildCreateStaffBody(form, WH_A), {
      ok: true,
      body: { fullName: 'Ravi', designation: 'Loader', joinedOn: '2026-10-15', warehouseId: WH_A, status: 'ACTIVE' },
    });
  });

  it('BR-83a: create refuses a blank name, a bad phone and an impossible date', () => {
    const form = { ...emptyStaffForm('2026-10-15'), fullName: 'Ravi', designation: 'Loader' };
    assert.equal((buildCreateStaffBody({ ...form, fullName: ' ' }, WH_A) as { errorKey: string }).errorKey, 'staff.form.error.name');
    assert.equal((buildCreateStaffBody({ ...form, designation: 'x'.repeat(81) }, WH_A) as { errorKey: string }).errorKey, 'staff.form.error.designation');
    assert.equal((buildCreateStaffBody({ ...form, phone: '12345' }, WH_A) as { errorKey: string }).errorKey, 'staff.form.error.phone');
    assert.equal((buildCreateStaffBody({ ...form, joinedOn: '2026-02-30' }, WH_A) as { errorKey: string }).errorKey, 'staff.form.error.joinedOn');
  });

  it('BR-83g: update sends only changed fields; a cleared phone is null', () => {
    const form = { ...staffFormOf(member), phone: '', status: 'INACTIVE' as const };
    assert.deepEqual(buildUpdateStaffBody(member, form), { ok: true, body: { phone: null, status: 'INACTIVE' } });
  });

  it('BR-83b: an unchanged form sends nothing', () => {
    assert.deepEqual(buildUpdateStaffBody(member, staffFormOf(member)), { ok: false, errorKey: 'staff.form.error.noChanges' });
  });

  it('every form error key exists in the catalogue', () => {
    for (const key of ['name', 'designation', 'phone', 'joinedOn', 'warehouse', 'noChanges']) {
      assert.ok(`staff.form.error.${key}` in STAFF_STRINGS, key);
    }
  });
});

// ─── The merged Staff list (staffAccountsMerge.ts) ──────────────────────────

function staff(over: Partial<StaffMember> & Pick<StaffMember, 'id' | 'name'>): StaffMember {
  return {
    staffCode: `STF-${over.id}`,
    designation: 'Picker',
    phone: '+919811111111',
    joinedOn: '2026-01-01',
    joinedOnText: '1 Jan 2026',
    status: 'ACTIVE',
    warehouseId: WH_A,
    warehouseName: 'Ooty',
    createdAtText: '1 Jan 2026',
    updatedAtText: null,
    ...over,
  };
}

function admin(over: Partial<AdminDirectoryItem> & Pick<AdminDirectoryItem, 'id' | 'fullName' | 'roleCode'>): AdminDirectoryItem {
  return { roles: [over.roleCode], status: 'ACTIVE', zones: [], ...over };
}

const LIVE_ADMINS: AdminDirectoryItem[] = [
  admin({ id: 'a6', fullName: 'Throwaway Live Check', roleCode: 'FARMER_ADMIN', status: 'DISABLED' }),
  admin({ id: 'a5', fullName: 'Sub Warehouse Admin (Coonoor)', roleCode: 'SUB_WH_ADMIN' }),
  admin({ id: 'a4', fullName: 'Main Warehouse Admin', roleCode: 'MAIN_WH_ADMIN' }),
  admin({ id: 'a3', fullName: 'Farmer Desk Admin', roleCode: 'FARMER_ADMIN' }),
  admin({ id: 'a2', fullName: 'Tohfa Platform Admin', roleCode: 'TOHFA_ADMIN' }),
  admin({ id: 'a1', fullName: 'Super Administrator', roleCode: 'SUPER_ADMIN' }),
];
const STAFF = [
  staff({ id: 's2', name: 'Meena', designation: 'Loader', warehouseId: WH_B, warehouseName: 'Coonoor' }),
  staff({ id: 's1', name: 'Arun', designation: 'Picker' }),
  staff({ id: 's3', name: 'Zara', designation: 'Driver', status: 'INACTIVE' }),
];
const NO_FILTERS = { q: '', status: 'All', type: 'ALL', warehouseId: undefined } as const;
const names = (rows: readonly StaffAccountRow[]) => rows.map((r) => r.name);
const merge = (s: readonly StaffMember[], a: readonly AdminDirectoryItem[], filters: Parameters<typeof mergeStaffAccounts>[0]['filters'] = NO_FILTERS) =>
  mergeStaffAccounts({ staff: s, admins: a, filters, labelOf });

describe('which source each admin login requests', () => {
  it('BR-84s: floor staff needs list_view; the directory needs manage and list_view or role.definition.view', () => {
    assert.deepEqual(staffAccountSources(saCan), { staff: true, admins: true });
    assert.deepEqual(staffAccountSources(tohfaCan), { staff: true, admins: true });
    assert.deepEqual(staffAccountSources(canOf('FARMER_ADMIN')), { staff: false, admins: false });
    assert.deepEqual(staffAccountSources(mainCan), { staff: true, admins: true });
    assert.deepEqual(staffAccountSources(subCan), { staff: true, admins: false });
    assert.deepEqual(staffAccountSources(none), { staff: false, admins: false });
    const only = (...codes: string[]) => (c: string) => codes.includes(c);
    assert.deepEqual(staffAccountSources(only('role.definition.view')), { staff: false, admins: false });
    assert.deepEqual(staffAccountSources(only('admin.staff.manage', 'role.definition.view')), { staff: false, admins: true });
  });

  it('the counts line is floor staff only for a Sub', () => {
    assert.equal(staffCountsKey({ staff: true, admins: false }), 'staffAccounts.countsStaffOnly');
    assert.equal(staffCountsKey({ staff: true, admins: true }), 'staffAccounts.counts');
  });
});

describe('mergeStaffAccounts', () => {
  it('one row per record, sorted by name, each tagged with its type', () => {
    const rows = merge(STAFF, LIVE_ADMINS);
    assert.deepEqual(names(rows), [
      'Arun',
      'Farmer Desk Admin',
      'Main Warehouse Admin',
      'Meena',
      'Sub Warehouse Admin (Coonoor)',
      'Super Administrator',
      'Throwaway Live Check',
      'Tohfa Platform Admin',
      'Zara',
    ]);
    const byName = new Map(rows.map((r) => [r.name, r]));
    assert.equal(labelOf(byName.get('Arun')!.typeKey), 'Floor staff');
    assert.equal(labelOf(byName.get('Super Administrator')!.typeKey), 'Super Admin');
    assert.equal(labelOf(byName.get('Sub Warehouse Admin (Coonoor)')!.typeKey), 'Sub Warehouse Admin');
  });

  it('a DISABLED admin is visible and marked; a PENDING one is a warning', () => {
    const rows = merge([], [...LIVE_ADMINS, admin({ id: 'a7', fullName: 'New', roleCode: 'MAIN_WH_ADMIN', status: 'PENDING' })]);
    const disabled = rows.find((r) => r.id === 'a6')!;
    assert.equal(disabled.active, false);
    assert.equal(labelOf(disabled.statusKey!), 'Disabled');
    assert.equal(disabled.tone, 'danger');
    assert.equal(rows.find((r) => r.id === 'a7')?.tone, 'warning');
    assert.equal(rows.find((r) => r.id === 'a1')?.tone, 'success');
  });

  it('an admin row never carries a phone; zones are joined for the meta line', () => {
    const rows = merge(STAFF, [admin({ id: 'f', fullName: 'F', roleCode: 'FARMER_ADMIN', zones: [{ id: 'z1', name: 'Ooty' }, { id: 'z2', name: 'Kotagiri' }] })]);
    const f = rows.find((r) => r.kind === 'admin');
    assert.equal(f?.phone, null);
    assert.equal(f?.kind === 'admin' ? f.zonesText : '', 'Ooty, Kotagiri');
    assert.equal(rows.find((r) => r.id === 's1')?.phone, '+919811111111');
  });

  it('search matches name, designation, staff code and the role label', () => {
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, q: '  meeNA ' })), ['Meena']);
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, q: 'loader' })), ['Meena']);
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, q: 'STF-s1' })), ['Arun']);
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, q: 'farmer admin' })), ['Farmer Desk Admin', 'Throwaway Live Check']);
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, q: 'floor staff' })), ['Arun', 'Meena', 'Zara']);
  });

  it('status and type filters', () => {
    assert.deepEqual(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, status: 'INACTIVE' }).map((r) => r.id).sort(), ['a6', 's3']);
    assert.ok(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, status: 'ACTIVE' }).every((r) => r.active));
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, type: 'FLOOR_STAFF' })), ['Arun', 'Meena', 'Zara']);
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, type: 'FA' })), ['Farmer Desk Admin', 'Throwaway Live Check']);
  });

  it('every type filter option has a label; there is no Driver option', () => {
    assert.deepEqual([...STAFF_ACCOUNT_TYPE_FILTERS], ['ALL', 'FLOOR_STAFF', 'SA', 'TA', 'FA', 'MW', 'SW']);
    for (const option of STAFF_ACCOUNT_TYPE_FILTERS) assert.ok(STAFF_STRINGS[staffAccountTypeLabelKey(option)], option);
  });

  it('a picked warehouse narrows floor staff and drops admin rows; an unknown role is skipped', () => {
    assert.deepEqual(names(merge(STAFF, LIVE_ADMINS, { ...NO_FILTERS, warehouseId: WH_B })), ['Meena']);
    assert.deepEqual(merge([], [admin({ id: 'x', fullName: 'Odd', roleCode: 'SOMETHING_NEW' })]), []);
  });

  it('ordering is stable; equal names fall back to kind then id; keys unique across sources', () => {
    const twins = [staff({ id: 's9', name: 'Kavya' }), staff({ id: 's8', name: 'kavya' })];
    const twinAdmin = admin({ id: 'a9', fullName: 'Kavya', roleCode: 'TOHFA_ADMIN' });
    const a = merge([...STAFF, ...twins], [...LIVE_ADMINS, twinAdmin]);
    const b = merge([...twins, ...STAFF].reverse(), [twinAdmin, ...LIVE_ADMINS].reverse());
    assert.deepEqual(a.map((r) => r.key), b.map((r) => r.key));
    assert.deepEqual(a.filter((r) => r.name.toLowerCase() === 'kavya').map((r) => r.key), ['staff:s8', 'staff:s9', 'admin:a9']);
    assert.equal(new Set(merge([staff({ id: 'same', name: 'A' })], [admin({ id: 'same', fullName: 'B', roleCode: 'SUPER_ADMIN' })]).map((r) => r.key)).size, 2);
  });

  it('BR-84r: a limited member has no status badge, survives the server-applied status filter, and is not matched on a code', () => {
    const limited = toStaffMember(LIMITED, nameOf);
    const rows = merge([limited], [], { q: 'load', status: 'ACTIVE', type: 'ALL', warehouseId: undefined });
    assert.equal(rows.length, 1);
    const row = rows[0]!;
    assert.equal(row.statusKey, null);
    assert.equal(row.tone, null);
    assert.equal(row.phone, undefined);
    assert.deepEqual(merge([limited], [], { q: 'stf-', status: 'All', type: 'ALL', warehouseId: undefined }), []);
  });
});

describe('counts, notices and view state', () => {
  it('honest counts', () => {
    assert.equal(sourceCount({ loaded: 6, hasMore: false, serverTotal: 6 }), 6);
    assert.equal(sourceCount({ loaded: 100, hasMore: true, serverTotal: 240 }), 240);
    assert.equal(sourceCount({ loaded: 20, hasMore: true, serverTotal: undefined }), undefined);
    assert.equal(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, enabled: false }), undefined);
    assert.equal(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, isLoading: true }), undefined);
    assert.equal(sourceCount({ loaded: 0, hasMore: false, serverTotal: undefined, failed: true }), undefined);
  });

  it('notices: forbidden / failed per source; quiet for a floor-staff-only caller', () => {
    assert.deepEqual(sourceNotices({ staff: { enabled: false, failed: false }, admins: { enabled: true, failed: false } }), [
      { source: 'staff', reason: 'forbidden', key: 'staffAccounts.notice.staffForbidden' },
    ]);
    assert.deepEqual(sourceNotices({ staff: { enabled: true, failed: false }, admins: { enabled: true, failed: true } }), [
      { source: 'admins', reason: 'failed', key: 'staffAccounts.notice.adminsFailed' },
    ]);
    assert.deepEqual(sourceNotices({ staff: { enabled: true, failed: false }, admins: { enabled: false, failed: false, quiet: true } }), []);
  });

  it('view state', () => {
    const ok = { enabled: true, isLoading: false, failed: false };
    assert.equal(mergedViewState({ rowCount: 0, staff: { ...ok, enabled: false }, admins: { ...ok, enabled: false } }), 'denied');
    assert.equal(mergedViewState({ rowCount: 3, staff: { ...ok, isLoading: true }, admins: ok }), 'ready');
    assert.equal(mergedViewState({ rowCount: 0, staff: { ...ok, isLoading: true }, admins: ok }), 'loading');
    assert.equal(mergedViewState({ rowCount: 0, staff: { ...ok, failed: true }, admins: { ...ok, failed: true } }), 'error');
    assert.equal(mergedViewState({ rowCount: 0, staff: { ...ok, failed: true }, admins: ok }), 'empty');
  });

  it('admin directory auto-fetch cap', () => {
    assert.ok(ADMIN_DIRECTORY_PAGE_LIMIT <= 100);
    assert.equal(adminAutoFetchAllowed({ loaded: 6, hasMore: false }), false);
    assert.equal(adminAutoFetchAllowed({ loaded: ADMIN_DIRECTORY_PAGE_LIMIT, hasMore: true }), true);
    assert.equal(adminAutoFetchAllowed({ loaded: ADMIN_DIRECTORY_PAGE_LIMIT * ADMIN_DIRECTORY_MAX_PAGES, hasMore: true }), false);
  });

  it('active tile: floor active + ACTIVE admins only when all are loaded', () => {
    const admins = [
      admin({ id: 'a1', fullName: 'A', roleCode: 'MAIN_WH_ADMIN' }),
      admin({ id: 'a2', fullName: 'B', roleCode: 'MAIN_WH_ADMIN' }),
      admin({ id: 'a3', fullName: 'C', roleCode: 'MAIN_WH_ADMIN' }),
      ...['d1', 'd2'].map((id) => admin({ id, fullName: id, roleCode: 'MAIN_WH_ADMIN', status: 'DISABLED' })),
      admin({ id: 'p1', fullName: 'P', roleCode: 'MAIN_WH_ADMIN', status: 'PENDING' }),
    ];
    const base = { floorActive: 1 as number | undefined, admins, adminsEnabled: true, adminsLoading: false, adminsFailed: false, adminsHasMore: false, warehousePicked: false };
    assert.equal(activeAccountCount(base), 4);
    assert.equal(activeAccountCount({ ...base, warehousePicked: true }), 1);
    assert.equal(activeAccountCount({ ...base, adminsLoading: true }), undefined);
    assert.equal(activeAccountCount({ ...base, adminsFailed: true }), undefined);
    assert.equal(activeAccountCount({ ...base, adminsHasMore: true }), undefined);
    assert.equal(activeAccountCount({ ...base, adminsEnabled: false, adminsLoading: true }), 1);
    assert.equal(activeAccountCount({ ...base, floorActive: undefined }), undefined);
  });

  it('every merge string key exists', () => {
    for (const key of ['staffAccounts.counts', 'staffAccounts.notice.retry', 'staffAccounts.loadMoreStaff', 'staffAccounts.loadMoreAdmins'] as const) {
      assert.ok(st(key) !== '');
    }
  });
});
