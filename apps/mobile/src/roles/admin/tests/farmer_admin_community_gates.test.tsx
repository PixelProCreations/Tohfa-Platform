/**
 * Community & Knowledge as a Farmer Admin (docs/rbac.json: moderates
 * communities, holds neither learning.admin.manage nor
 * announcement.system_wide.create). A control that only leads to a write the
 * server refuses is not offered; what the role may do stays.
 */
import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg', Circle: 'Circle', ClipPath: 'ClipPath', Defs: 'Defs', G: 'G', Line: 'Line', Path: 'Path', Polyline: 'Polyline', Polygon: 'Polygon', Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  buildThemeForRole: () => ({}),
  EmptyState: 'EmptyState',
  SkeletonScreen: 'SkeletonScreen',
  ThemeProvider: 'ThemeProvider',
}));

const h = vi.hoisted(() => {
  const list = (items: unknown[] = []) => () => ({
    items, total: items.length, allPagesLoaded: true, loadMore: () => undefined, hasMore: false, isLoading: false,
    error: null, refresh: () => undefined, isRefreshing: false, firstPage: undefined,
  });
  const query = (data?: unknown) => () => ({ data, isPending: false, isLoading: false, error: null, refetch: () => undefined });
  const mutation = () => ({ mutate: () => undefined, mutateAsync: async () => undefined, isPending: false, error: null, reset: () => undefined });
  const community = {
    id: 'c1', name: 'Live Community', category: 'x', isArchived: false, groupCount: 1, memberCount: 1,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  };
  return { list, query, mutation, community };
});
vi.mock('../api/communitiesHooks', () => ({
  useCommunities: h.list([h.community]),
  useCommunity: h.query(h.community),
  useCommunityMembers: h.list(),
  useCommunityGroups: h.list(),
  useArchiveCommunity: h.mutation,
}));
vi.mock('../api/learningHooks', () => ({
  useLearningArticles: h.list(), useLearningGroups: h.list(), useLearningTrainings: h.list(), useLearningVideos: h.list(),
  useLearningArticle: h.query(), useUpdateLearningArticle: h.mutation,
}));
vi.mock('../api/qaHooks', () => ({ useAdminQaQuestions: h.list() }));

import { CommunityKnowledgeHomeScreen } from '../screens/community/CommunityKnowledgeHomeScreen';
import { GroupsListScreen } from '../screens/community/GroupsListScreen';
import { ArticleDetailsScreen } from '../screens/community/ArticleDetailsScreen';
import { CommunitiesListScreen } from '../screens/community/CommunitiesListScreen';
import { CommunityDetailsScreen } from '../screens/community/CommunityDetailsScreen';
import { OverviewDashboardCard } from '../components';
import { makeCan } from '../permissions/can';

const RBAC = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../../docs/rbac.json'), 'utf8')) as {
  permissions: { code: string; grants: Record<string, string> }[];
};
const canOf = (role: string) => makeCan(RBAC.permissions.filter((p) => (p.grants[role] ?? 'none') !== 'none').map((p) => p.code));
const FA = canOf('FARMER_ADMIN');
const SA = canOf('SUPER_ADMIN');
const noop = () => undefined;

function mount(el: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  return tree;
}
const labelled = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label).length;
const textOf = (node: unknown): string =>
  Array.isArray(node) ? node.map(textOf).join('\n') : typeof node === 'string' ? node : node ? textOf((node as { children?: unknown }).children) : '';

describe('Community & Knowledge: controls the server would refuse a Farmer Admin', () => {
  it('home: no "Create content", and the Announcements tile opens no form', () => {
    const el = (can: typeof FA) => (
      <CommunityKnowledgeHomeScreen onBack={noop} can={can} onNavigateCreateContent={noop} onNavigateAllCommunities={noop} />
    );
    const tile = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(OverviewDashboardCard).find((c) => c.props.title === 'Announcements');
    const fa = mount(el(FA));
    expect(labelled(fa, 'Create content')).toBe(0);
    expect(tile(fa)?.props.onPress).toBeUndefined();
    const sa = mount(el(SA));
    expect(labelled(sa, 'Create content')).toBe(1);
    expect(tile(sa)?.props.onPress).toBeTypeOf('function');
  });

  it('groups: no "Create group"', () => {
    const el = (can: typeof FA) => <GroupsListScreen onBack={noop} can={can} onNavigateCreateGroup={noop} />;
    expect(labelled(mount(el(FA)), 'Create group')).toBe(0);
    expect(labelled(mount(el(SA)), 'Create group')).toBe(1);
  });

  it('article details: no "Edit article"', () => {
    const el = (can: typeof FA) => <ArticleDetailsScreen onBack={noop} can={can} articleId="a1" />;
    expect(labelled(mount(el(FA)), 'Edit article')).toBe(0);
    expect(labelled(mount(el(SA)), 'Edit article')).toBe(1);
  });

  it('communities: "Create post" goes, "Edit community" stays (community.group.moderate)', () => {
    const el = (can: typeof FA) => <CommunitiesListScreen onBack={noop} can={can} />;
    const fa = textOf(mount(el(FA)).toJSON());
    expect(fa).toContain('Live Community');
    expect(fa).toContain('Edit community');
    expect(fa).not.toContain('Create post');
    expect(textOf(mount(el(SA)).toJSON())).toContain('Create post');
  });

  it('community details: "Create post" goes, "Edit Community" stays', () => {
    const el = (can: typeof FA) => <CommunityDetailsScreen onBack={noop} can={can} role="ADMIN" communityId="c1" />;
    const fa = textOf(mount(el(FA)).toJSON());
    expect(fa).toContain('Edit Community');
    expect(fa).not.toContain('Create post');
    expect(textOf(mount(el(SA)).toJSON())).toContain('Create post');
  });
});
