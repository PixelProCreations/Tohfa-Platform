import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView, EmptyState } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, authPalette as P, typography } from '../../theme';
import { LEARNING_SEARCH_MAX_LENGTH } from './learningValidation';
import {
  listGroups as fetchGroups,
  joinGroup,
  leaveGroup,
  type LearningGroupDto,
} from '../../api/learning';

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

function SearchIcon({ size = 18, color = P.greyMid2 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Path d="M20 20L16 16" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CheckmarkIcon({ size = 13, color = P.greenDeep1 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17L4 12"
        stroke={color}
        strokeWidth="2.8"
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

function CloseIcon({ size = 20, color = P.twGray700 }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

// ── Types & Data ─────────────────────────────────────────────────────────────

export interface GroupItem {
  id: string;
  name: string;
  membersCount: number;
  iconType: 'users' | 'medal' | 'pest' | 'terrace' | 'cash';
  iconBg: string;
  iconColor: string;
  isJoined: boolean;
  recentDiscussion?: string;
  /** BR-270: the group's community. Optional so a hand-built item (placeholder) need not set it. */
  communityId?: string | null;
  /** BR-270: non-null only while that community is active — link it only then. */
  communityName?: string | null;
}

const GROUP_ICON_MAP: Record<string, { iconType: GroupItem['iconType']; iconBg: string; iconColor: string }> = {
  organic: { iconType: 'medal', iconBg: '#E3F2FD', iconColor: '#1565C0' },
  pest: { iconType: 'pest', iconBg: '#FFF3E0', iconColor: '#E65100' },
  marketing: { iconType: 'cash', iconBg: '#F3E5F5', iconColor: '#7B1FA2' },
  terrace: { iconType: 'terrace', iconBg: '#EFEBE9', iconColor: '#4E342E' },
  general: { iconType: 'users', iconBg: '#E8F5E9', iconColor: '#2E7D32' },
};
const DEFAULT_GROUP_ICON = { iconType: 'users' as const, iconBg: '#E8F5E9', iconColor: '#2E7D32' };

function mapGroupDto(dto: LearningGroupDto): GroupItem {
  const icons = GROUP_ICON_MAP[dto.category] ?? DEFAULT_GROUP_ICON;
  return {
    id: dto.id,
    name: dto.name,
    membersCount: dto.memberCount,
    iconType: icons.iconType,
    iconBg: icons.iconBg,
    iconColor: icons.iconColor,
    isJoined: dto.isJoined,
    communityId: dto.communityId,
    communityName: dto.communityName,
  };
}

import { GroupDetailScreen } from './GroupDetailScreen';

interface GroupsScreenProps {
  onBack: () => void;
  onNavigateToGroupDetail?: ((group: GroupItem) => void) | undefined;
}

export function GroupsScreen({ onBack, onNavigateToGroupDetail }: GroupsScreenProps): React.JSX.Element {
  const [searchQuery, setSearchQuery] = useState('');
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [activeGroupDetail, setActiveGroupDetail] = useState<GroupItem | null>(null);
  const [loading, setLoading] = useState(true);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchGroups();
      setGroups(res.items.map(mapGroupDto));
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadGroups(); }, [loadGroups]);

  const filteredGroups = groups.filter((g) =>
    g.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const toggleJoin = useCallback(async (groupId: string) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group) return;
    try {
      if (group.isJoined) {
        await leaveGroup(groupId);
      } else {
        await joinGroup(groupId);
      }
      const res = await fetchGroups();
      setGroups(res.items.map(mapGroupDto));
    } catch {
      // Silently fail — the UI stays unchanged.
    }
  }, [groups]);

  const handleOpenGroupDetail = (group: GroupItem) => {
    if (onNavigateToGroupDetail) {
      onNavigateToGroupDetail(group);
    } else {
      setActiveGroupDetail(group);
    }
  };

  if (activeGroupDetail) {
    return (
      <GroupDetailScreen
        group={activeGroupDetail}
        onBack={() => setActiveGroupDetail(null)}
        onMembershipChange={(updated) => {
          setActiveGroupDetail(updated);
          setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
        }}
      />
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.screen}>
        <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={onBack} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Go back">
            <ArrowBackIcon size={18} color={P.greenDeep1} />
          </TouchableOpacity>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>Groups</Text>
            <Text style={styles.headerSubtitle}>Loading...</Text>
          </View>
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={P.greenDeep1} />
        </View>
      </SafeAreaView>
    );
  }

  const renderGroupIcon = (item: GroupItem) => {
    switch (item.iconType) {
      case 'users':
        return <GroupUsersIcon size={22} color={item.iconColor} />;
      case 'medal':
        return <MedalRibbonIcon size={22} color={item.iconColor} />;
      case 'pest':
        return <PestBugIcon size={22} color={item.iconColor} />;
      case 'terrace':
        return <MountainTerraceIcon size={22} color={item.iconColor} />;
      case 'cash':
        return <BanknotesCashIcon size={22} color={item.iconColor} />;
      default:
        return <GroupUsersIcon size={22} color={item.iconColor} />;
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />

      {/* ── Top Header ── */}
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
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>Groups</Text>
          <Text style={styles.headerSubtitle}>Peer discussion · {groups.length} groups</Text>
        </View>
      </View>
      <View style={styles.headerDivider} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Search Input ── */}
        <View style={styles.searchContainer}>
          <SearchIcon size={18} color={P.greyMid2} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search groups..."
            placeholderTextColor={P.greyMid2}
            value={searchQuery}
            onChangeText={setSearchQuery}
            maxLength={LEARNING_SEARCH_MAX_LENGTH}
            accessibilityLabel="Search groups"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearSearchBtn}>
              <CloseIcon size={16} color={P.greyMid2} />
            </TouchableOpacity>
          )}
        </View>

        {/* ── Group Cards List ── */}
        <View style={styles.groupsList}>
          {filteredGroups.map((group) => (
            <TouchableOpacity
              key={group.id}
              style={styles.groupCard}
              activeOpacity={0.9}
              onPress={() => handleOpenGroupDetail(group)}
              accessibilityRole="button"
              accessibilityLabel={`${group.name}, ${group.membersCount} members, ${group.isJoined ? 'Joined' : 'Not joined'}`}
            >
              {/* Group Icon Container */}
              <View style={[styles.iconBox, { backgroundColor: group.iconBg }]}>
                {renderGroupIcon(group)}
              </View>

              {/* Group Info */}
              <View style={styles.groupInfo}>
                <Text style={styles.groupName} numberOfLines={1}>
                  {group.name}
                </Text>
                <Text style={styles.groupMembersText}>{group.membersCount} members</Text>
              </View>

              {/* Action Button: Joined vs Join */}
              {group.isJoined ? (
                <TouchableOpacity
                  style={styles.joinedBadge}
                  onPress={() => toggleJoin(group.id)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Leave group"
                >
                  <CheckmarkIcon size={12} color={P.greenDeep1} />
                  <Text style={styles.joinedBadgeText}>Joined</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.joinButton}
                  onPress={() => toggleJoin(group.id)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Join group"
                >
                  <Text style={styles.joinButtonText}>Join</Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          ))}

          {filteredGroups.length === 0 && (
            <EmptyState
              variant="screen"
              iconName="search"
              title={t('farmer.learning.groups.emptyTitle')}
              message={t('farmer.learning.groups.emptyHint')}
            />
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.weatherCloudWhite,
  },

  // Header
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
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.textDark,
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.greyMid1,
    marginTop: 1,
  },
  headerDivider: {
    height: 1,
    backgroundColor: P.tanTint3,
  },

  // Scroll View
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 30,
  },

  // Search Input Bar
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.tanTint1,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.body,
    color: colors.textDark,
    marginLeft: 10,
    paddingVertical: 0,
  },
  clearSearchBtn: {
    padding: 4,
  },

  // Groups List
  groupsList: {
    gap: 12,
  },
  groupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.tanTint2,
    padding: 14,
    shadowColor: P.nearBlackDark1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1.5,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  groupInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  groupName: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: colors.textDark,
    marginBottom: 3,
  },
  groupMembersText: {
    fontSize: typography.bodySmall,
    fontWeight: '500',
    color: P.greyMid1,
  },

  // Joined Badge (Pill)
  joinedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: P.lightGreen,
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  joinedBadgeText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.greenDeep1,
  },

  // Join Button (Dark Green Pill)
  joinButton: {
    backgroundColor: P.greenDeep1,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButtonText: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.weatherCloudWhite,
  },

  // Empty State

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: P.weatherCloudWhite,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: 30,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconBoxMini: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: colors.textDark,
  },
  modalSub: {
    fontSize: typography.bodySmall,
    color: P.greyMid1,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: P.twGray100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discussionBox: {
    backgroundColor: P.tanTint1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 18,
  },
  discussionLabel: {
    fontSize: typography.bodySmall,
    fontWeight: '800',
    color: colors.textDark,
    marginBottom: 6,
  },
  discussionText: {
    fontSize: typography.body,
    color: P.twGray600,
    lineHeight: 19,
  },
  modalJoinBtn: {
    backgroundColor: P.greenDeep1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalJoinBtnText: {
    color: P.weatherCloudWhite,
    fontSize: typography.body,
    fontWeight: '800',
  },
  modalLeaveBtn: {
    backgroundColor: P.twRed100,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalLeaveBtnText: {
    color: P.twRed600,
    fontSize: typography.body,
    fontWeight: '800',
  },
});
