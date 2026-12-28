/** Sales order pipeline actions (purchase-sales-actions.logic.ts). Run with `pnpm test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INITIAL_ACTION_STATE,
  actionLanded,
  assignWarehouseBody,
  canAssignWarehouse,
  cancelOrderBody,
  createActionKeyRing,
  isPickupOtp,
  issueBody,
  nextOrderAction,
  orderActionError,
  otpAttemptsLeft,
  packOrderBody,
  parseStockCheck,
  performOrderAction,
  verifyOtpBody,
  type OrderAction,
  type OrderSnapshot,
} from '../src/app/features/purchase-sales/purchase-sales-actions.logic';
import { normalizeFulfilment, toSalesOrderDetail, type AdminOrderDetailDto } from '../src/app/features/purchase-sales/purchase-sales.logic';
import { tabFromParam } from '../src/app/features/purchase-sales/purchase-sales-view.logic';
import { canAny, navPermissions } from '../src/app/core/nav-access.logic';
import { PS_STRINGS } from '../src/app/features/purchase-sales/purchase-sales.strings';

const E = PS_STRINGS.ACT.ERROR;
const W1 = '11111111-1111-4111-8111-111111111111';
const W2 = '22222222-2222-4222-8222-222222222222';
const problem = (code: string, status: number, meta?: Record<string, unknown>) => ({ problem: { code, status, title: code, ...(meta ? { meta } : {}) } });
const all = (): boolean => true;
const only = (...codes: string[]) => (code: string): boolean => codes.includes(code);

describe('fulfilment type normalisation', () => {
  it('treats the list and detail spellings as the same thing, and never guesses', () => {
    assert.equal(normalizeFulfilment('PICKUP'), 'pickup');
    assert.equal(normalizeFulfilment('WAREHOUSE_PICKUP'), 'pickup');
    assert.equal(normalizeFulfilment('DELIVERY'), 'delivery');
    assert.equal(normalizeFulfilment('HOME_DELIVERY'), 'delivery');
    assert.equal(normalizeFulfilment('DRONE'), 'unknown');
    assert.equal(normalizeFulfilment(undefined), 'unknown');
  });
});

describe('nextOrderAction', () => {
  const at = (status: string, fulfilment: 'pickup' | 'delivery' | 'unknown' = 'pickup') => ({ status, fulfilment });

  it('offers pack, mark ready, then verify pickup, each behind its own permission', () => {
    assert.equal(nextOrderAction(at('CONFIRMED'), only('order.mark_packed')), 'pack');
    assert.equal(nextOrderAction(at('PACKED'), only('order.dispatch')), 'markReady');
    assert.equal(nextOrderAction(at('READY_FOR_PICKUP'), only('order.pickup_otp.verify')), 'verifyOtp');
    for (const s of ['CONFIRMED', 'PACKED', 'READY_FOR_PICKUP']) assert.equal(nextOrderAction(at(s), () => false), null);
  });

  it('offers nothing to mark ready on a delivery or unrecognised order', () => {
    assert.equal(nextOrderAction(at('PACKED', 'delivery'), all), null);
    assert.equal(nextOrderAction(at('PACKED', 'unknown'), all), null);
    assert.equal(nextOrderAction(at('CONFIRMED', 'delivery'), all), 'pack');
  });

  it('offers nothing from a status with no next step', () => {
    for (const s of ['PENDING_PAYMENT', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP', 'CANCELLED', 'RETURNED', 'NEW_ONE'])
      assert.equal(nextOrderAction(at(s), all), null, s);
  });
});

describe('canAssignWarehouse', () => {
  it('BR-27, BR-85i: needs the permission, an open status and an order that is not a counter sale', () => {
    assert.equal(canAssignWarehouse({ status: 'CONFIRMED', channel: 'ONLINE' }, all), true);
    assert.equal(canAssignWarehouse({ status: 'PENDING_PAYMENT', channel: 'B2B' }, all), true);
    assert.equal(canAssignWarehouse({ status: 'CONFIRMED', channel: 'ONLINE' }, () => false), false);
    assert.equal(canAssignWarehouse({ status: 'PACKED', channel: 'ONLINE' }, all), false);
    assert.equal(canAssignWarehouse({ status: 'PENDING_PAYMENT', channel: 'DIRECT' }, all), false);
    assert.equal(canAssignWarehouse({ status: 'CONFIRMED', channel: 'MARKET' }, all), false);
  });
});

describe('actionLanded', () => {
  const snap = (status: string, warehouseId = W1): OrderSnapshot => ({ status, warehouseId });

  it('counts the target status or a later one as done, never cancelled or unknown', () => {
    assert.equal(actionLanded('pack', snap('PACKED')), true);
    assert.equal(actionLanded('pack', snap('PICKED_UP')), true);
    assert.equal(actionLanded('pack', snap('CONFIRMED')), false);
    assert.equal(actionLanded('pack', snap('CANCELLED')), false);
    assert.equal(actionLanded('markReady', snap('PACKED')), false);
    assert.equal(actionLanded('verifyOtp', snap('DELIVERED')), true);
    assert.equal(actionLanded('verifyOtp', snap('PICKED_UP')), true);
    assert.equal(actionLanded('verifyOtp', snap('READY_FOR_PICKUP')), false);
    assert.equal(actionLanded('markReady', snap('READY_FOR_PICKUP')), true);
    assert.equal(actionLanded('verifyOtp', snap('READY_FOR_PICKUP')), false);
    assert.equal(actionLanded('verifyOtp', snap('PICKED_UP')), true);
    assert.equal(actionLanded('cancel', snap('CANCELLED')), true);
    assert.equal(actionLanded('verifyOtp', snap('SOMETHING')), false);
  });

  it('reads an assignment off the warehouse, and never claims an issue landed', () => {
    assert.equal(actionLanded('assign', snap('CONFIRMED', W2), W2), true);
    assert.equal(actionLanded('assign', snap('CONFIRMED', W1), W2), false);
    assert.equal(actionLanded('assign', snap('CONFIRMED', W1)), false);
    assert.equal(actionLanded('reportIssue', snap('PACKED')), false);
  });
});

describe('performOrderAction (BR-118: a retry never applies the write twice)', () => {
  /** Each step is a value to resolve with or an Error-like to reject with. */
  function rig(posts: { ok?: string; fail?: unknown }[], reads: { ok?: string; fail?: unknown }[]) {
    const calls: string[] = [];
    const take = (name: string, queue: { ok?: string; fail?: unknown }[]) => async (): Promise<string> => {
      calls.push(name);
      const step = queue.shift();
      if (step === undefined) throw new Error(`unexpected ${name}`);
      if ('fail' in step) throw step.fail;
      return step.ok!;
    };
    const read = take('read', reads);
    return { calls, deps: { post: take('post', posts), current: async () => ({ status: await read(), warehouseId: W1 }) } };
  }
  const run = (r: ReturnType<typeof rig>, action: OrderAction = 'pack', state = INITIAL_ACTION_STATE) => performOrderAction(state, action, r.deps);

  it('is done with the server answer after a 2xx, without a re-read', async () => {
    const r = rig([{ ok: 'answer' }], []);
    assert.deepEqual(await run(r), { kind: 'done', response: 'answer', state: { unknown: false } });
    assert.deepEqual(r.calls, ['post']);
  });

  it('counts a lost answer as done when the order has already moved', async () => {
    const r = rig([{ fail: { status: 0 } }], [{ ok: 'PACKED' }]);
    assert.deepEqual(await run(r), { kind: 'done', response: null, state: { unknown: false } });
  });

  it('stays unknown when neither the write nor the re-read answers, then re-reads before posting again', async () => {
    const first = rig([{ fail: problem('INTERNAL', 500) }], [{ fail: { status: 0 } }]);
    const out = await run(first);
    assert.equal(out.kind, 'failed');
    assert.equal(out.state.unknown, true);

    const landed = rig([], [{ ok: 'PACKED' }]);
    assert.equal((await run(landed, 'pack', out.state)).kind, 'done');
    assert.deepEqual(landed.calls, ['read']);

    const blind = rig([], [{ fail: { status: 0 } }]);
    const blocked = await run(blind, 'pack', out.state);
    assert.equal(blocked.kind === 'failed' && blocked.stage, 'verify');
    assert.deepEqual(blind.calls, ['read']);

    const retry = rig([{ ok: 'answer' }], [{ ok: 'CONFIRMED' }]);
    assert.equal((await run(retry, 'pack', out.state)).kind, 'done');
    assert.deepEqual(retry.calls, ['read', 'post']);
  });

  it('re-reads a 409 INVALID_STATE_TRANSITION, which may be our own replay', async () => {
    const done = rig([{ fail: problem('INVALID_STATE_TRANSITION', 409) }], [{ ok: 'READY_FOR_PICKUP' }]);
    assert.equal((await run(done, 'markReady')).kind, 'done');
    const refused = rig([{ fail: problem('INVALID_STATE_TRANSITION', 409) }], [{ ok: 'CANCELLED' }]);
    const out = await run(refused, 'markReady');
    assert.equal(out.kind, 'failed');
    assert.equal(out.state.unknown, false);
  });

  it('accepts both cancel conflicts: an order found cancelled is done', async () => {
    for (const code of ['INVALID_STATE_TRANSITION', 'ORDER_NOT_CANCELLABLE']) {
      const done = rig([{ fail: problem(code, 409) }], [{ ok: 'CANCELLED' }]);
      assert.equal((await run(done, 'cancel')).kind, 'done', code);
      const refused = rig([{ fail: problem(code, 409) }], [{ ok: 'PICKED_UP' }]);
      assert.equal((await run(refused, 'cancel')).kind, 'failed', code);
    }
  });

  it('BR-20: a wrong or locked pickup code is a plain failure, never re-sent and never re-read', async () => {
    for (const err of [problem('OTP_INVALID', 422), problem('OTP_LOCKED', 429), problem('FORBIDDEN', 403)]) {
      const r = rig([{ fail: err }], []);
      const out = await run(r, 'verifyOtp');
      assert.equal(out.kind, 'failed');
      assert.equal(out.state.unknown, false);
      assert.deepEqual(r.calls, ['post']);
    }
  });

  it('retries an issue on its key alone: no order field can show that it landed', async () => {
    const r = rig([{ fail: { status: 0 } }], []);
    const out = await run(r, 'reportIssue');
    assert.equal(out.state.unknown, true);
    const again = rig([{ ok: 'answer' }], []);
    assert.equal((await run(again, 'reportIssue', out.state)).kind, 'done');
    assert.deepEqual(again.calls, ['post']);
  });
});

describe('createActionKeyRing', () => {
  it('keeps a key for a retry of the same body, and changes it for a new body, order or action', () => {
    let n = 0;
    const keys = createActionKeyRing(() => `k${++n}`);
    const first = keys.keyFor('o1', 'verifyOtp', { otp: '1111' });
    assert.equal(keys.keyFor('o1', 'verifyOtp', { otp: '1111' }), first);
    assert.notEqual(keys.keyFor('o1', 'verifyOtp', { otp: '2222' }), first);
    assert.notEqual(keys.keyFor('o1', 'pack', {}), keys.keyFor('o2', 'pack', {}));
    assert.notEqual(keys.keyFor('o1', 'pack', {}), keys.keyFor('o1', 'markReady', {}));
  });

  it('gives the next attempt a new key once the last one succeeded', () => {
    let n = 0;
    const keys = createActionKeyRing(() => `k${++n}`);
    const first = keys.keyFor('o1', 'reportIssue', { description: 'x' });
    keys.reset('o1', 'reportIssue');
    assert.notEqual(keys.keyFor('o1', 'reportIssue', { description: 'x' }), first);
  });
});

describe('request bodies', () => {
  it('BR-20: only four ASCII digits are a pickup code, so a typo never costs an attempt', () => {
    assert.equal(isPickupOtp('0042'), true);
    for (const bad of ['', '123', '12345', '12a4', ' 123', '१२३४', '1234\n']) assert.equal(isPickupOtp(bad), false, JSON.stringify(bad));
    assert.deepEqual(verifyOtpBody('4821'), { otp: '4821' });
    assert.equal(verifyOtpBody('482'), null);
  });

  it('packs the whole order with an empty body, or the given lines', () => {
    assert.deepEqual(packOrderBody(), {});
    assert.deepEqual(packOrderBody([]), {});
    assert.deepEqual(packOrderBody([{ orderItemId: 'i', fulfilledQtyKg: '1.000' }]), { packedLines: [{ orderItemId: 'i', fulfilledQtyKg: '1.000' }] });
  });

  it('requires a cancel reason of 1 to 500 characters', () => {
    assert.deepEqual(cancelOrderBody('  Duplicate Order '), { reason: 'Duplicate Order' });
    assert.equal(cancelOrderBody('   '), null);
    assert.equal(cancelOrderBody('x'.repeat(500))?.reason.length, 500);
    assert.equal(cancelOrderBody('x'.repeat(501)), null);
  });

  it('sends the affected item and quantity as lines of the issue description, within its limit', () => {
    assert.deepEqual(issueBody({ issueType: 'quality', description: ' Soft ', item: 'Carrot', qty: ' 2 kg ' }), {
      issueType: 'quality',
      description: 'Soft\nAffected item: Carrot\nAffected quantity: 2 kg',
    });
    assert.deepEqual(issueBody({ issueType: 'late', description: 'Late', item: '', qty: '' }), { issueType: 'late', description: 'Late' });
    assert.equal(issueBody({ issueType: 'late', description: ' ', item: 'Carrot', qty: '' }), null);
    assert.equal(issueBody({ issueType: '', description: 'x', item: '', qty: '' }), null);
    assert.equal(issueBody({ issueType: 'x'.repeat(101), description: 'x', item: '', qty: '' }), null);
    assert.equal(issueBody({ issueType: 'late', description: 'x'.repeat(4000), item: '', qty: '' })?.description.length, 4000);
    assert.equal(issueBody({ issueType: 'late', description: 'x'.repeat(4000), item: 'Carrot', qty: '' }), null);
    assert.equal(issueBody({ issueType: 'late', description: 'x'.repeat(4001), item: '', qty: '' }), null);
  });

  it('assigns only a warehouse uuid, with an optional reason of up to 300 characters', () => {
    assert.deepEqual(assignWarehouseBody(W1, ''), { warehouseId: W1 });
    assert.deepEqual(assignWarehouseBody(W1, ' Closer '), { warehouseId: W1, reason: 'Closer' });
    assert.equal(assignWarehouseBody('WH-COON', ''), null);
    assert.equal(assignWarehouseBody(W1, 'x'.repeat(301)), null);
  });
});

describe('orderActionError', () => {
  const msg = (action: OrderAction, err: unknown): string => orderActionError(action, { stage: 'post', error: err, state: { unknown: false } });

  it('BR-20: shows the attempts the server says are left, and the lock', () => {
    assert.equal(otpAttemptsLeft(problem('OTP_INVALID', 422, { remainingAttempts: 2 })), 2);
    assert.equal(otpAttemptsLeft(problem('OTP_INVALID', 422, { remainingAttempts: '2' })), null);
    assert.equal(otpAttemptsLeft({ status: 0 }), null);
    assert.equal(otpAttemptsLeft(problem('OTP_INVALID', 422, { remainingAttempts: -1 })), null);
    assert.equal(otpAttemptsLeft(problem('OTP_INVALID', 422, { remainingAttempts: 1.5 })), null);
    assert.equal(otpAttemptsLeft(problem('OTP_INVALID', 422, { remainingAttempts: 0 })), 0);
    assert.equal(msg('verifyOtp', problem('OTP_INVALID', 422, { remainingAttempts: 2 })), E.OTP_LEFT(2));
    assert.equal(msg('verifyOtp', problem('OTP_INVALID', 422)), E.OTP_INVALID);
    assert.equal(msg('verifyOtp', problem('OTP_INVALID', 422, { remainingAttempts: 0 })), E.OTP_LOCKED);
    assert.equal(msg('verifyOtp', problem('OTP_LOCKED', 429)), E.OTP_LOCKED);
  });

  it('words both cancel conflicts alike, and a status conflict on the other actions', () => {
    assert.equal(msg('cancel', problem('ORDER_NOT_CANCELLABLE', 409)), E.NOT_CANCELLABLE);
    assert.equal(msg('cancel', problem('INVALID_STATE_TRANSITION', 409)), E.NOT_CANCELLABLE);
    assert.equal(msg('pack', problem('INVALID_STATE_TRANSITION', 409)), E.STATE);
    assert.equal(msg('assign', problem('COUNTER_SALE_NOT_REASSIGNABLE', 409)), E.COUNTER_SALE);
  });

  it('says the outcome is not known instead of calling it a failure', () => {
    assert.equal(orderActionError('pack', { stage: 'post', error: { status: 0 }, state: { unknown: true } }), E.UNKNOWN);
    assert.equal(orderActionError('pack', { stage: 'verify', error: { status: 0 }, state: { unknown: true } }), E.UNKNOWN);
    assert.equal(orderActionError('reportIssue', { stage: 'post', error: { status: 0 }, state: { unknown: true } }), E.UNKNOWN_ISSUE);
  });
});

describe('parseStockCheck', () => {
  const line = { orderItemId: 'i1', cropId: 'c1', cropName: 'Carrot', grade: 'GRADE_1', orderedKg: '5.000', availableStockKg: '4.500', reservedKg: '1.000', availableKg: '3.500', shortageKg: '1.500', status: 'SHORTAGE' };

  it('shows the server figures per line, without recomputing them', () => {
    const v = parseStockCheck({ orderId: 'o', orderNumber: 'SO', status: 'INSUFFICIENT', lines: [line, { ...line, orderItemId: 'i2', status: 'IN_STOCK', shortageKg: '0.000' }] });
    assert.equal(v?.insufficient, true);
    assert.deepEqual(v?.lines[0], { key: 'i1', name: 'Carrot, Grade 1', ordered: '5 kg', onShelf: '4.5 kg', reserved: '1 kg', available: '3.5 kg', shortage: '1.5 kg', short: true });
    assert.equal(v?.lines[1]?.short, false);
  });

  it('is insufficient when a line is short even if the order says available; a bad figure is the dash', () => {
    const v = parseStockCheck({ status: 'AVAILABLE', lines: [{ ...line, orderedKg: 'abc' }] });
    assert.equal(v?.insufficient, true);
    assert.equal(v?.lines[0]?.ordered, '—');
  });

  it('refuses a body with no lines or an unknown status rather than showing "in stock"', () => {
    assert.equal(parseStockCheck({ status: 'AVAILABLE' }), undefined);
    assert.equal(parseStockCheck({ status: 'OK', lines: [] }), undefined);
    assert.equal(parseStockCheck(null), undefined);
  });
});

describe('sales order detail for the pipeline', () => {
  const dto: AdminOrderDetailDto = {
    id: 'o1', orderNumber: 'SO-1', channel: 'ONLINE', status: 'CONFIRMED', fulfilmentType: 'PICKUP', paymentMethod: 'UPI', paymentStatus: 'PAID',
    warehouse: { id: W1, name: 'Coonoor' },
    buyer: { kind: 'CUSTOMER', customerId: 'c', customerCode: 'C-1', name: 'Asha', mobileMasked: null },
    items: [], totals: { subtotal: '0.00', deliveryFee: '0.00', discount: '0.00', gst: '0.00', total: '0.00' }, invoice: null,
    fulfilment: { deliveryDate: null, deliverySlot: null, otpRequired: false, otpVerifiedAt: null },
    timeline: [
      { fromStatus: null, toStatus: 'CONFIRMED', at: '2026-09-24T05:00:00Z' },
      { fromStatus: 'CONFIRMED', toStatus: 'CONFIRMED', at: '2026-09-24T06:00:00Z' },
      { fromStatus: 'CONFIRMED', toStatus: 'PACKED', at: '2026-09-24T07:00:00Z' },
    ],
    placedAt: '2026-09-24T05:00:00Z', packedAt: null, completedAt: null, cancelledAt: null,
  };

  it('carries the normalised fulfilment and a status history without same-status rows, timed in IST', () => {
    const d = toSalesOrderDetail(dto);
    assert.equal(d.fulfilment, 'pickup');
    assert.deepEqual(d.timeline.map((e) => e.toLabel), ['Confirmed', 'Packed']);
    assert.match(d.timeline[0]!.atLabel, /^24 Sep 2026, 10:30/);
  });
});

describe('reaching the Sales side', () => {
  const route = { path: 'purchases', permission: 'purchase.order.view', orPermissions: ['order.list.view_all'] };

  it('opens /purchases for a sales-only or purchase-only admin, and for nobody else', () => {
    assert.equal(canAny(navPermissions(route), only('order.list.view_all')), true);
    assert.equal(canAny(navPermissions(route), only('purchase.order.view')), true);
    assert.equal(canAny(navPermissions(route), only('pricing.fair_price.view')), false);
    assert.deepEqual(navPermissions({ permission: 'a' }), ['a']);
  });

  it('lands a sales-only admin on Sales whatever the link says', () => {
    assert.equal(tabFromParam(undefined, true, false), 'Sales');
    assert.equal(tabFromParam('Purchase', true, false), 'Sales');
    assert.equal(tabFromParam(undefined, true, true), 'Purchase');
  });
});
