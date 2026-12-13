import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { GroupItem } from '../GroupsScreen';
import { ICON } from './constants';
import { lh } from './i18n';
import {
  BanknotesCashIcon,
  GroupUsersIcon,
  MedalRibbonIcon,
  MountainTerraceIcon,
  PestBugIcon,
} from './icons';
import { styles } from './styles';

/** BR-270: the community a group belongs to, as the "Part of" link opens it. */
export interface CommunityRef {
  id: string;
  name: string;
}

/**
 * The group's community to link, or null. Only when communityName is non-null:
 * the server keeps communityId on a group whose community was archived, and
 * opening that id would 404 (BR-270).
 */
export function linkableCommunity(group: {
  communityId?: string | null | undefined;
  communityName?: string | null | undefined;
}): CommunityRef | null {
  if (typeof group.communityName !== 'string' || typeof group.communityId !== 'string') return null;
  return { id: group.communityId, name: group.communityName };
}

function renderGroupIcon(item: GroupItem): React.JSX.Element {
  switch (item.iconType) {
    case 'medal':
      return <MedalRibbonIcon size={ICON.group} color={item.iconColor} />;
    case 'pest':
      return <PestBugIcon size={ICON.group} color={item.iconColor} />;
    case 'terrace':
      return <MountainTerraceIcon size={ICON.group} color={item.iconColor} />;
    case 'cash':
      return <BanknotesCashIcon size={ICON.group} color={item.iconColor} />;
    case 'users':
    default:
      return <GroupUsersIcon size={ICON.group} color={item.iconColor} />;
  }
}

interface Props {
  group: GroupItem;
  onOpen: (group: GroupItem) => void;
  onToggleJoin: (groupId: string) => void;
  /**
   * Shows "Part of <community>" when the group has a linkable community. Left
   * out where every card is already inside that community (community detail).
   */
  onOpenCommunity?: ((community: CommunityRef) => void) | undefined;
}

/** One group row: used by the Groups tab and by the community detail. */
export function GroupCard({ group, onOpen, onToggleJoin, onOpenCommunity }: Props): React.JSX.Element {
  const community = onOpenCommunity ? linkableCommunity(group) : null;
  return (
    <TouchableOpacity
      style={styles.groupCard}
      onPress={() => onOpen(group)}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel={lh('groups.a11y', { name: group.name, count: group.membersCount })}
      testID="learningHub.groupCard"
    >
      <View style={[styles.groupIconBox, { backgroundColor: group.iconBg }]}>
        {renderGroupIcon(group)}
      </View>
      <View style={styles.groupDetails}>
        <Text style={styles.groupName}>{group.name}</Text>
        <Text style={styles.groupSubtitle}>
          {lh('groups.members', { count: group.membersCount })}
        </Text>
        {community !== null && onOpenCommunity ? (
          <TouchableOpacity
            style={styles.groupPartOfLink}
            onPress={() => onOpenCommunity(community)}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel={lh('groups.partOfA11y', { name: community.name })}
            testID="learningHub.groupPartOf"
          >
            <Text style={styles.groupSubtitle} numberOfLines={1}>
              {lh('groups.partOf', { name: community.name })}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {group.isJoined ? (
        <TouchableOpacity
          style={[styles.groupActionBtn, styles.groupActionBtnJoined]}
          onPress={() => onToggleJoin(group.id)}
          activeOpacity={0.75}
        >
          <Text style={styles.groupActionBtnTextJoined}>{lh('groups.joined')}</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={styles.groupActionBtn}
          onPress={() => onToggleJoin(group.id)}
          activeOpacity={0.8}
        >
          <Text style={styles.groupActionBtnText}>{lh('groups.join')}</Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}
