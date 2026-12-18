/**
 * BR-310 short farmer delivery, on the admin app:
 *  - a goods receipt whose gross is below the expected quantity needs a
 *    shortfall reason (and a note when the reason is OTHER); the wizard sends
 *    them only when it shows a shortage (the server computes the shortfall
 *    itself and ignores a reason it does not need),
 *  - a receipt's recorded shortfall is shown on its history detail,
 *  - a PARTIALLY_RECEIVED purchase order can be closed short
 *    (POST /admin/purchase-orders/{id}/close-short, purchase.order.close_short).
 *
 * Plain-Node vitest: the pure mappers are called directly, and the screens'
 * wiring is checked by reading their source (React screens cannot render in
 * this environment).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SHORTFALL_REASONS, type GoodsReceiptDto, type PurchaseOrderDetailDto } from '../api/receiving';
import { t } from '../i18n';
import en from '../i18n/receivingShortfall.en.json';
import ta from '../i18n/receivingShortfall.ta.json';
import {
  SHORTFALL_NOTE_MAX,
  SHORTFALL_PROBLEM_MESSAGE,
  SHORTFALL_REASON_LABEL,
  buildCloseShortBody,
  buildGoodsReceiptBody,
  shortfallDraftProblem,
  shortfallReasonProblem,
  toIncomingShipment,
  toReceivingRecord,
} from '../screens/warehouse/receiving-qc/mappers';
import { RECEIVING_CODES } from '../screens/warehouse/receiving-qc/ReceivingParts';

const WH = '11111111-1111-4111-8111-111111111111';
const PO_ID = '22222222-2222-4222-8222-222222222222';
const GR_ID = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-10-12T06:30:00Z');

function receipt(overrides: Partial<GoodsReceiptDto> = {}): GoodsReceiptDto {
  return {
    id: GR_ID,
    grnNumber: 'GRN-2026-000101',
    purchaseOrderId: PO_ID,
    warehouseId: WH,
    grossQtyKg: '87.500',
    acceptedQtyKg: '0.000',
    rejectedQtyKg: '0.000',
    status: 'AWAITING_QC',
    receivedAt: '2026-10-12T05:00:00Z',
    ...overrides,
  };
}

describe('BR-310: shortfall reason validation (shortfallDraftProblem)', () => {
  it('BR-310: no shortage needs no reason', () => {
    expect(shortfallDraftProblem(null, undefined, '')).toBeNull();
    expect(shortfallDraftProblem(0, undefined, '')).toBeNull();
  });

  it('BR-310: a shortage needs a reason', () => {
    expect(shortfallDraftProblem(12_500, undefined, '')).toBe('reasonRequired');
    expect(shortfallDraftProblem(1, undefined, 'lost on the ghat road')).toBe('reasonRequired');
  });

  it('BR-310: a reason other than OTHER needs no note', () => {
    for (const reason of ['TRANSIT_LOSS', 'WEIGHING_DIFFERENCE', 'PARTIAL_HARVEST', 'FARMER_NOT_DELIVERED_BALANCE'] as const) {
      expect(shortfallDraftProblem(12_500, reason, '')).toBeNull();
    }
  });

  it('BR-310: OTHER needs a note that is not blank', () => {
    expect(shortfallDraftProblem(12_500, 'OTHER', '')).toBe('noteRequired');
    expect(shortfallDraftProblem(12_500, 'OTHER', '   ')).toBe('noteRequired');
    expect(shortfallDraftProblem(12_500, 'OTHER', 'Crates split in the truck')).toBeNull();
  });

  it('BR-310: a note longer than the API allows (500, after trimming) is refused', () => {
    expect(SHORTFALL_NOTE_MAX).toBe(500);
    expect(shortfallDraftProblem(12_500, 'TRANSIT_LOSS', 'x'.repeat(501))).toBe('noteTooLong');
    expect(shortfallDraftProblem(12_500, 'OTHER', `  ${'x'.repeat(500)}  `)).toBeNull();
  });

  it('BR-310: closing a purchase order short always needs a reason (shortfallReasonProblem)', () => {
    expect(shortfallReasonProblem(undefined, '')).toBe('reasonRequired');
    expect(shortfallReasonProblem('OTHER', ' ')).toBe('noteRequired');
    expect(shortfallReasonProblem('PARTIAL_HARVEST', '')).toBeNull();
  });

  it('BR-310: every problem and every reason has a translated message', () => {
    for (const key of Object.values(SHORTFALL_PROBLEM_MESSAGE)) expect(t(key)).not.toBe(key);
    expect(Object.keys(SHORTFALL_REASON_LABEL).sort()).toEqual([...SHORTFALL_REASONS].sort());
    for (const key of Object.values(SHORTFALL_REASON_LABEL)) expect(t(key)).not.toBe(key);
  });

  it('BR-310: the five reasons are the API enum', () => {
    expect([...SHORTFALL_REASONS]).toEqual(['TRANSIT_LOSS', 'WEIGHING_DIFFERENCE', 'PARTIAL_HARVEST', 'FARMER_NOT_DELIVERED_BALANCE', 'OTHER']);
  });
});

describe('BR-310: the goods receipt body (buildGoodsReceiptBody)', () => {
  const base = { purchaseOrderId: PO_ID, warehouseId: WH, grossGrams: 87_500 };

  it('BR-310: a shortage sends the reason and the trimmed note', () => {
    expect(
      buildGoodsReceiptBody({ ...base, shortageGrams: 12_500, shortfallReason: 'OTHER', shortfallNote: '  Crates split  ' }),
    ).toEqual({ purchaseOrderId: PO_ID, warehouseId: WH, grossQtyKg: '87.500', shortfallReason: 'OTHER', shortfallNote: 'Crates split' });
  });

  it('BR-310: an empty note is omitted', () => {
    expect(buildGoodsReceiptBody({ ...base, shortageGrams: 12_500, shortfallReason: 'TRANSIT_LOSS', shortfallNote: '   ' })).toEqual({
      purchaseOrderId: PO_ID,
      warehouseId: WH,
      grossQtyKg: '87.500',
      shortfallReason: 'TRANSIT_LOSS',
    });
  });

  it('BR-310: no shortage sends no reason or note, even when one was picked before the weight changed', () => {
    for (const shortageGrams of [null, 0, undefined]) {
      expect(
        buildGoodsReceiptBody({ ...base, shortageGrams, shortfallReason: 'TRANSIT_LOSS', shortfallNote: 'old note' }),
      ).toEqual({ purchaseOrderId: PO_ID, warehouseId: WH, grossQtyKg: '87.500' });
    }
  });
});

describe('BR-310: close-short body (buildCloseShortBody)', () => {
  it('BR-310: sends the reason and the trimmed note, omitting an empty one', () => {
    expect(buildCloseShortBody('OTHER', ' Farmer left the balance ')).toEqual({ reason: 'OTHER', note: 'Farmer left the balance' });
    expect(buildCloseShortBody('PARTIAL_HARVEST', '  ')).toEqual({ reason: 'PARTIAL_HARVEST' });
  });

  it('BR-310: refuses a body the server would refuse', () => {
    expect(() => buildCloseShortBody(undefined, '')).toThrow(RangeError);
    expect(() => buildCloseShortBody('OTHER', '')).toThrow(RangeError);
  });
});

describe('BR-310: a receipt shows its recorded shortfall (toReceivingRecord)', () => {
  it('BR-310: maps the shortfall to grams with its reason and note', () => {
    const r = toReceivingRecord(
      receipt({ shortfallQtyKg: '12.500', shortfallReason: 'TRANSIT_LOSS', shortfallNote: ' Two crates crushed ' }),
      { now: NOW },
    );
    expect(r.shortfallGrams).toBe(12_500);
    expect(r.shortfallReason).toBe('TRANSIT_LOSS');
    expect(r.shortfallNote).toBe('Two crates crushed');
  });

  it('BR-310: a receipt with no shortfall, or one recorded before BR-310, has none', () => {
    const none = toReceivingRecord(receipt({ shortfallQtyKg: null, shortfallReason: null, shortfallNote: null }), { now: NOW });
    expect(none.shortfallGrams).toBeNull();
    expect(none.shortfallReason).toBeUndefined();
    expect(none.shortfallNote).toBeUndefined();
    const old = toReceivingRecord(receipt(), { now: NOW });
    expect(old.shortfallGrams).toBeNull();
    expect(old.shortfallReason).toBeUndefined();
    expect(old.shortfallNote).toBeUndefined();
  });

  it('BR-310: a reason the app does not know is not shown as one', () => {
    const r = toReceivingRecord(receipt({ shortfallQtyKg: '1.000', shortfallReason: 'SOMETHING_NEW' as never }), { now: NOW });
    expect(r.shortfallGrams).toBe(1_000);
    expect(r.shortfallReason).toBeUndefined();
  });
});

describe('BR-310: a purchase order carries its server status and its short close', () => {
  const po: PurchaseOrderDetailDto = {
    id: PO_ID,
    poNumber: 'PO-2026-000031',
    farmerId: '55555555-5555-4555-8555-555555555555',
    warehouseId: WH,
    quantityKg: '100.000',
    pricePerKg: '42.50' as never,
    totalAmount: '4250.00' as never,
    status: 'RECEIVED',
    shortClosedAt: '2026-10-13T05:00:00Z',
    shortCloseReason: 'FARMER_NOT_DELIVERED_BALANCE',
    shortCloseNote: ' rest is unsold ',
    goodsReceipts: [receipt({ status: 'ACCEPTED' })],
  };

  it('BR-310: keeps the server status and the close-short reason and note', () => {
    const s = toIncomingShipment(po, { receipts: po.goodsReceipts });
    expect(s.apiStatus).toBe('RECEIVED');
    expect(s.status).toBe('Completed');
    expect(s.shortClosedAt).toBe('2026-10-13T05:00:00Z');
    expect(s.shortCloseReason).toBe('FARMER_NOT_DELIVERED_BALANCE');
    expect(s.shortCloseNote).toBe('rest is unsold');
  });

  it('BR-310: an order never closed short has none', () => {
    const s = toIncomingShipment({ ...po, status: 'PARTIALLY_RECEIVED', shortClosedAt: null, shortCloseReason: null, shortCloseNote: null }, {});
    expect(s.apiStatus).toBe('PARTIALLY_RECEIVED');
    expect(s.shortClosedAt).toBeUndefined();
    expect(s.shortCloseReason).toBeUndefined();
    expect(s.shortCloseNote).toBeUndefined();
  });
});

describe('BR-310: i18n', () => {
  it('BR-310: the Tamil catalogue has no key the English one lacks', () => {
    for (const key of Object.keys(ta)) expect(Object.keys(en)).toContain(key);
  });
});

describe('BR-310: screen wiring (source)', () => {
  it('BR-310: the API module posts close-short to the documented path', () => {
    const api = code('api/receiving.ts');
    expect(api).toContain('export function closeShortPurchaseOrder(');
    expect(api).toMatch(/adminPost<PurchaseOrderDetailDto>\(\s*`\/admin\/purchase-orders\/\$\{encodeURIComponent\(id\)\}\/close-short`/);
  });

  it('BR-310: the wizard gates Continue on the shortfall reason and sends it in the create body', () => {
    const wizard = code('screens/warehouse/receiving-qc/GoodsReceivingWizardScreen.tsx');
    expect(wizard).toContain('shortfallDraftProblem(');
    expect(wizard).toMatch(/buildGoodsReceiptBody\(\{[^}]*shortfallReason[^}]*\}\)/);
    expect(wizard).toMatch(/buildGoodsReceiptBody\(\{[^}]*shortageGrams[^}]*\}\)/);
    // Continue on the quantity steps is held while the reason is missing or invalid.
    expect(wizard).toMatch(/const quantityBlocked = grossGrams === null \|\| shortfallProblem !== null;/);
    // Both quantity steps draw the picker and hold Continue on it.
    const blocks = wizard.split("currentStep === 'quantity_detail'");
    expect(blocks.length).toBeGreaterThan(1);
    const verification = blocks[0]?.split("currentStep === 'quantity_verification'")[1] ?? '';
    const detail = blocks[1] ?? '';
    for (const step of [verification, detail]) {
      expect(step).toContain('{shortfallSection()}');
      expect(step).toContain('disabled={quantityBlocked}');
    }
    // And the final submit re-checks it.
    expect(wizard).toMatch(/const handleConfirmGoodsReceipt[\s\S]*?shortfallProblem !== null/);
    const doc = read('screens/warehouse/receiving-qc/GoodsReceivingWizardScreen.tsx').split('*/')[0] ?? '';
    expect(doc).toContain('BR-310');
  });

  it('BR-310: the receipt detail shows the recorded shortfall and nothing when there is none', () => {
    const detail = code('screens/warehouse/receiving-qc/ReceivingHistoryDetailScreen.tsx');
    expect(detail).toContain('rec.shortfallGrams !== null');
    expect(detail).toContain("t('receiving.shortfall.history.title')");
    expect(detail).toContain('SHORTFALL_REASON_LABEL');
    expect(detail).toContain('rec.shortfallNote');
  });

  it('BR-310: close-short is offered only on a PARTIALLY_RECEIVED order to a holder of purchase.order.close_short', () => {
    expect(RECEIVING_CODES.purchaseOrderCloseShort).toBe('purchase.order.close_short');
    const screen = code('screens/warehouse/receiving-qc/ShipmentDetailScreen.tsx');
    expect(screen).toContain('can(RECEIVING_CODES.purchaseOrderCloseShort)');
    expect(screen).toContain("s.apiStatus === 'PARTIALLY_RECEIVED'");
    expect(screen).toContain('shortfallReasonProblem(');
    expect(screen).toContain('buildCloseShortBody(');
    expect(screen).toContain('adminErrorKey(');
    const flow = code('screens/warehouse/receiving-qc/ReceivingFlow.tsx');
    expect(flow).toContain('useCloseShortPurchaseOrder(');
    const data = code('screens/warehouse/receiving-qc/useReceivingData.ts');
    expect(data).toMatch(/closeShortPurchaseOrder\(/);
    expect(data).toContain('adminKeys.module(PURCHASE_ORDERS_MODULE)');
  });
});

// ─── helpers ─────────────────────────────────────────────────────────────────

function read(rel: string): string {
  return fs.readFileSync(path.join(path.resolve(__dirname, '..'), rel), 'utf8');
}

/** Source without comment lines, so a docblock cannot satisfy a wiring check. */
function code(rel: string): string {
  return read(rel)
    .split(/\r?\n/)
    .filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l))
    .join('\n');
}
