/**
 * BR-335: the receiving wizard on a token delivery, rendered. A rejected weight
 * holds the submit until a reason is picked, the summary says what happens to
 * the purchase order, and the confirmation names the order the check created.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';

const alert = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert },
  Image: 'Image',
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
vi.mock('../screens/warehouse/receiving-qc/qcPhotoUpload', async (importOriginal) => ({ ...(await importOriginal<object>()), addQcPhoto: vi.fn() }));
vi.mock('react-native-image-picker', () => ({ launchCamera: vi.fn(), launchImageLibrary: vi.fn() }));

import type { GoodsReceiptDto } from '../api/receiving';
import { t } from '../i18n';
import { GoodsReceivingWizardScreen, type ReceivingWrites } from '../screens/warehouse/receiving-qc/GoodsReceivingWizardScreen';
import { resumedDeliveryOf } from '../screens/warehouse/receiving-qc/mappers';
import { allText, mount } from './pricingCeiling_renderHelpers';

const WH = '11111111-1111-4111-8111-111111111111';
const RECEIPT: GoodsReceiptDto = {
  id: '33333333-3333-4333-8333-333333333333',
  grnNumber: 'GRN-2026-000101',
  purchaseOrderId: null,
  listingId: '22222222-2222-4222-8222-222222222222',
  listingNumber: 'LST-2026-000007',
  cropName: 'Carrot',
  grade: 'GRADE_1',
  warehouseId: WH,
  grossQtyKg: '100.000',
  status: 'AWAITING_QC',
  receivedAt: '2026-12-24T05:00:00Z',
};

/** The innermost pressable whose text contains `label`. */
function pressable(tree: ReactTestRenderer, label: string) {
  const hits = tree.root.findAll(
    (n) =>
      (n.type as unknown) === 'TouchableOpacity' &&
      n.findAll((c) => (c.type as unknown) === 'Text' && [c.props['children']].flat(3).join('') === label).length > 0,
  );
  const hit = hits.at(-1);
  if (hit === undefined) throw new Error(`no pressable "${label}"`);
  return hit;
}
const tap = (tree: ReactTestRenderer, label: string) => act(async () => (pressable(tree, label).props['onPress'] as () => void)());

async function open(recordQualityCheck: ReceivingWrites['recordQualityCheck'], denied: readonly string[] = ['inventory.batch.assign']) {
  const writes = {
    createReceipt: vi.fn(),
    receiptsOfPurchaseOrder: vi.fn(),
    receiptsOfListing: vi.fn(),
    getReceipt: vi.fn(),
    recordQualityCheck,
    createCounterOffer: vi.fn(),
  } as unknown as ReceivingWrites;
  const tree = await mount(
    <GoodsReceivingWizardScreen
      scope={{ warehouseId: WH, warehouseName: 'Coonoor Hub' }}
      can={(code: string) => !denied.includes(code)}
      onBack={vi.fn()}
      initialStep="receiving_decision"
      shipment={resumedDeliveryOf(RECEIPT, {})}
      pendingReceipt={RECEIPT}
      writes={writes}
    />,
  );
  return { tree, writes };
}

describe('BR-335: the wizard on a token delivery', () => {
  it('BR-335: a partial acceptance needs a reason, then creates the order for the passed weight', async () => {
    const recordQualityCheck = vi.fn(async () => ({
      qualityCheck: {
        id: 'q1',
        goodsReceiptId: RECEIPT.id,
        assignedGrade: 'GRADE_1' as const,
        outcome: 'PARTIALLY_ACCEPTED' as const,
        acceptedQtyKg: '80.000',
        rejectedQtyKg: '20.000',
        checkedAt: '2026-12-24T06:00:00Z',
      },
      batch: null,
      purchaseOrder: { id: 'po1', poNumber: 'PO-2026-000099' },
      counterOffer: null,
    }));
    const { tree } = await open(recordQualityCheck);
    await tap(tree, 'Partial Accept');
    const [accepted] = tree.root.findAll((n) => (n.type as unknown) === 'TextInput');
    act(() => (accepted!.props['onChangeText'] as (v: string) => void)('80'));

    expect(allText(tree)).toContain(t('receiving.token.reasonTitle'));
    expect(pressable(tree, 'Continue to Summary  →').props['disabled']).toBe(true);
    await tap(tree, t('receiving.token.reason.SPOILAGE'));
    expect(pressable(tree, 'Continue to Summary  →').props['disabled']).toBe(false);
    await tap(tree, 'Continue to Summary  →');

    expect(allText(tree)).toContain(t('receiving.token.confirm.order', { qty: '80 kg' }));
    await tap(tree, t('receiving.wizard.confirmReceipt'));
    const [, body, buttons] = alert.mock.calls.at(-1) as [string, string, { onPress?: () => void }[]];
    expect(body).toContain(t('receiving.token.confirm.order', { qty: '80 kg' }));
    await act(async () => buttons[1]!.onPress!());

    expect(recordQualityCheck).toHaveBeenCalledWith(
      RECEIPT.id,
      expect.objectContaining({ acceptedQtyKg: '80.000', rejectedQtyKg: '20.000', rejectionReasonCode: 'SPOILAGE' }),
      expect.any(String),
    );
    const done = allText(tree);
    expect(done).toContain('PO-2026-000099');
    expect(done).toContain(t('receiving.token.reason.SPOILAGE'));
    // The after-check offer card is for purchase orders only (the server refuses it here).
    expect(done).not.toContain('Propose Counter-Offer');
  });

  it('BR-335: a full rejection is held for its reason and says no order is created', async () => {
    const { tree } = await open(vi.fn());
    await tap(tree, 'Reject');
    const text = allText(tree);
    expect(text).toContain(t('receiving.token.problem.rejectionReason'));
    expect(text).toContain(t('receiving.token.confirm.none'));
    expect(pressable(tree, t('receiving.wizard.confirmReceipt')).props['disabled']).toBe(true);
    await tap(tree, t('receiving.token.reason.OTHER'));
    expect(pressable(tree, t('receiving.wizard.confirmReceipt')).props['disabled']).toBe(false);
  });

  it('BR-335.9: the new price is offered only with inventory.quality.counter_offer', async () => {
    const allowed = await open(vi.fn());
    await tap(allowed.tree, 'Accept');
    expect(allText(allowed.tree)).toContain(t('receiving.token.newPriceLabel'));
    const refused = await open(vi.fn(), ['inventory.batch.assign', 'inventory.quality.counter_offer']);
    await tap(refused.tree, 'Accept');
    expect(allText(refused.tree)).not.toContain(t('receiving.token.newPriceLabel'));
  });
});
