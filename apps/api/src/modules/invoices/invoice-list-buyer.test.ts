/**
 * BR-325 (list part): each GET /invoices row carries its buyer's name and its order's number, read
 * in the row's own query. The detail's `adminContext` part of BR-325 is not on this branch.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { IDS } from '../../test/factories.js';
import { invoicesRepo } from './invoices.repo.js';
import { invoiceListItemSchema } from './invoices.schema.js';

const INVOICE_ID = '50000000-0000-4000-8000-000000000001';
const ORDER_ID = '60000000-0000-4000-8000-000000000001';

describe('BR-325: the invoice list carries buyerName and orderNumber from the same query (fake executor)', () => {
  it('BR-325f: one SQL statement (no N+1), visibility unchanged, and each row maps buyerName / orderNumber by allow-list', async () => {
    const queries: Array<{ text: string; values: unknown[] }> = [];
    const row = {
      id: INVOICE_ID,
      invoice_number: 'TOH/2026-27/R/000001',
      invoice_type: 'SALE_RETAIL',
      order_id: ORDER_ID,
      purchase_order_id: null,
      payout_id: null,
      issue_date: '2026-12-16',
      taxable_amount: '100.00',
      total_amount: '105.00',
      status: 'ISSUED',
      created_at: new Date('2026-12-16T04:30:00.000Z'),
      buyer_name: 'Asha',
      order_number: 'ORD-2026-000123',
      // A column a careless SELECT * could carry: never copied.
      walk_in_mobile: '+919800012345',
    };
    const db = {
      query: vi.fn(async (text: string, values: unknown[]) => {
        queries.push({ text, values });
        return { rows: [row], rowCount: 1 };
      }),
    } as unknown as Executor;
    const result = await invoicesRepo.listInvoices(db, { kind: 'warehouses', warehouseIds: [IDS.warehouseOoty] }, { limit: 20 });
    expect(queries).toHaveLength(1);
    expect(queries[0]!.text).toContain('o.warehouse_id = ANY(');
    expect(result.items).toHaveLength(1);
    const item = result.items[0]!;
    expect(item.buyerName).toBe('Asha');
    expect(item.orderNumber).toBe('ORD-2026-000123');
    expect(invoiceListItemSchema.parse(item)).toEqual(item);
    expect(JSON.stringify(item)).not.toContain('9800012345');
  });
});
