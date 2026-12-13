import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { EmptyState, ErrorState } from '@tohfa/mobile-ui';
import { authPalette as P } from '../../../theme';
import { listCommunities, type LearningCommunityDto } from '../../../api/learning';
import { ICON } from './constants';
import { lh } from './i18n';
import { GroupUsersIcon } from './icons';
import { styles } from './styles';

/**
 * BR-270: the server caps a page at 100. One page covers the Nilgiris
 * communities for now; if `total` ever exceeds it, this needs paging.
 */
const COMMUNITY_PAGE = { page: 1, limit: 100 } as const;

type CommunitiesState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; items: LearningCommunityDto[] };

/** Loads the communities list; refetched each time the tab is shown, so membership stays current. */
function useCommunities(): { state: CommunitiesState; retry: () => void } {
  const [state, setState] = useState<CommunitiesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    listCommunities(COMMUNITY_PAGE, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setState({ status: 'ready', items: res.items });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', error });
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}

/** "N members · M groups" — shared by the community card and the community detail. */
export function communityCounts(community: Pick<LearningCommunityDto, 'memberCount' | 'groupCount'>): string {
  return lh('communities.counts', { members: community.memberCount, groups: community.groupCount });
}

/** One community row, in the group card's visual style. */
function CommunityCard({
  community,
  onOpen,
}: {
  community: LearningCommunityDto;
  onOpen: (community: LearningCommunityDto) => void;
}): React.JSX.Element {
  const description = community.description?.trim() ?? '';
  return (
    <TouchableOpacity
      style={styles.groupCard}
      onPress={() => onOpen(community)}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel={lh('communities.a11y', {
        name: community.name,
        members: community.memberCount,
        groups: community.groupCount,
      })}
      testID="learningHub.communityCard"
    >
      <View style={styles.groupIconBox}>
        <GroupUsersIcon size={ICON.group} color={P.greenDeep1} />
      </View>
      <View style={styles.groupDetails}>
        <Text style={styles.groupName}>{community.name}</Text>
        {description !== '' ? (
          <Text
            style={styles.communityDescription}
            numberOfLines={2}
            testID="learningHub.communityDescription"
          >
            {description}
          </Text>
        ) : null}
        <Text style={styles.groupSubtitle}>{communityCounts(community)}</Text>
      </View>
      {community.isMember ? (
        <View
          style={[styles.groupActionBtn, styles.groupActionBtnJoined]}
          testID="learningHub.communityJoinedBadge"
        >
          <Text style={styles.groupActionBtnTextJoined}>{lh('communities.joined')}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

interface Props {
  /** The hub's search text; communities are filtered by name on the client. */
  query: string;
  onOpen: (community: LearningCommunityDto) => void;
}

export function CommunitiesTab({ query, onOpen }: Props): React.JSX.Element {
  const { state, retry } = useCommunities();

  if (state.status === 'loading') {
    return (
      <View style={styles.communityStateBox}>
        <ActivityIndicator
          size="large"
          color={P.greenDeep1}
          accessibilityLabel={lh('communities.loading')}
        />
      </View>
    );
  }

  if (state.status === 'error') {
    return (
      <ErrorState
        error={state.error}
        title={lh('communities.errorTitle')}
        message={lh('communities.errorMessage')}
        retryTitle={lh('communities.retry')}
        onRetry={retry}
      />
    );
  }

  if (state.items.length === 0) {
    return (
      <EmptyState
        title={lh('communities.emptyTitle')}
        message={lh('communities.emptyHint')}
        iconName="groups"
        variant="screen"
      />
    );
  }

  const needle = query.trim().toLowerCase();
  const visible = needle === ''
    ? state.items
    : state.items.filter((c) => c.name.toLowerCase().includes(needle));

  return (
    <View style={styles.tabContentContainer}>
      <Text style={styles.sectionHeaderTitle}>
        {lh('communities.header', { count: visible.length })}
      </Text>
      {visible.length === 0 ? (
        <EmptyState title={lh('communities.noMatchTitle')} iconName="search" variant="screen" />
      ) : (
        visible.map((community) => (
          <CommunityCard key={community.id} community={community} onOpen={onOpen} />
        ))
      )}
    </View>
  );
}
