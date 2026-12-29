/**
 * Review 23 Dec 2026, C4, C5, C6 and C8: screens that said something was done,
 * or showed fixed values, now show what the server holds and nothing else.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));

import { makeCan } from '../permissions/can';
import { AdminComplianceTiersScreen } from '../screens/certifications/AdminComplianceTiersScreen';
import { InputsPestManagementFlow } from '../screens/inputs/InputsPestManagementFlow';
import { ReportBuilderScreen } from '../screens/reports/ReportBuilderScreen';
import { WalletAttentionScreen } from '../screens/warehouse/wallet-cashtopup';
import { alerts, hardwareBack, pressId, pressText } from './r14_mocks';
import { allText, byId, mount } from './w1_harness';

const PAGE = { nextCursor: null, hasMore: false };
let routes: Record<string, unknown> = {};
const paths = () => http.request.mock.calls.map((c) => String(c[0]));
beforeEach(() => {
  alerts.length = 0;
  routes = {};
  http.request.mockReset();
  http.request.mockImplementation(async (path: string) => {
    const hit = Object.keys(routes).sort((a, b) => b.length - a.length).find((k) => path.includes(k));
    if (hit === undefined) throw new Error(`unexpected ${path}`);
    return routes[hit];
  });
});

describe('C4: wallet attention', () => {
  const wallet = (flags: string[]) => ({
    walletId: 'w1', ownerType: 'CUSTOMER', customerId: 'c1', farmerId: null, ownerName: 'Priya', balance: '-20.00', status: 'ACTIVE', flags, recentTxnCount: 3,
  });
  const open = (onOpenDailyCash?: () => void) =>
    mount(
      <WalletAttentionScreen
        scope={{ warehouseId: undefined } as never}
        can={makeCan(['wallet.cash_topup.process', 'wallet.cash_topup.fiscal_tag'])}
        onBack={() => undefined}
        onOpenDailyCash={onOpenDailyCash}
      />,
    );
  it('shows the flagged wallet and offers no action that does nothing', async () => {
    routes['/admin/wallets/flagged'] = { items: [wallet(['NEGATIVE_BALANCE', 'FROZEN', 'UNUSUAL_ACTIVITY'])], page: PAGE };
    const text = allText(await open(() => undefined));
    expect(text).toContain('Wallet Balance Below Zero');
    expect(text).toContain('Priya');
    expect(text).not.toMatch(/Acknowledge|Mark Cash Verified|Retry|submitted|Fiscal Tag/);
    expect(alerts).toEqual([]);
  });
  it('a pending reconciliation opens the daily cash summary, only when the host can', async () => {
    routes['/admin/wallets/flagged'] = { items: [wallet(['PENDING_RECONCILIATION'])], page: PAGE };
    const go = vi.fn();
    await pressText(await open(go), 'Open Daily Cash Summary');
    expect(go).toHaveBeenCalledTimes(1);
    expect(allText(await open())).not.toContain('Open Daily Cash Summary');
  });
});

describe('C5: report builder', () => {
  it('has no Save Template button, because nothing stores a template', async () => {
    const text = allText(await mount(<ReportBuilderScreen onBack={() => undefined} />));
    expect(text).toContain('Add Field');
    expect(text).not.toContain('Save Template');
  });
});

describe('C6: compliance tiers', () => {
  it('shows the configured bands and the real farmer counts', async () => {
    routes['/admin/reports/compliance-tiers'] = {
      effectiveFrom: '2026-10-01', warehouseId: null, zoneId: null, totalFarmers: 8, unratedCount: 3,
      tiers: [
        { tierCode: 'POOR', label: 'Poor', minScore: '0.00', maxScore: '42.50', farmerCount: 1 },
        { tierCode: 'EXCELLENT', label: 'Excellent', minScore: '88.00', maxScore: null, farmerCount: 4 },
      ],
    };
    const text = allText(await mount(<AdminComplianceTiersScreen can={makeCan(['farmer.profile.view_all'])} onBack={() => undefined} />));
    const lines = text.split('\n');
    expect(lines.indexOf('Excellent')).toBeLessThan(lines.indexOf('Poor'));
    for (const s of ['88 and above', '0 to below 42.5', '50%']) expect(text, s).toContain(s);
    expect(lines).toContain('4');
    expect(text).not.toMatch(/750|700|650/);
  });
  it('without the permission it asks nothing and shows dashes', async () => {
    const text = allText(await mount(<AdminComplianceTiersScreen can={makeCan([])} onBack={() => undefined} />));
    expect(paths()).toEqual([]);
    expect(text).not.toMatch(/750|700|650/);
    expect(text).toContain('—');
  });
});

describe('C8: farmer pest incidents', () => {
  const ID = '99999999-9999-4999-8999-999999999999';
  const incident = {
    id: ID, plotId: 'p', farmCropId: null, pestLibraryId: null, pestName: 'Aphid', scientificName: 'Aphidoidea', cropLabel: 'Bean', severity: 'High',
    status: 'Recurring', detectedOn: '2026-12-20', notes: 'Leaves curling', photoUploadId: null, resolvedAt: null, resolutionEffective: null,
    createdAt: '2026-12-20T06:00:00Z', updatedAt: null, farmId: 'f', farmName: 'Green Slope', plotName: 'Plot 7', farmerId: 'fa', tohfaFarmerId: 'TF-12',
    farmerName: 'Selvi R', zoneId: null, zoneName: 'Kotagiri', adminRecommendedTreatment: null, adminReviewNote: null, reviewedBy: null, reviewedAt: null,
  };
  const can = makeCan(['farmer.pest.review']);
  beforeEach(() => {
    routes['/admin/pest-incidents'] = { items: [incident], summary: { total: 1, ongoing: 0, recurring: 1, resolved: 0 }, page: PAGE };
    routes[`/admin/pest-incidents/${ID}`] = {
      ...incident,
      treatmentLogs: [{ id: 't', plotId: 'p', pestName: 'Aphid', category: 'Pest', severity: 'High', treatment: 'Neem spray', appliedOn: '2026-12-21', createdAt: '2026-12-21T06:00:00Z' }],
      reminders: [],
    };
  });
  it('lists the reported incidents, opens one with its own details, and Android back returns', async () => {
    const tree = await mount(<InputsPestManagementFlow can={can} onBack={() => undefined} initialScreen="pest_incidents" />);
    const list = allText(tree);
    for (const s of ['Selvi R', 'Aphid', 'Bean', 'Plot 7', 'Recurring']) expect(list, s).toContain(s);
    expect(list).not.toMatch(/not available|Coonoor|photos/);
    await pressId(tree, `pestIncidents.row.${ID}`);
    const detail = allText(tree);
    for (const s of ['High', 'Leaves curling', 'Neem spray', 'Green Slope']) expect(detail, s).toContain(s);
    expect(detail).not.toContain('Medium');
    expect(await hardwareBack()).toBe(true);
    expect(byId(tree, `pestIncidents.row.${ID}`).length).toBeGreaterThan(0);
  });
  it('sends the severity and status filters to the server', async () => {
    const tree = await mount(<InputsPestManagementFlow can={can} onBack={() => undefined} initialScreen="pest_incidents" />);
    await pressId(tree, 'pestIncidents.filters');
    await pressId(tree, 'pestIncidents.severity.High');
    await pressId(tree, 'pestIncidents.status.Recurring');
    const last = paths().pop()!;
    expect(last).toContain('severity=High');
    expect(last).toContain('status=Recurring');
  });
  it('an empty list says so, and without the permission nothing is asked', async () => {
    routes['/admin/pest-incidents'] = { items: [], summary: { total: 0, ongoing: 0, recurring: 0, resolved: 0 }, page: PAGE };
    expect(allText(await mount(<InputsPestManagementFlow can={can} onBack={() => undefined} initialScreen="pest_incidents" />))).toContain('No pest incidents');
    http.request.mockClear();
    await mount(<InputsPestManagementFlow can={makeCan([])} onBack={() => undefined} initialScreen="pest_incidents" />);
    expect(paths().filter((p) => p.includes('pest-incidents'))).toEqual([]);
  });
});
