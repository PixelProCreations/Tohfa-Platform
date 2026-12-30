import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { formKeyboardBehavior } from '../../utils/formKeyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appAlert, ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { GroupItem } from './GroupsScreen';
import { linkableCommunity, type CommunityRef } from './learningHub/GroupCard';
import { styles as hubStyles } from './learningHub/styles';
import { t } from '../../../../i18n/farmer';
import { colors, authPalette as P, typography } from '../../theme';
import {
  createGroupPost,
  createGroupPostComment,
  deleteGroupPost,
  getGroup,
  joinGroup,
  leaveGroup,
  listGroupPostComments,
  listGroupPosts,
  type GroupPostCommentDto,
  type GroupPostDto,
  type LearningGroupDto,
} from '../../api/learning';
import { LEARNING_MESSAGE_MAX_LENGTH, messageError } from './learningValidation';
import {
  isGroupImageMimeType,
  pickGroupPostMedia,
  uploadGroupPostMedia,
  type PickedGroupMedia,
} from './groupMedia';

// ── SVG Icons ────────────────────────────────────────────────────────────────

function ArrowBackIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LeaveIcon({ size = 18, color = P.twGray600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function JoinPlusIcon({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function SendPlaneIcon({ size = 18, color = P.weatherCloudWhite }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CommentBubbleIcon({ size = 15, color = P.greyMid1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function GroupUsersIcon({ size = 22, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="9" cy="8" r="3.2" stroke={color} strokeWidth="2" />
      <Path d="M3.5 19c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M15 6.5a3 3 0 0 1 0 5.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M16.5 14.2c2 .4 3.5 2 3.5 4.3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function MedalRibbonIcon({ size = 22, color = P.sky600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="8.5" r="5.5" stroke={color} strokeWidth="2" />
      <Path d="M12 6.5l.8 1.6 1.7.3-1.2 1.2.3 1.8-1.6-.8-1.6.8.3-1.8-1.2-1.2 1.7-.3.8-1.6z" fill={color} />
      <Path d="M8.5 13.5L7 21l5-2.5 5 2.5-1.5-7.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function PestBugIcon({ size = 22, color = P.twOrange600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="8" y="8" width="8" height="10" rx="4" stroke={color} strokeWidth="2" />
      <Path d="M12 4v4M12 12v6" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M5 10l3 2M19 10l-3 2M5 16l3-1M19 16l-3-1M8 5l-2-2M16 5l2-2" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function MountainTerraceIcon({ size = 22, color = P.brownDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 19l6.5-10L14 16l3.5-5 3.5 8H3z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function BanknotesCashIcon({ size = 22, color = P.twViolet600 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="16" height="12" rx="2.5" stroke={color} strokeWidth="2" />
      <Circle cx="10" cy="12" r="2.5" stroke={color} strokeWidth="2" />
      <Path d="M18 9h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-12" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function AttachMediaIcon({ size = 20, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="16" rx="2.5" stroke={color} strokeWidth="2" />
      <Circle cx="8.5" cy="9.5" r="1.5" fill={color} />
      <Path d="M4 17l5-5 3.5 3.5L16 12l4 5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function DocumentIcon({ size = 18, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      <Path d="M14 2v5h5M9 13h6M9 17h4" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

// ── Types & Helpers ──────────────────────────────────────────────────────────

function authorInitials(name: string, isSelf: boolean): string {
  if (isSelf) return 'You';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function formatPostDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function commentsLabel(count: number): string {
  if (count === 0) return t('farmer.learning.group.commentsZero');
  if (count === 1) return t('farmer.learning.group.commentsOne');
  return t('farmer.learning.group.commentsMany', { count });
}

const PLACEHOLDER_GROUP: GroupItem = {
  id: '',
  name: '—',
  membersCount: 0,
  iconType: 'users',
  iconBg: P.lightGreen,
  iconColor: P.greenDeep1,
  isJoined: false,
};

interface GroupDetailScreenProps {
  group?: GroupItem | undefined;
  onBack: () => void;
  onMembershipChange?: ((updated: GroupItem) => void) | undefined;
  /** BR-270: opens the group's community from the "Part of <community>" line. */
  onOpenCommunity?: ((community: CommunityRef) => void) | undefined;
}

export function GroupDetailScreen({
  group = PLACEHOLDER_GROUP,
  onBack,
  onMembershipChange,
  onOpenCommunity,
}: GroupDetailScreenProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const currentGroup = group;
  const groupId = group.id;

  const [detail, setDetail] = useState<LearningGroupDto | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(groupId !== '');
  const [isJoined, setIsJoined] = useState(group.isJoined);
  const [membersCount, setMembersCount] = useState(group.membersCount);
  const [joinBusy, setJoinBusy] = useState(false);

  const [feedPosts, setFeedPosts] = useState<GroupPostDto[]>([]);
  const [feedLoading, setFeedLoading] = useState<boolean>(groupId !== '');
  const [feedError, setFeedError] = useState<boolean>(false);

  const [newPostText, setNewPostText] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PickedGroupMedia | null>(null);
  const [posting, setPosting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, GroupPostCommentDto[]>>({});
  const [commentsLoadingPostId, setCommentsLoadingPostId] = useState<string | null>(null);
  const [commentDraftByPost, setCommentDraftByPost] = useState<Record<string, string>>({});
  const [commentBusyPostId, setCommentBusyPostId] = useState<string | null>(null);
  const scrollViewRef = useRef<ScrollViewInstance | null>(null);

  const loadPosts = useCallback(
    async (signal?: AbortSignal) => {
      if (groupId === '') {
        setFeedLoading(false);
        return;
      }
      setFeedLoading(true);
      setFeedError(false);
      try {
        const res = await listGroupPosts(groupId, { page: 1, limit: 50 }, signal);
        if (signal?.aborted) return;
        const chronological = [...res.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setFeedPosts(chronological);
      } catch {
        if (!signal?.aborted) setFeedError(true);
      } finally {
        if (!signal?.aborted) setFeedLoading(false);
      }
    },
    [groupId],
  );

  useEffect(() => {
    if (groupId === '') {
      setDetailLoading(false);
      setFeedLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    getGroup(groupId, controller.signal)
      .then((dto) => {
        if (controller.signal.aborted) return;
        setDetail(dto);
        setMembersCount(dto.memberCount);
        setIsJoined(dto.isJoined);
      })
      .catch(() => {
        // Keep the list-row snapshot from the prop; description just stays '—'.
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    void loadPosts(controller.signal);
    return () => controller.abort();
  }, [groupId, loadPosts]);

  const groupName = detail?.name ?? currentGroup.name;
  const groupDescription = detail?.description ? detail.description : '—';
  // BR-270: the server detail wins over the list snapshot; link only an active community.
  const community = linkableCommunity(detail ?? currentGroup);

  const performMembershipAction = async (action: 'join' | 'leave') => {
    if (groupId === '' || joinBusy) return;
    setJoinBusy(true);
    try {
      if (action === 'leave') {
        await leaveGroup(groupId);
      } else {
        await joinGroup(groupId);
      }
      const nextJoined = action === 'join';
      let nextMembers = Math.max(0, membersCount + (nextJoined ? 1 : -1));
      try {
        const refreshed = await getGroup(groupId);
        setDetail(refreshed);
        setIsJoined(refreshed.isJoined);
        setMembersCount(refreshed.memberCount);
        nextMembers = refreshed.memberCount;
        onMembershipChange?.({
          ...currentGroup,
          name: refreshed.name,
          membersCount: refreshed.memberCount,
          isJoined: refreshed.isJoined,
        });
      } catch {
        setIsJoined(nextJoined);
        setMembersCount(nextMembers);
        onMembershipChange?.({
          ...currentGroup,
          membersCount: nextMembers,
          isJoined: nextJoined,
        });
      }
    } catch {
      appAlert(groupName, t('farmer.learning.group.membershipError'), undefined, { tone: 'error' });
    } finally {
      setJoinBusy(false);
    }
  };

  const requestLeaveGroup = () => {
    if (groupId === '' || !isJoined || joinBusy) return;
    appAlert(
      t('farmer.learning.group.leaveConfirmTitle'),
      t('farmer.learning.group.leaveConfirmBody'),
      [
        { text: t('farmer.common.cancel'), style: 'cancel' },
        {
          text: t('farmer.learning.group.leaveGroup'),
          style: 'destructive',
          onPress: () => {
            void performMembershipAction('leave');
          },
        },
      ],
    );
  };

  const handleAttachMedia = async () => {
    if (!isJoined || posting) return;
    const outcome = await pickGroupPostMedia();
    if (outcome.kind === 'picked') {
      setPendingMedia(outcome.file);
    } else if (outcome.kind === 'tooLarge') {
      appAlert(groupName, t('farmer.learning.group.mediaTooLarge'), undefined, { tone: 'warning' });
    } else if (outcome.kind === 'failed') {
      appAlert(groupName, t('farmer.learning.group.mediaUploadError'), undefined, { tone: 'error' });
    }
  };

  const canSendPost =
    isJoined &&
    !posting &&
    (newPostText.trim().length > 0 || pendingMedia !== null) &&
    (newPostText.trim().length === 0 || newPostText.trim().length <= LEARNING_MESSAGE_MAX_LENGTH);

  const handleCreatePost = async () => {
    if (!canSendPost || groupId === '') return;
    setPosting(true);
    try {
      let mediaUploadId: string | undefined;
      if (pendingMedia !== null) {
        setUploadProgress(0);
        try {
          mediaUploadId = await uploadGroupPostMedia(pendingMedia, (pct) => setUploadProgress(pct));
        } catch {
          appAlert(groupName, t('farmer.learning.group.mediaUploadError'), undefined, { tone: 'error' });
          return;
        } finally {
          setUploadProgress(null);
        }
      }

      const trimmed = newPostText.trim();
      const created = await createGroupPost(groupId, {
        ...(trimmed.length > 0 ? { body: trimmed } : {}),
        ...(mediaUploadId !== undefined ? { mediaUploadId } : {}),
      });
      setFeedPosts((prev) => [...prev, created]);
      setNewPostText('');
      setPendingMedia(null);
      scrollViewRef.current?.scrollToEnd?.({ animated: true });
    } catch {
      appAlert(groupName, t('farmer.learning.group.postError'), undefined, { tone: 'error' });
    } finally {
      setPosting(false);
    }
  };

  const handleDeletePost = (postId: string) => {
    if (groupId === '') return;
    appAlert(
      t('farmer.learning.group.deletePostConfirmTitle'),
      t('farmer.learning.group.deletePostConfirmBody'),
      [
        { text: t('farmer.common.cancel'), style: 'cancel' },
        {
          text: t('farmer.learning.group.deletePost'),
          style: 'destructive',
          onPress: () => {
            void deleteGroupPost(groupId, postId)
              .then(() => {
                setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
              })
              .catch(() => {
                appAlert(groupName, t('farmer.learning.group.deletePostError'), undefined, {
                  tone: 'error',
                });
              });
          },
        },
      ],
    );
  };

  const handleToggleComments = async (postId: string) => {
    if (groupId === '') return;
    if (expandedCommentsPostId === postId) {
      setExpandedCommentsPostId(null);
      return;
    }
    setExpandedCommentsPostId(postId);
    if (commentsByPost[postId] !== undefined) return;
    setCommentsLoadingPostId(postId);
    try {
      const res = await listGroupPostComments(groupId, postId);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.items }));
    } catch {
      appAlert(groupName, t('farmer.learning.group.commentError'), undefined, { tone: 'error' });
    } finally {
      setCommentsLoadingPostId((cur) => (cur === postId ? null : cur));
    }
  };

  const handleSubmitComment = async (postId: string) => {
    if (groupId === '' || !isJoined || commentBusyPostId === postId) return;
    const text = commentDraftByPost[postId] ?? '';
    if (messageError(text) !== null) return;
    setCommentBusyPostId(postId);
    try {
      const created = await createGroupPostComment(groupId, postId, text.trim());
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), created],
      }));
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p)),
      );
      setCommentDraftByPost((prev) => ({ ...prev, [postId]: '' }));
    } catch {
      appAlert(groupName, t('farmer.learning.group.commentError'), undefined, { tone: 'error' });
    } finally {
      setCommentBusyPostId(null);
    }
  };

  const openMediaAttachment = (url: string, mimeType: string) => {
    if (isGroupImageMimeType(mimeType)) {
      setPreviewImageUrl(url);
      return;
    }
    void Linking.openURL(url).catch(() => {
      appAlert(groupName, t('farmer.learning.group.mediaUploadError'), undefined, { tone: 'error' });
    });
  };

  const renderGroupIcon = () => {
    switch (currentGroup.iconType) {
      case 'users':
        return <GroupUsersIcon size={22} color={currentGroup.iconColor} />;
      case 'medal':
        return <MedalRibbonIcon size={22} color={currentGroup.iconColor} />;
      case 'pest':
        return <PestBugIcon size={22} color={currentGroup.iconColor} />;
      case 'terrace':
        return <MountainTerraceIcon size={22} color={currentGroup.iconColor} />;
      case 'cash':
        return <BanknotesCashIcon size={22} color={currentGroup.iconColor} />;
      default:
        return <GroupUsersIcon size={22} color={currentGroup.iconColor} />;
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      {/* ── Header Bar ── */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowBackIcon size={18} color={P.greenDeep1} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Group</Text>
        {isJoined ? (
          <TouchableOpacity
            style={styles.headerLeaveButton}
            onPress={requestLeaveGroup}
            disabled={joinBusy || groupId === ''}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.learning.group.leaveGroup')}
            testID="groupDetail.headerLeaveButton"
          >
            {joinBusy ? (
              <ActivityIndicator size="small" color={P.twGray600} />
            ) : (
              <LeaveIcon size={18} color={P.twGray600} />
            )}
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.headerDivider} />

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={formKeyboardBehavior(Platform.OS)}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => {
            if (feedPosts.length > 0) {
              scrollViewRef.current?.scrollToEnd?.({ animated: false });
            }
          }}
        >
          {/* ── Top Group Card ── */}
          <View style={styles.groupHeaderCard}>
            <View style={styles.groupTopRow}>
              <View style={[styles.groupIconBox, { backgroundColor: currentGroup.iconBg }]}>
                {renderGroupIcon()}
              </View>
              <View style={styles.groupTitleWrap}>
                <Text style={styles.groupName}>{groupName}</Text>
                <Text style={styles.groupMembers}>
                  {t('farmer.learning.group.membersCount', { count: membersCount })}
                </Text>
                {community !== null ? (
                  <TouchableOpacity
                    style={hubStyles.groupPartOfLink}
                    onPress={() => onOpenCommunity?.(community)}
                    disabled={!onOpenCommunity}
                    activeOpacity={0.7}
                    accessibilityRole={onOpenCommunity ? 'link' : 'text'}
                    accessibilityLabel={t('farmer.learningHub.groups.partOfA11y', { name: community.name })}
                    testID="groupDetail.partOf"
                  >
                    <Text style={styles.groupMembers} numberOfLines={1}>
                      {t('farmer.learningHub.groups.partOf', { name: community.name })}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {detailLoading ? (
              <ActivityIndicator size="small" color={P.greenDeep1} style={styles.descriptionLoader} />
            ) : (
              <Text style={[styles.groupDescription, !isJoined && styles.groupDescriptionWithBtn]}>
                {groupDescription}
              </Text>
            )}

            {!isJoined ? (
              <TouchableOpacity
                style={[styles.leaveGroupButton, styles.joinGroupButton]}
                onPress={() => void performMembershipAction('join')}
                disabled={joinBusy || groupId === ''}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.learning.group.joinGroup')}
                testID="groupDetail.joinLeaveButton"
              >
                {joinBusy ? (
                  <ActivityIndicator size="small" color={P.greenDeep1} />
                ) : (
                  <>
                    <JoinPlusIcon size={18} color={P.greenDeep1} />
                    <Text style={styles.joinGroupButtonText}>
                      {t('farmer.learning.group.joinGroup')}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null}
          </View>

          {/* ── GROUP FEED Header ── */}
          <Text style={styles.sectionHeaderTitle}>GROUP FEED</Text>

          {/* ── Posts List ── */}
          {feedLoading ? (
            <ActivityIndicator size="small" color={P.greenDeep1} style={{ marginVertical: 24 }} />
          ) : feedError ? (
            <View style={styles.emptyPosts}>
              <Text style={styles.emptyPostsTitle}>{t('farmer.learning.group.feedError')}</Text>
              <TouchableOpacity
                style={styles.retryFeedBtn}
                onPress={() => void loadPosts()}
                accessibilityRole="button"
              >
                <Text style={styles.retryFeedText}>{t('farmer.learning.group.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : feedPosts.length === 0 ? (
            <View style={styles.emptyPosts}>
              <Text style={styles.emptyPostsTitle}>{t('farmer.learning.group.postsEmpty')}</Text>
              <Text style={styles.emptyPostsHint}>{t('farmer.learning.group.postsEmptyHint')}</Text>
            </View>
          ) : null}

          {feedPosts.map((post) => {
            const commentsExpanded = expandedCommentsPostId === post.id;
            const comments = commentsByPost[post.id] ?? [];
            const commentsLoading = commentsLoadingPostId === post.id;
            const commentDraft = commentDraftByPost[post.id] ?? '';
            const commentSending = commentBusyPostId === post.id;

            return (
              <View
                key={post.id}
                style={[
                  styles.postCard,
                  post.isSelf && styles.postCardSelfHighlight,
                ]}
              >
                {/* Author Row */}
                <View style={styles.postAuthorRow}>
                  <View
                    style={[
                      styles.avatarCircle,
                      { backgroundColor: post.isSelf ? P.greenDeep1 : P.twGray600 },
                    ]}
                  >
                    <Text style={styles.avatarText}>
                      {authorInitials(post.authorName, post.isSelf)}
                    </Text>
                  </View>
                  <View style={styles.postAuthorTextWrap}>
                    <Text style={styles.postAuthorName}>
                      {post.isSelf
                        ? 'You'
                        : post.authorRole === 'ADMIN'
                          ? `${post.authorName} · Admin`
                          : post.authorName}
                    </Text>
                    <Text style={styles.postDate}>{formatPostDate(post.createdAt)}</Text>
                  </View>
                  {post.isSelf && (
                    <TouchableOpacity
                      onPress={() => handleDeletePost(post.id)}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.learning.group.deletePost')}
                      testID={`groupDetail.deletePost.${post.id}`}
                    >
                      <Text style={styles.deletePostText}>
                        {t('farmer.learning.group.deletePost')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Post Body Text */}
                {post.body.trim().length > 0 && (
                  <Text style={styles.postBodyText}>{post.body}</Text>
                )}

                {/* Attached Media */}
                {post.media !== null &&
                  (isGroupImageMimeType(post.media.mimeType) ? (
                    <TouchableOpacity
                      onPress={() => openMediaAttachment(post.media!.url, post.media!.mimeType)}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.learning.group.openMedia')}
                      testID={`groupDetail.postImage.${post.id}`}
                    >
                      <Image
                        source={{ uri: post.media.url }}
                        style={styles.postImage}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.postDocPill}
                      onPress={() => openMediaAttachment(post.media!.url, post.media!.mimeType)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      testID={`groupDetail.postDoc.${post.id}`}
                    >
                      <DocumentIcon size={18} color={P.greenDeep1} />
                      <Text style={styles.postDocPillText}>
                        {t('farmer.learning.group.pdfAttachment')} · {t('farmer.learning.group.openMedia')}
                      </Text>
                    </TouchableOpacity>
                  ))}

                {/* Comments Footer */}
                <TouchableOpacity
                  style={styles.postFooter}
                  onPress={() => void handleToggleComments(post.id)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  testID={`groupDetail.toggleComments.${post.id}`}
                >
                  <CommentBubbleIcon size={15} color={P.greyMid1} />
                  <Text style={styles.postCommentsCount}>
                    {commentsLabel(post.commentsCount)}
                  </Text>
                </TouchableOpacity>

                {/* Comments Drawer */}
                {commentsExpanded && (
                  <View style={styles.commentsSection} testID={`groupDetail.comments.${post.id}`}>
                    {commentsLoading ? (
                      <ActivityIndicator size="small" color={P.greenDeep1} />
                    ) : comments.length === 0 ? (
                      <Text style={styles.commentsEmptyText}>
                        {t('farmer.learning.group.commentsEmpty')}
                      </Text>
                    ) : (
                      comments.map((c) => (
                        <View key={c.id} style={styles.commentRow}>
                          <Text style={styles.commentAuthor}>
                            {c.isSelf
                              ? 'You'
                              : c.authorRole === 'ADMIN'
                                ? `${c.authorName} · Admin`
                                : c.authorName}
                          </Text>
                          <Text style={styles.commentBody}>{c.body}</Text>
                        </View>
                      ))
                    )}

                    {isJoined && (
                      <View style={styles.commentComposerRow}>
                        <TextInput
                          style={styles.commentInput}
                          placeholder={t('farmer.learning.group.commentPlaceholder')}
                          placeholderTextColor={P.greyMid2}
                          value={commentDraft}
                          onChangeText={(val) =>
                            setCommentDraftByPost((prev) => ({ ...prev, [post.id]: val }))
                          }
                          maxLength={LEARNING_MESSAGE_MAX_LENGTH}
                          testID={`groupDetail.commentInput.${post.id}`}
                        />
                        <TouchableOpacity
                          style={[
                            styles.commentSendBtn,
                            (messageError(commentDraft) !== null || commentSending) &&
                              styles.sendButtonInactive,
                          ]}
                          disabled={messageError(commentDraft) !== null || commentSending}
                          onPress={() => void handleSubmitComment(post.id)}
                          accessibilityRole="button"
                          testID={`groupDetail.sendComment.${post.id}`}
                        >
                          {commentSending ? (
                            <ActivityIndicator size="small" color={P.weatherCloudWhite} />
                          ) : (
                            <SendPlaneIcon size={14} color={P.weatherCloudWhite} />
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })}

          <View style={{ height: 12 }} />
        </ScrollView>

        {/* ── Docked Bottom Composer / Join Notice ── */}
        <View style={[styles.bottomDock, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          {isJoined ? (
            <View style={styles.composerWrap}>
              {pendingMedia !== null && (
                <View style={styles.pendingMediaCard} testID="groupDetail.pendingMedia">
                  {isGroupImageMimeType(pendingMedia.contentType) ? (
                    <Image source={{ uri: pendingMedia.uri }} style={styles.pendingThumb} />
                  ) : (
                    <View style={styles.pendingDocIcon}>
                      <DocumentIcon size={20} color={P.greenDeep1} />
                    </View>
                  )}
                  <View style={styles.pendingMediaMeta}>
                    <Text style={styles.pendingMediaName} numberOfLines={1}>
                      {pendingMedia.name}
                    </Text>
                    {uploadProgress !== null && (
                      <Text style={styles.pendingMediaProgress}>
                        {t('farmer.learning.group.mediaUploading')} ({uploadProgress}%)
                      </Text>
                    )}
                  </View>
                  {!posting && (
                    <TouchableOpacity
                      style={styles.removeMediaBtn}
                      onPress={() => setPendingMedia(null)}
                      accessibilityRole="button"
                      accessibilityLabel={t('farmer.learning.group.removeMediaLabel')}
                    >
                      <Text style={styles.removeMediaText}>✕</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              <View style={styles.shareBoxRow}>
                <TouchableOpacity
                  style={styles.attachButton}
                  onPress={() => void handleAttachMedia()}
                  disabled={posting}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t('farmer.learning.group.attachMediaLabel')}
                  testID="groupDetail.attachMediaButton"
                >
                  <AttachMediaIcon size={20} color={P.greenDeep1} />
                </TouchableOpacity>
                <TextInput
                  style={styles.shareInput}
                  placeholder={t('farmer.learning.group.sharePlaceholder')}
                  placeholderTextColor={P.greyMid2}
                  value={newPostText}
                  onChangeText={setNewPostText}
                  maxLength={LEARNING_MESSAGE_MAX_LENGTH}
                  accessibilityLabel="Share with group"
                  testID="groupDetail.postInput"
                />
                <TouchableOpacity
                  style={[styles.sendButton, !canSendPost && styles.sendButtonInactive]}
                  onPress={() => void handleCreatePost()}
                  disabled={!canSendPost}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Post message"
                  testID="groupDetail.sendPostButton"
                >
                  {posting ? (
                    <ActivityIndicator size="small" color={P.weatherCloudWhite} />
                  ) : (
                    <SendPlaneIcon size={18} color={P.weatherCloudWhite} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.joinPromptBanner} testID="groupDetail.joinToPostBanner">
              <Text style={styles.joinPromptText}>{t('farmer.learning.group.joinToPostBanner')}</Text>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Fullscreen Image Preview Modal */}
      <Modal
        visible={previewImageUrl !== null}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <View style={[styles.imagePreviewOverlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
          <TouchableOpacity
            style={styles.imagePreviewClose}
            onPress={() => setPreviewImageUrl(null)}
            accessibilityRole="button"
            accessibilityLabel={t('farmer.common.close')}
          >
            <Text style={styles.imagePreviewCloseText}>✕</Text>
          </TouchableOpacity>
          {previewImageUrl !== null && (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.imagePreviewFull}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: P.weatherCloudWhite,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerTitle: {
    flex: 1,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.textDark,
    letterSpacing: -0.2,
  },
  headerLeaveButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  headerDivider: {
    height: 1,
    backgroundColor: P.tanTint3,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 30,
  },

  // Group Header Card
  groupHeaderCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.tanTint2,
    padding: 16,
    marginBottom: 16,
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  groupTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  groupIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  groupTitleWrap: {
    flex: 1,
  },
  groupName: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: colors.textDark,
    marginBottom: 2,
  },
  groupMembers: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.greyMid1,
  },
  groupDescription: {
    fontSize: typography.body,
    color: P.twGray600,
    lineHeight: 19,
  },
  groupDescriptionWithBtn: {
    marginBottom: 14,
  },
  descriptionLoader: {
    alignSelf: 'flex-start',
    marginBottom: 14,
  },
  emptyPosts: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  emptyPostsTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: colors.textDark,
    textAlign: 'center',
  },
  emptyPostsHint: {
    fontSize: typography.body,
    color: P.greyMid1,
    textAlign: 'center',
    marginTop: 4,
  },
  leaveGroupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: P.weatherCloudWhite,
    borderWidth: 1.5,
    borderColor: P.creamTint6,
    borderRadius: 14,
    paddingVertical: 12,
  },
  leaveGroupButtonText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.twGray600,
  },
  joinGroupButton: {
    backgroundColor: P.lightGreen,
    borderColor: P.green100,
  },
  joinGroupButtonText: {
    fontSize: typography.body,
    fontWeight: '700',
    color: P.greenDeep1,
  },

  // Docked Bottom Share Input Box & Media Composer
  bottomDock: {
    backgroundColor: P.weatherCloudWhite,
    borderTopWidth: 1,
    borderTopColor: P.tanTint3,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  composerWrap: {
    gap: 10,
  },
  pendingMediaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: P.lightGreen,
    borderWidth: 1,
    borderColor: P.green100,
    borderRadius: 12,
    padding: 8,
  },
  pendingThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  pendingDocIcon: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: P.weatherCloudWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingMediaMeta: {
    flex: 1,
  },
  pendingMediaName: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: colors.textDark,
  },
  pendingMediaProgress: {
    fontSize: typography.caption,
    color: P.greenDeep1,
    marginTop: 2,
  },
  removeMediaBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: P.weatherCloudWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeMediaText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.twGray600,
  },
  shareBoxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  attachButton: {
    width: 44,
    height: 46,
    borderRadius: 14,
    backgroundColor: P.lightGreen,
    borderWidth: 1,
    borderColor: P.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareInput: {
    flex: 1,
    height: 46,
    backgroundColor: P.tanTint1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: typography.body,
    color: colors.textDark,
  },
  sendButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: P.greenDeep1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 2,
  },
  sendButtonInactive: {
    opacity: 0.55,
  },
  joinPromptBanner: {
    backgroundColor: P.twAmber50,
    borderWidth: 1,
    borderColor: P.twAmber200,
    borderRadius: 12,
    padding: 12,
  },
  joinPromptText: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.twAmber900,
    textAlign: 'center',
  },
  retryFeedBtn: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: P.lightGreen,
  },
  retryFeedText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.greenDeep1,
  },

  // Section Header
  sectionHeaderTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '800',
    color: P.greyMid1,
    letterSpacing: 0.8,
    marginBottom: 12,
  },

  // Feed Posts
  postCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.tanTint2,
    padding: 14,
    marginBottom: 12,
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  postCardSelfHighlight: {
    borderColor: P.greenPaleBg,
  },
  postAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  avatarText: {
    color: P.weatherCloudWhite,
    fontSize: typography.caption,
    fontWeight: '800',
  },
  postAuthorTextWrap: {
    flex: 1,
  },
  postAuthorName: {
    fontSize: typography.body,
    fontWeight: '800',
    color: colors.textDark,
    marginBottom: 1,
  },
  postDate: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  postBodyText: {
    fontSize: typography.body,
    color: P.twGray700,
    lineHeight: 19,
    marginBottom: 10,
  },
  postFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  postCommentsCount: {
    fontSize: typography.bodySmall,
    fontWeight: '600',
    color: P.greyMid1,
  },
  deletePostText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twRed600,
  },
  postImage: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    marginBottom: 10,
    backgroundColor: P.tanTint1,
  },
  postDocPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: P.lightGreen,
    borderWidth: 1,
    borderColor: P.green100,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  postDocPillText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.greenDeep1,
  },
  commentsSection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: P.tanTint2,
    gap: 8,
  },
  commentsEmptyText: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
  },
  commentRow: {
    backgroundColor: P.tanTint1,
    borderRadius: 10,
    padding: 10,
  },
  commentAuthor: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textDark,
    marginBottom: 2,
  },
  commentBody: {
    fontSize: typography.bodySmall,
    color: P.twGray700,
  },
  commentComposerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  commentInput: {
    flex: 1,
    height: 38,
    backgroundColor: P.tanTint1,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: typography.bodySmall,
    color: colors.textDark,
  },
  commentSendBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: P.greenDeep1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePreviewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  imagePreviewClose: {
    alignSelf: 'flex-end',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  imagePreviewCloseText: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
  imagePreviewFull: {
    flex: 1,
    width: '100%',
  },
});
