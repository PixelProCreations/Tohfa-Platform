/**
 * Admin Community Group Feed & Media tests (`ContentItemDetailScreen` with `contentKind="group"`
 * + `AdminGroupFeedSection`):
 *   - Admin sees farmer group posts and media attachments immediately in group detail.
 *   - Admin can post a new update with `GROUP_POST_MEDIA` attachment.
 *   - Admin can expand replies, see farmer comments, and post an Admin reply.
 *   - Admin can delete/moderate any group post after confirmation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as LearningApi from '../api/learning';

const alertSpy = vi.hoisted(() => vi.fn());

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: (...args: unknown[]) => alertSpy(...args) },
  Image: 'Image',
  Linking: { openURL: vi.fn(() => Promise.resolve()) },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  ScreenStatusBar: 'ScreenStatusBar',
  SafeAreaView: 'SafeAreaView',
  ThemeProvider: ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  LoadingState: 'LoadingState',
  buildThemeForRole: () => ({
    accent: '#FF6B00',
    accentTint: '#FFF1E6',
    emptyIconBg: '#FFF1E6',
    emptyTitle: '#111827',
  }),
  RoleCode: { MAIN_WH_ADMIN: 'MAIN_WH_ADMIN' },
  // The feed's attachments open in the shared in-app viewer (useAdminDocumentPreview).
  DocumentPreviewButton: 'DocumentPreviewButton',
  Icon: 'Icon',
  useDocumentPreview: () => ({ open: vi.fn(), openingKey: null, viewer: null }),
}));

const pickerMocks = vi.hoisted(() => ({
  pick: vi.fn(),
  keepLocalCopy: vi.fn(),
  isErrorWithCode: vi.fn(() => false),
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  types: { images: 'public.image', pdf: 'com.adobe.pdf' },
}));
vi.mock('@react-native-documents/picker', () => pickerMocks);

const signedUploadMocks = vi.hoisted(() => ({
  uploadSignedFile: vi.fn(),
}));
vi.mock('../../../shell/uploads/signedUpload', () => signedUploadMocks);

const adminLearningApi = vi.hoisted(() => ({
  listAdminGroupPosts: vi.fn(),
  createAdminGroupPost: vi.fn(),
  deleteAdminGroupPost: vi.fn(),
  listAdminGroupPostComments: vi.fn(),
  createAdminGroupPostComment: vi.fn(),
  deleteLearningGroup: vi.fn(),
  archiveLearningGroup: vi.fn(),
}));
vi.mock('../api/learning', async (importOriginal) => {
  const actual = await importOriginal<typeof LearningApi>();
  return {
    ...actual,
    ...adminLearningApi,
  };
});

const learningHooksMock = vi.hoisted(() => ({
  useLearningArticles: vi.fn(() => ({ items: [], total: 0, isLoading: false, error: null })),
  useLearningVideos: vi.fn(() => ({ items: [], total: 0, isLoading: false, error: null })),
  useLearningTrainings: vi.fn(() => ({ items: [], total: 0, isLoading: false, error: null })),
  useLearningGroups: vi.fn(() => ({ items: [], total: 0, isLoading: false, error: null })),
  useLearningHubArticles: vi.fn(() => ({ items: [], total: 0, isLoading: false, error: null })),
  useLearningArticle: vi.fn(() => ({ data: undefined, error: null, isPending: false, refetch: vi.fn() })),
  useLearningVideo: vi.fn(() => ({ data: undefined, error: null, isPending: false, refetch: vi.fn() })),
  useLearningTraining: vi.fn(() => ({ data: undefined, error: null, isPending: false, refetch: vi.fn() })),
  useLearningGroup: vi.fn(),
  useUpdateLearningArticle: vi.fn(() => ({ mutate: vi.fn(), isPending: false, error: null })),
  useUpdateLearningVideo: vi.fn(() => ({ mutate: vi.fn(), isPending: false, error: null })),
  useUpdateLearningTraining: vi.fn(() => ({ mutate: vi.fn(), isPending: false, error: null })),
  useSubmitLearningForReview: vi.fn(() => ({ mutate: vi.fn(), isPending: false, error: null })),
  useReviewLearningContent: vi.fn(() => ({ mutate: vi.fn(), isPending: false, error: null })),
}));
vi.mock('../api/learningHooks', () => learningHooksMock);

vi.mock('../api/qaHooks', () => ({
  useAdminQaQuestions: vi.fn(() => ({
    items: [],
    total: 0,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
    isRefreshing: false,
  })),
}));

import { ContentItemDetailScreen } from '../screens/community/ContentItemDetailScreen';
import { GroupsListScreen } from '../screens/community/GroupsListScreen';
import type { AdminGroupPostDto } from '../api/learning';

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => n.props['testID'] === id);
}

function byActionLabel(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance[] {
  const modals = tree.root.findAll((n) => (n.type as unknown) === 'Modal');
  return modals.flatMap((m) =>
    m.findAll((n) => n.props['accessibilityLabel'] === label && typeof n.props['onPress'] === 'function'),
  );
}

function textOf(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => typeof n.props['children'] === 'string' || typeof n.props['children'] === 'number')
    .map((n) => String(n.props['children']))
    .join(' ');
}

describe('Admin Group Detail Feed & Media (ContentItemDetailScreen group)', () => {
  const sampleFarmerPost: AdminGroupPostDto = {
    id: 'post-f1',
    groupId: 'grp-1',
    authorFarmerId: 'farmer-1',
    authorRole: 'FARMER',
    authorName: 'Ramesh',
    isSelf: false,
    body: 'Yellow spots on lower tomato leaves today',
    media: {
      uploadId: 'up-f1',
      url: 'https://cdn.example.com/spots.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 12000,
    },
    commentsCount: 0,
    createdAt: '2026-12-08T08:00:00Z',
    updatedAt: '2026-12-08T08:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    learningHooksMock.useLearningGroup.mockReturnValue({
      data: {
        id: 'grp-1',
        name: 'Tomato Growers',
        description: 'Group support for tomato farmers',
        category: 'general',
        memberCount: 24,
        isArchived: false,
        communityId: null,
        reviewStatus: 'APPROVED',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      error: null,
      isPending: false,
      refetch: vi.fn(),
    });
    adminLearningApi.listAdminGroupPosts.mockResolvedValue({
      items: [sampleFarmerPost],
      total: 1,
      page: 1,
      limit: 50,
    });
  });

  it('displays farmer posts and media inside Admin ContentItemDetailScreen, and supports reply, post+media, and delete', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ContentItemDetailScreen
          onBack={vi.fn()}
          role="SUPER_ADMIN"
          contentKind="group"
          contentId="grp-1"
          can={(code) => code === 'learning.admin.manage' || code === 'learning.content.review'}
        />,
      );
    });
    await flush();

    // 1. Farmer message and attached image are immediately rendered in Admin
    expect(adminLearningApi.listAdminGroupPosts).toHaveBeenCalledWith(
      'grp-1',
      { page: 1, limit: 50 },
      expect.any(Object),
    );
    expect(byTestId(tree, 'community.groupFeed.section')).toHaveLength(1);
    expect(textOf(tree)).toContain('Ramesh');
    expect(textOf(tree)).toContain('Yellow spots on lower tomato leaves today');
    expect(byTestId(tree, 'community.groupFeed.postImage.post-f1')).toHaveLength(1);

    // 2. Admin expands comments and sends a reply
    adminLearningApi.listAdminGroupPostComments.mockResolvedValueOnce({ items: [], total: 0 });
    adminLearningApi.createAdminGroupPostComment.mockResolvedValueOnce({
      id: 'cmt-a1',
      postId: 'post-f1',
      authorFarmerId: null,
      authorRole: 'ADMIN',
      authorName: 'Super Admin',
      isSelf: true,
      body: 'Remove affected lower leaves and apply neem spray.',
      createdAt: '2026-12-08T08:15:00Z',
    });

    await act(async () => {
      await (byTestId(tree, 'community.groupFeed.toggleComments.post-f1')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    await act(async () => {
      (byTestId(tree, 'community.groupFeed.replyInput.post-f1')[0]!.props['onChangeText'] as (v: string) => void)(
        'Remove affected lower leaves and apply neem spray.',
      );
    });
    await act(async () => {
      await (byTestId(tree, 'community.groupFeed.sendReply.post-f1')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    expect(adminLearningApi.createAdminGroupPostComment).toHaveBeenCalledWith(
      'grp-1',
      'post-f1',
      'Remove affected lower leaves and apply neem spray.',
    );
    expect(textOf(tree)).toContain('Remove affected lower leaves and apply neem spray.');

    // 3. Admin attaches GROUP_POST_MEDIA and publishes a new group post
    pickerMocks.pick.mockResolvedValueOnce([
      { uri: 'file:///tmp/schedule.pdf', name: 'schedule.pdf', type: 'application/pdf', size: 4096 },
    ]);
    pickerMocks.keepLocalCopy.mockResolvedValueOnce([
      { status: 'success', localUri: 'file:///cache/schedule.pdf' },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
    );
    signedUploadMocks.uploadSignedFile.mockResolvedValueOnce({
      id: 'up-admin-1',
      uploadUrl: 'https://upload.example.com/a1',
      fileUrl: 'https://cdn.example.com/schedule.pdf',
      storageKey: 'group_post_media/schedule.pdf',
      method: 'PUT',
      expiresAt: '2026-12-08T09:00:00Z',
    });
    adminLearningApi.createAdminGroupPost.mockResolvedValueOnce({
      id: 'post-a1',
      groupId: 'grp-1',
      authorFarmerId: null,
      authorRole: 'ADMIN',
      authorName: 'Super Admin',
      isSelf: true,
      body: 'Weekly spray schedule attached',
      media: {
        uploadId: 'up-admin-1',
        url: 'https://cdn.example.com/schedule.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 4096,
      },
      commentsCount: 0,
      createdAt: '2026-12-08T08:20:00Z',
      updatedAt: '2026-12-08T08:20:00Z',
    });

    await act(async () => {
      await (byTestId(tree, 'community.groupFeed.attachMedia')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await act(async () => {
      (byTestId(tree, 'community.groupFeed.composerInput')[0]!.props['onChangeText'] as (v: string) => void)(
        'Weekly spray schedule attached',
      );
    });
    await act(async () => {
      await (byTestId(tree, 'community.groupFeed.sendPost')[0]!.props['onPress'] as () => Promise<void>)();
    });
    await flush();

    expect(signedUploadMocks.uploadSignedFile).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: 'GROUP_POST_MEDIA', fileName: 'schedule.pdf' }),
      expect.any(Object),
    );
    expect(adminLearningApi.createAdminGroupPost).toHaveBeenCalledWith('grp-1', {
      body: 'Weekly spray schedule attached',
      mediaUploadId: 'up-admin-1',
    });
    expect(byTestId(tree, 'community.groupFeed.postDoc.post-a1')).toHaveLength(1);

    // 4. Admin deletes farmer post via AdminConfirmDialog (not native Alert.alert)
    adminLearningApi.deleteAdminGroupPost.mockResolvedValueOnce(undefined);
    await act(async () => {
      (byTestId(tree, 'community.groupFeed.deletePost.post-f1')[0]!.props['onPress'] as () => void)();
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Delete post');
    await act(async () => {
      (byActionLabel(tree, 'Delete')[0]!.props['onPress'] as () => void)();
    });
    await flush();

    expect(adminLearningApi.deleteAdminGroupPost).toHaveBeenCalledWith('grp-1', 'post-f1');
    expect(byTestId(tree, 'community.groupFeed.post.post-f1')).toHaveLength(0);
  });

  it('never imports from roles/farmer inside admin community feed files', () => {
    const adminMediaSrc = fs.readFileSync(
      path.resolve(__dirname, '../screens/community/adminGroupMedia.ts'),
      'utf8',
    );
    const adminFeedSrc = fs.readFileSync(
      path.resolve(__dirname, '../screens/community/AdminGroupFeedSection.tsx'),
      'utf8',
    );
    expect(adminMediaSrc).not.toContain('roles/farmer');
    expect(adminFeedSrc).not.toContain('roles/farmer');
  });

  it('supports deleting a group from ContentItemDetailScreen header using AdminConfirmDialog', async () => {
    const onBack = vi.fn();
    adminLearningApi.deleteLearningGroup.mockResolvedValueOnce(undefined);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <ContentItemDetailScreen
          onBack={onBack}
          role="SUPER_ADMIN"
          contentKind="group"
          contentId="grp-1"
          can={(code) => code === 'learning.admin.manage' || code === 'learning.content.review'}
        />,
      );
    });
    await flush();

    await act(async () => {
      (byTestId(tree, 'community.contentItem.deleteGroup')[0]!.props['onPress'] as () => void)();
    });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Delete this group?');
    await act(async () => {
      (byActionLabel(tree, 'Delete')[0]!.props['onPress'] as () => void)();
    });
    await flush();

    expect(adminLearningApi.deleteLearningGroup).toHaveBeenCalledWith('grp-1');
    expect(textOf(tree)).toContain('The group has been deleted.');
    await act(async () => {
      (byActionLabel(tree, 'OK')[0]!.props['onPress'] as () => void)();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('supports deleting a group from GroupsListScreen menu using AdminConfirmDialog and falls back to archive on 409 CONFLICT', async () => {
    const refresh = vi.fn();
    learningHooksMock.useLearningGroups.mockReturnValue({
      items: [
        {
          id: 'grp-1',
          name: 'Tomato Growers',
          description: 'Group support',
          category: 'general',
          memberCount: 2,
          isArchived: false,
          communityId: null,
          reviewStatus: 'APPROVED',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      total: 1,
      isLoading: false,
      error: null,
      refresh,
    } as never);

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <GroupsListScreen
          onBack={vi.fn()}
          can={(code) => code === 'learning.admin.manage'}
        />,
      );
    });
    await flush();

    // Open 3-dot menu and tap Delete group -> 409 CONFLICT transitions AdminConfirmDialog to Archive option
    adminLearningApi.deleteLearningGroup.mockRejectedValueOnce({ status: 409, code: 'CONFLICT' });
    adminLearningApi.archiveLearningGroup.mockResolvedValueOnce({
      id: 'grp-1',
      name: 'Tomato Growers',
      isArchived: true,
    });

    await act(async () => {
      (byTestId(tree, 'community.groups.menuBtn.grp-1')[0]!.props['onPress'] as (e: { stopPropagation: () => void }) => void)({
        stopPropagation: vi.fn(),
      });
    });
    expect(byTestId(tree, 'community.groups.menuDelete')).toHaveLength(1);
    expect(byTestId(tree, 'community.groups.menuArchive')).toHaveLength(1);

    await act(async () => {
      (byTestId(tree, 'community.groups.menuDelete')[0]!.props['onPress'] as () => void)();
    });
    expect(textOf(tree)).toContain('Delete this group?');
    await act(async () => {
      (byActionLabel(tree, 'Delete')[0]!.props['onPress'] as () => void)();
    });
    await flush();

    expect(adminLearningApi.deleteLearningGroup).toHaveBeenCalledWith('grp-1');
    expect(textOf(tree)).toContain('Cannot delete group with members');
    await act(async () => {
      (byActionLabel(tree, 'Archive')[0]!.props['onPress'] as () => void)();
    });
    await flush();

    expect(textOf(tree)).toContain('The group has been archived.');
    await act(async () => {
      (byActionLabel(tree, 'OK')[0]!.props['onPress'] as () => void)();
    });
    expect(adminLearningApi.archiveLearningGroup).toHaveBeenCalledWith('grp-1');
    expect(refresh).toHaveBeenCalled();

    // Direct 0-member delete succeeds cleanly
    adminLearningApi.deleteLearningGroup.mockResolvedValueOnce(undefined);
    await act(async () => {
      (byTestId(tree, 'community.groups.menuBtn.grp-1')[0]!.props['onPress'] as (e: { stopPropagation: () => void }) => void)({
        stopPropagation: vi.fn(),
      });
    });
    await act(async () => {
      (byTestId(tree, 'community.groups.menuDelete')[0]!.props['onPress'] as () => void)();
    });
    await act(async () => {
      (byActionLabel(tree, 'Delete')[0]!.props['onPress'] as () => void)();
    });
    await flush();
    await act(async () => {
      (byActionLabel(tree, 'OK')[0]!.props['onPress'] as () => void)();
    });

    expect(alertSpy).not.toHaveBeenCalled();
    expect(adminLearningApi.deleteLearningGroup).toHaveBeenCalledTimes(2);
    expect(byTestId(tree, 'community.groups.menuBtn.grp-1')).toHaveLength(0);
  });
});
