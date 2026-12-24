/**
 * BR-323: the GST & business record of a business customer (owner design 2026-12-16).
 *
 *   1. the pure `gstRecord()` function: every combination of missing required items, GSTIN format,
 *      RETAIL has no record,
 *   2. the request schema: the new PATCH fields, 422 on the field, list filters `segment` and
 *      `gstRecord`,
 *   3. the service against a stub repo: list items / detail carry the status, the summary count is
 *      the repo's whole-set count, the masked actor, PATCH writes, GST-scope gate, the audit image
 *      (changed field names only, never values), out-of-scope 404.
 *
 * No database. The SQL mirror of the function (`GST_INCOMPLETE_SQL`) is exercised by the DB-gated
 * suites when a migrated database is configured.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { errorHandler, notFoundHandler } from '../../http/errorHandler.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import { gstMissingItems, gstRecord, type GstRecordInput } from './gstRecord.js';
import type { AddressRow, CustomerListRow, CustomerRow, CustomersRepo } from './customers.repo.js';
import {
  adminCustomerDetailSchema,
  adminCustomerListResponseSchema,
  listCustomersQuery,
  updateCustomerBody,
} from './customers.schema.js';
import { createCustomersRouter } from './customers.routes.js';
import { createCustomersService, type CustomersService } from './customers.service.js';

const OOTY = IDS.warehouseOoty;
const MOBILE = '+919876543210';
const GSTIN = '33AABCN1234F1Z5';
const PHONE = '+914232441234';
const BIZ_EMAIL = 'accounts@nilgiri-traders.example';
const CONTACT = 'Mr. Sundar';

const superAll = (permission: string): ResolvedScope => aScope({ permission });
const subOoty = (permission: string): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [OOTY], permission, userId: IDS.userSubWhAdmin });
const mainView = (permission: string): ResolvedScope =>
  aScope({ level: ScopeLevel.VIEW, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [OOTY], permission });

const billing = (overrides: Partial<AddressRow> = {}): AddressRow => ({
  id: '60000000-0000-4000-8000-000000000001',
  label: 'OFFICE',
  line1: '44 Industrial Estate',
  line2: null,
  city: 'Ooty',
  state: 'Tamil Nadu',
  pincode: '643005',
  isDefault: false,
  ...overrides,
});

function aBusinessRow(overrides: Partial<CustomerRow> = {}): CustomerRow {
  return {
    id: IDS.customer,
    userId: IDS.userSuperAdmin,
    customerCode: 'CUS-1012',
    customerType: 'B2B',
    businessName: 'Nilgiri Traders',
    businessType: 'Wholesale trader',
    gstin: GSTIN,
    gstVerified: false,
    preferredWarehouseId: OOTY,
    fullName: 'Sundar Raman',
    mobile: MOBILE,
    email: 'sundar@example.com',
    totalOrders: 3,
    lifetimeValue: '1820.5',
    lastOrderAt: null,
    lastActivityAt: null,
    isActive: true,
    isNew: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    contactPerson: CONTACT,
    businessPhone: PHONE,
    businessEmail: BIZ_EMAIL,
    registeredBusinessName: 'Nilgiri Traders Pvt Ltd',
    gstRegisteredAddress: '44 Industrial Estate, Ooty 643005',
    businessAddress: billing(),
    updatedAt: '2026-10-05T04:30:00.000Z',
    ...overrides,
  };
}

const aListRow = (overrides: Partial<CustomerRow> = {}): CustomerListRow => {
  const row = aBusinessRow(overrides);
  return { ...row, issueCount: 0, ticketCount: 0, sortCursor: row.fullName };
};

function stubRepo(overrides: Partial<CustomersRepo> = {}): CustomersRepo {
  return {
    readActiveWindowDays: vi.fn(async () => 90),
    listCustomers: vi.fn(async () => ({ rows: [aListRow()], hasMore: false })),
    summarize: vi.fn(async () => ({ total: 9, active: 1, new: 0, retail: 2, b2b: 5, horeca: 2, businessIncomplete: 2 })),
    dashboard: vi.fn(async () => ({
      total: 0,
      individual: 0,
      business: 0,
      detailsPending: 0,
      newRegistrations: 0,
      recentOrders: 0,
      registrationsTrend: [],
    })),
    findCustomer: vi.fn(async () => aBusinessRow()),
    isVisible: vi.fn(async () => true),
    listAddresses: vi.fn(async () => [billing()]),
    listPurchases: vi.fn(async () => ({ rows: [], hasMore: false })),
    listOrders: vi.fn(async () => ({ rows: [], hasMore: false })),
    findWallet: vi.fn(async () => null),
    listWalletTransactions: vi.fn(async () => ({ rows: [], hasMore: false })),
    findWalletTransaction: vi.fn(async () => null),
    listIssues: vi.fn(async () => ({ rows: [], hasMore: false })),
    listTickets: vi.fn(async () => ({ rows: [], hasMore: false })),
    listAllTickets: vi.fn(async () => ({ rows: [], hasMore: false })),
    findTicket: vi.fn(async () => null),
    listMessages: vi.fn(async () => []),
    farmerIdentityTerms: vi.fn(async () => ({ terms: [], personNames: [] })),
    customerContact: vi.fn(async () => null),
    insertMessage: vi.fn(async () => ({ id: newId(), createdAt: '2026-09-03T10:00:00.000Z' })),
    updateTicketAssignment: vi.fn(async () => true),
    userHoldsPermission: vi.fn(async () => true),
    findLiveUserByMobile: vi.fn(async () => null),
    // BR-160g (this branch): the email pre-check; no other live user owns the address.
    findLiveUserByEmail: vi.fn(async () => null),
    findLiveCustomerByUserId: vi.fn(async () => null),
    findLiveRolesByUserId: vi.fn(async () => []),
    hasLiveFarmer: vi.fn(async () => false),
    insertUser: vi.fn(async () => newId()),
    assignCustomerRole: vi.fn(async () => {}),
    generateCustomerCode: vi.fn(async () => 'CUST-0001'),
    insertCustomer: vi.fn(async () => newId()),
    insertCustomerAddress: vi.fn(async () => '60000000-0000-4000-8000-000000000002'),
    setDefaultAddress: vi.fn(async () => {}),
    createWallet: vi.fn(async () => newId()),
    findCustomerGstinConflict: vi.fn(async () => false),
    checkWarehouseActive: vi.fn(async () => true),
    getCustomerById: vi.fn(async () => aBusinessRow()),
    updateCustomer: vi.fn(async () => {}),
    updateUser: vi.fn(async () => {}),
    countIssuedInvoices: vi.fn(async () => 4),
    retireBillingAddress: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Records every statement AND its parameters, so the audit image can be inspected. */
function recordingExecutor(): Executor & { calls: { sql: string; params: unknown[] }[] } {
  const calls: { sql: string; params: unknown[] }[] = [];
  return {
    calls,
    query: (async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  } as Executor & { calls: { sql: string; params: unknown[] }[] };
}

function service(repo: CustomersRepo, tx: Executor = recordingExecutor()) {
  return createCustomersService({ repo, db: tx, transaction: async (fn) => fn(tx) });
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('expected a rejection');
}

// ===========================================================================
// 1. The pure function
// ===========================================================================
describe('BR-323 gstRecord()', () => {
  const complete: GstRecordInput = {
    customerType: 'B2B',
    businessName: 'Nilgiri Traders',
    businessType: 'Wholesale trader',
    gstin: GSTIN,
    businessAddress: { line1: '44 Industrial Estate', city: 'Ooty', state: 'Tamil Nadu', pincode: '643005' },
  };

  it('BR-323: a business customer with name, type, a format-valid GSTIN and a billing address is RECORDED with nothing missing', () => {
    expect(gstRecord(complete)).toEqual({ gstRecordStatus: 'RECORDED', missingRequired: [] });
    expect(gstRecord({ ...complete, customerType: 'HORECA' })).toEqual({ gstRecordStatus: 'RECORDED', missingRequired: [] });
  });

  it('BR-323: every combination of missing required items is INCOMPLETE and lists exactly those items, in the fixed order', () => {
    const blankers: Record<(typeof gstMissingItems)[number], (i: GstRecordInput) => GstRecordInput> = {
      BUSINESS_NAME: (i) => ({ ...i, businessName: null }),
      BUSINESS_TYPE: (i) => ({ ...i, businessType: '   ' }),
      GSTIN: (i) => ({ ...i, gstin: null }),
      BILLING_ADDRESS: (i) => ({ ...i, businessAddress: null }),
    };
    const items = [...gstMissingItems];
    for (let mask = 1; mask < 1 << items.length; mask += 1) {
      const missing = items.filter((_, bit) => (mask & (1 << bit)) !== 0);
      const input = missing.reduce((acc, item) => blankers[item](acc), complete);
      expect(gstRecord(input), missing.join(',')).toEqual({ gstRecordStatus: 'INCOMPLETE', missingRequired: missing });
    }
  });

  it('BR-323: a GSTIN that is not format-valid counts as missing (lower case, wrong length, wrong shape, blank)', () => {
    for (const gstin of ['33aabcn1234f1z5', '33AABCN1234F1Z', '33AABCN1234F1Z55', 'AAABCN1234F1Z5X', '', '   ']) {
      expect(gstRecord({ ...complete, gstin }).missingRequired, gstin).toEqual(['GSTIN']);
    }
  });

  it('BR-323: a billing address with a blank line 1, city or state, or a bad pincode, is missing', () => {
    const address = complete.businessAddress!;
    for (const bad of [
      { ...address, line1: ' ' },
      { ...address, city: '' },
      { ...address, state: null },
      { ...address, state: ' ' },
      { ...address, pincode: '043005' },
      { ...address, pincode: '64300' },
    ]) {
      expect(gstRecord({ ...complete, businessAddress: bad }).missingRequired, JSON.stringify(bad)).toEqual(['BILLING_ADDRESS']);
    }
  });

  it('BR-323: a RETAIL customer has no GST record (null status, nothing missing), whatever its fields', () => {
    expect(gstRecord({ ...complete, customerType: 'RETAIL', gstin: null, businessAddress: null })).toEqual({
      gstRecordStatus: null,
      missingRequired: [],
    });
  });
});

// ===========================================================================
// 2. Request schemas
// ===========================================================================
describe('BR-323 request schemas', () => {
  it('BR-323: PATCH accepts the new business fields, and null clears each of them', () => {
    const ok = updateCustomerBody.safeParse({
      contactPerson: CONTACT,
      businessPhone: PHONE,
      businessEmail: BIZ_EMAIL,
      registeredBusinessName: 'Nilgiri Traders Pvt Ltd',
      gstRegisteredAddress: '44 Industrial Estate, Ooty 643005',
      businessAddress: { line1: '44 Industrial Estate', city: 'Ooty', state: 'Tamil Nadu', pincode: '643005' },
    });
    expect(ok.success).toBe(true);
    const cleared = updateCustomerBody.safeParse({
      contactPerson: null,
      businessPhone: null,
      businessEmail: null,
      registeredBusinessName: null,
      gstRegisteredAddress: null,
      businessAddress: null,
    });
    expect(cleared.success).toBe(true);
  });

  it('BR-323: a malformed business phone, e-mail, pincode, over-long field or blank string is refused on that field', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ businessPhone: '12345' }, 'businessPhone'],
      [{ businessPhone: '+91 98765 43210' }, 'businessPhone'],
      [{ businessEmail: 'not-an-email' }, 'businessEmail'],
      [{ businessEmail: `${'a'.repeat(250)}@x.in` }, 'businessEmail'],
      [{ contactPerson: 'x'.repeat(101) }, 'contactPerson'],
      [{ contactPerson: '   ' }, 'contactPerson'],
      [{ registeredBusinessName: 'x'.repeat(201) }, 'registeredBusinessName'],
      [{ gstRegisteredAddress: 'x'.repeat(501) }, 'gstRegisteredAddress'],
      [{ businessAddress: { line1: 'x', city: 'Ooty', pincode: '043005' } }, 'businessAddress'],
      [{ gstin: '33aabcn1234f1z5' }, 'gstin'],
    ];
    for (const [body, field] of cases) {
      const res = updateCustomerBody.safeParse(body);
      expect(res.success, JSON.stringify(body)).toBe(false);
      if (!res.success) expect(res.error.issues[0]!.path[0], JSON.stringify(body)).toBe(field);
    }
  });

  it('BR-323: the list takes segment (INDIVIDUAL | BUSINESS) and gstRecord (RECORDED | INCOMPLETE) and nothing else', () => {
    expect(listCustomersQuery.safeParse({ segment: 'BUSINESS', gstRecord: 'INCOMPLETE' }).success).toBe(true);
    expect(listCustomersQuery.safeParse({ segment: 'INDIVIDUAL' }).success).toBe(true);
    expect(listCustomersQuery.safeParse({ segment: 'B2B' }).success).toBe(false);
    expect(listCustomersQuery.safeParse({ gstRecord: 'VERIFIED' }).success).toBe(false);
  });
});

// ===========================================================================
// 3. Service
// ===========================================================================
describe('BR-323 service: reads', () => {
  it('BR-323: list items carry gstRecordStatus, missingRequired, contact person and updatedAt; the summary businessIncomplete is the repo whole-set count, not the page', async () => {
    const repo = stubRepo({
      listCustomers: vi.fn(async () => ({
        rows: [aListRow(), aListRow({ id: newId(), gstin: null, businessAddress: null })],
        hasMore: true,
      })),
    });
    const res = await service(repo).list(superAll('customer.list.view'), { limit: 2, segment: 'BUSINESS', gstRecord: 'INCOMPLETE' });
    expect(adminCustomerListResponseSchema.parse(res)).toEqual(res);
    expect(res.items[0]).toMatchObject({
      gstRecordStatus: 'RECORDED',
      missingRequired: [],
      contactPerson: CONTACT,
      updatedAt: '2026-10-05T04:30:00.000Z',
      businessAddress: billing(),
    });
    expect(res.items[1]).toMatchObject({ gstRecordStatus: 'INCOMPLETE', missingRequired: ['GSTIN', 'BILLING_ADDRESS'] });
    expect(res.summary).toMatchObject({ business: 7, businessIncomplete: 2 });
    expect(repo.listCustomers).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ segment: 'BUSINESS', gstRecord: 'INCOMPLETE' }));
  });

  it('BR-323: a RETAIL list item has a null gstRecordStatus and no missing items', async () => {
    const repo = stubRepo({
      listCustomers: vi.fn(async () => ({ rows: [aListRow({ customerType: 'RETAIL', businessName: null, gstin: null })], hasMore: false })),
    });
    const res = await service(repo).list(superAll('customer.list.view'), { limit: 20 });
    expect(res.items[0]).toMatchObject({ gstRecordStatus: null, missingRequired: [] });
  });

  it('BR-323 / BR-92: a masked (own) actor gets no business phone, e-mail or billing address, but the status is still computed from them', async () => {
    const res = await service(stubRepo()).list(subOoty('customer.list.view'), { limit: 20 });
    expect(adminCustomerListResponseSchema.parse(res)).toEqual(res);
    const [item] = res.items;
    for (const key of ['businessPhone', 'businessEmail', 'businessAddress']) expect(item).not.toHaveProperty(key);
    expect(item).toMatchObject({ gstRecordStatus: 'RECORDED' });
    const json = JSON.stringify(res);
    expect(json).not.toContain(BIZ_EMAIL);
    expect(json).not.toContain('2441234');

    const detail = await service(stubRepo()).get(subOoty('customer.detail.view'), IDS.customer);
    expect(adminCustomerDetailSchema.parse(detail)).toEqual(detail);
    for (const key of ['businessPhone', 'businessEmail', 'businessAddress']) expect(detail).not.toHaveProperty(key);
  });

  it('BR-323: the detail carries every business field, the status, missing items, invoicesIssued and updatedAt', async () => {
    const repo = stubRepo({ findCustomer: vi.fn(async () => aBusinessRow({ businessType: null })) });
    const res = await service(repo).get(superAll('customer.detail.view'), IDS.customer);
    expect(adminCustomerDetailSchema.parse(res)).toEqual(res);
    expect(res).toMatchObject({
      gstRecordStatus: 'INCOMPLETE',
      missingRequired: ['BUSINESS_TYPE'],
      invoicesIssued: 4,
      updatedAt: '2026-10-05T04:30:00.000Z',
      contactPerson: CONTACT,
      businessPhone: PHONE,
      businessEmail: BIZ_EMAIL,
      registeredBusinessName: 'Nilgiri Traders Pvt Ltd',
      gstRegisteredAddress: '44 Industrial Estate, Ooty 643005',
      businessAddress: billing(),
    });
    expect(repo.countIssuedInvoices).toHaveBeenCalledWith(expect.anything(), IDS.customer);
  });

  it('BR-323 / BR-91c: an out-of-scope customer is 404 on the detail and on PATCH, and nothing is written', async () => {
    const repo = stubRepo({ findCustomer: vi.fn(async () => null), isVisible: vi.fn(async () => false) });
    expect((await rejection(service(repo).get(subOoty('customer.detail.view'), IDS.customer))).status).toBe(404);
    const err = await rejection(
      service(repo).update(subOoty('customer.profile.edit'), null, IDS.customer, { contactPerson: 'X' }),
    );
    expect(err.status).toBe(404);
    expect(repo.updateCustomer).not.toHaveBeenCalled();
  });
});

describe('BR-323 service: PATCH', () => {
  const edit = superAll('customer.profile.edit');
  const gst = superAll('customer.gst_details.manage');

  it('BR-323: the business identity fields and a new billing address are written; the previous billing row is retired; the response is the detail', async () => {
    const repo = stubRepo();
    const res = await service(repo).update(edit, null, IDS.customer, {
      contactPerson: 'Ms. Kavya',
      businessPhone: '+914232449999',
      businessEmail: 'billing@nilgiri.example',
      businessAddress: { line1: '9 Market Road', city: 'Coonoor', state: 'Tamil Nadu', pincode: '643101' },
    });
    expect(repo.insertCustomerAddress).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ customerId: IDS.customer, line1: '9 Market Road', isDefault: false, label: 'OFFICE' }),
    );
    expect(repo.updateCustomer).toHaveBeenCalledWith(
      expect.anything(),
      IDS.customer,
      expect.objectContaining({
        contactPerson: 'Ms. Kavya',
        businessPhone: '+914232449999',
        businessEmail: 'billing@nilgiri.example',
        billingAddressId: '60000000-0000-4000-8000-000000000002',
      }),
    );
    expect(repo.retireBillingAddress).toHaveBeenCalledWith(expect.anything(), IDS.customer, billing().id);
    expect(repo.setDefaultAddress).not.toHaveBeenCalled();
    expect(adminCustomerDetailSchema.parse(res)).toEqual(res);
  });

  it('BR-323: businessAddress null clears the billing pointer without inserting an address', async () => {
    const repo = stubRepo();
    await service(repo).update(edit, null, IDS.customer, { businessAddress: null });
    expect(repo.insertCustomerAddress).not.toHaveBeenCalled();
    expect(repo.updateCustomer).toHaveBeenCalledWith(expect.anything(), IDS.customer, expect.objectContaining({ billingAddressId: null }));
  });

  it('BR-323: registered business name and GST registered address need a non-view customer.gst_details.manage scope (403 otherwise)', async () => {
    for (const body of [{ registeredBusinessName: 'X Pvt Ltd' }, { gstRegisteredAddress: 'Somewhere 643001' }]) {
      const repo = stubRepo();
      expect((await rejection(service(repo).update(edit, null, IDS.customer, body))).status).toBe(403);
      expect((await rejection(service(repo).update(edit, mainView('customer.gst_details.manage'), IDS.customer, body))).status).toBe(403);
      expect(repo.updateCustomer).not.toHaveBeenCalled();
      await service(repo).update(edit, gst, IDS.customer, body);
      expect(repo.updateCustomer).toHaveBeenCalledWith(expect.anything(), IDS.customer, expect.objectContaining(body));
    }
  });

  it('BR-323: the business identity fields do NOT need the GST scope', async () => {
    const repo = stubRepo();
    await service(repo).update(edit, null, IDS.customer, { businessName: 'Nilgiri Traders', businessType: 'Wholesale trader', contactPerson: 'A' });
    expect(repo.updateCustomer).toHaveBeenCalled();
  });

  it('BR-323: the audit row lists the changed field names and never carries the contact person, phone, e-mail or address values', async () => {
    const tx = recordingExecutor();
    const repo = stubRepo();
    await service(repo, tx).update(edit, gst, IDS.customer, {
      contactPerson: 'Ms. Kavya Iyer',
      businessPhone: '+914232449999',
      businessEmail: 'billing@nilgiri.example',
      registeredBusinessName: 'Nilgiri Traders Pvt Ltd',
      gstRegisteredAddress: '12 Secret Lane, Ooty 643001',
      businessAddress: { line1: '9 Market Road', city: 'Coonoor', state: 'Tamil Nadu', pincode: '643101' },
    });
    const audit = tx.calls.find((c) => /insert into audit_log/i.test(c.sql));
    expect(audit).toBeDefined();
    const image = JSON.stringify(audit!.params);
    for (const value of ['Kavya', '4232449999', 'billing@nilgiri.example', '12 Secret Lane', '9 Market Road', '643101']) {
      expect(image, value).not.toContain(value);
    }
    expect(image).toContain('contactPerson');
    expect(image).toContain('businessPhone');
    expect(image).toContain('businessEmail');
    expect(image).toContain('businessAddress');
    expect(image).toContain('gstRegisteredAddress');
  });

  it('BR-323: the GST verified flag plays no part in the status (gstVerified false, everything present = RECORDED)', async () => {
    const res = await service(stubRepo()).get(superAll('customer.detail.view'), IDS.customer);
    expect(res.gstVerified).toBe(false);
    expect(res.gstRecordStatus).toBe('RECORDED');
  });
});

describe('BR-323 routes (real middleware, stub service)', async () => {
  const { signAccessToken } = await import('../../auth/jwt.js');
  const calls: string[] = [];
  const stub = new Proxy({} as CustomersService, {
    get: (_t, name: string) => async () => {
      calls.push(name);
      return { ok: true };
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/v1/admin/customers', createCustomersRouter(stub));
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const token = (code: RoleCode, warehouseId?: string) =>
    `Bearer ${signAccessToken({ sub: newId(), roles: [{ code, ...(warehouseId === undefined ? {} : { warehouseId }) }], farmerId: null, customerId: null })}`;
  const path = `/v1/admin/customers/${IDS.customer}`;

  it('BR-323: a malformed business phone / e-mail / billing pincode is 422 VALIDATION_FAILED keyed on the body field, and never reaches the service', async () => {
    calls.length = 0;
    const cases: [Record<string, unknown>, string][] = [
      [{ businessPhone: '12-34' }, 'body.businessPhone'],
      [{ businessEmail: 'nope' }, 'body.businessEmail'],
      [{ businessAddress: { line1: '1 Road', city: 'Ooty', pincode: '12' } }, 'body.businessAddress.pincode'],
    ];
    for (const [body, key] of cases) {
      const res = await request(server).patch(path).set('Authorization', token(RoleCode.SUPER_ADMIN)).send(body);
      expect(res.status, key).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.errors ?? {}), key).toContain(key);
    }
    expect(calls).toEqual([]);
  });

  it('BR-323: valid business fields reach the service for SUPER_ADMIN; a SUB_WH_ADMIN (no customer.profile.edit) is 403', async () => {
    calls.length = 0;
    const body = { contactPerson: CONTACT, businessPhone: PHONE, businessEmail: BIZ_EMAIL };
    expect((await request(server).patch(path).set('Authorization', token(RoleCode.SUPER_ADMIN)).send(body)).status).toBe(200);
    expect(calls).toEqual(['update']);
    expect((await request(server).patch(path).set('Authorization', token(RoleCode.SUB_WH_ADMIN, OOTY)).send(body)).status).toBe(403);
  });

  it('BR-323: the list accepts segment=BUSINESS&gstRecord=INCOMPLETE and refuses an unknown gstRecord with 422', async () => {
    const ok = await request(server).get('/v1/admin/customers?segment=BUSINESS&gstRecord=INCOMPLETE').set('Authorization', token(RoleCode.SUPER_ADMIN));
    expect(ok.status).toBe(200);
    const bad = await request(server).get('/v1/admin/customers?gstRecord=VERIFIED').set('Authorization', token(RoleCode.SUPER_ADMIN));
    expect(bad.status).toBe(422);
  });
});
