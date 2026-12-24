/**
 * Approvals Inbox logic (SA-M2-S04). Run with `pnpm test:unit`.
 *
 * Pins the web inbox to the Super Admin mobile screen (Dev ApprovalsInboxScreen.tsx): the same
 * labels, titles, meta lines and order, the same two-code gating per kind, and per-source failure
 * isolation (one failing read must not hide the rows of the others).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstValueFrom, of, throwError, type Observable } from 'rxjs';
import {
  adjustmentItem,
  applicationItem,
  formatAdminDay,
  inboxPlan,
  listAllWarehouses,
  listingItem,
  loadInbox,
  moneyText,
  promotionItem,
  transferItem,
  waitingText,
  type InboxSources,
  type OffsetPage,
  type WarehouseDto,
} from '../src/app/features/approvals/approvals.logic';

const NOW = new Date('2026-12-22T12:00:00Z');
const HOURS_AGO = (h: number): string => new Date(NOW.getTime() - h * 3600_000).toISOString();
const NAMES = new Map([
  ['wh-a', 'Ooty WH'],
  ['wh-b', 'Coonoor WH'],
]);

const ALL_CODES = new Set([
  'transfer.inter_warehouse.view',
  'transfer.high_value.approve',
  'admin.promotion.view',
  'admin.promotion.approve',
  'inventory.stock_adjustment.create',
  'inventory.stock_adjustment.approve',
  'farmer.application.list_pending',
  'farmer.application.approve',
  'listing.queue.view_pending',
  'listing.approve',
  'warehouse.all.view',
]);
const canAll = (code: string): boolean => ALL_CODES.has(code);
const canExcept =
  (...denied: string[]) =>
  (code: string): boolean =>
    ALL_CODES.has(code) && !denied.includes(code);

function sources(overrides: Partial<InboxSources> = {}): InboxSources & { calls: string[] } {
  const calls: string[] = [];
  const track =
    <T>(name: string, value: T) =>
    (): Observable<T> => {
      calls.push(name);
      return of(value);
    };
  const base: InboxSources = {
    transfers: track('transfers', {
      items: [{ id: 't1', transferNumber: 'TRF-000342', fromWarehouseId: 'wh-a', toWarehouseId: 'wh-b', totalValue: '185000.00', createdAt: HOURS_AGO(72) }],
      page: 1,
      pageSize: 100,
      total: 1,
    }),
    promotions: track('promotions', { items: [{ id: 'p1', toRole: 'MAIN_WH_ADMIN', createdAt: HOURS_AGO(30) }], page: { nextCursor: null, hasMore: false } }),
    adjustments: track('adjustments', {
      items: [{ id: 's1', batchCode: 'BATCH-CAR-0412', warehouseId: 'wh-a', qtyDeltaKg: '-42.000', createdAt: HOURS_AGO(6) }],
      page: 1,
      pageSize: 100,
      total: 1,
    }),
    applications: track('applications', {
      items: [{ id: 'a1', fullName: 'Ramesh Babu', submittedAt: HOURS_AGO(50), createdAt: HOURS_AGO(60) }],
      page: { nextCursor: null, hasMore: false },
    }),
    listings: track('listings', {
      items: [{ id: 'l1', cropName: 'Carrot', grade: 'GRADE_1', farmerName: 'Lakshmi', createdAt: HOURS_AGO(5) }],
      page: { nextCursor: null, hasMore: false },
    }),
    warehouses: track('warehouses', [
      { id: 'wh-a', name: 'Ooty WH' },
      { id: 'wh-b', name: 'Coonoor WH' },
    ]),
  };
  const merged = { ...base, ...overrides };
  // Overrides are tracked too, so gating tests can see which reads ran.
  for (const key of Object.keys(overrides) as (keyof InboxSources)[]) {
    const fn = merged[key] as () => Observable<unknown>;
    (merged as Record<string, unknown>)[key] = () => {
      calls.push(key);
      return fn();
    };
  }
  return Object.assign(merged, { calls });
}

describe('row mapping (mirrors mobile)', () => {
  it('transfer: High value badge, code · from → to · value, requester dash', () => {
    const item = transferItem(
      { id: 't1', transferNumber: 'TRF-000342', fromWarehouseId: 'wh-a', toWarehouseId: 'wh-x', totalValue: '185000.00', createdAt: HOURS_AGO(72) },
      NAMES,
      NOW,
    );
    assert.equal(item.category, 'Inter-Warehouse Transfer');
    assert.equal(item.statusText, 'High value');
    assert.equal(item.statusTone, 'info');
    assert.equal(item.title, 'TRF-000342 · Ooty WH → — · ₹1,85,000');
    assert.equal(item.meta, 'Requested by — · Waiting 3 days');
  });

  it('promotion: dash → title-cased role', () => {
    const item = promotionItem({ id: 'p1', toRole: 'TOHFA_ADMIN', createdAt: HOURS_AGO(1) }, NOW);
    assert.equal(item.category, 'Warehouse Admin Promotion');
    assert.equal(item.statusText, 'Pending');
    assert.equal(item.title, '— → Tohfa Admin');
    assert.equal(item.meta, 'Requested by — · Waiting 1 hour');
  });

  it('stock adjustment: signed kg from integer grams and the warehouse name', () => {
    const minus = adjustmentItem({ id: 's1', batchCode: 'B-1', warehouseId: 'wh-a', qtyDeltaKg: '-42.000', createdAt: HOURS_AGO(6) }, NAMES, NOW);
    assert.equal(minus.title, 'B-1 · -42 kg (Ooty WH)');
    assert.equal(minus.meta, 'Requested by — · Waiting 6 hours');
    const plus = adjustmentItem({ id: 's2', batchCode: 'B-2', warehouseId: 'wh-z', qtyDeltaKg: '1250.500', createdAt: HOURS_AGO(0) }, NAMES, NOW);
    assert.equal(plus.title, 'B-2 · +1,250.5 kg (—)');
    assert.equal(plus.meta, 'Requested by — · Waiting under 1 hour');
  });

  it('farmer application: Pending Review, submitted day in IST, falls back to createdAt', () => {
    const item = applicationItem({ id: 'a1', fullName: 'Ramesh Babu', submittedAt: '2026-12-20T20:00:00Z' }, NOW);
    assert.equal(item.statusText, 'Pending Review');
    assert.equal(item.title, 'Ramesh Babu');
    assert.equal(item.meta, 'Submitted 21 Dec 2026 · Waiting 1 day');
    const noName = applicationItem({ id: 'a2', fullName: null, submittedAt: null, createdAt: HOURS_AGO(2) }, NOW);
    assert.equal(noName.title, '—');
    assert.match(noName.meta, /^Submitted 22 Dec 2026 · Waiting 2 hours$/);
  });

  it('listing: grade digits, and the routed-away badge and meta', () => {
    const normal = listingItem({ id: 'l1', cropName: 'Carrot', grade: 'GRADE_1', farmerName: 'Lakshmi', createdAt: HOURS_AGO(5) }, NOW);
    assert.equal(normal.title, 'Carrot Grade 1 · Lakshmi');
    assert.equal(normal.statusText, 'Pending Review');
    const routed = listingItem({ id: 'l2', grade: 'REJECT', createdAt: HOURS_AGO(26), routedAway: true }, NOW);
    assert.equal(routed.statusText, 'Routed — own listing');
    assert.equal(routed.title, '— — · —');
    assert.equal(routed.meta, 'Auto-routed away from the Farmer Admin who owns it · Waiting 1 day');
  });

  it('helpers: waiting text, IST day, money through paise', () => {
    assert.equal(waitingText('not a date', NOW), '—');
    assert.equal(waitingText(HOURS_AGO(48), NOW), '2 days');
    assert.equal(formatAdminDay('2026-09-24T19:00:00Z'), '25 Sep 2026');
    assert.equal(moneyText('0.10'), '₹0.10');
    assert.equal(moneyText('1234567.50'), '₹12,34,567.50');
    assert.equal(moneyText(185000), '—');
  });
});

describe('permission gating', () => {
  it('each kind needs both its read code and its decide code', () => {
    const plan = inboxPlan(canExcept('transfer.high_value.approve', 'listing.queue.view_pending'));
    assert.equal(plan.transfersOn, false);
    assert.equal(plan.listingsOn, false);
    assert.equal(plan.promotionsOn, true);
    assert.equal(plan.stockOn, true);
    assert.equal(plan.applicationsOn, true);
    assert.equal(plan.namesOn, true);
  });

  it('warehouse names are read only when transfers or stock are on', () => {
    const plan = inboxPlan(canExcept('transfer.inter_warehouse.view', 'inventory.stock_adjustment.approve'));
    assert.equal(plan.namesOn, false);
    assert.equal(inboxPlan(() => false).namesOn, false);
  });

  it('a kind that is not permitted is never requested', async () => {
    const s = sources();
    const res = await firstValueFrom(loadInbox(canExcept('admin.promotion.approve', 'warehouse.all.view'), s, () => NOW));
    assert.deepEqual(s.calls.sort(), ['adjustments', 'applications', 'listings', 'transfers']);
    assert.equal(res.items.some((i) => i.type === 'promotion'), false);
    assert.equal(res.hasError, false);
  });

  it('no permissions: no requests, no rows, no error', async () => {
    const s = sources();
    const res = await firstValueFrom(loadInbox(() => false, s, () => NOW));
    assert.deepEqual(s.calls, []);
    assert.deepEqual(res, { items: [], hasError: false });
  });
});

describe('fan-out', () => {
  it('merges in mobile order: transfers, promotions, stock, applications, listings', async () => {
    const res = await firstValueFrom(loadInbox(canAll, sources(), () => NOW));
    assert.deepEqual(
      res.items.map((i) => i.type),
      ['transfer', 'promotion', 'stock', 'farmer_application', 'listing'],
    );
    assert.equal(res.items[0]!.title, 'TRF-000342 · Ooty WH → Coonoor WH · ₹1,85,000');
    assert.equal(res.hasError, false);
  });

  it('one failing source keeps the others and raises hasError', async () => {
    const s = sources({ promotions: () => throwError(() => new Error('500')) });
    const res = await firstValueFrom(loadInbox(canAll, s, () => NOW));
    assert.equal(res.hasError, true);
    assert.deepEqual(
      res.items.map((i) => i.type),
      ['transfer', 'stock', 'farmer_application', 'listing'],
    );
  });

  it('a failing warehouse lookup is not an error; names become the dash', async () => {
    const s = sources({ warehouses: () => throwError(() => new Error('403')) });
    const res = await firstValueFrom(loadInbox(canAll, s, () => NOW));
    assert.equal(res.hasError, false);
    assert.equal(res.items[0]!.title, 'TRF-000342 · — → — · ₹1,85,000');
  });

  it('listAllWarehouses follows total across pages', async () => {
    const pages: OffsetPage<WarehouseDto>[] = [
      { items: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }], page: 1, pageSize: 2, total: 3 },
      { items: [{ id: '3', name: 'C' }], page: 2, pageSize: 2, total: 3 },
    ];
    const asked: number[] = [];
    const all = await firstValueFrom(
      listAllWarehouses((p) => {
        asked.push(p);
        return of(pages[p - 1]!);
      }),
    );
    assert.deepEqual(asked, [1, 2]);
    assert.deepEqual(all.map((w) => w.id), ['1', '2', '3']);
  });
});
