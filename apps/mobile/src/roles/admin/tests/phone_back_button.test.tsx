/**
 * Android Back in the admin app (phone test Nos. 6, 7, 26, 50, 101): Back does
 * what the open page's own arrow does. It never closes the app from inside a
 * module, and a page that steps back inside itself goes first.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const h = vi.hoisted(() => ({ listeners: [] as (() => boolean)[] }));
vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_e: string, fn: () => boolean) => {
      h.listeners.push(fn);
      return { remove: () => void h.listeners.splice(h.listeners.indexOf(fn), 1) };
    },
  },
}));

import { BackPage, HardwareBack } from '../screens/warehouse/BackPage';
import { useFlowBack } from '../screens/warehouse/useFlowBack';
import { mainShellBack } from '../screens/dashboard/mainShellBack';

/** What Android does: newest listener first, until one handles it; false closes the app. */
const press = (): boolean => {
  let handled = false;
  act(() => {
    handled = [...h.listeners].reverse().some((fn) => fn());
  });
  return handled;
};
const render = (element: React.ReactElement) => {
  act(() => void renderer.create(element));
};

beforeEach(() => {
  h.listeners.length = 0;
});

describe('BackPage', () => {
  it('phone Back calls the page arrow of the page shown now', () => {
    const Page = (_p: { onBack: () => void }) => null;
    const Other = (_p: { onBack: () => void }) => null;
    const Shell = () => {
      const [page, setPage] = React.useState<'deep' | 'list' | null>('deep');
      if (page === 'deep') return <BackPage><Page onBack={() => setPage('list')} /></BackPage>;
      if (page === 'list') return <BackPage><Other onBack={() => setPage(null)} /></BackPage>;
      return null;
    };
    render(<Shell />);
    expect(press()).toBe(true);
    expect(press()).toBe(true);
    expect(press()).toBe(false);
  });

  it('a flow steps back inside itself first, from its very first render', () => {
    const leave = vi.fn();
    const Flow = (_p: { onBack: () => void }) => {
      const [depth, setDepth] = React.useState(1);
      useFlowBack(() => {
        if (depth === 0) return false;
        setDepth(depth - 1);
        return true;
      });
      return null;
    };
    render(<BackPage><Flow onBack={leave} /></BackPage>);
    expect(press()).toBe(true);
    expect(leave).not.toHaveBeenCalled();
    expect(press()).toBe(true);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('HardwareBack lets the press through when nothing is open', () => {
    render(<HardwareBack onBack={() => false} />);
    expect(press()).toBe(false);
  });
});

describe('Main Warehouse shell', () => {
  const at = (activeTab: string, over: object = {}) =>
    mainShellBack({ activeTab, subViewOpen: false, morePageOpen: false, receivingSubViewOpen: false, ...over });
  it('closes the open page, then goes Home, then lets Android close the app', () => {
    expect(at('More', { subViewOpen: true })).toBe('closeSubView');
    expect(at('More', { morePageOpen: true })).toBe('closeMorePage');
    expect(at('Receiving', { receivingSubViewOpen: true })).toBe('receivingDashboard');
    for (const tab of ['More', 'Receiving', 'Inventory']) expect(at(tab)).toBe('home');
    expect(at('Home')).toBeNull();
  });
});

describe('every page the shells open answers Back', () => {
  const src = (f: string) => readFileSync(new URL(`../screens/${f}`, import.meta.url), 'utf8');
  it.each([
    ['dashboard/SuperAdminDashboardScreen.tsx', 'if (activeSubScreen ==='],
    ['dashboard/SubWarehouseAdminDashboardScreen.tsx', 'if (showFarmersFlow &&'],
    ['warehouse/dashboard-home-more/MoreScreen.tsx', 'if (showWarehouseProfileScreen)'],
  ])('%s: no page with an arrow is left outside BackPage', (file, start) => {
    const lines = src(file).split('\n');
    const from = lines.findIndex((l) => l.includes(start));
    expect(from).toBeGreaterThan(0);
    const bare: string[] = [];
    let end = '';
    for (let i = from; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (end !== '') {
        if (line === end) end = '';
        continue;
      }
      const open = /^(\s*)<BackPage>/.exec(line);
      if (open && !line.includes('</BackPage>')) end = `${open[1]}</BackPage>`;
      else if (/\bonBack=/.test(line) && !line.includes('<BackPage>')) bare.push(`${i + 1}: ${line.trim()}`);
    }
    expect(bare).toEqual([]);
  });

  it('a Sub Warehouse page opened outside the shell returns to the tab it came from (No. 7)', () => {
    const app = src('../../farmer/App.tsx');
    expect(src('dashboard/SubWarehouseAdminDashboardScreen.tsx')).toContain('onNavigateOut(screen, params, activeTab)');
    expect(app).toContain('withNewestEntryParams(prev, screen, { ...params, initialTab: fromTab })');
    expect(app.match(/onNavigate=\{navigateFromSubShell\}/g)).toHaveLength(2);
  });

  it('Main Warehouse, pricing, system settings, wallet deduction and announcements handle Back', () => {
    expect(src('dashboard/MainWarehouseAdminDashboardScreen.tsx')).toContain('<HardwareBack onBack={onPhoneBack} />');
    expect(src('pricing/PricingFlow.tsx')).toContain('<BackPage>{renderScreen()}</BackPage>');
    expect(src('dashboard/SystemSettingsFlow.tsx')).toContain('<BackPage>{renderScreen()}</BackPage>');
    expect(src('finance/WalletDeductionFlow.tsx')).toContain('useFlowBack(');
    expect(src('reports/AnnouncementsScreen.tsx')).toContain('useFlowBack(');
  });
});
