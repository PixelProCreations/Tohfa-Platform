/**
 * Design check Group C tests (No. 51/106, No. 73/107, No. 92, No. 100).
 * TDD: written before fixes so each assertion fails on the unpatched code first.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestRendererJSON } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: vi.fn(() => ({ remove: () => undefined })) },
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Ellipse: 'Ellipse',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

const mocks = vi.hoisted(() => ({
  getMe: vi.fn(),
  getAuditCompliance: vi.fn(),
  listAudits: vi.fn(),
}));

vi.mock('../api/profile', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, getMe: mocks.getMe };
});
vi.mock('../api/audits', async (orig) => {
  const actual = await orig<object>();
  return { ...actual, getAuditCompliance: mocks.getAuditCompliance, listAudits: mocks.listAudits };
});

import en from '../i18n/en.json';
import { AuditManagementScreen } from '../screens/audits/AuditManagementScreen';
import { AboutScreen } from '../screens/warehouse/profile-settings/AboutScreen';
import { SecurityScreen } from '../screens/warehouse/profile-settings/SecurityScreen';
import { UserProfileScreen } from '../screens/warehouse/profile-settings/UserProfileScreen';
import { makeCan } from '../permissions/can';

function collectText(node: ReactTestRendererJSON | ReactTestRendererJSON[] | string | null): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return (node.children ?? []).map((c) => collectText(c as ReactTestRendererJSON | string)).join(' ');
}

async function mount(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(React.createElement(QueryClientProvider, { client }, element));
  });
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return tree;
}

const noop = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getAuditCompliance.mockResolvedValue({ counts: undefined, fiscalYear: '2026-27' });
  mocks.listAudits.mockResolvedValue({ items: [], page: { nextCursor: null, hasMore: false } });
});

describe('Design check No. 51, 106: AuditManagementScreen subtitle reflects real role and zone', () => {
  it('Design check No. 51: Super Admin sees Super Admin (not TOHFA Admin) in Audit Management subtitle', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u1', fullName: 'Suresh', userType: 'admin', roles: [{ code: 'SUPER_ADMIN' }] });
    const tree = await mount(<AuditManagementScreen can={makeCan(['audit.view'])} onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Super Admin');
    expect(text).not.toContain('TOHFA Admin');
  });

  it('Design check No. 106: Farmer Admin sees Farmer Admin and its real zone (not TOHFA Admin · All zones)', async () => {
    mocks.getMe.mockResolvedValue({
      id: 'u2',
      fullName: 'Meena',
      userType: 'admin',
      roles: [{ code: 'FARMER_ADMIN', zoneId: 'z1', zoneName: 'Kotagiri' }],
    });
    const tree = await mount(<AuditManagementScreen can={makeCan(['audit.view'])} onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Farmer Admin');
    expect(text).toContain('Kotagiri');
    expect(text).not.toContain('TOHFA Admin');
    expect(text).not.toContain('All zones');
  });
});

describe('Design check No. 73, 107: AboutScreen & SecurityScreen show real role/scope and neutral 2FA text', () => {
  it('Design check No. 73: AboutScreen shows Super Admin (not Main Warehouse Admin), covering all warehouses', async () => {
    mocks.getMe.mockResolvedValue({ id: 'u1', fullName: 'Suresh', userType: 'admin', roles: [{ code: 'SUPER_ADMIN' }] });
    const tree = await mount(<AboutScreen scope={{ warehouseId: undefined }} can={makeCan([])} onBack={noop} />);
    const text = collectText(tree.toJSON());
    expect(text).toContain('Super Admin');
    expect(text).not.toContain('Main Warehouse Admin');
    expect(text).toContain('All Warehouses');
  });

  it('Design check No. 107: AboutScreen shows Farmer Admin and zone; SecurityScreen 2FA text is role-neutral', async () => {
    mocks.getMe.mockResolvedValue({
      id: 'u2',
      fullName: 'Meena',
      userType: 'admin',
      roles: [{ code: 'FARMER_ADMIN', zoneId: 'z1', zoneName: 'Coonoor' }],
    });
    const aboutTree = await mount(<AboutScreen scope={{ warehouseId: undefined }} can={makeCan([])} onBack={noop} />);
    const aboutText = collectText(aboutTree.toJSON());
    expect(aboutText).toContain('Farmer Admin');
    expect(aboutText).toContain('Coonoor');
    expect(aboutText).not.toContain('Main Warehouse Admin');

    const secTree = await mount(<SecurityScreen scope={{ warehouseId: undefined }} can={makeCan([])} onBack={noop} />);
    const secText = collectText(secTree.toJSON());
    expect(secText).not.toContain('Main Warehouse Admin');
    expect(secText).not.toContain('Sub Warehouse Admin');
  });
});

describe('Design check No. 92: No internal developer/module notes in admin en.json', () => {
  it('Design check No. 92: stockNote and permissionNote use plain user wording', () => {
    expect(en['profile.warehouse.stockNote']).not.toMatch(/Module 3|SWA/);
    expect(en['finance.hub.permissionNote']).not.toContain('an action you are not granted is hidden');
  });
});

describe('Design check No. 100: UserProfileScreen removes developer scope note', () => {
  it('Design check No. 100: Main WH profile does not render No Change Role / Promote Admin note', async () => {
    const tree = await mount(
      <UserProfileScreen
        scope={{ warehouseId: undefined }}
        can={makeCan([])}
        onBack={noop}
        profile={{
          fullName: 'Raj',
          roleLabel: 'Main Warehouse Admin',
          warehouseLabel: 'All Warehouses',
          mobileNumber: '+919000000001',
          email: 'raj@example.com',
          status: 'Active',
          statusTone: 'success',
          createdDate: '1 Dec 2026',
          lastLogin: '29 Dec 2026',
          preferredLocale: 'en',
        }}
      />,
    );
    const text = collectText(tree.toJSON());
    expect(text).not.toContain('No Change Role, Change Warehouse, Change Permissions, or Promote Admin here.');
  });
});
