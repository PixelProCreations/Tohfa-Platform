import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { GroupItem } from './GroupsScreen';
import { t } from '../../../../i18n/farmer';
import { colors, authPalette as P, typography } from '../../theme';
import { getGroup, type LearningGroupDto } from '../../api/learning';
import { LEARNING_MESSAGE_MAX_LENGTH, messageError } from './learningValidation';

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

// ── Types & Feed Data ────────────────────────────────────────────────────────

export interface FeedPost {
  id: string;
  authorName: string;
  authorInitials: string;
  avatarBg: string;
  date: string;
  body: string;
  commentsCount: number;
  isSelf?: boolean;
}

/**
 * Shown only when the screen is opened without a `group` prop. Nothing here is
 * a real group: the name is an em-dash and the counts are zero, so a missing
 * prop can never be mistaken for a group the farmer belongs to.
 */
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
}

export function GroupDetailScreen({
  group = PLACEHOLDER_GROUP,
  onBack,
}: GroupDetailScreenProps): React.JSX.Element {
  const currentGroup = group;
  const groupId = group.id;
  // Fresh server detail (description, memberCount, isJoined); the prop is the list-row snapshot.
  const [detail, setDetail] = useState<LearningGroupDto | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(groupId !== '');
  const [isJoined, setIsJoined] = useState(group.isJoined);
  const [membersCount, setMembersCount] = useState(group.membersCount);
  const [newPostText, setNewPostText] = useState('');
  // No group-feed endpoint exists under /farmers/me/learning/groups/*, so the
  // feed starts empty; it only holds what the farmer posts in this session.
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);

  useEffect(() => {
    if (groupId === '') {
      setDetailLoading(false);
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
    return () => controller.abort();
  }, [groupId]);

  const groupName = detail?.name ?? currentGroup.name;
  const groupDescription = detail?.description ? detail.description : '—';

  const toggleJoinStatus = () => {
    if (isJoined) {
      setIsJoined(false);
      setMembersCount((prev) => prev - 1);
    } else {
      setIsJoined(true);
      setMembersCount((prev) => prev + 1);
    }
  };

  const handleCreatePost = () => {
    if (messageError(newPostText) !== null) return;

    const newPost: FeedPost = {
      id: `post-${Date.now()}`,
      authorName: 'You',
      authorInitials: 'You',
      avatarBg: P.greenDeep1,
      date: 'Today',
      body: newPostText.trim(),
      commentsCount: 0,
      isSelf: true,
    };

    setFeedPosts([newPost, ...feedPosts]);
    setNewPostText('');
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
      </View>
      <View style={styles.headerDivider} />

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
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
              </View>
            </View>

            {detailLoading ? (
              <ActivityIndicator size="small" color={P.greenDeep1} style={styles.descriptionLoader} />
            ) : (
              <Text style={styles.groupDescription}>{groupDescription}</Text>
            )}

            {/* Leave / Join Group Button */}
            <TouchableOpacity
              style={[styles.leaveGroupButton, !isJoined && styles.joinGroupButton]}
              onPress={toggleJoinStatus}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={isJoined ? 'Leave group' : 'Join group'}
            >
              {isJoined ? (
                <>
                  <LeaveIcon size={18} color={P.twGray600} />
                  <Text style={styles.leaveGroupButtonText}>Leave group</Text>
                </>
              ) : (
                <>
                  <JoinPlusIcon size={18} color={P.greenDeep1} />
                  <Text style={styles.joinGroupButtonText}>Join group</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* ── Share Something Box ── */}
          <View style={styles.shareBoxRow}>
            <TextInput
              style={styles.shareInput}
              placeholder="Share something with the group..."
              placeholderTextColor={P.greyMid2}
              value={newPostText}
              onChangeText={setNewPostText}
              maxLength={LEARNING_MESSAGE_MAX_LENGTH}
              accessibilityLabel="Share with group"
            />
            <TouchableOpacity
              style={[styles.sendButton, !newPostText.trim() && styles.sendButtonInactive]}
              onPress={handleCreatePost}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Post message"
            >
              <SendPlaneIcon size={18} color={P.weatherCloudWhite} />
            </TouchableOpacity>
          </View>

          {/* ── GROUP FEED Header ── */}
          <Text style={styles.sectionHeaderTitle}>GROUP FEED</Text>

          {/* ── Posts List ── */}
          {feedPosts.length === 0 && (
            <View style={styles.emptyPosts}>
              <Text style={styles.emptyPostsTitle}>{t('farmer.learning.group.postsEmpty')}</Text>
              <Text style={styles.emptyPostsHint}>{t('farmer.learning.group.postsEmptyHint')}</Text>
            </View>
          )}
          {feedPosts.map((post) => (
            <View
              key={post.id}
              style={[
                styles.postCard,
                post.isSelf && styles.postCardSelfHighlight,
              ]}
            >
              {/* Author Row */}
              <View style={styles.postAuthorRow}>
                <View style={[styles.avatarCircle, { backgroundColor: post.avatarBg }]}>
                  <Text style={styles.avatarText}>{post.authorInitials}</Text>
                </View>
                <View style={styles.postAuthorTextWrap}>
                  <Text style={styles.postAuthorName}>{post.authorName}</Text>
                  <Text style={styles.postDate}>{post.date}</Text>
                </View>
              </View>

              {/* Post Body Text */}
              <Text style={styles.postBodyText}>{post.body}</Text>

              {/* Comments Footer */}
              <View style={styles.postFooter}>
                <CommentBubbleIcon size={15} color={P.greyMid1} />
                <Text style={styles.postCommentsCount}>
                  {post.commentsCount} comments
                </Text>
              </View>
            </View>
          ))}

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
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
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.textDark,
    letterSpacing: -0.2,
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

  // Share Input Box
  shareBoxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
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
    opacity: 0.85,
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
});
