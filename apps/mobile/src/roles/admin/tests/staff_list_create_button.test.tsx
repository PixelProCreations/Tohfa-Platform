/**
 * Staff list "Create Account" button (PR #206 review).
 *
 * The button was gated on can('staff.account.create'), a code that does not
 * exist in docs/rbac.json, so it never rendered for anyone. It now follows the
 * route it opens (StaffFlow's CreateStaffAccount, mappers.canOpenCreateStaffAccount):
 * admin.staff.manage (a staff record, POST /admin/warehouse-staff) or any
 * admin.<role>.create (a login, POST /admin/accounts).
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));
// The screen frame: render the footer and the body, nothing else.
vi.mock('../screens/warehouse/wallet-cashtopup/WalletParts', () => ({
  WalletScreen: ({ children, footer }: { children?: React.ReactNode; footer?: React.ReactNode }) =>
    React.createElement('View', null, children, footer),
  CalendarIcon: 'CalendarIcon',
  EmptyState: 'EmptyState',
  SearchBar: 'SearchBar',
  WalletButton: 'WalletButton',
  walletLayout: {},
}));
const emptyList = { items: [], isLoading: false, error: null, hasMore: false, refresh: vi.fn(), loadMore: vi.fn() };
vi.mock('../screens/warehouse/staff-attendance/useStaffData', () => ({
  useStaffWarehouses: () => ({ options: [], isLoading: false, error: null, refresh: vi.fn(), nameOf: () => undefined }),
  useStaffList: () => emptyList,
  useAdminAccountsDirectory: () => ({ ...emptyList, firstPage: undefined }),
}));

import { StaffListScreen } from '../screens/warehouse/staff-attendance/StaffListScreen';
import { makeCan } from '../permissions/can';
import { t } from '../i18n';

function createButtons(codes: string[], withHandler = true) {
  const onCreateAccount = withHandler ? vi.fn() : undefined;
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <StaffListScreen
        scope={{ warehouseId: undefined } as never}
        can={makeCan(codes)}
        onBack={vi.fn()}
        onCreateAccount={onCreateAccount}
      />,
    );
  });
  return tree.root.findAll(
    (n) => String(n.type) === 'TouchableOpacity' && n.props['accessibilityLabel'] === t('staffList.createAccount'),
  );
}

describe('StaffListScreen Create Account button follows real docs/rbac.json codes', () => {
  it('BR-83: shows for an admin holding admin.staff.manage', () => {
    expect(createButtons(['admin.staff.list_view', 'admin.staff.manage'])).toHaveLength(1);
  });

  it('BR-28: shows for an admin holding a login create code only', () => {
    expect(createButtons(['admin.staff.list_view', 'admin.tohfa_admin.create'])).toHaveLength(1);
  });

  it('hides without admin.staff.manage or any admin.<role>.create', () => {
    expect(createButtons(['admin.staff.list_view'])).toHaveLength(0);
  });

  it('hides when the host passes no onCreateAccount', () => {
    expect(createButtons(['admin.staff.list_view', 'admin.staff.manage'], false)).toHaveLength(0);
  });
});
