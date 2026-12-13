import React from 'react';
import { Text, View } from 'react-native';
import type { GroupItem } from '../GroupsScreen';
import { GroupCard, type CommunityRef } from './GroupCard';
import { lh } from './i18n';
import { styles } from './styles';

interface Props {
  groups: GroupItem[];
  onOpen: (group: GroupItem) => void;
  onToggleJoin: (groupId: string) => void;
  /** BR-270: opens the community from a card's "Part of <community>" line. */
  onOpenCommunity?: ((community: CommunityRef) => void) | undefined;
}

export function GroupsTab({ groups, onOpen, onToggleJoin, onOpenCommunity }: Props): React.JSX.Element {
  return (
    <View style={styles.tabContentContainer}>
      <Text style={styles.sectionHeaderTitle}>
        {lh('groups.header', { count: groups.length })}
      </Text>
      {groups.map((group) => (
        <GroupCard
          key={group.id}
          group={group}
          onOpen={onOpen}
          onToggleJoin={onToggleJoin}
          onOpenCommunity={onOpenCommunity}
        />
      ))}
    </View>
  );
}
