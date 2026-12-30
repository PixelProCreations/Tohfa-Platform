/**
 * Phase 3, the listing queue as a Farmer Admin uses it (screens/listings), on
 * mocked hooks:
 *   - no warehouse picker for a caller without `warehouse.all.view`: Approve is
 *     enabled, sends no warehouseId, and the destination is read-only text;
 *   - the picker is still required for a caller with that code (TOHFA / Super);
 *   - the countered view (status COUNTER_OFFERED, offer embedded) with whose
 *     turn it is, and the BR-332 approval confirmation;
 *   - clear messages (and a refresh) for 403 / 404 / 409 / 422;
 *   - one listing opened from Home, and back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act } from 'react-test-renderer';
import type { Money } from '@tohfa/shared-types';

const h = vi.hoisted(() => {
  const listeners: (() => boolean)[] = [];
  return { listeners, warehouseOptions: vi.fn() };
});

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      h.listeners.push(fn);
      return { remove: () => void h.listeners.splice(h.listeners.indexOf(fn), 1) };
    },
  },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  Pressable: 'Pressable',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView', Icon: 'Icon' }));
vi.mock('../components/TohfaToast', () => ({
  TohfaToast: ({ toast }: { toast: { title: string; message: string } | null }) =>
    toast === null ? null : React.createElement('Text', { testID: 'toast' }, `${toast.title}|${toast.message}`),
}));

const hooks = vi.hoisted(() => ({
  useListingQueue: vi.fn(),
  useAdminListing: vi.fn(),
  useApproveListing: vi.fn(),
  useRejectListing: vi.fn(),
  useSendCounterOffer: vi.fn(),
}));
vi.mock('../api/listingsHooks', () => hooks);
const zones = vi.hoisted(() => ({ useAdminZones: vi.fn() }));
vi.mock('../api/zonesHooks', () => zones);
vi.mock('../screens/warehouse/shared/useWarehouseOptions', () => ({
  useWarehouseOptions: (opts: { enabled?: boolean }) => {
    h.warehouseOptions(opts);
    return {
      options: [{ warehouseId: 'wh-ooty', warehouseName: 'Ooty Warehouse', warehouseCode: 'WH-OOTY', type: 'MAIN', city: 'Ooty', isActive: true }],
      isLoading: false,
      error: null,
      refresh: () => undefined,
    };
  },
}));

import { ApiError } from '../../../shell/api/client';
import type { ListingQueueRow } from '../api/listings';
import { t } from '../i18n';
import { makeCan, type Can } from '../permissions/can';
import { ListingsFlow } from '../screens/listings/ListingsFlow';
import { formatAdminDay, formatAdminTime } from '../utils/datetime';
import { allText, byTestId, cursorList, mount, press, textIn } from './pricingCeiling_renderHelpers';

const ACT = ['listing.queue.view_pending', 'listing.approve', 'listing.reject', 'listing.counter_offer.send'];
/** What a Farmer Admin holds for listings (docs/rbac.json): no warehouse.all.view. */
const FA: Can = makeCan([...ACT, 'zone.view']);
/** TOHFA / Super Admin: may list every warehouse, so they pick one. */
const TOHFA: Can = makeCan([...ACT, 'zone.view', 'warehouse.all.view']);
const LATER = '2026-12-24T06:00:00.000Z';
const FAR_FUTURE = '2099-01-01T06:00:00.000Z';

function row(over: Partial<ListingQueueRow> = {}): ListingQueueRow {
  return {
    id: 'L1',
    cropName: 'Carrot',
    quantityKg: '100.000',
    askingPrice: '40.00' as Money,
    ceilingPrice: '45.00' as Money,
    farmerName: 'Anitha',
    farmerCode: 'TF-1',
    grade: 'GRADE_1',
    status: 'PENDING_APPROVAL',
    routedAway: false,
    zoneId: 'z1',
    offer: null,
    ...over,
  };
}
const farmerOffer = { id: 'o1', round: 2, offeredBy: 'FARMER' as const, price: '38.50' as Money, quantityKg: '80.000', expiresAt: FAR_FUTURE };
const adminOffer = { id: 'o2', round: 1, offeredBy: 'ADMIN' as const, price: '35.00' as Money, quantityKg: '100.000', expiresAt: FAR_FUTURE };

interface WriteMock { run: ReturnType<typeof vi.fn>; isPending: boolean; error: unknown; finish: ReturnType<typeof vi.fn> }
const write = (): WriteMock => ({ run: vi.fn(), isPending: false, error: null, finish: vi.fn() });
let approve: WriteMock;
let reject: WriteMock;
let counter: WriteMock;
let list: ReturnType<typeof cursorList<ListingQueueRow>>;

function queue(items: ListingQueueRow[]) {
  list = cursorList<ListingQueueRow>({ items });
  hooks.useListingQueue.mockReturnValue(list);
}
const problem = (status: number, code: string) => new ApiError({ type: 'about:blank', title: 'x', status, code: code as never });
const lastQueueCall = () => hooks.useListingQueue.mock.calls.at(-1) as [string | undefined, { enabled?: boolean; status?: string }];

function flow(props: Partial<React.ComponentProps<typeof ListingsFlow>> = {}) {
  return mount(<ListingsFlow can={FA} onBack={vi.fn()} {...props} />);
}
function hardwareBack(): boolean {
  let handled = false;
  act(() => {
    for (const fn of [...h.listeners].reverse()) {
      if (fn()) {
        handled = true;
        break;
      }
    }
  });
  return handled;
}

beforeEach(() => {
  h.listeners.length = 0;
  h.warehouseOptions.mockReset();
  for (const fn of Object.values(hooks)) fn.mockReset();
  approve = write();
  reject = write();
  counter = write();
  hooks.useApproveListing.mockImplementation(() => approve);
  hooks.useRejectListing.mockImplementation(() => reject);
  hooks.useSendCounterOffer.mockImplementation(() => counter);
  hooks.useAdminListing.mockReturnValue({ row: undefined, isLoading: false, error: null, refresh: vi.fn() });
  zones.useAdminZones.mockReset();
  zones.useAdminZones.mockReturnValue({ zones: [{ id: 'z1', warehouseName: 'Ooty Warehouse' }], isLoading: false, error: null, refresh: vi.fn(), isRefreshing: false });
  queue([row()]);
});

describe('Farmer Admin: no warehouse picker, the server uses the zone warehouse (BR-332)', () => {
  it('BR-332: Approve is enabled without a warehouse and sends no warehouseId', async () => {
    const tree = await flow();
    expect(byTestId(tree, 'listingsAdmin.deliverTo')).toHaveLength(0);
    const [btn] = byTestId(tree, 'listingsAdmin.approve.L1');
    expect(btn!.props.disabled).toBe(false);
    await press(tree, 'listingsAdmin.approve.L1');
    expect(approve.run).toHaveBeenCalledTimes(1);
    expect(approve.run.mock.calls[0]![0]).toBe('L1');
    expect(approve.run.mock.calls[0]![1]).toEqual({});
    expect(approve.run.mock.calls[0]![1]).not.toHaveProperty('warehouseId');
    // The warehouse list is never asked for: the caller may not read it.
    expect(h.warehouseOptions.mock.calls.every(([o]) => (o as { enabled?: boolean }).enabled === false)).toBe(true);
  });

  it("shows the zone's warehouse by name, read-only, from GET /admin/zones (zone.view)", async () => {
    const tree = await flow();
    expect(textIn(byTestId(tree, 'listingsAdmin.card.L1')[0]!)).toContain(t('listingsAdmin.destination.zoneWarehouse', { name: 'Ooty Warehouse' }));
    expect(zones.useAdminZones.mock.calls.at(-1)![0]).toEqual({ enabled: true });
  });

  it("falls back to a plain sentence when the zone's warehouse is not known", async () => {
    zones.useAdminZones.mockReturnValue({ zones: [{ id: 'z1', warehouseName: null }], isLoading: false, error: null, refresh: vi.fn(), isRefreshing: false });
    const tree = await flow();
    expect(allText(tree)).toContain(t('listingsAdmin.destination.zoneDefault'));
  });

  it('without zone.view the zones are not read and the plain sentence shows', async () => {
    const tree = await flow({ can: makeCan(ACT) });
    expect(zones.useAdminZones.mock.calls.every(([o]) => (o as { enabled?: boolean }).enabled === false)).toBe(true);
    expect(allText(tree)).toContain(t('listingsAdmin.destination.zoneDefault'));
    expect(allText(tree)).not.toContain('Ooty Warehouse');
  });
});

describe('TOHFA / Super Admin keep the picker; a fixed warehouse stays fixed', () => {
  it('the picker is required: Approve is disabled until a warehouse is chosen, then sends it', async () => {
    const tree = await flow({ can: TOHFA });
    expect(byTestId(tree, 'listingsAdmin.deliverTo')).toHaveLength(1);
    expect(byTestId(tree, 'listingsAdmin.approve.L1')[0]!.props.disabled).toBe(true);
    await press(tree, 'listingsAdmin.approve.L1');
    expect(approve.run).not.toHaveBeenCalled();
    await press(tree, 'listingsAdmin.deliverTo.WH-OOTY');
    await press(tree, 'listingsAdmin.approve.L1');
    expect(approve.run.mock.calls[0]![1]).toEqual({ warehouseId: 'wh-ooty' });
    expect(allText(tree)).not.toContain(t('listingsAdmin.destination.zoneDefault'));
  });

  it("a host-given warehouse is sent as is, with no picker and no zone sentence", async () => {
    const tree = await flow({ can: TOHFA, warehouseId: 'wh-sub' });
    expect(byTestId(tree, 'listingsAdmin.deliverTo')).toHaveLength(0);
    await press(tree, 'listingsAdmin.approve.L1');
    expect(approve.run.mock.calls[0]![1]).toEqual({ warehouseId: 'wh-sub' });
  });
});

describe('countered listings', () => {
  it('the countered view asks for COUNTER_OFFERED; the pending tab asks for PENDING_APPROVAL', async () => {
    const tree = await flow({ view: 'countered' });
    expect(lastQueueCall()[1]).toMatchObject({ enabled: true, status: 'COUNTER_OFFERED' });
    await press(tree, 'listingsAdmin.view.pending');
    expect(lastQueueCall()[1]).toMatchObject({ enabled: true, status: 'PENDING_APPROVAL' });
    await press(tree, 'listingsAdmin.view.countered');
    expect(lastQueueCall()[1]).toMatchObject({ status: 'COUNTER_OFFERED' });
  });

  it("BR-29: a farmer's counter is the admin's turn, with the offered price, quantity and expiry", async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: { ...farmerOffer, expiresAt: LATER } })]);
    const tree = await flow({ view: 'countered' });
    const card = textIn(byTestId(tree, 'listingsAdmin.card.L1')[0]!);
    expect(card).toContain(t('listingsAdmin.offer.adminTurn'));
    expect(card).toContain(t('listingsAdmin.offer.terms', { price: '₹38.50', qty: '80' }));
    expect(card).toContain(t('listingsAdmin.offer.expires', { day: formatAdminDay(LATER), time: formatAdminTime(LATER) }));
  });

  it("the admin's own offer says it is waiting for the farmer", async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: adminOffer })]);
    const tree = await flow({ view: 'countered' });
    const card = textIn(byTestId(tree, 'listingsAdmin.card.L1')[0]!);
    expect(card).toContain(t('listingsAdmin.offer.waitingForFarmer'));
    expect(card).not.toContain(t('listingsAdmin.offer.adminTurn'));
    expect(card).toContain(t('listingsAdmin.offer.terms', { price: '₹35', qty: '100' }));
  });

  it('an empty countered view says so', async () => {
    queue([]);
    const tree = await flow({ view: 'countered' });
    expect(allText(tree)).toContain(t('listingsAdmin.state.emptyCountered'));
  });

  it("BR-332: approving over the farmer's counter confirms the farmer's price and quantity first", async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: farmerOffer })]);
    const tree = await flow({ view: 'countered' });
    await press(tree, 'listingsAdmin.approve.L1');
    expect(approve.run).not.toHaveBeenCalled();
    const sheet = textIn(byTestId(tree, 'listingsAdmin.approveSheet')[0]!);
    expect(sheet).toContain(t('listingsAdmin.approveSheet.terms', { price: '₹38.50', qty: '80' }));
    expect(sheet).toContain(t('listingsAdmin.approveSheet.farmerCounter'));
    expect(sheet).not.toContain(t('listingsAdmin.approveSheet.terms', { price: '₹40', qty: '100' }));
    expect(sheet).toContain(t('listingsAdmin.destination.zoneWarehouse', { name: 'Ooty Warehouse' }));
    await press(tree, 'listingsAdmin.approveSheet.confirm');
    expect(approve.run).toHaveBeenCalledTimes(1);
    expect(approve.run.mock.calls[0]![1]).toEqual({});
    await act(async () => {
      (approve.run.mock.calls[0]![2] as (r: unknown) => void)({});
    });
    expect(byTestId(tree, 'listingsAdmin.approveSheet')).toHaveLength(0);
    expect(allText(tree)).toContain(t('listingsAdmin.toast.approved.title'));
  });

  it("BR-332: while the admin's offer waits, the confirmation shows the asking terms and never claims the offer price", async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: adminOffer })]);
    const tree = await flow({ view: 'countered' });
    await press(tree, 'listingsAdmin.approve.L1');
    const sheet = textIn(byTestId(tree, 'listingsAdmin.approveSheet')[0]!);
    expect(sheet).toContain(t('listingsAdmin.approveSheet.terms', { price: '₹40', qty: '100' }));
    expect(sheet).toContain(t('listingsAdmin.approveSheet.asking'));
    expect(sheet).toContain(t('listingsAdmin.approveSheet.adminOfferWaiting', { price: '₹35' }));
    expect(sheet).not.toContain(t('listingsAdmin.approveSheet.terms', { price: '₹35', qty: '100' }));
    expect(sheet).not.toContain(t('listingsAdmin.approveSheet.farmerCounter'));
  });

  it('a listing that is no longer pending or countered shows no actions', async () => {
    queue([row({ status: 'ACCEPTED' })]);
    const tree = await flow();
    for (const b of ['approve', 'reject', 'counter']) expect(byTestId(tree, `listingsAdmin.${b}.L1`)).toHaveLength(0);
  });
});

describe('clear messages on approve, reject and counter', () => {
  it('BR-29: own listing (403 SELF_APPROVAL_FORBIDDEN) says another admin will handle it, and the list refreshes', async () => {
    approve.error = problem(403, 'SELF_APPROVAL_FORBIDDEN');
    const tree = await flow();
    const banner = textIn(byTestId(tree, 'listingsAdmin.actionError')[0]!);
    expect(banner).toContain(t('listingsAdmin.error.SELF_APPROVAL_FORBIDDEN'));
    expect(list.refresh).toHaveBeenCalled();
    expect(byTestId(tree, 'toast')).toHaveLength(0);
  });

  it.each([
    [404, 'NOT_FOUND', true],
    [409, 'LISTING_NOT_PENDING', true],
    [409, 'CONFLICT', true],
    [422, 'WAREHOUSE_REQUIRED', false],
    [422, 'PRICE_ABOVE_CEILING', false],
  ])('approve %s %s is explained (refresh: %s)', async (status, code, refreshes) => {
    approve.error = problem(status, code);
    const tree = await flow();
    const banner = textIn(byTestId(tree, 'listingsAdmin.actionError')[0]!);
    expect(banner).toContain(t(`listingsAdmin.error.${code}` as never));
    expect(list.refresh.mock.calls.length > 0).toBe(refreshes);
  });

  it.each([
    [403, 'SELF_APPROVAL_FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'LISTING_NOT_PENDING'],
    [422, 'WAREHOUSE_REQUIRED'],
  ])('reject %s %s is explained in the sheet', async (status, code) => {
    reject.error = problem(status, code);
    const tree = await flow();
    await press(tree, 'listingsAdmin.reject.L1');
    expect(textIn(byTestId(tree, 'listingsAdmin.rejectSheet.error')[0]!)).toContain(t(`listingsAdmin.error.${code}` as never));
  });

  it.each([
    [403, 'SELF_APPROVAL_FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [422, 'WAREHOUSE_REQUIRED'],
    [422, 'PRICE_ABOVE_CEILING'],
  ])('counter %s %s is explained in the sheet', async (status, code) => {
    counter.error = problem(status, code);
    const tree = await flow();
    await press(tree, 'listingsAdmin.counter.L1');
    expect(textIn(byTestId(tree, 'listingsAdmin.counterSheet.error')[0]!)).toContain(t(`listingsAdmin.error.${code}` as never));
  });

  it('BR-29: a refusal on the approve confirmation is shown in the sheet with the explanation', async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: farmerOffer })]);
    approve.error = problem(403, 'SELF_APPROVAL_FORBIDDEN');
    const tree = await flow({ view: 'countered' });
    await press(tree, 'listingsAdmin.approve.L1');
    expect(textIn(byTestId(tree, 'listingsAdmin.approveSheet.error')[0]!)).toContain(t('listingsAdmin.error.SELF_APPROVAL_FORBIDDEN'));
  });
});

describe('one listing opened from Home', () => {
  it('reads that listing and shows only it; the queue is not fetched', async () => {
    hooks.useAdminListing.mockReturnValue({ row: row({ id: 'L9', cropName: 'Leek' }), isLoading: false, error: null, refresh: vi.fn() });
    const tree = await flow({ listingId: 'L9' });
    expect(hooks.useAdminListing.mock.calls.at(-1)![0]).toBe('L9');
    expect(lastQueueCall()[1].enabled).toBe(false);
    expect(byTestId(tree, 'listingsAdmin.card.L9')).toHaveLength(1);
    expect(byTestId(tree, 'listingsAdmin.card.L1')).toHaveLength(0);
    expect(allText(tree)).toContain('Leek');
  });

  it('a listing out of zone or gone (404) is said plainly', async () => {
    hooks.useAdminListing.mockReturnValue({ row: undefined, isLoading: false, error: problem(404, 'NOT_FOUND'), refresh: vi.fn() });
    const tree = await flow({ listingId: 'L9' });
    expect(allText(tree)).toContain(t('listingsAdmin.error.NOT_FOUND'));
  });

  it('a write error on the listing refreshes the listing itself', async () => {
    const refresh = vi.fn();
    hooks.useAdminListing.mockReturnValue({ row: row({ id: 'L9' }), isLoading: false, error: null, refresh });
    approve.error = problem(409, 'LISTING_NOT_PENDING');
    await flow({ listingId: 'L9' });
    expect(refresh).toHaveBeenCalled();
  });
});

describe('back', () => {
  it('header back and hardware back both leave the flow; an open sheet closes first', async () => {
    const onBack = vi.fn();
    hooks.useAdminListing.mockReturnValue({ row: row({ id: 'L9' }), isLoading: false, error: null, refresh: vi.fn() });
    const tree = await flow({ listingId: 'L9', onBack });
    await press(tree, 'listingsAdmin.back');
    expect(onBack).toHaveBeenCalledTimes(1);
    await press(tree, 'listingsAdmin.reject.L9');
    expect(hardwareBack()).toBe(true);
    expect(byTestId(tree, 'listingsAdmin.rejectSheet.confirm')).toHaveLength(0);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(hardwareBack()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('the approve confirmation closes on hardware back without approving', async () => {
    queue([row({ status: 'COUNTER_OFFERED', offer: farmerOffer })]);
    const onBack = vi.fn();
    const tree = await flow({ view: 'countered', onBack });
    await press(tree, 'listingsAdmin.approve.L1');
    expect(hardwareBack()).toBe(true);
    expect(byTestId(tree, 'listingsAdmin.approveSheet')).toHaveLength(0);
    expect(approve.run).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });
});
