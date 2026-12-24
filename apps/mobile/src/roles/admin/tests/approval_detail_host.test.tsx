/**
 * Super Admin Approvals Inbox -> detail (bug: tapping a row other than a payout
 * did nothing, and the payout detail showed only dashes). ApprovalDetailHost
 * opens every row type on the live screen that owns that entity, with the row's
 * id. The child screens are stubbed: each has its own tests; this pins the
 * routing and the ids it passes.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

// Each child renders as a host element named after it, so the test can find it and read the props it got.
vi.mock('../screens/dashboard/ApprovalDetailPayoutScreen', async () => {
  const R = await import('react');
  return { ApprovalDetailPayoutScreen: (p: Record<string, unknown>) => R.createElement('PayoutDetail', p) };
});
vi.mock('../screens/warehouse/transfers/TransfersFlow', async () => {
  const R = await import('react');
  return { TransfersFlow: (p: Record<string, unknown>) => R.createElement('TransfersFlow', p) };
});
vi.mock('../screens/warehouse/inventory/InventoryFlow', async () => {
  const R = await import('react');
  return { InventoryFlow: (p: Record<string, unknown>) => R.createElement('InventoryFlow', p) };
});
vi.mock('../screens/listings/ListingsFlow', async () => {
  const R = await import('react');
  return { ListingsFlow: (p: Record<string, unknown>) => R.createElement('ListingsFlow', p) };
});
vi.mock('../screens/registration/AdminApplicationDetailScreen', async () => {
  const R = await import('react');
  return { AdminApplicationDetailScreen: (p: Record<string, unknown>) => R.createElement('ApplicationDetail', p) };
});
vi.mock('../screens/registration/AdminApplicationRejectScreen', async () => {
  const R = await import('react');
  return { AdminApplicationRejectScreen: (p: Record<string, unknown>) => R.createElement('ApplicationReject', p) };
});
vi.mock('../screens/dashboard/AdminRequestsApprovalScreen', async () => {
  const R = await import('react');
  return { AdminRequestsApprovalScreen: (p: Record<string, unknown>) => R.createElement('PromotionRequests', p) };
});

import { ApprovalDetailHost } from '../screens/dashboard/ApprovalDetailHost';
import type { ApprovalItem } from '../screens/dashboard/ApprovalsInboxScreen';
import { makeCan } from '../permissions/can';

const ID = '83ee5cc6-5d11-45c9-ad7c-ef85fae5a035';
const can = makeCan(['payout.view']);
const scope = { warehouseId: undefined, warehouseName: 'All warehouses' };

function open(type: ApprovalItem['type'], onBack = vi.fn()) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<ApprovalDetailHost item={{ id: ID, type }} can={can} scope={scope} onBack={onBack} />);
  });
  return tree;
}
const only = (tree: renderer.ReactTestRenderer, name: string) => {
  const hits = tree.root.findAll((n) => (n.type as unknown) === name);
  expect(hits, name).toHaveLength(1);
  return hits[0]!.props as Record<string, unknown>;
};

describe('Approvals Inbox row -> detail screen', () => {
  it('payout -> the payout approval detail, by payout id; a decision returns to the inbox', () => {
    const onBack = vi.fn();
    const props = only(open('payout', onBack), 'PayoutDetail');
    expect(props['payoutId']).toBe(ID);
    expect(props['can']).toBe(can);
    (props['onDecided'] as () => void)();
    expect(onBack).toHaveBeenCalled();
  });

  it('listing -> the listing review, opened on that one listing', () => {
    const props = only(open('listing'), 'ListingsFlow');
    expect(props['listingId']).toBe(ID);
  });

  it('transfer -> the transfer detail of that transfer', () => {
    const props = only(open('transfer'), 'TransfersFlow');
    expect(props['initialScreen']).toBe('TransferDetail');
    expect(props['initialParams']).toEqual({ transferId: ID });
    expect(props['scope']).toBe(scope);
  });

  it('stock -> the stock adjustment detail (M3S17) of that adjustment', () => {
    const props = only(open('stock'), 'InventoryFlow');
    expect(props['initialScreen']).toBe('M3S17');
    expect(props['initialParams']).toEqual({ adjustmentId: ID });
  });

  it('farmer_application -> the application review, with its Reject step and back to the inbox when decided', () => {
    const onBack = vi.fn();
    const tree = open('farmer_application', onBack);
    const props = only(tree, 'ApplicationDetail');
    expect(props['applicationId']).toBe(ID);
    act(() => (props['onReject'] as () => void)());
    const reject = only(tree, 'ApplicationReject');
    expect(reject['applicationId']).toBe(ID);
    act(() => (reject['onConfirmReject'] as () => void)());
    expect(onBack).toHaveBeenCalled();
  });

  it('promotion -> the promotion request, focused on that request', () => {
    const props = only(open('promotion'), 'PromotionRequests');
    expect(props['focusRequestId']).toBe(ID);
  });

  it('every row type the inbox can produce opens something (no dead tap)', () => {
    const types: ApprovalItem['type'][] = ['payout', 'transfer', 'promotion', 'stock', 'farmer_application', 'listing'];
    for (const type of types) {
      expect(open(type).toJSON(), type).not.toBeNull();
    }
  });
});
