/**
 * BR-323 against PostgreSQL (rolled back): the SQL mirror of `gstRecord()` (`GST_INCOMPLETE_SQL`,
 * used by `summary.businessIncomplete` and the `gstRecord` filter) agrees with the pure function the
 * items carry, and a PATCH stores the business fields and billing address and audits field names
 * only. Needs migration 0265; skips visibly when no migrated database is configured.
 */
import { expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { insertUser, randomMobile, requireDatabaseTables } from '../../test/dbFixtures.js';
import { customersRepo } from './customers.repo.js';
import { createCustomersService } from './customers.service.js';

class RollbackFixture extends Error {}

const TABLES = ['customers', 'customer_addresses', 'invoices', 'audit_log'];

function dbIt(name: string, fn: () => Promise<void>): void {
  it(name, async (ctx) => {
    if (!(await requireDatabaseTables(...TABLES))) return ctx.skip();
    await fn();
  });
}

async function inRolledBackTx(fn: (tx: Executor, adminId: string, warehouseId: string) => Promise<void>): Promise<void> {
  const { withTransaction } = await import('../../db/pool.js');
  await withTransaction(async (tx) => {
    const adminId = await insertUser(tx, 'ADMIN', 'BR-323 admin');
    const warehouseId = newId();
    await tx.query(`INSERT INTO warehouses (id, code, name) VALUES ($1, $2, 'BR-323 Warehouse')`, [warehouseId, `WH-312-${warehouseId.slice(0, 8)}`]);
    await fn(tx, adminId, warehouseId);
    throw new RollbackFixture();
  }).catch((error: unknown) => {
    if (!(error instanceof RollbackFixture)) throw error;
  });
}

async function businessCustomer(
  tx: Executor,
  warehouseId: string,
  opts: { type?: 'RETAIL' | 'B2B' | 'HORECA'; businessType?: string | null; gstin?: string | null; billing?: boolean },
): Promise<string> {
  const userId = newId();
  await tx.query(`INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-323 customer', 'CUSTOMER', 'ACTIVE')`, [
    userId,
    randomMobile(),
  ]);
  const id = newId();
  const type = opts.type ?? 'B2B';
  await tx.query(
    `INSERT INTO customers (id, user_id, customer_code, customer_type, business_name, business_type, gstin, preferred_warehouse_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      userId,
      `CUST-312-${id.slice(0, 8)}`,
      type,
      type === 'RETAIL' ? null : 'BR-323 Traders',
      opts.businessType === undefined ? 'Wholesale trader' : opts.businessType,
      opts.gstin ?? null,
      warehouseId,
    ],
  );
  if (opts.billing === true) {
    const addr = await tx.query<{ id: string }>(
      `INSERT INTO customer_addresses (customer_id, label, line1, city, state, pincode) VALUES ($1, 'OFFICE', '44 Industrial Estate', 'Ooty', 'Tamil Nadu', '643005') RETURNING id`,
      [id],
    );
    await tx.query(`UPDATE customers SET billing_address_id = $2 WHERE id = $1`, [id, addr.rows[0]!.id]);
  }
  return id;
}

/** A GSTIN unique per call (uq_customers_gstin), still matching the format. */
const gstin = (): string => `33${'ABCDE'}${String(Math.floor(1000 + Math.random() * 8999))}F1Z${'ABCDEFGHJK'[Math.floor(Math.random() * 10)]}`;

describeIfDatabase('BR-323 GST & business record (PostgreSQL)', () => {
  dbIt('BR-323: summary.businessIncomplete and the gstRecord filter agree with the gstRecordStatus each item carries', async () => {
    await inRolledBackTx(async (tx, adminId, warehouseId) => {
      await businessCustomer(tx, warehouseId, { gstin: gstin(), billing: true }); // RECORDED
      await businessCustomer(tx, warehouseId, { type: 'HORECA', gstin: gstin(), billing: true }); // RECORDED
      await businessCustomer(tx, warehouseId, { gstin: null, billing: true }); // GSTIN
      await businessCustomer(tx, warehouseId, { gstin: gstin(), billing: false }); // BILLING_ADDRESS
      await businessCustomer(tx, warehouseId, { businessType: null, gstin: gstin(), billing: true }); // BUSINESS_TYPE
      await businessCustomer(tx, warehouseId, { type: 'RETAIL' });
      const svc = createCustomersService({ repo: customersRepo, db: tx, transaction: async (work) => work(tx) });
      const scope = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [warehouseId], permission: 'customer.list.view', userId: adminId });

      const all = await svc.list(scope, { limit: 100, segment: 'BUSINESS' });
      expect(all.items).toHaveLength(5);
      const incomplete = all.items.filter((i) => i.gstRecordStatus === 'INCOMPLETE');
      expect(incomplete).toHaveLength(3);
      expect(all.summary).toMatchObject({ business: 5, businessIncomplete: 3, individual: 1 });
      const filtered = await svc.list(scope, { limit: 100, gstRecord: 'INCOMPLETE' });
      expect(filtered.items.map((i) => i.id).sort()).toEqual(incomplete.map((i) => i.id).sort());
      const recorded = await svc.list(scope, { limit: 100, gstRecord: 'RECORDED' });
      expect(recorded.items.every((i) => i.gstRecordStatus === 'RECORDED')).toBe(true);
      expect(recorded.items).toHaveLength(2);
      const retail = await svc.list(scope, { limit: 100, segment: 'INDIVIDUAL' });
      expect(retail.items.map((i) => i.customerType)).toEqual(['RETAIL']);
    });
  });

  dbIt('BR-323: PATCH stores the business fields and a billing address row, and the audit row names fields without their values', async () => {
    await inRolledBackTx(async (tx, adminId, warehouseId) => {
      const id = await businessCustomer(tx, warehouseId, { gstin: gstin(), billing: false });
      const svc = createCustomersService({ repo: customersRepo, db: tx, transaction: async (work) => work(tx) });
      const edit = aScope({ level: ScopeLevel.ALL, roleCode: RoleCode.SUPER_ADMIN, permission: 'customer.profile.edit', userId: adminId });
      const res = await svc.update(edit, null, id, {
        contactPerson: 'Ms. Kavya',
        businessPhone: '+914232449999',
        businessEmail: 'billing@nilgiri.example',
        businessAddress: { line1: '9 Market Road', city: 'Coonoor', state: 'Tamil Nadu', pincode: '643101' },
      });
      expect(res).toMatchObject({ gstRecordStatus: 'RECORDED', missingRequired: [], contactPerson: 'Ms. Kavya', businessPhone: '+914232449999' });
      expect(res.businessAddress).toMatchObject({ line1: '9 Market Road', label: 'OFFICE', isDefault: false });
      const audit = await tx.query<{ after: unknown; changed_fields: string[] | null }>(
        `SELECT after, changed_fields FROM audit_log WHERE entity_id = $1 AND action_code = 'customer.profile.edit' ORDER BY created_at DESC LIMIT 1`,
        [id],
      );
      const image = JSON.stringify(audit.rows[0]);
      for (const value of ['Kavya', '4232449999', 'billing@nilgiri.example', '9 Market Road']) expect(image).not.toContain(value);
      expect(audit.rows[0]!.changed_fields).toEqual(expect.arrayContaining(['contactPerson', 'businessPhone', 'businessEmail', 'businessAddress']));
    });
  });
});

