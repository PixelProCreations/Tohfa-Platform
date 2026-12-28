/**
 * Dashboard Home figures. Run with `pnpm test:unit`.
 *
 * Pins the web Home to the Super Admin mobile Home (Dev: superAdminHomeFigures.ts and
 * SuperAdminDashboardScreen.tsx): a figure that is not permitted, failed or still loading is the
 * dash and never 0, a real 0 stays 0, and one failing read never blanks the others.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { NEVER, Subject, firstValueFrom, lastValueFrom, of, throwError, toArray, type Observable } from 'rxjs';
import {
  HOME_CODES,
  approvalsBadge,
  countActiveStaff,
  countIfComplete,
  countText,
  dateStamp,
  greetingText,
  homeActivityItems,
  homeKpiValues,
  homeWorkItems,
  initialHomeFigures,
  isHomeLoading,
  lastUpdatedText,
  loadHomeApprovals,
  loadHomeFigures,
  staffAndAdminsTotal,
  type DashboardHomeFigures,
  type HomeSources,
} from '../src/app/features/dashboard/dashboard-home.logic';
import type { InboxSources } from '../src/app/features/approvals/approvals.logic';
import type { TaskItemDto } from '../src/app/features/notifications/tasks.logic';
import type { AuditLogEntryDto } from '../src/app/features/settings/system/system-settings.logic';

const NOW = new Date('2026-12-22T12:00:00Z');
const clock = (): Date => NOW;
const hoursAgo = (h: number): string => new Date(NOW.getTime() - h * 3600_000).toISOString();
const all = (): boolean => true;
const fail = <T>(): Observable<T> => throwError(() => new Error('boom'));
const page = <T>(items: T[], hasMore = false) => ({ items, page: { nextCursor: hasMore ? 'next' : null, hasMore } });
const offset = <T>(items: T[], total = items.length) => ({ items, page: 1, pageSize: 100, total });

const FARMERS = { totalFarmers: 12, pendingApplications: 0, activeFarmers: 9, deactivatedFarmers: 3 };
const listing = (id: string, createdAt: string) => ({ id, cropName: 'Carrot', grade: 'GRADE_1', farmerName: 'Ravi', createdAt });

const task = (over: Partial<TaskItemDto> = {}): TaskItemDto => ({
  itemKey: 'ORDER_PACK:1',
  type: 'ORDER_PACK',
  titleKey: 'task.ORDER_PACK',
  refType: 'ORDER',
  refId: '1',
  warehouseId: 'w1',
  createdAt: hoursAgo(3),
  dueOn: null,
  params: { orderNumber: 'ORD-1', customerName: 'Asha', produce: 'Carrot', qtyKg: '12.500' },
  state: 'OPEN',
  ...over,
});

const audit = (over: Partial<AuditLogEntryDto> = {}): AuditLogEntryDto => ({
  id: 'a1',
  actorId: null,
  actorType: 'SYSTEM',
  actorRole: null,
  action: 'farmer.profile_updated',
  entityType: 'farmer',
  entityId: null,
  warehouseId: null,
  outcome: 'ALLOWED',
  before: null,
  after: null,
  changedFields: null,
  correlationId: null,
  ip: null,
  at: hoursAgo(2),
  ...over,
});

function inbox(over: Partial<InboxSources> = {}): InboxSources {
  return {
    transfers: () => of(offset([])),
    promotions: () => of(page([])),
    adjustments: () => of(offset([])),
    applications: () => of(page([])),
    listings: () => of(page([])),
    warehouses: () => of([]),
    ...over,
  };
}

function sources(over: Partial<HomeSources> = {}): HomeSources {
  return {
    farmerSummary: () => of(FARMERS),
    pendingListings: () => of(page([listing('l1', hoursAgo(1))])),
    customerTotal: () => of(40),
    adminTotal: () => of(4),
    staffPage: () => of(page([{}, {}, {}])),
    tasks: () => of([task()]),
    approvals: inbox(),
    activity: () => of([audit()]),
    ...over,
  };
}

const settled = (can: (c: string) => boolean, src: HomeSources): Promise<DashboardHomeFigures> =>
  lastValueFrom(loadHomeFigures(can, src, clock));

describe('dash rules', () => {
  it('keeps a real 0 and dashes everything that is not a count', () => {
    assert.equal(countText(0), '0');
    assert.equal(countText(12), '12');
    for (const bad of [null, undefined, -1, 1.5, Number.NaN, '3']) assert.equal(countText(bad), '—');
  });

  it('every KPI is the dash while loading', () => {
    const kpis = homeKpiValues(initialHomeFigures(all));
    assert.equal(Object.keys(kpis).length, 8);
    assert.ok(Object.values(kpis).every((v) => v === '—'));
    assert.equal(isHomeLoading(initialHomeFigures(all)), true);
  });

  it('an ungated caller fires no request and sees the dash', async () => {
    const never = (): never => assert.fail('must not be requested');
    const figures = await settled(() => false, {
      farmerSummary: never, pendingListings: never, customerTotal: never, adminTotal: never, staffPage: never, tasks: never, activity: never,
      approvals: { transfers: never, promotions: never, adjustments: never, applications: never, listings: never, warehouses: never },
    });
    for (const key of ['farmers', 'pendingListings', 'totalCustomers', 'staffAndAdmins', 'workQueue', 'approvals', 'recentActivity'] as const) {
      assert.deepEqual(figures[key], { state: 'ungated', value: null });
    }
    assert.ok(Object.values(homeKpiValues(figures)).every((v) => v === '—'));
    assert.equal(figures.lastUpdatedAt, null);
    assert.equal(isHomeLoading(figures), false);
  });

  it('shows server values once loaded, with a real 0 as "0" and Active Audits always the dash', async () => {
    assert.deepEqual(homeKpiValues(await settled(all, sources())), {
      totalFarmers: '12',
      pendingApplications: '0',
      activeFarmers: '9',
      deactivatedFarmers: '3',
      pendingListings: '1',
      activeAudits: '—',
      totalCustomers: '40',
      staffAndAdmins: '7',
    });
  });
});

describe('loadHomeFigures', () => {
  it('one failing block does not break the others', async () => {
    const figures = await settled(all, sources({ customerTotal: () => fail() }));
    assert.deepEqual(figures.totalCustomers, { state: 'error', value: null });
    assert.equal(homeKpiValues(figures).totalCustomers, '—');
    assert.equal(homeKpiValues(figures).totalFarmers, '12');
    assert.equal(figures.workQueue.state, 'ready');
  });

  it('a source that throws synchronously is only its own error', async () => {
    const figures = await settled(all, sources({ tasks: () => { throw new Error('sync'); } }));
    assert.equal(figures.workQueue.state, 'error');
    assert.equal(figures.recentActivity.state, 'ready');
  });

  it('blocks resolve independently: a slow read stays loading while others are ready', () => {
    const slow = new Subject<number>();
    const seen: DashboardHomeFigures[] = [];
    loadHomeFigures(all, sources({ customerTotal: () => slow }), clock).subscribe((f) => seen.push(f));
    const before = seen.at(-1);
    assert.equal(before?.farmers.state, 'ready');
    assert.equal(before?.totalCustomers.state, 'loading');
    slow.next(5);
    slow.complete();
    assert.deepEqual(seen.at(-1)?.totalCustomers, { state: 'ready', value: 5 });
  });

  it('starts with the loading figures', async () => {
    const [first] = await firstValueFrom(loadHomeFigures(all, sources(), clock).pipe(toArray()));
    assert.deepEqual(first, initialHomeFigures(all));
    assert.deepEqual(first?.farmers, { state: 'loading', value: null });
  });

  it('stamps lastUpdatedAt only when a read succeeded', async () => {
    assert.deepEqual((await settled(all, sources())).lastUpdatedAt, NOW);
    const failed = await settled(all, {
      farmerSummary: fail, pendingListings: fail, customerTotal: fail, adminTotal: fail, staffPage: fail, tasks: fail, activity: fail,
      approvals: inbox({ transfers: fail, promotions: fail, adjustments: fail, applications: fail, listings: fail }),
    });
    assert.equal(failed.lastUpdatedAt, null);
    assert.equal(failed.approvals.state, 'error');
  });

  it('every gate code exists in docs/rbac.json', () => {
    const doc = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as { permissions: { code: string }[] };
    const known = new Set(doc.permissions.map((p) => p.code));
    const codes = Object.values(HOME_CODES);
    assert.equal(codes.length, 6);
    for (const code of codes) assert.ok(known.has(code), code);
  });
});

describe('Pending Listings completeness', () => {
  it('counts only a queue that is wholly loaded', () => {
    assert.equal(countIfComplete(page([])), 0);
    assert.equal(countIfComplete(page([1, 2])), 2);
    assert.equal(countIfComplete(page([1, 2], true)), null);
  });

  it('a queue with more pages is the dash, never the page size', async () => {
    const figures = await settled(all, sources({ pendingListings: () => of(page([listing('l1', hoursAgo(1))], true)) }));
    assert.deepEqual(figures.pendingListings, { state: 'ready', value: null });
    assert.equal(homeKpiValues(figures).pendingListings, '—');
  });
});

describe('Staff & Admins', () => {
  it('needs both counts, never half of the sum', () => {
    assert.equal(staffAndAdminsTotal(4, 3), 7);
    assert.equal(staffAndAdminsTotal(0, 0), 0);
    assert.equal(staffAndAdminsTotal(4, null), null);
    assert.equal(staffAndAdminsTotal(null, 3), null);
  });

  it('is an error when either call fails and stays loading until both answer', async () => {
    assert.equal((await settled(all, sources({ adminTotal: fail }))).staffAndAdmins.state, 'error');
    assert.equal((await settled(all, sources({ staffPage: fail }))).staffAndAdmins.state, 'error');
    let last: DashboardHomeFigures | undefined;
    loadHomeFigures(all, sources({ staffPage: () => NEVER }), clock).subscribe((f) => (last = f));
    assert.equal(last?.staffAndAdmins.state, 'loading');
  });

  it('counts the roster page by page, following the cursor', async () => {
    const cursors: (string | undefined)[] = [];
    const total = await firstValueFrom(
      countActiveStaff((cursor) => {
        cursors.push(cursor);
        return of(cursor === undefined ? page([1, 2], true) : page([3]));
      }),
    );
    assert.equal(total, 3);
    assert.deepEqual(cursors, [undefined, 'next']);
  });

  it('is unknown, not an undercount, for a roster that never ends', async () => {
    let calls = 0;
    assert.equal(await firstValueFrom(countActiveStaff(() => { calls += 1; return of(page([1], true)); })), null);
    assert.equal(calls, 20);
  });
});

describe('hero', () => {
  it('greets by the IST hour: before 12, before 17, then evening', () => {
    // IST = UTC + 05:30.
    assert.equal(greetingText(new Date('2026-12-22T18:30:00Z'), 'Asha'), 'Good morning, Asha'); // 00:00
    assert.equal(greetingText(new Date('2026-12-22T06:29:59Z'), 'Asha'), 'Good morning, Asha'); // 11:59:59
    assert.equal(greetingText(new Date('2026-12-22T06:30:00Z'), 'Asha'), 'Good afternoon, Asha'); // 12:00
    assert.equal(greetingText(new Date('2026-12-22T11:29:59Z'), 'Asha'), 'Good afternoon, Asha'); // 16:59:59
    assert.equal(greetingText(new Date('2026-12-22T11:30:00Z'), 'Asha'), 'Good evening, Asha'); // 17:00
  });

  it('never invents a name', () => {
    assert.equal(greetingText(NOW, '  '), 'Good evening, —');
    assert.equal(greetingText(NOW, null), 'Good evening, —');
  });

  it('shows the last successful read in IST, or the dash', () => {
    assert.equal(lastUpdatedText(NOW), 'Last updated 05:30 PM');
    assert.equal(lastUpdatedText(null), 'Last updated —');
  });
});

describe('header date', () => {
  it('is the IST weekday and day, across the UTC midnight', () => {
    assert.equal(dateStamp(new Date('2026-12-22T12:00:00Z')), 'Tue, 22 Dec 2026 · IST');
    assert.equal(dateStamp(new Date('2026-12-22T18:30:00Z')), 'Wed, 23 Dec 2026 · IST');
  });
});

describe('Approvals nav badge', () => {
  const withTotal = (pendingTotal: number | null): DashboardHomeFigures => ({
    ...initialHomeFigures(all),
    approvals: { state: 'ready', value: { items: [], pendingTotal, partial: pendingTotal === null } },
  });

  it('shows only a known, non-zero total', () => {
    assert.equal(approvalsBadge(withTotal(5)), '5');
    assert.equal(approvalsBadge(withTotal(0)), null);
    assert.equal(approvalsBadge(withTotal(null)), null);
    assert.equal(approvalsBadge(initialHomeFigures(all)), null);
    assert.equal(approvalsBadge(initialHomeFigures(() => false)), null);
  });
});

describe('Work Queue rows', () => {
  it('maps a task as mobile does', () => {
    assert.deepEqual(homeWorkItems([task()], NOW), [
      {
        id: 'ORDER_PACK:1',
        title: 'Pack order',
        subtitle: 'ORD-1 · Asha · Carrot · 12.5 kg · Created 22 Dec 2026',
        time: '3 hours ago',
        at: hoursAgo(3),
        badgeLabel: 'Pending',
        tone: 'warning',
      },
    ]);
  });

  it('marks a past due day Overdue; due today is still Pending', () => {
    const [late, today] = homeWorkItems([task({ dueOn: '2026-12-21' }), task({ dueOn: '2026-12-22' })], NOW);
    assert.equal(late?.badgeLabel, 'Overdue');
    assert.equal(late?.tone, 'danger');
    assert.match(late?.subtitle ?? '', /Created 22 Dec 2026 · Due 21 Dec 2026$/);
    assert.equal(today?.badgeLabel, 'Pending');
  });

  it('labels an unknown type neutrally and keeps at most 3 rows', () => {
    assert.equal(homeWorkItems([task({ type: 'NEW_KIND' as TaskItemDto['type'] })], NOW)[0]?.title, 'Task');
    assert.equal(homeWorkItems([task(), task(), task(), task()], NOW).length, 3);
    assert.deepEqual(homeWorkItems([], NOW), []);
  });
});

describe('Recent Activity rows', () => {
  it('humanizes the action, with the entity and relative time', () => {
    const [row] = homeActivityItems([audit()], NOW);
    assert.equal(row?.title, 'Farmer profile updated');
    assert.equal(row?.subtitle, 'farmer');
    assert.equal(row?.time, '2 hours ago');
    assert.equal(row?.at, hoursAgo(2));
  });

  it('shows a refused outcome and keeps at most 3 rows', () => {
    assert.equal(homeActivityItems([audit({ outcome: 'DENIED' })], NOW)[0]?.title, 'Farmer profile updated (DENIED)');
    assert.equal(homeActivityItems([audit({ action: '' })], NOW)[0]?.title, '—');
    assert.equal(homeActivityItems([audit(), audit(), audit(), audit()], NOW).length, 3);
  });
});

describe('Approvals preview (stand-in for GET /admin/approvals)', () => {
  const transfer = (id: string, createdAt: string) => ({
    id, transferNumber: `T-${id}`, fromWarehouseId: 'w1', toWarehouseId: 'w2', totalValue: '18000.00', createdAt,
  });

  it('merges the kinds newest first, keeps 3 and counts them all', async () => {
    const res = await firstValueFrom(
      loadHomeApprovals(all, inbox({
        transfers: () => of(offset([transfer('t1', hoursAgo(50))])),
        applications: () => of(page([{ id: 'a1', fullName: 'Mani', submittedAt: hoursAgo(5) }])),
        listings: () => of(page([listing('l1', hoursAgo(1)), listing('l2', hoursAgo(30))])),
      }), clock),
    );
    assert.deepEqual(res.items.map((i: { id: string }) => i.id), ['l1', 'a1', 'l2']);
    assert.equal(res.pendingTotal, 4);
    assert.equal(res.partial, false);
    assert.deepEqual(res.items[1], {
      id: 'a1',
      type: 'farmer_application',
      category: 'Farmer Application',
      title: 'Mani',
      subtitle: 'Submitted 22 Dec 2026',
      time: '5 hours ago',
      at: hoursAgo(5),
      badgeLabel: 'Pending Review',
      tone: 'warning',
    });
  });

  it('uses the server total of a paged kind; a cursor list with more pages makes the total unknown', async () => {
    const paged = await firstValueFrom(loadHomeApprovals(all, inbox({ transfers: () => of(offset([transfer('t1', hoursAgo(1))], 150)) }), clock));
    assert.equal(paged.pendingTotal, 150);
    const more = await firstValueFrom(loadHomeApprovals(all, inbox({ listings: () => of(page([listing('l1', hoursAgo(1))], true)) }), clock));
    assert.equal(more.pendingTotal, null);
    assert.equal(more.items.length, 1);
  });

  it('a failed kind keeps the other rows but the total is unknown', async () => {
    const res = await firstValueFrom(loadHomeApprovals(all, inbox({ transfers: fail, listings: () => of(page([listing('l1', hoursAgo(1))])) }), clock));
    assert.equal(res.items.length, 1);
    assert.equal(res.pendingTotal, null);
    assert.equal(res.partial, true);
  });

  it('never reads as "nothing pending" when a kind failed and no row loaded', async () => {
    assert.equal((await settled(all, sources({ approvals: inbox({ transfers: fail }) }))).approvals.state, 'error');
    assert.deepEqual((await settled(all, sources())).approvals, { state: 'ready', value: { items: [], pendingTotal: 0, partial: false } });
  });

  it('is ungated when no kind is permitted, even if warehouse names are', async () => {
    const figures = await settled((c) => c === 'warehouse.all.view', sources());
    assert.equal(figures.approvals.state, 'ungated');
  });
});
