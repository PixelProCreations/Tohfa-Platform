/**
 * Review 23 Dec 2026, A1: Payment methods is gated only by
 * `payment.method.configure`, fails closed without `can`, and its Save writes
 * to /admin/payment-methods instead of closing a dialog and saving nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';


vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));

import { ApiError } from '../../../shell/api/client';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';
import { FinanceManagementFlow } from '../screens/finance/FinanceManagementFlow';
import { PaymentMethodsScreen } from '../screens/finance/PaymentMethodsScreen';
import { allText, byId, flush, mount } from './w1_harness';

const CODE = 'payment.method.configure';
const UPI = { id: 'm-upi', type: 'UPI', label: 'UPI at counter', isDefault: true, config: {}, isActive: true, createdAt: '', updatedAt: '' };
const CASH = { ...UPI, id: 'm-cash', type: 'CASH', label: 'Cash desk', isDefault: false, isActive: false };
const noop = () => undefined;
const calls = (method: string) => http.request.mock.calls.filter((c) => (c[1] as { method?: string }).method === method);

async function press(tree: ReactTestRenderer, id: string) {
  const node = byId(tree, id)[0];
  expect(node, id).toBeDefined();
  await act(async () => (node!.props.onPress as () => void)());
  await flush();
}
async function toggle(tree: ReactTestRenderer, id: string, on: boolean) {
  const node = byId(tree, id)[0];
  expect(node, id).toBeDefined();
  await act(async () => (node!.props.onValueChange as (v: boolean) => void)(on));
  await flush();
}

beforeEach(() => {
  http.request.mockReset();
  http.request.mockImplementation(async (path: string, init: { method: string; body?: object }) => {
    if (path === '/admin/payment-methods' && init.method === 'GET') return [UPI, CASH];
    if (init.method === 'PATCH') return { ...CASH, ...init.body };
    throw new Error(`unexpected ${init.method} ${path}`);
  });
});

describe('A1: who sees Payment methods in the Finance hub', () => {
  it('hidden without the code, and hidden when no can is passed at all', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    const denied = await mount(<FinanceManagementFlow can={makeCan(['finance.dashboard.view'])} onBack={noop} />);
    expect(allText(denied)).not.toContain('Payment methods');
    const missing = await mount(<FinanceManagementFlow onBack={noop} />);
    expect(allText(missing)).not.toContain('Payment methods');
  });
  it('shown with the code', async () => {
    http.request.mockRejectedValue(new Error('offline'));
    const tree = await mount(<FinanceManagementFlow can={makeCan([CODE])} onBack={noop} />);
    expect(allText(tree)).toContain('Payment methods');
  });
});

describe('A1: PaymentMethodsScreen', () => {
  it('without the code asks the server for nothing and offers no Save', async () => {
    const tree = await mount(<PaymentMethodsScreen onBack={noop} />);
    expect(http.request).not.toHaveBeenCalled();
    expect(byId(tree, 'paymentMethods.save')).toHaveLength(0);
    expect(allText(tree)).toContain(t('moduleWiring.payment.notAllowed'));
  });
  it('shows the stored methods and their real state', async () => {
    const tree = await mount(<PaymentMethodsScreen can={makeCan([CODE])} onBack={noop} />);
    expect(allText(tree)).toContain('UPI at counter');
    expect(allText(tree)).toContain('Cash desk');
    expect(byId(tree, 'paymentMethods.switch.m-upi')[0]!.props.value).toBe(true);
    expect(byId(tree, 'paymentMethods.switch.m-cash')[0]!.props.value).toBe(false);
    expect(byId(tree, 'paymentMethods.save')[0]!.props.disabled).toBe(true);
  });
  it('Save sends only the changed method and then says it was saved', async () => {
    const tree = await mount(<PaymentMethodsScreen can={makeCan([CODE])} onBack={noop} />);
    await toggle(tree, 'paymentMethods.switch.m-cash', true);
    await press(tree, 'paymentMethods.save');
    expect(calls('PATCH')).toHaveLength(0);
    await press(tree, 'paymentMethods.confirm');
    expect(calls('PATCH').map((c) => [c[0], (c[1] as { body: unknown }).body])).toEqual([
      ['/admin/payment-methods/m-cash', { isActive: true }],
    ]);
    expect(allText(tree)).toContain(t('moduleWiring.payment.saved'));
  });
  it('a refused save says so, keeps the choice and claims no success', async () => {
    http.request.mockImplementation(async (_p: string, init: { method: string }) => {
      if (init.method === 'GET') return [UPI, CASH];
      throw new ApiError({ type: 'about:blank', title: 'x', status: 403, code: 'FORBIDDEN' } as never);
    });
    const tree = await mount(<PaymentMethodsScreen can={makeCan([CODE])} onBack={noop} />);
    await toggle(tree, 'paymentMethods.switch.m-cash', true);
    await press(tree, 'paymentMethods.save');
    await press(tree, 'paymentMethods.confirm');
    expect(allText(tree)).not.toContain(t('moduleWiring.payment.saved'));
    expect(allText(tree)).toContain(t('admin.error.FORBIDDEN'));
    expect(byId(tree, 'paymentMethods.switch.m-cash')[0]!.props.value).toBe(true);
  });
  it('an empty server list is an empty state, never four invented methods', async () => {
    http.request.mockResolvedValue([]);
    const tree = await mount(<PaymentMethodsScreen can={makeCan([CODE])} onBack={noop} />);
    expect(allText(tree)).not.toContain('Net Banking');
    expect(byId(tree, 'paymentMethods.empty').length).toBeGreaterThan(0);
  });
});
