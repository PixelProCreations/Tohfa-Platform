/**
 * BR-335 receiving by the farmer's delivery token, on the admin app:
 *  - the token step looks the accepted offer up and hands it to the wizard,
 *  - the receipt names the listing and the token, never a purchase order,
 *  - a rejected weight needs a reason code before the check can be sent,
 *  - the last question says a purchase order is created for the PASSED weight,
 *  - a receipt with no order yet can still be opened for its quality check.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView', Icon: 'Icon' }));
vi.mock('../screens/warehouse/inventory', () => ({ WarehouseSelector: 'WarehouseSelector' }));
vi.mock('../screens/warehouse/shared/AsyncStates', () => ({ AdminEmptyState: 'AdminEmptyState' }));

const client = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn() }));
vi.mock('../api/http', async (importOriginal) => ({ ...(await importOriginal<object>()), ...client }));

import { ApiError, NetworkError } from '../../../shell/api/client';
import {
  DELIVERY_REJECTION_REASONS,
  listGoodsReceipts,
  lookupDeliveryToken,
  type DeliveryTokenLookupDto,
  type GoodsReceiptDto,
} from '../api/receiving';
import { t } from '../i18n';
import en from '../i18n/receivingToken.en.json';
import ta from '../i18n/receivingToken.ta.json';
import {
  REJECTION_REASON_LABEL,
  buildGoodsReceiptBody,
  buildQualityCheckBody,
  deliveryShipmentOf,
  deliveryTokenProblem,
  findCreatedReceipt,
  qcDraftProblem,
  qcPendingIssues,
  resumedDeliveryOf,
  toReceivingRecord,
  tokenLookupErrorKey,
  type QcDraft,
} from '../screens/warehouse/receiving-qc/mappers';
import { receivingSubmitConfirmation } from '../screens/warehouse/receiving-qc/receivingViews';
import { initialSubmissionState, submitReceiving, type SubmissionDeps } from '../screens/warehouse/receiving-qc/submission';
import { TokenEntryScreen } from '../screens/warehouse/receiving-qc/TokenEntryScreen';
import { allText, mount } from './pricingCeiling_renderHelpers';

const WH = '11111111-1111-4111-8111-111111111111';
const LISTING = '22222222-2222-4222-8222-222222222222';
const GR = '33333333-3333-4333-8333-333333333333';
const TOKEN = '482913';

const LOOKUP: DeliveryTokenLookupDto = {
  listingId: LISTING,
  listingNumber: 'LST-2026-000007',
  warehouseId: WH,
  warehouseName: 'Coonoor Hub',
  farmerName: 'Ravi',
  cropId: '44444444-4444-4444-8444-444444444444',
  cropName: 'Carrot',
  grade: 'GRADE_1',
  agreedQuantityKg: '100.000',
  agreedPricePerKg: '40.00' as DeliveryTokenLookupDto['agreedPricePerKg'],
  expiresAt: '2026-12-25T10:30:00.000Z',
};

function receipt(over: Partial<GoodsReceiptDto> = {}): GoodsReceiptDto {
  return {
    id: GR,
    grnNumber: 'GRN-2026-000101',
    purchaseOrderId: null,
    listingId: LISTING,
    listingNumber: 'LST-2026-000007',
    poNumber: 'LST-2026-000007',
    cropName: 'Carrot',
    grade: 'GRADE_1',
    warehouseId: WH,
    grossQtyKg: '90.000',
    status: 'AWAITING_QC',
    receivedAt: '2026-12-24T05:00:00Z',
    ...over,
  };
}

function draft(over: Partial<QcDraft> = {}): QcDraft {
  return {
    assignedGrade: 'GRADE_1',
    grossGrams: 100_000,
    acceptedGrams: 100_000,
    checklist: {},
    moisturePct: '',
    visualScore: '',
    defectNotes: '',
    tokenDelivery: true,
    ...over,
  };
}

const problem = (code: string, status: number, errors?: Record<string, string[]>) =>
  new ApiError({ type: 'about:blank', title: code, status, code, ...(errors === undefined ? {} : { errors }) } as never);

beforeEach(() => {
  client.adminGet.mockReset();
  client.adminPost.mockReset();
});

describe('BR-335: the token lookup', () => {
  it('BR-335: posts the token in the body (never a URL) with the warehouse', async () => {
    client.adminPost.mockResolvedValue(LOOKUP);
    await lookupDeliveryToken({ token: TOKEN, warehouseId: WH });
    expect(client.adminPost).toHaveBeenCalledWith('/admin/goods-receipts/token-lookup', { token: TOKEN, warehouseId: WH }, expect.anything());
  });

  it('BR-335: only six digits can be sent', () => {
    expect(deliveryTokenProblem('48291')).toBe(true);
    expect(deliveryTokenProblem('48291a')).toBe(true);
    expect(deliveryTokenProblem(TOKEN)).toBe(false);
  });

  it('BR-335: a wrong, locked or ambiguous token has its own message', () => {
    expect(tokenLookupErrorKey(problem('OTP_INVALID', 422))).toBe('receiving.token.error.invalid');
    expect(tokenLookupErrorKey(problem('OTP_LOCKED', 429))).toBe('receiving.token.error.locked');
    expect(tokenLookupErrorKey(problem('VALIDATION_FAILED', 422, { 'body.warehouseId': ['pick'] }))).toBe('receiving.token.error.pickWarehouse');
    expect(tokenLookupErrorKey(new NetworkError(new Error('x')))).toBe('admin.error.network');
  });

  it('BR-335: the step sends the token once and opens the accepted offer', async () => {
    let answer!: (v: DeliveryTokenLookupDto) => void;
    const lookup = vi.fn(() => new Promise<DeliveryTokenLookupDto>((resolve) => (answer = resolve)));
    const onFound = vi.fn();
    const tree = await mount(
      <TokenEntryScreen scope={{ warehouseId: WH, warehouseName: 'Coonoor Hub' }} can={() => true} onBack={vi.fn()} warehouseId={WH} lookup={lookup} onFound={onFound} />,
    );
    const button = () => tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && 'disabled' in n.props).at(-1)!;
    expect(button().props['disabled']).toBe(true);
    act(() => (tree.root.findByType('TextInput' as never).props['onChangeText'] as (v: string) => void)(TOKEN));
    expect(button().props['disabled']).toBe(false);
    const press = button().props['onPress'] as () => void;
    act(() => {
      press();
      press();
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith({ token: TOKEN, warehouseId: WH });
    await act(async () => answer(LOOKUP));
    expect(onFound).toHaveBeenCalledWith(LOOKUP, TOKEN);
  });

  it('BR-335: a refused token shows the message and opens nothing', async () => {
    const onFound = vi.fn();
    const tree = await mount(
      <TokenEntryScreen
        scope={{ warehouseId: WH, warehouseName: 'Coonoor Hub' }}
        can={() => true}
        onBack={vi.fn()}
        warehouseId={WH}
        lookup={vi.fn(async () => Promise.reject(problem('OTP_INVALID', 422)))}
        onFound={onFound}
      />,
    );
    act(() => (tree.root.findByType('TextInput' as never).props['onChangeText'] as (v: string) => void)(TOKEN));
    await act(async () => {
      const buttons = tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && 'disabled' in n.props);
      (buttons.at(-1)!.props['onPress'] as () => void)();
    });
    expect(allText(tree)).toContain(t('receiving.token.error.invalid'));
    expect(onFound).not.toHaveBeenCalled();
  });

  it('BR-335: without inventory.goods_receipt.record there is no token field', async () => {
    const tree = await mount(
      <TokenEntryScreen scope={{ warehouseId: WH }} can={() => false} onBack={vi.fn()} warehouseId={WH} lookup={vi.fn()} onFound={vi.fn()} />,
    );
    expect(tree.root.findAll((n) => (n.type as unknown) === 'TextInput')).toHaveLength(0);
  });
});

describe('BR-335: recording the delivery', () => {
  const ship = deliveryShipmentOf(LOOKUP, TOKEN);

  it('BR-335: the wizard gets the agreed offer, and no purchase order', () => {
    expect(ship.purchaseOrderId).toBeUndefined();
    expect(ship.code).toBe('LST-2026-000007');
    expect(ship.expectedGrams).toBe(100_000);
    expect(ship.from).toBe('Ravi');
    expect(ship.to).toBe('Coonoor Hub');
    expect(ship.delivery).toEqual({ listingId: LISTING, listingNumber: 'LST-2026-000007', token: TOKEN });
  });

  it('BR-335: the receipt body names the listing and the token, never an order', () => {
    expect(buildGoodsReceiptBody({ delivery: { listingId: LISTING, token: TOKEN }, warehouseId: WH, grossGrams: 100_000 })).toEqual({
      listingId: LISTING,
      deliveryToken: TOKEN,
      warehouseId: WH,
      grossQtyKg: '100.000',
    });
  });

  it('BR-335: after an unknown create the receipt is found by its listing, not made twice', async () => {
    const body = buildGoodsReceiptBody({ delivery: { listingId: LISTING, token: TOKEN }, warehouseId: WH, grossGrams: 90_000 });
    expect(findCreatedReceipt([], [receipt({ listingId: 'other' })], body)).toBeUndefined();
    expect(findCreatedReceipt([], [receipt()], body)?.id).toBe(GR);

    const deps = {
      createReceipt: vi.fn().mockRejectedValueOnce(new NetworkError(new Error('timeout'))),
      receiptsOfPurchaseOrder: vi.fn(),
      receiptsOfListing: vi.fn(async () => [receipt()]),
      getReceipt: vi.fn(),
      recordQualityCheck: vi.fn(),
    };
    const input = { listingNumber: 'LST-2026-000007', createBody: body, qcBody: null };
    const failed = await submitReceiving(initialSubmissionState([]), input, deps as unknown as SubmissionDeps);
    const retried = await submitReceiving(failed.state, input, deps as unknown as SubmissionDeps);
    expect(deps.receiptsOfListing).toHaveBeenCalledWith('LST-2026-000007');
    expect(deps.receiptsOfPurchaseOrder).not.toHaveBeenCalled();
    expect(deps.createReceipt).toHaveBeenCalledTimes(1);
    expect(retried).toMatchObject({ kind: 'done', receipt: { id: GR } });
  });

  it('BR-335: the receipts list can be searched by listing number', async () => {
    client.adminGet.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
    await listGoodsReceipts({ q: 'LST-2026-000007' });
    expect(client.adminGet.mock.calls[0]?.[1]).toMatchObject({ q: 'LST-2026-000007' });
  });
});

describe('BR-335: the quality check', () => {
  it('BR-335: a rejected weight needs a reason code; a note alone is not enough', () => {
    expect(qcDraftProblem(draft({ acceptedGrams: 80_000, defectNotes: 'bruised' }))).toBe('rejectionReasonRequired');
    expect(qcDraftProblem(draft({ acceptedGrams: 80_000, rejectionReasonCode: 'SPOILAGE' }))).toBeNull();
    expect(qcDraftProblem(draft())).toBeNull();
  });

  it('BR-335: a purchase order delivery keeps its rule: the defect notes', () => {
    expect(qcDraftProblem(draft({ tokenDelivery: false, acceptedGrams: 80_000 }))).toBe('defectNotesRequired');
    expect(qcDraftProblem(draft({ tokenDelivery: false, acceptedGrams: 80_000, defectNotes: 'bruised' }))).toBeNull();
  });

  it('BR-335: accepted goods cannot carry the grade REJECT', () => {
    expect(qcDraftProblem(draft({ assignedGrade: 'REJECT' }))).toBe('gradeRejectAccepted');
    expect(qcDraftProblem(draft({ assignedGrade: 'REJECT', acceptedGrams: 0, rejectionReasonCode: 'OTHER' }))).toBeNull();
  });

  it('BR-335: the body carries the reason only with a rejected weight, and a new price when one is typed', () => {
    const body = buildQualityCheckBody(draft({ acceptedGrams: 80_000, rejectionReasonCode: 'SPOILAGE', newPriceInput: '35' }));
    expect(body).toMatchObject({ acceptedQtyKg: '80.000', rejectedQtyKg: '20.000', rejectionReasonCode: 'SPOILAGE', counterOffer: { pricePerKg: '35.00' } });
    const all = buildQualityCheckBody(draft({ rejectionReasonCode: 'SPOILAGE' }));
    expect(all).not.toHaveProperty('rejectionReasonCode');
    expect(all).not.toHaveProperty('counterOffer');
    expect(qcDraftProblem(draft({ newPriceInput: '0' }))).toBe('newPrice');
  });

  it('BR-335: the last question names the passed weight the purchase order is for', () => {
    const base = { canQc: true, grossGrams: 100_000, acceptedGrams: 80_000, rejectedGrams: 20_000, assignedGrade: 'GRADE_1' as const, product: 'Carrot', warehouseName: 'Coonoor Hub' };
    expect(receivingSubmitConfirmation({ ...base, tokenDelivery: 'order' }).body).toContain(t('receiving.token.confirm.order', { qty: '80 kg' }));
    expect(receivingSubmitConfirmation({ ...base, tokenDelivery: 'offer' }).body).toContain(t('receiving.token.confirm.offer', { qty: '80 kg' }));
    const none = receivingSubmitConfirmation({ ...base, acceptedGrams: 0, rejectedGrams: 100_000, tokenDelivery: 'order' });
    expect(none.body).toContain(t('receiving.token.confirm.none'));
    expect(receivingSubmitConfirmation(base).body).not.toContain('urchase order');
  });
});

describe('BR-335: a receipt with no purchase order yet', () => {
  it('BR-335: its record and issue carry the listing number, and the check resumes on the receipt', () => {
    const record = toReceivingRecord(receipt(), { now: new Date('2026-12-24T06:00:00Z') });
    expect(record.purchaseOrderId).toBeNull();
    expect(record.shipmentId).toBe('LST-2026-000007');
    expect(qcPendingIssues([record])[0]).toMatchObject({ id: GR, purchaseOrderId: null });
  });

  it('BR-335: a resumed delivery knows the agreed weight only when a shortfall was recorded', () => {
    expect(resumedDeliveryOf(receipt({ shortfallQtyKg: '10.000' }), {}).expectedGrams).toBe(100_000);
    const plain = resumedDeliveryOf(receipt(), {});
    expect(plain.expectedGrams).toBeNull();
    expect(plain.pendingReceiptId).toBe(GR);
    expect(plain.delivery).toEqual({ listingId: LISTING, listingNumber: 'LST-2026-000007' });
  });
});

describe('BR-335: words and wiring', () => {
  it('BR-335: every reason and message exists in English and Tamil', () => {
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
    for (const reason of DELIVERY_REJECTION_REASONS) expect(REJECTION_REASON_LABEL[reason] in en, reason).toBe(true);
    for (const [key, value] of Object.entries(ta)) expect(value, key).not.toBe((en as Record<string, string>)[key]);
  });

  it('BR-335: the dashboard opens the token step, and the step is gated like the wizard', () => {
    const dir = path.resolve(__dirname, '../screens/warehouse/receiving-qc');
    const flow = fs.readFileSync(path.join(dir, 'ReceivingFlow.tsx'), 'utf8');
    expect(flow).toContain("case 'TokenEntry':");
    expect(flow).toMatch(/onEnterToken=\{\(\) => navigate\('TokenEntry'/);
    expect(flow).toMatch(/route === 'Wizard' \|\| route === 'StorageAssignment' \|\| route === 'TokenEntry'/);
  });
});
