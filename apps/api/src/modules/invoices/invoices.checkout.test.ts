/**
 * BR-251 (invoice issued at online checkout) and BR-252 (credit note), service level, against a
 * fake repo: the arithmetic, the line set, the idempotency and the state rules, without a database.
 * The database half (number series, constraints, row locks, visibility, the PDF) is in
 * invoices.credit-note.test.ts and orders.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import { fromPaise, toPaise, parseMoney, type Money } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type {
  CreateInvoiceInput,
  CreditableInvoice,
  InvoicesRepo,
  OnlineOrderForInvoice,
} from './invoices.repo.js';
import type { InvoiceDetailView } from './invoices.schema.js';
import { createInvoicesService } from './invoices.service.js';

const m = (s: string): Money => parseMoney(s);

/** A fake transaction client: records every statement so the audit row can be found on it. */
function fakeTx(): Executor & { statements: Array<{ sql: string; params: unknown[] }> } {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  return {
    statements,
    async query(sql: string, params: unknown[] = []) {
      statements.push({ sql, params });
      return { rows: [{ id: '00000000-0000-4000-8000-0000000000a1' }], rowCount: 1 };
    },
  } as unknown as Executor & { statements: Array<{ sql: string; params: unknown[] }> };
}

function detailFrom(input: CreateInvoiceInput, id = '00000000-0000-4000-8000-00000000c0de'): InvoiceDetailView {
  return {
    id,
    invoiceNumber: input.invoiceType === 'CREDIT_NOTE' ? 'TOH/2026-27/CN/000001' : 'TOH/2026-27/R/000001',
    invoiceType: input.invoiceType,
    orderId: input.orderId ?? null,
    purchaseOrderId: null,
    payoutId: null,
    issueDate: '2026-12-04',
    taxableAmount: input.taxableAmount,
    totalAmount: input.totalAmount,
    gstApplicable: toPaise(input.taxableAmount) > 0,
    status: 'ISSUED',
    pdfUrl: `/v1/invoices/${id}/download`,
    placeOfSupply: input.placeOfSupply ?? null,
    billTo: input.billTo ?? null,
    cgst: input.cgst,
    sgst: input.sgst,
    igst: input.igst,
    gstInclusive: input.gstInclusive,
    originalInvoiceId: input.originalInvoiceId ?? null,
    originalInvoiceNumber: null,
    creditReason: input.creditReason ?? null,
    paymentReference: input.paymentWalletTxnId ?? null,
    lines: input.lines.map((l) => ({ ...l, hsnCode: l.hsnCode ?? null, unit: l.unit ?? null })),
    buyerName: null,
    buyerGstin: null,
    seller: { legalName: '', gstin: '', address: '', stateCode: '' },
    // BR-314: repo reads never build the admin block.
    adminContext: null,
  };
}

function fakeRepo(overrides: Partial<InvoicesRepo> = {}) {
  const created: CreateInvoiceInput[] = [];
  const repo = {
    generateInvoiceNumber: vi.fn(async () => 'TOH/2026-27/R/000001'),
    createInvoice: vi.fn(async (_db: Executor, input: CreateInvoiceInput) => {
      created.push(input);
      return detailFrom(input);
    }),
    findById: vi.fn(async () => null),
    findByIdempotencyKey: vi.fn(async () => null),
    findOrderForInvoice: vi.fn(async () => null),
    listInvoices: vi.fn(),
    summarizeInvoices: vi.fn(),
    findOnlineOrderForInvoice: vi.fn(async () => null),
    lockInvoiceForCredit: vi.fn(async () => null),
    creditedPaise: vi.fn(async () => 0),
    markCreditNoted: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as InvoicesRepo;
  return { repo, created };
}

const ORDER_ID = '00000000-0000-4000-8000-0000000000d1';
const CUSTOMER_ID = '00000000-0000-4000-8000-0000000000c1';
const WALLET_TXN_ID = '00000000-0000-4000-8000-0000000000f1';
const ACTOR = '00000000-0000-4000-8000-0000000000e1';

function onlineOrder(over: Partial<OnlineOrderForInvoice> = {}): OnlineOrderForInvoice {
  return {
    id: ORDER_ID,
    channel: 'ONLINE',
    customerId: CUSTOMER_ID,
    warehouseId: '00000000-0000-4000-8000-0000000000b1',
    subtotal: m('333.34'),
    deliveryFee: m('40.00'),
    handlingFee: m('5.00'),
    discount: m('0.00'),
    gstAmount: m('0.00'),
    totalAmount: m('378.34'),
    buyerName: 'Priya Raghavan',
    deliveryAddress: {
      line1: '14 Fernhill Palace Road',
      line2: 'Near St. Thomas Church',
      city: 'Ooty',
      district: 'The Nilgiris',
      state: 'Tamil Nadu',
      pincode: '643004',
    },
    items: [
      { productName: 'Carrot', gradeName: 'Grade 1', hsnCode: null, unit: 'kg', qty: 1.5, unitPrice: m('66.67'), total: m('100.01') },
      { productName: 'Beans', gradeName: 'Grade 2', hsnCode: '0708', unit: 'kg', qty: 3, unitPrice: m('77.78'), total: m('233.33') },
    ],
    ...over,
  };
}

const sumPaise = (xs: Money[]): number => xs.reduce((a, x) => a + toPaise(x), 0);

describe('BR-251: the online checkout invoice (fake repo)', () => {
  it('BR-251a: one line per order item (product and grade only) plus one line per non-zero fee; totals equal the order total exactly in paise', async () => {
    const { repo, created } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => onlineOrder()) });
    const svc = createInvoicesService(repo);
    const tx = fakeTx();
    const invoice = await svc.issueForOnlineOrder(tx, {
      orderId: ORDER_ID,
      gstRateBasisPoints: 0,
      paymentWalletTxnId: WALLET_TXN_ID,
      issuedBy: ACTOR,
    });

    expect(created).toHaveLength(1);
    const input = created[0]!;
    expect(input.invoiceType).toBe('SALE_RETAIL');
    expect(input.orderId).toBe(ORDER_ID);
    expect(input.customerId).toBe(CUSTOMER_ID);
    expect(input.farmerId ?? null).toBeNull();
    expect(input.paymentWalletTxnId).toBe(WALLET_TXN_ID);
    expect(input.idempotencyKey).toBe(`order-invoice:${ORDER_ID}`);
    expect(input.lines.map((l) => l.description)).toEqual(['Carrot - Grade 1', 'Beans - Grade 2', 'Delivery fee', 'Handling fee']);
    expect(input.lines.map((l) => l.lineNo)).toEqual([1, 2, 3, 4]);
    expect(input.lines.map((l) => l.qty)).toEqual([1.5, 3, 1, 1]);
    expect(input.lines.map((l) => l.unit)).toEqual(['kg', 'kg', null, null]);
    expect(input.lines.map((l) => l.unitPrice)).toEqual(['66.67', '77.78', '40.00', '5.00']);
    expect(input.lines.map((l) => l.total)).toEqual(['100.01', '233.33', '40.00', '5.00']);
    // A fee is not produce: it never carries the vegetables HSN default.
    expect(input.lines[2]!.hsnCode).toBeNull();
    expect(input.lines[1]!.hsnCode).toBe('0708');
    // GST 0 (the default): no tax anywhere, and every paisa is accounted for.
    expect(input.lines.every((l) => l.gstRate === 0 && l.tax === '0.00')).toBe(true);
    expect([input.cgst, input.sgst, input.igst]).toEqual(['0.00', '0.00', '0.00']);
    expect(input.totalAmount).toBe('378.34');
    expect(sumPaise(input.lines.map((l) => l.total))).toBe(toPaise(m('378.34')));
    expect(invoice.totalAmount).toBe('378.34');
  });

  it('BR-251a: a pickup order under the free-delivery threshold with no handling fee has goods lines only, and bill-to is the customer name alone', async () => {
    const order = onlineOrder({ deliveryFee: m('0.00'), handlingFee: m('0.00'), totalAmount: m('333.34'), deliveryAddress: null });
    const { repo, created } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => order) });
    await createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
      orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
    });
    expect(created[0]!.lines.map((l) => l.description)).toEqual(['Carrot - Grade 1', 'Beans - Grade 2']);
    expect(created[0]!.billTo).toBe('Priya Raghavan');
  });

  it('BR-251a: bill-to is the customer name and their own delivery address, nothing else', async () => {
    const { repo, created } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => onlineOrder()) });
    await createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
      orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
    });
    expect(created[0]!.billTo).toBe(
      'Priya Raghavan, 14 Fernhill Palace Road, Near St. Thomas Church, Ooty, The Nilgiris, Tamil Nadu 643004',
    );
  });

  it('BR-251b: GST at the configured rate is the order GST (once per invoice, BR-98), split CGST/SGST to the paisa, and the total is still the order total', async () => {
    // 5% of 333.34 = 16.667 -> 16.67 half up; 16.67 split CGST 8.34 / SGST 8.33.
    const order = onlineOrder({ gstAmount: m('16.67'), totalAmount: m('395.01') });
    const { repo, created } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => order) });
    await createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
      orderId: ORDER_ID, gstRateBasisPoints: 500, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
    });
    const input = created[0]!;
    expect(input.lines.slice(0, 2).every((l) => l.gstRate === 5)).toBe(true);
    // Fees are not subject to GST (orders.pricing): rate 0 on the fee lines.
    expect(input.lines.slice(2).every((l) => l.gstRate === 0)).toBe(true);
    expect(toPaise(input.cgst) + toPaise(input.sgst)).toBe(1667);
    expect(input.igst).toBe('0.00');
    expect(input.totalAmount).toBe('395.01');
    expect(input.taxableAmount).toBe('378.34');
    expect(toPaise(input.taxableAmount) + toPaise(input.cgst) + toPaise(input.sgst)).toBe(toPaise(input.totalAmount));
  });

  it('BR-251c: idempotent on the order: an invoice already issued for the order is returned and nothing is inserted', async () => {
    const existing = detailFrom({
      invoiceType: 'SALE_RETAIL', fiscalYear: '2026-27', taxableAmount: m('1.00'), cgst: m('0.00'), sgst: m('0.00'),
      igst: m('0.00'), totalAmount: m('1.00'), gstInclusive: false, lines: [], orderId: ORDER_ID,
    });
    const findByIdempotencyKey = vi.fn(async () => existing);
    const { repo, created } = fakeRepo({ findByIdempotencyKey, findOnlineOrderForInvoice: vi.fn(async () => onlineOrder()) });
    const out = await createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
      orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
    });
    expect(out.id).toBe(existing.id);
    expect(findByIdempotencyKey).toHaveBeenCalledWith(expect.anything(), `order-invoice:${ORDER_ID}`);
    expect(created).toHaveLength(0);
  });

  it('BR-251d: an order whose lines, fees and GST do not add up to its total is refused, never invoiced with a different amount', async () => {
    const order = onlineOrder({ discount: m('10.00'), totalAmount: m('368.34') });
    const { repo, created } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => order) });
    await expect(
      createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
        orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
      }),
    ).rejects.toThrow(/does not equal the order total/);
    expect(created).toHaveLength(0);
  });

  it('BR-251d: only an ONLINE order is invoiced by this path; an unknown order is an error', async () => {
    const { repo } = fakeRepo({ findOnlineOrderForInvoice: vi.fn(async () => onlineOrder({ channel: 'DIRECT' })) });
    await expect(
      createInvoicesService(repo).issueForOnlineOrder(fakeTx(), {
        orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
      }),
    ).rejects.toThrow();
    const missing = fakeRepo();
    await expect(
      createInvoicesService(missing.repo).issueForOnlineOrder(fakeTx(), {
        orderId: ORDER_ID, gstRateBasisPoints: 0, paymentWalletTxnId: WALLET_TXN_ID, issuedBy: ACTOR,
      }),
    ).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------

const ORIGINAL_ID = '00000000-0000-4000-8000-0000000000a0';

function original(over: Partial<CreditableInvoice> = {}): CreditableInvoice {
  return {
    id: ORIGINAL_ID,
    invoiceNumber: 'TOH/2026-27/R/000007',
    invoiceType: 'SALE_RETAIL',
    status: 'ISSUED',
    customerId: CUSTOMER_ID,
    farmerId: null,
    orderId: ORDER_ID,
    warehouseId: '00000000-0000-4000-8000-0000000000b1',
    placeOfSupply: '33-Tamil Nadu',
    billTo: 'Priya Raghavan',
    gstInclusive: false,
    taxableAmount: m('300.00'),
    cgst: m('7.50'),
    sgst: m('7.50'),
    igst: m('0.00'),
    totalAmount: m('315.00'),
    lines: [
      { lineNo: 1, description: 'Carrot - Grade 1', hsnCode: '0709', unit: 'kg', qty: 2, unitPrice: m('50.00'), gstRate: 5, taxable: m('100.00'), tax: m('0.00'), total: m('100.00') },
      { lineNo: 2, description: 'Beans - Grade 2', hsnCode: '0708', unit: 'kg', qty: 4, unitPrice: m('50.00'), gstRate: 5, taxable: m('200.00'), tax: m('0.00'), total: m('200.00') },
    ],
    ...over,
  };
}

const CN_ACTOR = { userId: ACTOR, roleCode: 'TOHFA_ADMIN' };

describe('BR-252: credit notes (fake repo)', () => {
  it('BR-252a: a full credit copies the original lines and totals, references the original, and flips the original to CREDIT_NOTED; one audit row on the same transaction', async () => {
    const markCreditNoted = vi.fn(async () => undefined);
    const { repo, created } = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()), markCreditNoted });
    const tx = fakeTx();
    const out = await createInvoicesService(repo).issueCreditNote(tx, {
      originalInvoiceId: ORIGINAL_ID, reason: 'ORDER_CANCELLED', idempotencyKey: 'cn-full-1', actor: CN_ACTOR,
    });
    const cn = created[0]!;
    expect(cn.invoiceType).toBe('CREDIT_NOTE');
    expect(cn.originalInvoiceId).toBe(ORIGINAL_ID);
    expect(cn.creditReason).toBe('ORDER_CANCELLED');
    expect(cn.customerId).toBe(CUSTOMER_ID);
    expect(cn.orderId).toBe(ORDER_ID);
    expect(cn.farmerId ?? null).toBeNull();
    expect(cn.idempotencyKey).toBe('cn-full-1');
    // Credit semantics: amounts are positive (the table's CHECKs), the type carries the sign.
    expect([cn.taxableAmount, cn.cgst, cn.sgst, cn.igst, cn.totalAmount]).toEqual(['300.00', '7.50', '7.50', '0.00', '315.00']);
    expect(cn.lines.map((l) => [l.description, l.qty, l.total])).toEqual([
      ['Carrot - Grade 1', 2, '100.00'],
      ['Beans - Grade 2', 4, '200.00'],
    ]);
    expect(markCreditNoted).toHaveBeenCalledWith(tx, ORIGINAL_ID);
    expect(out.originalStatus).toBe('CREDIT_NOTED');
    expect(out.replayed).toBe(false);
    const audits = tx.statements.filter((s) => /INSERT INTO audit_log/.test(s.sql));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.params[3]).toBe('invoice.credit_note.issue');
  });

  it('BR-252b: a partial credit by amount leaves the original ISSUED and splits the amount into taxable and GST in the original proportion, exactly in paise', async () => {
    const markCreditNoted = vi.fn(async () => undefined);
    const { repo, created } = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()), markCreditNoted });
    const out = await createInvoicesService(repo).issueCreditNote(fakeTx(), {
      originalInvoiceId: ORIGINAL_ID, amount: m('100.01'), reason: 'RETURN_REFUND', idempotencyKey: 'cn-part-1', actor: CN_ACTOR,
    });
    const cn = created[0]!;
    expect(cn.totalAmount).toBe('100.01');
    expect(toPaise(cn.taxableAmount) + toPaise(cn.cgst) + toPaise(cn.sgst) + toPaise(cn.igst)).toBe(10001);
    // 300 : 15 of 100.01 -> 95.25 taxable, 4.76 tax.
    expect(cn.taxableAmount).toBe('95.25');
    expect(toPaise(cn.cgst) + toPaise(cn.sgst)).toBe(476);
    expect(cn.lines).toHaveLength(1);
    expect(cn.lines[0]!.description).toBe('Credit against invoice TOH/2026-27/R/000007');
    expect(sumPaise(cn.lines.map((l) => l.total))).toBe(10001);
    expect(markCreditNoted).not.toHaveBeenCalled();
    expect(out.originalStatus).toBe('ISSUED');
  });

  it('BR-252b: a partial credit by lines copies only the named lines descriptions (allow-listed text) and caps each line at its share of the original', async () => {
    const { repo, created } = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()) });
    await createInvoicesService(repo).issueCreditNote(fakeTx(), {
      originalInvoiceId: ORIGINAL_ID,
      lines: [{ originalLineNo: 2, qty: 1, amount: m('52.50') }],
      reason: 'RETURN_REFUND',
      idempotencyKey: 'cn-lines-1',
      actor: CN_ACTOR,
    });
    const cn = created[0]!;
    expect(cn.lines.map((l) => [l.description, l.qty, l.total])).toEqual([['Beans - Grade 2', 1, '52.50']]);
    expect(cn.totalAmount).toBe('52.50');

    const over = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()) });
    // Line 2's share of 315.00 is 210.00.
    await expect(
      createInvoicesService(over.repo).issueCreditNote(fakeTx(), {
        originalInvoiceId: ORIGINAL_ID,
        lines: [{ originalLineNo: 2, qty: 1, amount: m('210.01') }],
        reason: 'RETURN_REFUND',
        idempotencyKey: 'cn-lines-2',
        actor: CN_ACTOR,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(over.created).toHaveLength(0);
  });

  it('BR-252c: the credits on an invoice can never exceed its total; the credit that reaches the total flips it to CREDIT_NOTED', async () => {
    const tooMuch = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()), creditedPaise: vi.fn(async () => 30000) });
    await expect(
      createInvoicesService(tooMuch.repo).issueCreditNote(fakeTx(), {
        originalInvoiceId: ORIGINAL_ID, amount: m('15.01'), reason: 'RETURN_REFUND', idempotencyKey: 'cn-over', actor: CN_ACTOR,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(tooMuch.created).toHaveLength(0);

    const markCreditNoted = vi.fn(async () => undefined);
    const rest = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()), creditedPaise: vi.fn(async () => 30000), markCreditNoted });
    const out = await createInvoicesService(rest.repo).issueCreditNote(fakeTx(), {
      originalInvoiceId: ORIGINAL_ID, reason: 'ADMIN_ADJUSTMENT', idempotencyKey: 'cn-rest', actor: CN_ACTOR,
    });
    // No amount after a partial credit = the remaining balance.
    expect(rest.created[0]!.totalAmount).toBe('15.00');
    expect(markCreditNoted).toHaveBeenCalledTimes(1);
    expect(out.originalStatus).toBe('CREDIT_NOTED');
  });

  it('BR-252d: idempotent on its key: a replay returns the same credit note and inserts nothing; the key on a different invoice is 409', async () => {
    const existing = detailFrom({
      invoiceType: 'CREDIT_NOTE', fiscalYear: '2026-27', taxableAmount: m('300.00'), cgst: m('7.50'), sgst: m('7.50'),
      igst: m('0.00'), totalAmount: m('315.00'), gstInclusive: false, lines: [], originalInvoiceId: ORIGINAL_ID,
      creditReason: 'ORDER_CANCELLED',
    });
    const same = fakeRepo({
      lockInvoiceForCredit: vi.fn(async () => original({ status: 'CREDIT_NOTED' })),
      findByIdempotencyKey: vi.fn(async () => existing),
    });
    const out = await createInvoicesService(same.repo).issueCreditNote(fakeTx(), {
      originalInvoiceId: ORIGINAL_ID, reason: 'ORDER_CANCELLED', idempotencyKey: 'cn-full-1', actor: CN_ACTOR,
    });
    expect(out.replayed).toBe(true);
    expect(out.creditNote.id).toBe(existing.id);
    expect(same.created).toHaveLength(0);

    const other = fakeRepo({
      lockInvoiceForCredit: vi.fn(async () => original({ id: '00000000-0000-4000-8000-0000000000a9' })),
      findByIdempotencyKey: vi.fn(async () => existing),
    });
    await expect(
      createInvoicesService(other.repo).issueCreditNote(fakeTx(), {
        originalInvoiceId: '00000000-0000-4000-8000-0000000000a9', reason: 'ORDER_CANCELLED', idempotencyKey: 'cn-full-1', actor: CN_ACTOR,
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('BR-252e: only an ISSUED sale invoice can be credited; a missing invoice is NOT_FOUND', async () => {
    for (const bad of [original({ status: 'CREDIT_NOTED' }), original({ status: 'CANCELLED' })]) {
      const r = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => bad) });
      await expect(
        createInvoicesService(r.repo).issueCreditNote(fakeTx(), {
          originalInvoiceId: ORIGINAL_ID, reason: 'ORDER_CANCELLED', idempotencyKey: `cn-${bad.status}`, actor: CN_ACTOR,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
    }
    for (const type of ['PURCHASE_FARMER', 'PAYOUT', 'SUBSCRIPTION', 'CREDIT_NOTE'] as const) {
      const r = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original({ invoiceType: type })) });
      await expect(
        createInvoicesService(r.repo).issueCreditNote(fakeTx(), {
          originalInvoiceId: ORIGINAL_ID, reason: 'ADMIN_ADJUSTMENT', idempotencyKey: `cn-${type}`, actor: CN_ACTOR,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(r.created).toHaveLength(0);
    }
    const none = fakeRepo();
    await expect(
      createInvoicesService(none.repo).issueCreditNote(fakeTx(), {
        originalInvoiceId: ORIGINAL_ID, reason: 'ORDER_CANCELLED', idempotencyKey: 'cn-none', actor: CN_ACTOR,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('BR-252e: a zero or negative amount, or an empty key, is refused', async () => {
    for (const amount of ['0.00', '-1.00']) {
      const r = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()) });
      await expect(
        createInvoicesService(r.repo).issueCreditNote(fakeTx(), {
          originalInvoiceId: ORIGINAL_ID, amount: m(amount), reason: 'RETURN_REFUND', idempotencyKey: `cn-${amount}`, actor: CN_ACTOR,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    const r = fakeRepo({ lockInvoiceForCredit: vi.fn(async () => original()) });
    await expect(
      createInvoicesService(r.repo).issueCreditNote(fakeTx(), {
        originalInvoiceId: ORIGINAL_ID, reason: 'RETURN_REFUND', idempotencyKey: '  ', actor: CN_ACTOR,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(fromPaise(0)).toBe('0.00');
  });
});
