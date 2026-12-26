/**
 * BR-335.13 on the admin receipt detail: after the farmer refused a lower price
 * (or let it lapse) the warehouse admin buys at the agreed price, sends another
 * offer, or returns the goods with a reason. Nothing shows without the decision
 * the server sends, or without the permission.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';

const alert = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert },
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect', Polyline: 'Polyline' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView', Icon: 'Icon' }));
vi.mock('../screens/warehouse/inventory', () => ({ WarehouseSelector: 'WarehouseSelector' }));
vi.mock('../screens/warehouse/shared/AsyncStates', () => ({ AdminEmptyState: 'AdminEmptyState' }));

const client = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn() }));
vi.mock('../api/http', async (importOriginal) => ({ ...(await importOriginal<object>()), ...client }));

import { NetworkError } from '../../../shell/api/client';
import { buyAtAgreedPrice, returnToFarmer, type RefusedPriceDecisionDto } from '../api/receiving';
import { t } from '../i18n';
import en from '../i18n/receivingToken.en.json';
import ta from '../i18n/receivingToken.ta.json';
import { RefusedPriceCard, type RefusedPriceCardProps } from '../screens/warehouse/receiving-qc/RefusedPriceCard';
import { allText, mount, textIn } from './pricingCeiling_renderHelpers';

const GR = '33333333-3333-4333-8333-333333333333';
const DECISION = {
  agreedPricePerKg: '40.00',
  offeredPricePerKg: '30.00',
  lastOffer: 'REJECTED',
  canOfferAgain: true,
} as RefusedPriceDecisionDto;

function props(over: Partial<RefusedPriceCardProps> = {}): RefusedPriceCardProps {
  return {
    can: () => true,
    decision: DECISION,
    acceptedGrams: 80_000,
    onBuy: vi.fn(async () => undefined),
    onOffer: vi.fn(async () => undefined),
    onReturn: vi.fn(async () => undefined),
    ...over,
  };
}

const buttons = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => (n.type as unknown) === 'TouchableOpacity' && textIn(n) === label);
async function press(tree: ReactTestRenderer, label: string) {
  const node = buttons(tree, label).at(-1);
  expect(node, `no button "${label}"`).toBeDefined();
  expect(node!.props['disabled'] ?? false, `"${label}" is disabled`).toBe(false);
  await act(async () => (node!.props['onPress'] as () => void)());
}
/** Presses the last button of the last question asked (the confirming one). */
async function confirm() {
  const options = alert.mock.calls.at(-1)![2] as { onPress?: () => void }[];
  await act(async () => options.at(-1)!.onPress!());
}
async function type(tree: ReactTestRenderer, index: number, text: string) {
  const input = tree.root.findAll((n) => (n.type as unknown) === 'TextInput')[index]!;
  await act(async () => (input.props['onChangeText'] as (v: string) => void)(text));
}

beforeEach(() => {
  alert.mockReset();
  client.adminPost.mockReset();
});

describe('BR-335: the choice after a refused price', () => {
  it('BR-335o: buys at the agreed price only after the admin confirms', async () => {
    const p = props();
    const tree = await mount(<RefusedPriceCard {...p} />);
    expect(allText(tree)).toContain('₹40');
    expect(allText(tree)).toContain('₹30');
    await press(tree, t('receiving.refused.buy'));
    expect(p.onBuy).not.toHaveBeenCalled();
    expect(alert.mock.calls[0]![1]).toContain('80');
    await confirm();
    expect(p.onBuy).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain(t('receiving.refused.bought'));
  });

  it('BR-335p: a return needs a reason; the note is optional', async () => {
    const p = props();
    const tree = await mount(<RefusedPriceCard {...p} />);
    await press(tree, t('receiving.refused.return'));
    expect(buttons(tree, t('receiving.refused.returnConfirm')).at(-1)!.props['disabled']).toBe(true);
    await press(tree, t('receiving.token.reason.BELOW_GRADE'));
    await press(tree, t('receiving.refused.returnConfirm'));
    await confirm();
    expect(p.onReturn).toHaveBeenCalledWith({ reasonCode: 'BELOW_GRADE' });
    expect(allText(tree)).toContain(t('receiving.refused.returned'));
  });

  it('BR-335k: another offer is for the accepted weight, and is not offered when no round is left', async () => {
    const p = props();
    const tree = await mount(<RefusedPriceCard {...p} />);
    await press(tree, t('receiving.refused.offer'));
    await type(tree, 0, '33');
    await press(tree, t('receiving.refused.offerSend'));
    expect(p.onOffer).toHaveBeenCalledWith({ pricePerKg: '33.00', quantityKg: '80.000' });

    const spent = await mount(<RefusedPriceCard {...props({ decision: { ...DECISION, canOfferAgain: false } })} />);
    expect(buttons(spent, t('receiving.refused.offer'))).toHaveLength(0);
    expect(allText(spent)).toContain(t('receiving.refused.noRounds'));
    expect(buttons(spent, t('receiving.refused.buy'))).toHaveLength(1);
    expect(buttons(spent, t('receiving.refused.return'))).toHaveLength(1);
  });

  it('BR-335q: shows nothing without a decision or the permission', async () => {
    expect((await mount(<RefusedPriceCard {...props({ decision: null })} />)).toJSON()).toBeNull();
    expect((await mount(<RefusedPriceCard {...props({ can: () => false })} />)).toJSON()).toBeNull();
  });

  it('BR-335: a failed choice says so and can be tried again; a second press while sending is ignored', async () => {
    let fail!: (e: unknown) => void;
    const onBuy = vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const tree = await mount(<RefusedPriceCard {...props({ onBuy })} />);
    await press(tree, t('receiving.refused.buy'));
    await confirm();
    await confirm();
    expect(onBuy).toHaveBeenCalledTimes(1);
    await act(async () => fail(new NetworkError(new Error('down'))));
    expect(allText(tree)).toContain(t('admin.error.network'));
    expect(buttons(tree, t('receiving.refused.buy')).at(-1)!.props['disabled']).toBe(false);
  });

  it('BR-335: each write names its receipt and carries its Idempotency-Key', async () => {
    client.adminPost.mockResolvedValue({});
    await buyAtAgreedPrice(GR, 'k1');
    await returnToFarmer(GR, { reasonCode: 'OTHER' }, 'k2');
    expect(client.adminPost.mock.calls).toEqual([
      [`/admin/goods-receipts/${GR}/buy-at-agreed-price`, {}, { idempotencyKey: 'k1' }],
      [`/admin/goods-receipts/${GR}/return-to-farmer`, { reasonCode: 'OTHER' }, { idempotencyKey: 'k2' }],
    ]);
  });

  it('BR-335: every new text exists in English and Tamil', () => {
    const keys = Object.keys(en).filter((key) => key.startsWith('receiving.refused.'));
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) expect((ta as Record<string, string>)[key], key).toBeTruthy();
  });
});
