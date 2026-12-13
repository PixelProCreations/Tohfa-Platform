/**
 * Farmer Community / Groups detail + Dashboard Community widget:
 * - Join/Leave inside GroupDetailScreen calls real APIs and notifies caller.
 * - Group Feed loads persistent posts, supports attaching/uploading media
 *   (GROUP_POST_MEDIA), comments, and deletes own posts.
 * - DashboardScreen "Community" card loads real groups/resources counts
 *   (never hardcoded 4).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as FarmerApi from '../api/farmer';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  // Dev's farmer market card (useMarketStatus) listens to AppState; the mock must provide it.
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  FlatList: 'FlatList',
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openURL: vi.fn(() => Promise.resolve()) },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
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
}));

const alertMock = vi.hoisted(() => vi.fn());

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  ModalSafeArea: 'ModalSafeArea',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Skeleton: 'Skeleton',
  Icon: 'Icon',
  appAlert: alertMock,
}));

const learningApi = vi.hoisted(() => ({
  getGroup: vi.fn(),
  joinGroup: vi.fn(),
  leaveGroup: vi.fn(),
  listGroups: vi.fn(),
  listArticles: vi.fn(),
  listVideos: vi.fn(),
  listTrainings: vi.fn(),
  listGroupPosts: vi.fn(),
  createGroupPost: vi.fn(),
  deleteGroupPost: vi.fn(),
  listGroupPostComments: vi.fn(),
  createGroupPostComment: vi.fn(),
}));

const pickerMock = vi.hoisted(() => ({
  pickSingle: vi.fn(),
  isCancel: vi.fn(() => false),
  types: { images: 'images/*', pdf: 'application/pdf' },
}));

const uploadMocks = vi.hoisted(() => ({
  signUpload: vi.fn(),
  uploadWithResume: vi.fn(),
}));

vi.mock('../api/learning', () => learningApi);
vi.mock('../native/documentPicker', () => ({ default: pickerMock }));
vi.mock('../api/registration', () => ({ signUpload: uploadMocks.signUpload }));
vi.mock('../api/uploader', () => ({ uploadWithResume: uploadMocks.uploadWithResume }));

// DashboardScreen sibling widget mocks
vi.mock('../api/farmer', async (importOriginal) => {
  const actual = await importOriginal<typeof FarmerApi>();
  return {
    ...actual,
    deriveFarmRatingView: () => ({ hasRating: false, ratingText: '—', reviewCount: 0 }),
    evalMarketBlock: () => ({ isBlocked: false, reason: null, titleKey: null, messageKey: null }),
    getMyFarmerProfile: vi.fn().mockResolvedValue({
      id: 'f1',
      tohfaFarmerId: 'F-1',
      fullName: 'Kumar',
      mobile: '9999999999',
      aadhaarLast4: '1234',
      kycStatus: 'VERIFIED',
      subscriptionTier: 'PAID',
      isMarketBlocked: false,
    }),
    getMyFarmRating: vi.fn().mockResolvedValue(null),
    getSystemConfig: vi.fn().mockResolvedValue({ certExpiryWarningDays: 30 }),
    listAllMyCertifications: vi.fn().mockResolvedValue([]),
  };
});
vi.mock('../api/weather', () => ({ getFarmWeather: vi.fn().mockResolvedValue(null) }));
vi.mock('../api/listings', () => ({ getMyListings: vi.fn().mockResolvedValue({ items: [] }) }));
vi.mock('../api/notifications', () => ({ listNotifications: vi.fn().mockResolvedValue({ unreadCount: 0 }) }));
vi.mock('../api/audits', () => ({ listMyAudits: vi.fn().mockResolvedValue({ items: [] }), shortMonthKey: () => 'farmer.common.month.jul' }));
vi.mock('../api/crops', () => ({ listAllActiveFarmCrops: vi.fn().mockResolvedValue({ items: [], totalIsExact: true }) }));
vi.mock('../screens/dashboard/FarmerHomeWeatherCard', () => ({ FarmerHomeWeatherCard: 'FarmerHomeWeatherCard' }));
vi.mock('../screens/dashboard/ActiveCropsScreen', () => ({ toActiveCropData: (x: unknown) => x }));
vi.mock('../screens/listings/cropImages', () => ({ cropPhotoFor: () => 1 }));

import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';
import { GroupDetailScreen } from '../screens/learning/GroupDetailScreen';
import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import type { GroupItem } from '../screens/learning/GroupsScreen';
import {
  formatArticleReadTime,
  formatVideoDuration,
  mapArticle,
  mapVideo,
} from '../screens/learning/learningHub/useLearningHub';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => textOf(n))
    .join('|');
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props['testID'] === id);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

const SAMPLE_GROUP: GroupItem = {
  id: 'grp-1',
  name: 'Tomato Growers',
  membersCount: 12,
  iconType: 'users',
  iconBg: '#E8F5E9',
  iconColor: '#2E7D32',
  isJoined: false,
};

describe('GroupDetailScreen real Join/Leave, persistent Feed, Media & Comments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    learningApi.getGroup.mockResolvedValue({
      id: 'grp-1',
      name: 'Tomato Growers',
      description: 'Seasonal tips and support.',
      category: 'general',
      memberCount: 12,
      isJoined: false,
      isArchived: false,
      communityId: null,
      communityName: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    learningApi.listGroupPosts.mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 });
  });

  it('calls joinGroup on tap, updates membership via server, and supports posting with media and comments', async () => {
    const onMembershipChange = vi.fn();
    learningApi.joinGroup.mockResolvedValue(undefined);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <GroupDetailScreen group={SAMPLE_GROUP} onBack={vi.fn()} onMembershipChange={onMembershipChange} />,
      );
    });
    await flush();

    // Initially not joined -> composer gated by join banner, header leave icon hidden
    expect(byTestId(tree, 'groupDetail.joinToPostBanner')).toHaveLength(1);
    expect(byTestId(tree, 'groupDetail.postInput')).toHaveLength(0);
    expect(byTestId(tree, 'groupDetail.joinLeaveButton')).toHaveLength(1);
    expect(byTestId(tree, 'groupDetail.headerLeaveButton')).toHaveLength(0);

    // Server returns updated membership after join
    learningApi.getGroup.mockResolvedValueOnce({
      id: 'grp-1',
      name: 'Tomato Growers',
      description: 'Seasonal tips and support.',
      category: 'general',
      memberCount: 13,
      isJoined: true,
      isArchived: false,
      communityId: null,
      communityName: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });

    const joinBtn = byTestId(tree, 'groupDetail.joinLeaveButton')[0]!;
    await act(async () => {
      await (joinBtn.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    expect(learningApi.joinGroup).toHaveBeenCalledWith('grp-1');
    expect(onMembershipChange).toHaveBeenCalledWith({
      ...SAMPLE_GROUP,
      name: 'Tomato Growers',
      membersCount: 13,
      isJoined: true,
    });
    expect(byTestId(tree, 'groupDetail.postInput')).toHaveLength(1);
    const scrollView = tree.root.findAll((n) => (n.type as unknown) === 'ScrollView')[0]!;
    expect(scrollView.findAll((n) => n.props['testID'] === 'groupDetail.postInput')).toHaveLength(0);
    expect(byTestId(tree, 'groupDetail.joinLeaveButton')).toHaveLength(0);
    expect(byTestId(tree, 'groupDetail.headerLeaveButton')).toHaveLength(1);

    // Pick media + upload + create post
    pickerMock.pickSingle.mockResolvedValueOnce({
      uri: 'file:///tmp/leaf.jpg',
      fileCopyUri: 'file:///tmp/leaf.jpg',
      name: 'leaf.jpg',
      type: 'image/jpeg',
      size: 2048,
    });
    const fetchSpy = vi.fn().mockResolvedValue({
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    vi.stubGlobal('fetch', fetchSpy);

    uploadMocks.signUpload.mockResolvedValueOnce({
      id: 'up-1',
      uploadUrl: 'https://upload.example.com/1',
      fileUrl: 'https://cdn.example.com/leaf.jpg',
      storageKey: 'group_post_media/leaf.jpg',
      method: 'PUT',
      headers: {},
      resumable: false,
    });
    uploadMocks.uploadWithResume.mockResolvedValueOnce(undefined);
    learningApi.createGroupPost.mockResolvedValueOnce({
      id: 'post-1',
      groupId: 'grp-1',
      authorFarmerId: 'f1',
      authorName: 'Kumar',
      isSelf: true,
      body: 'Morning drip check',
      media: {
        uploadId: 'up-1',
        url: 'https://signed.example.com/group_post_media/leaf.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 3,
      },
      commentsCount: 0,
      createdAt: '2026-12-08T07:00:00Z',
      updatedAt: '2026-12-08T07:00:00Z',
    });

    await act(async () => {
      await (byTestId(tree, 'groupDetail.attachMediaButton')[0]!.props['onPress'] as () => Promise<void>)();
    });
    expect(byTestId(tree, 'groupDetail.pendingMedia')).toHaveLength(1);

    await act(async () => {
      (byTestId(tree, 'groupDetail.postInput')[0]!.props['onChangeText'] as (v: string) => void)(
        'Morning drip check',
      );
    });
    await act(async () => {
      await (byTestId(tree, 'groupDetail.sendPostButton')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    expect(uploadMocks.signUpload).toHaveBeenCalledWith({
      purpose: 'GROUP_POST_MEDIA',
      fileName: 'leaf.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 3,
    });
    expect(learningApi.createGroupPost).toHaveBeenCalledWith('grp-1', {
      body: 'Morning drip check',
      mediaUploadId: 'up-1',
    });
    expect(byTestId(tree, 'groupDetail.postImage.post-1')).toHaveLength(1);

    // Comments: toggle open -> load -> post new comment
    learningApi.listGroupPostComments.mockResolvedValueOnce({ items: [], total: 0 });
    learningApi.createGroupPostComment.mockResolvedValueOnce({
      id: 'c-1',
      postId: 'post-1',
      authorFarmerId: 'f1',
      authorName: 'Kumar',
      isSelf: true,
      body: 'Looks healthy!',
      createdAt: '2026-12-08T07:05:00Z',
    });

    await act(async () => {
      await (byTestId(tree, 'groupDetail.toggleComments.post-1')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    await act(async () => {
      (byTestId(tree, 'groupDetail.commentInput.post-1')[0]!.props['onChangeText'] as (v: string) => void)(
        'Looks healthy!',
      );
    });
    await act(async () => {
      await (byTestId(tree, 'groupDetail.sendComment.post-1')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    expect(learningApi.createGroupPostComment).toHaveBeenCalledWith('grp-1', 'post-1', 'Looks healthy!');
    expect(allText(tree)).toContain('1 comment');
    expect(allText(tree)).toContain('Looks healthy!');

    // Top-right Leave icon button opens confirmation popup, then leaves on confirm
    learningApi.leaveGroup.mockResolvedValueOnce(undefined);
    learningApi.getGroup.mockResolvedValueOnce({
      id: 'grp-1',
      name: 'Tomato Growers',
      description: 'Seasonal tips and support.',
      category: 'general',
      memberCount: 12,
      isJoined: false,
      isArchived: false,
      communityId: null,
      communityName: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });

    await act(async () => {
      (byTestId(tree, 'groupDetail.headerLeaveButton')[0]!.props['onPress'] as () => void)();
    });
    expect(alertMock).toHaveBeenCalledWith(
      'Leave group?',
      expect.any(String),
      expect.any(Array),
    );
    const leaveButtons = alertMock.mock.calls.at(-1)![2] as Array<{ text: string; onPress?: () => void }>;
    await act(async () => {
      leaveButtons.find((b) => b.text === 'Leave group')!.onPress!();
    });
    await flush();

    expect(learningApi.leaveGroup).toHaveBeenCalledWith('grp-1');
    expect(byTestId(tree, 'groupDetail.headerLeaveButton')).toHaveLength(0);
    expect(byTestId(tree, 'groupDetail.joinLeaveButton')).toHaveLength(1);

    vi.unstubAllGlobals();
  });

  it('defines every literal GroupDetailScreen i18n key in both EN and TA', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../screens/learning/GroupDetailScreen.tsx'),
      'utf8',
    );
    const keys = [...new Set([...src.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_.-]+)\1/g)].map((m) => m[2]!))];
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect((farmerEn as Record<string, string>)[key], `en ${key}`).toBeTruthy();
      expect((farmerTa as Record<string, string>)[key], `ta ${key}`).toBeTruthy();
    }
  });
});

describe('DashboardScreen Community card live counts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows real groups and resources count instead of hardcoded 4', async () => {
    learningApi.listGroups.mockResolvedValue({ items: [{ id: 'g1' }, { id: 'g2' }], total: 2 });
    learningApi.listArticles.mockResolvedValue({ items: [], total: 3 });
    learningApi.listVideos.mockResolvedValue({ items: [], total: 1 });
    learningApi.listTrainings.mockResolvedValue({ items: [], total: 2 });

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<DashboardScreen />);
    });
    await flush();

    const badge = byTestId(tree, 'dashboard.communityBadge');
    expect(badge).toHaveLength(1);
    expect(textOf(badge[0]!)).toBe('2');
    expect(textOf(byTestId(tree, 'dashboard.communityCard')[0]!)).toContain('2 groups · 6 resources');
  });

  it('hides the badge and shows em-dash when learning endpoints fail', async () => {
    learningApi.listGroups.mockRejectedValue(new Error('offline'));
    learningApi.listArticles.mockRejectedValue(new Error('offline'));
    learningApi.listVideos.mockRejectedValue(new Error('offline'));
    learningApi.listTrainings.mockRejectedValue(new Error('offline'));

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<DashboardScreen />);
    });
    await flush();

    expect(byTestId(tree, 'dashboard.communityBadge')).toHaveLength(0);
    expect(textOf(byTestId(tree, 'dashboard.communityCard')[0]!)).not.toContain('new tutorials');
  });
});

describe('Learning Hub video duration & article readTime mappers', () => {
  it('formats string durations like "4:35" without NaN:NaN and still handles numeric seconds', () => {
    expect(formatVideoDuration('4:35')).toBe('4:35');
    expect(formatVideoDuration('6:10')).toBe('6:10');
    expect(formatVideoDuration(275)).toBe('4:35');
    expect(formatVideoDuration('275')).toBe('4:35');
    expect(formatVideoDuration('')).toBe('—');
    expect(formatVideoDuration(NaN)).toBe('—');

    const mapped = mapVideo(
      {
        id: 'v1',
        title: 'Neem spray preparation',
        description: 'Prep steps',
        videoUrl: 'https://videos.tohfa.example/neem-spray.mp4',
        duration: '4:35',
        author: 'Dr. S. Meenakshi',
        language: 'en',
        isFeatured: false,
        isPublished: true,
        crops: [],
        createdAt: '2026-11-23T13:33:07.862Z',
        updatedAt: '2026-11-23T13:33:07.862Z',
      },
      0,
    );
    expect(mapped.duration).toBe('4:35');
  });

  it('formats article readTime without duplicating "min read"', () => {
    expect(formatArticleReadTime('5 min read')).toBe('5 min read');
    expect(formatArticleReadTime('5')).toBe('5 min read');
    expect(formatArticleReadTime(4)).toBe('4 min read');
    expect(formatArticleReadTime('')).toBe('—');

    const mapped = mapArticle({
      id: 'a1',
      title: 'Composting on hill terraces',
      snippet: 'Steps...',
      readTime: '5 min read',
      author: 'TOHFA Agronomy Team',
      tag: 'Soil',
      language: 'en',
      isPublished: true,
      crops: [],
      createdAt: '2026-11-23T13:33:07.862Z',
      updatedAt: '2026-11-23T13:33:07.862Z',
    });
    expect(mapped.readTime).toBe('5 min read');
  });
});
