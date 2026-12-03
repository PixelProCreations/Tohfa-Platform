/**
 * Generate Invoice: the sales the picker offers and the sale the wizard shows
 * (billing-invoices/mappers.ts). Pure mappers, plain-Node vitest.
 *
 * A sale is selectable only while it has no invoice; the invoice type is the
 * only thing the app decides (the server reads the order's lines itself);
 * every row is an allow-list (BR-90, BR-92: no mobile on the picker row).
 */
import { describe, expect, it } from 'vitest';
import type { SaleDto, SaleListItemDto } from '../api/sales';
import { invoiceTypeForSale, toInvoiceTransaction, toWizardSale } from '../screens/warehouse/billing-invoices/mappers';

const SALE = '33333333-3333-4333-8333-333333333333';
const WH = '44444444-4444-4444-8444-444444444444';

function listItem(overrides: Partial<SaleListItemDto> = {}): SaleListItemDto {
  return {
    id: SALE,
    saleNumber: 'ORD-002154',
    channel: 'DIRECT',
    status: 'PICKED_UP',
    paymentStatus: 'PAID',
    paymentMethod: 'CASH',
    warehouseId: WH,
    buyer: { kind: 'CUSTOMER', customerId: null, customerCode: 'C-1', name: 'Ravi Kumar', mobileMasked: '98XXXXX210' },
    itemCount: 2,
    total: '2450.00',
    invoiceNumber: null,
    createdAt: '2026-09-25T10:00:00Z',
    completedAt: '2026-09-25T10:05:00Z',
    ...overrides,
  };
}

describe('toInvoiceTransaction', () => {
  it('a completed sale with no invoice is selectable, keyed by its uuid and shown by its number', () => {
    const row = toInvoiceTransaction(listItem());
    expect(row).toMatchObject({ id: SALE, orderNumber: 'ORD-002154', status: 'Completed', saleType: 'Retail Sale', warehouseId: WH });
    expect(row.customerName).toBe('Ravi Kumar');
  });

  it('a sale that already has an invoice is not selectable', () => {
    expect(toInvoiceTransaction(listItem({ invoiceNumber: 'INV-2026-0001' })).status).toBe('Invoice Exists');
  });

  it('a market sale is labelled as one', () => {
    expect(toInvoiceTransaction(listItem({ channel: 'MARKET' })).saleType).toBe('Market Sale');
  });

  it('copies named fields only: the buyer mobile never reaches the row', () => {
    expect(JSON.stringify(toInvoiceTransaction(listItem()))).not.toContain('98XXXXX210');
  });
});

describe('invoiceTypeForSale', () => {
  it('B2B sales are invoiced as B2B, everything else as retail', () => {
    expect(invoiceTypeForSale('B2B Sale')).toBe('SALE_B2B');
    expect(invoiceTypeForSale('Retail Sale')).toBe('SALE_RETAIL');
    expect(invoiceTypeForSale('Market Sale')).toBe('SALE_RETAIL');
  });
});

describe('toWizardSale', () => {
  const sale = {
    id: SALE,
    saleNumber: 'ORD-002154',
    channel: 'DIRECT',
    status: 'PICKED_UP',
    paymentStatus: 'PAID',
    warehouseId: WH,
    buyer: { kind: 'WALK_IN', customerId: null, customerCode: null, name: 'Anitha', mobileMasked: null },
    items: [{ productId: 'p', name: 'Carrot', grade: 'GRADE_1', qtyKg: '1.250', unitPrice: '40.00', lineTotal: '50.00' }],
    totals: { subtotal: '50.00', gst: '0.00', total: '50.00' },
    payment: { method: 'CASH', status: 'CONFIRMED', amount: '50.00', amountReceived: null, cardRef: null, upiTxnRef: null, confirmedAt: null },
    invoiceNumber: null,
    invoiceId: null,
    createdAt: '2026-09-25T10:00:00Z',
    completedAt: null,
  } as unknown as SaleDto;

  it("shows the server's own figures and the no-value dash where the sale has none (walk-in: no code, no mobile)", () => {
    const view = toWizardSale(sale);
    expect(view.items).toHaveLength(1);
    expect(view.items[0]).toMatchObject({ name: 'Carrot', grade: 'Grade 1' });
    expect(view.total).toContain('50');
    expect(view.customerName).toBe('Anitha');
    expect(view.customerCode).toBe('—');
    expect(view.contact).toBe('—');
  });
});
