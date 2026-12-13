/**
 * BR-270 — farmer Communities in the Learning Hub (read-only).
 * - Tab bar: a "Communities" tab right before "Groups"; the other tabs keep their order.
 * - Communities tab: cards with counts, Joined badge, client-side name search,
 *   empty state, error + retry.
 * - Community detail: its groups as the shared group card; tapping one opens the
 *   existing group detail flow; 404 shows a not-found state with a back action.
 * - "Part of <community>" on group cards and the group detail header, only when
 *   communityName is non-null; tapping it opens that community.
 * - Routes: CommunityDetail route and the GroupDetail → CommunityDetail link.
 * - i18n: every new key exists in en and ta.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  FlatList: 'FlatList',
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openURL: vi.fn(() => Promise.resolve()) },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Rect: 'Rect',
  G: 'G',
  Line: 'Line',
  Polyline: 'Polyline',
  Ellipse: 'Ellipse',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  ModalSafeArea: 'ModalSafeArea',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Skeleton: 'Skeleton',
  Icon: 'Icon',
  appAlert: vi.fn(),
}));

const learningApi = vi.hoisted(() => ({
  listCommunities: vi.fn(),
  getCommunity: vi.fn(),
  getGroup: vi.fn(),
  joinGroup: vi.fn(),
  leaveGroup: vi.fn(),
  listGroups: vi.fn(),
  listArticles: vi.fn(),
  getArticle: vi.fn(),
  listVideos: vi.fn(),
  listTrainings: vi.fn(),
  enrollTraining: vi.fn(),
  unenrollTraining: vi.fn(),
  listGroupPosts: vi.fn(),
  createGroupPost: vi.fn(),
  deleteGroupPost: vi.fn(),
  listGroupPostComments: vi.fn(),
  createGroupPostComment: vi.fn(),
}));

vi.mock('../api/learning', () => learningApi);
vi.mock('../native/documentPicker', () => ({
  default: { pickSingle: vi.fn(), isCancel: vi.fn(() => false), types: { images: 'images/*', pdf: 'application/pdf' } },
}));
vi.mock('../api/registration', () => ({ signUpload: vi.fn() }));
vi.mock('../api/uploader', () => ({ uploadWithResume: vi.fn() }));

import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';
import { TABS } from '../screens/learning/learningHub/constants';
import { TabBar } from '../screens/learning/learningHub/TabBar';
import { CommunitiesTab } from '../screens/learning/learningHub/CommunitiesTab';
import { GroupsTab } from '../screens/learning/learningHub/GroupsTab';
import { CommunityDetailScreen } from '../screens/learning/CommunityDetailScreen';
import { GroupDetailScreen } from '../screens/learning/GroupDetailScreen';
import { LearningHubScreen } from '../screens/learning/LearningHubScreen';
import type { GroupItem } from '../screens/learning/GroupsScreen';
import { renderLearningRoute } from '../routes/learningRoutes';
import type { FarmerRouteContext } from '../routes/types';

// ── helpers ─────────────────────────────────────────────────────────────────

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function texts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props['testID'] === id);
}

function byType(tree: renderer.ReactTestRenderer, type: string): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === type);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

function groupDto(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'grp-1',
    name: 'Tea Pluckers',
    description: 'Shared tips',
    category: 'general',
    memberCount: 9,
    isJoined: false,
    isArchived: false,
    communityId: 'com-1',
    communityName: 'Nilgiri Tea',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  };
}

const COMMUNITIES = [
  { id: 'com-1', name: 'Nilgiri Tea', description: 'Tea growers of the hills', groupCount: 3, memberCount: 12, isMember: true },
  { id: 'com-2', name: 'Spice Farmers', description: null, groupCount: 1, memberCount: 4, isMember: false },
];

const en = farmerEn as Record<string, string>;
const ta = farmerTa as Record<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  learningApi.listCommunities.mockResolvedValue({ items: COMMUNITIES, total: 2, page: 1, limit: 100 });
  learningApi.listGroups.mockResolvedValue({ items: [], total: 0 });
  learningApi.listVideos.mockResolvedValue({ items: [], total: 0 });
  learningApi.listTrainings.mockResolvedValue({ items: [], total: 0 });
  learningApi.listArticles.mockResolvedValue({ items: [], total: 0 });
  learningApi.listGroupPosts.mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 });
});

// ── tab bar ─────────────────────────────────────────────────────────────────

describe('Learning Hub tab bar', () => {
  it('BR-270: has Communities right before Groups and keeps every other tab in order', () => {
    expect(TABS).toEqual(['Videos', 'Blog', 'Communities', 'Groups', 'Trainings']);
  });

  it('BR-270: renders the five labels in order and reports a Communities tap', async () => {
    const onChange = vi.fn();
    const tree = await render(<TabBar activeTab="Videos" onChange={onChange} />);
    expect(texts(tree)).toEqual([
      en['farmer.learningHub.tab.videos'],
      en['farmer.learningHub.tab.blog'],
      en['farmer.learningHub.tab.communities'],
      en['farmer.learningHub.tab.groups'],
      en['farmer.learningHub.tab.trainings'],
    ]);
    const tabs = byType(tree, 'TouchableOpacity');
    act(() => {
      (tabs[2]!.props['onPress'] as () => void)();
    });
    expect(onChange).toHaveBeenCalledWith('Communities');
  });
});

// ── communities tab ─────────────────────────────────────────────────────────

describe('Communities tab', () => {
  it('BR-270: lists communities with description, "N members · M groups" and a Joined badge only when isMember', async () => {
    const tree = await render(<CommunitiesTab query="" onOpen={vi.fn()} />);
    expect(learningApi.listCommunities).toHaveBeenCalledWith({ page: 1, limit: 100 }, expect.anything());
    const all = texts(tree);
    expect(all).toContain('Nilgiri Tea');
    expect(all).toContain('Spice Farmers');
    expect(all).toContain('Tea growers of the hills');
    expect(all).toContain('12 members · 3 groups');
    expect(all).toContain('4 members · 1 groups');
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(2);
    expect(byTestId(tree, 'learningHub.communityJoinedBadge')).toHaveLength(1);
    const descriptions = byTestId(tree, 'learningHub.communityDescription');
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0]!.props['numberOfLines']).toBe(2);
  });

  it('BR-270: opens a community when its card is tapped', async () => {
    const onOpen = vi.fn();
    const tree = await render(<CommunitiesTab query="" onOpen={onOpen} />);
    act(() => {
      (byTestId(tree, 'learningHub.communityCard')[1]!.props['onPress'] as () => void)();
    });
    expect(onOpen).toHaveBeenCalledWith(COMMUNITIES[1]);
  });

  it('filters by name on the client as the farmer types', async () => {
    let tree = await render(<CommunitiesTab query="spice" onOpen={vi.fn()} />);
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(1);
    expect(texts(tree)).toContain('Spice Farmers');
    expect(texts(tree)).not.toContain('Nilgiri Tea');
    tree.unmount();
    tree = await render(<CommunitiesTab query="zzz" onOpen={vi.fn()} />);
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(0);
    const empty = byType(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(empty[0]!.props['title']).toBe(en['farmer.learningHub.communities.noMatchTitle']);
  });

  it('shows "No communities yet" when the server has none', async () => {
    learningApi.listCommunities.mockResolvedValueOnce({ items: [], total: 0, page: 1, limit: 100 });
    const tree = await render(<CommunitiesTab query="" onOpen={vi.fn()} />);
    const empty = byType(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(empty[0]!.props['title']).toBe('No communities yet');
  });

  it('shows a loading indicator while the list is in flight', async () => {
    learningApi.listCommunities.mockReturnValueOnce(new Promise(() => undefined));
    const tree = await render(<CommunitiesTab query="" onOpen={vi.fn()} />);
    expect(byType(tree, 'ActivityIndicator')).toHaveLength(1);
  });

  it('shows an error with Retry, and Retry reloads the list', async () => {
    learningApi.listCommunities.mockRejectedValueOnce(new Error('boom'));
    const tree = await render(<CommunitiesTab query="" onOpen={vi.fn()} />);
    const err = byType(tree, 'ErrorState');
    expect(err).toHaveLength(1);
    expect(err[0]!.props['title']).toBe(en['farmer.learningHub.communities.errorTitle']);
    expect(err[0]!.props['retryTitle']).toBe(en['farmer.learningHub.communities.retry']);
    await act(async () => {
      (err[0]!.props['onRetry'] as () => void)();
    });
    await flush();
    expect(learningApi.listCommunities).toHaveBeenCalledTimes(2);
    expect(byType(tree, 'ErrorState')).toHaveLength(0);
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(2);
  });

  it('LearningHubScreen renders the Communities tab when it is chosen', async () => {
    const tree = await render(<LearningHubScreen onBack={vi.fn()} />);
    expect(learningApi.listCommunities).not.toHaveBeenCalled();
    const tabs = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props['accessibilityRole'] === 'tab',
    );
    await act(async () => {
      (tabs[2]!.props['onPress'] as () => void)();
    });
    await flush();
    expect(learningApi.listCommunities).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(2);
  });

  it('LearningHubScreen opens on the tab it is given and reports tab changes', async () => {
    const onTabChange = vi.fn();
    const tree = await render(
      <LearningHubScreen onBack={vi.fn()} initialTab="Communities" onTabChange={onTabChange} />,
    );
    expect(byTestId(tree, 'learningHub.communityCard')).toHaveLength(2);
    const tabs = tree.root.findAll(
      (n) => (n.type as unknown) === 'TouchableOpacity' && n.props['accessibilityRole'] === 'tab',
    );
    act(() => {
      (tabs[3]!.props['onPress'] as () => void)();
    });
    expect(onTabChange).toHaveBeenCalledWith('Groups');
  });
});

// ── community detail ────────────────────────────────────────────────────────

describe('Community detail screen', () => {
  const DETAIL = {
    ...COMMUNITIES[0]!,
    groups: [
      groupDto(),
      groupDto({ id: 'grp-2', name: 'Tea Processing', memberCount: 5, isJoined: true }),
    ],
  };

  it('BR-270: shows the name, description, counts and its groups as group cards', async () => {
    learningApi.getCommunity.mockResolvedValueOnce(DETAIL);
    const tree = await render(
      <CommunityDetailScreen communityId="com-1" onBack={vi.fn()} onOpenGroup={vi.fn()} />,
    );
    expect(learningApi.getCommunity).toHaveBeenCalledWith('com-1', expect.anything());
    const all = texts(tree);
    expect(all).toContain('Nilgiri Tea');
    expect(all).toContain('Tea growers of the hills');
    expect(all).toContain('12 members · 3 groups');
    expect(byTestId(tree, 'learningHub.groupCard')).toHaveLength(2);
    expect(all).toContain('Tea Pluckers');
    expect(all).toContain('Tea Processing');
    // Every group here is in this community: no "Part of" link inside it.
    expect(byTestId(tree, 'learningHub.groupPartOf')).toHaveLength(0);
  });

  it('BR-270: tapping a group opens the existing group detail with the mapped group', async () => {
    learningApi.getCommunity.mockResolvedValueOnce(DETAIL);
    const onOpenGroup = vi.fn();
    const tree = await render(
      <CommunityDetailScreen communityId="com-1" onBack={vi.fn()} onOpenGroup={onOpenGroup} />,
    );
    act(() => {
      (byTestId(tree, 'learningHub.groupCard')[1]!.props['onPress'] as () => void)();
    });
    expect(onOpenGroup).toHaveBeenCalledTimes(1);
    const opened = onOpenGroup.mock.calls[0]![0] as GroupItem;
    expect(opened).toMatchObject({
      id: 'grp-2',
      name: 'Tea Processing',
      membersCount: 5,
      isJoined: true,
      communityId: 'com-1',
      communityName: 'Nilgiri Tea',
    });
  });

  it('back from the header calls onBack', async () => {
    learningApi.getCommunity.mockResolvedValueOnce(DETAIL);
    const onBack = vi.fn();
    const tree = await render(
      <CommunityDetailScreen communityId="com-1" onBack={onBack} onOpenGroup={vi.fn()} />,
    );
    act(() => {
      (byTestId(tree, 'communityDetail.back')[0]!.props['onPress'] as () => void)();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('BR-270: a 404 (missing/archived community) shows not-found with a back action', async () => {
    learningApi.getCommunity.mockRejectedValueOnce(Object.assign(new Error('nf'), { status: 404 }));
    const onBack = vi.fn();
    const tree = await render(
      <CommunityDetailScreen communityId="gone" communityName="Old" onBack={onBack} onOpenGroup={vi.fn()} />,
    );
    const empty = byType(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(empty[0]!.props['title']).toBe(en['farmer.learningHub.community.notFoundTitle']);
    (empty[0]!.props['action'] as { onPress: () => void }).onPress();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'learningHub.groupCard')).toHaveLength(0);
  });

  it('a non-404 failure shows an error with Retry', async () => {
    learningApi.getCommunity.mockRejectedValueOnce(new Error('boom'));
    learningApi.getCommunity.mockResolvedValueOnce(DETAIL);
    const tree = await render(
      <CommunityDetailScreen communityId="com-1" onBack={vi.fn()} onOpenGroup={vi.fn()} />,
    );
    const err = byType(tree, 'ErrorState');
    expect(err).toHaveLength(1);
    await act(async () => {
      (err[0]!.props['onRetry'] as () => void)();
    });
    await flush();
    expect(byTestId(tree, 'learningHub.groupCard')).toHaveLength(2);
  });
});

// ── "Part of <community>" ───────────────────────────────────────────────────

const GROUP_IN: GroupItem = {
  id: 'grp-1',
  name: 'Tea Pluckers',
  membersCount: 9,
  iconType: 'users',
  iconBg: 'bg',
  iconColor: 'fg',
  isJoined: false,
  communityId: 'com-1',
  communityName: 'Nilgiri Tea',
};
const GROUP_ARCHIVED_COMMUNITY: GroupItem = {
  ...GROUP_IN,
  id: 'grp-2',
  name: 'Orphan Group',
  communityId: 'com-archived',
  communityName: null,
};

describe('"Part of <community>" link', () => {
  it('BR-270: Groups tab shows "Part of" only when communityName is non-null, and tapping opens it', async () => {
    const onOpenCommunity = vi.fn();
    const tree = await render(
      <GroupsTab
        groups={[GROUP_IN, GROUP_ARCHIVED_COMMUNITY]}
        onOpen={vi.fn()}
        onToggleJoin={vi.fn()}
        onOpenCommunity={onOpenCommunity}
      />,
    );
    expect(byTestId(tree, 'learningHub.groupCard')).toHaveLength(2);
    const links = byTestId(tree, 'learningHub.groupPartOf');
    expect(links).toHaveLength(1);
    expect(textOf(links[0]!)).toBe('Part of Nilgiri Tea');
    act(() => {
      (links[0]!.props['onPress'] as () => void)();
    });
    expect(onOpenCommunity).toHaveBeenCalledWith({ id: 'com-1', name: 'Nilgiri Tea' });
  });

  it('BR-270: group detail header shows "Part of" from the server detail and tapping opens the community', async () => {
    learningApi.getGroup.mockResolvedValueOnce(groupDto());
    const onOpenCommunity = vi.fn();
    const tree = await render(
      <GroupDetailScreen
        group={{ ...GROUP_IN, communityId: null, communityName: null }}
        onBack={vi.fn()}
        onOpenCommunity={onOpenCommunity}
      />,
    );
    const links = byTestId(tree, 'groupDetail.partOf');
    expect(links).toHaveLength(1);
    expect(textOf(links[0]!)).toBe('Part of Nilgiri Tea');
    act(() => {
      (links[0]!.props['onPress'] as () => void)();
    });
    expect(onOpenCommunity).toHaveBeenCalledWith({ id: 'com-1', name: 'Nilgiri Tea' });
  });

  it('BR-270: group detail shows nothing when communityName is null even if communityId is set', async () => {
    learningApi.getGroup.mockResolvedValueOnce(groupDto({ communityId: 'com-archived', communityName: null }));
    const tree = await render(
      <GroupDetailScreen group={GROUP_ARCHIVED_COMMUNITY} onBack={vi.fn()} onOpenCommunity={vi.fn()} />,
    );
    expect(byTestId(tree, 'groupDetail.partOf')).toHaveLength(0);
    expect(texts(tree).some((s) => s.startsWith('Part of'))).toBe(false);
  });
});

// ── routes ──────────────────────────────────────────────────────────────────

function routeCtx(screen: string, params: Record<string, unknown> = {}) {
  const navigate = vi.fn();
  const goBack = vi.fn();
  const setParams = vi.fn();
  const setSelectedGroup = vi.fn();
  const ctx = {
    screen,
    params,
    navigate,
    goBack,
    nav: { setParams, setHistory: vi.fn(), setCurrentTab: vi.fn(), setScreen: vi.fn() },
    selections: {
      selectedContentDetail: null,
      setSelectedContentDetail: vi.fn(),
      selectedGroup: GROUP_IN,
      setSelectedGroup,
    },
  } as unknown as FarmerRouteContext;
  return { ctx, navigate, goBack, setParams, setSelectedGroup };
}

describe('learning routes', () => {
  it('BR-270: CommunityDetail renders the community from the route params and opens groups via GroupDetail', () => {
    const { ctx, navigate, setSelectedGroup } = routeCtx('CommunityDetail', {
      communityId: 'com-1',
      communityName: 'Nilgiri Tea',
    });
    const el = renderLearningRoute(ctx)!;
    expect(el.type).toBe(CommunityDetailScreen);
    const props = el.props as React.ComponentProps<typeof CommunityDetailScreen>;
    expect(props.communityId).toBe('com-1');
    expect(props.communityName).toBe('Nilgiri Tea');
    props.onOpenGroup(GROUP_IN);
    expect(setSelectedGroup).toHaveBeenCalledWith(GROUP_IN);
    expect(navigate).toHaveBeenCalledWith('GroupDetail');
  });

  it('BR-270: GroupDetail links to CommunityDetail with the community id and name', () => {
    const { ctx, navigate } = routeCtx('GroupDetail');
    const el = renderLearningRoute(ctx)!;
    const props = el.props as React.ComponentProps<typeof GroupDetailScreen>;
    props.onOpenCommunity!({ id: 'com-1', name: 'Nilgiri Tea' });
    expect(navigate).toHaveBeenCalledWith('CommunityDetail', {
      communityId: 'com-1',
      communityName: 'Nilgiri Tea',
    });
  });

  it('LearningHub keeps its active tab in the route params so Back returns to it', () => {
    const { ctx, navigate, setParams } = routeCtx('LearningHub', { tab: 'Communities' });
    const el = renderLearningRoute(ctx)!;
    const props = el.props as React.ComponentProps<typeof LearningHubScreen>;
    expect(props.initialTab).toBe('Communities');
    props.onTabChange!('Groups');
    expect(setParams).toHaveBeenCalledWith({ tab: 'Groups' });
    props.onNavigateToCommunityDetail!({ id: 'com-2', name: 'Spice Farmers' });
    expect(navigate).toHaveBeenCalledWith('CommunityDetail', {
      communityId: 'com-2',
      communityName: 'Spice Farmers',
    });
  });

  it('LearningHub ignores an unknown tab param', () => {
    const { ctx } = routeCtx('LearningHub', { tab: 'Nope' });
    const el = renderLearningRoute(ctx)!;
    expect((el.props as React.ComponentProps<typeof LearningHubScreen>).initialTab).toBeUndefined();
  });
});

// ── i18n ────────────────────────────────────────────────────────────────────

describe('Communities i18n', () => {
  const KEYS = [
    'farmer.learningHub.tab.communities',
    'farmer.learningHub.search.communities',
    'farmer.learningHub.communities.header',
    'farmer.learningHub.communities.counts',
    'farmer.learningHub.communities.joined',
    'farmer.learningHub.communities.a11y',
    'farmer.learningHub.communities.loading',
    'farmer.learningHub.communities.emptyTitle',
    'farmer.learningHub.communities.emptyHint',
    'farmer.learningHub.communities.noMatchTitle',
    'farmer.learningHub.communities.errorTitle',
    'farmer.learningHub.communities.errorMessage',
    'farmer.learningHub.communities.retry',
    'farmer.learningHub.community.title',
    'farmer.learningHub.community.groupsHeader',
    'farmer.learningHub.community.noGroups',
    'farmer.learningHub.community.notFoundTitle',
    'farmer.learningHub.community.notFoundMessage',
    'farmer.learningHub.community.back',
    'farmer.learningHub.groups.partOf',
    'farmer.learningHub.groups.partOfA11y',
  ];

  it('BR-270: every new key exists, non-empty, in both en and ta', () => {
    for (const key of KEYS) {
      expect(typeof en[key], `en ${key}`).toBe('string');
      expect(en[key]!.length, `en ${key}`).toBeGreaterThan(0);
      expect(typeof ta[key], `ta ${key}`).toBe('string');
      expect(ta[key]!.length, `ta ${key}`).toBeGreaterThan(0);
    }
  });

  it('keeps the same {{placeholders}} in en and ta', () => {
    const vars = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of KEYS) {
      expect(vars(ta[key] ?? ''), key).toEqual(vars(en[key] ?? ''));
    }
  });
});
