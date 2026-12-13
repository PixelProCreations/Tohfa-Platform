import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { EmptyState, ErrorState, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { authPalette as P } from '../../theme';
import { ArrowBackIcon } from '../../assets/icons/AssetIcons';
import {
  getCommunity,
  joinGroup,
  leaveGroup,
  type LearningCommunityDetailDto,
} from '../../api/learning';
import type { GroupItem } from './GroupsScreen';
import { communityCounts } from './learningHub/CommunitiesTab';
import { ICON } from './learningHub/constants';
import { GroupCard } from './learningHub/GroupCard';
import { lh } from './learningHub/i18n';
import { styles } from './learningHub/styles';
import { mapGroup } from './learningHub/useLearningHub';

type DetailState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; community: LearningCommunityDetailDto };

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 404;
}

interface CommunityDetailScreenProps {
  communityId: string;
  /** Shown in the header while the detail loads (from the card or "Part of" link). */
  communityName?: string | undefined;
  onBack: () => void;
  /** Opens the existing group detail, exactly as the Groups tab does. */
  onOpenGroup: (group: GroupItem) => void;
}

/**
 * BR-270: a community (read-only) and its groups. Groups render with the
 * Groups tab's card; tapping one opens the existing group detail flow.
 * A missing or archived community (404) shows a not-found state with Back.
 */
export function CommunityDetailScreen({
  communityId,
  communityName,
  onBack,
  onOpenGroup,
}: CommunityDetailScreenProps): React.JSX.Element {
  const [state, setState] = useState<DetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Opened without an id (a lost route param): nothing to load, same as a 404.
    if (communityId === '') {
      setState({ status: 'notFound' });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: 'loading' });
    getCommunity(communityId, controller.signal)
      .then((community) => {
        if (!controller.signal.aborted) setState({ status: 'ready', community });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState(isNotFound(error) ? { status: 'notFound' } : { status: 'error', error });
      });
    return () => controller.abort();
  }, [communityId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Join/Leave from a card, as on the Groups tab: call the server, then reload
  // so the group and community counts come from the server, not a guess.
  const toggleJoin = useCallback(
    async (groupId: string) => {
      if (state.status !== 'ready') return;
      const group = state.community.groups.find((g) => g.id === groupId);
      if (!group) return;
      try {
        if (group.isJoined) {
          await leaveGroup(groupId);
        } else {
          await joinGroup(groupId);
        }
        const refreshed = await getCommunity(communityId);
        setState({ status: 'ready', community: refreshed });
      } catch {
        // Silently fail, as the Groups tab does — the card stays as it was.
      }
    },
    [state, communityId],
  );

  const title =
    state.status === 'ready' ? state.community.name : (communityName ?? lh('community.title'));

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={lh('community.back')}
          testID="communityDetail.back"
        >
          <ArrowBackIcon size={ICON.header} color={P.greenDeep1} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          {state.status === 'ready' ? (
            <Text style={styles.headerSubtitle}>{communityCounts(state.community)}</Text>
          ) : null}
        </View>
      </View>

      {state.status === 'loading' ? (
        <View style={styles.communityStateBox}>
          <ActivityIndicator size="large" color={P.greenDeep1} />
        </View>
      ) : null}

      {state.status === 'notFound' ? (
        <EmptyState
          title={lh('community.notFoundTitle')}
          message={lh('community.notFoundMessage')}
          iconName="groups"
          action={{ label: lh('community.back'), onPress: onBack }}
        />
      ) : null}

      {state.status === 'error' ? (
        <ErrorState
          error={state.error}
          title={lh('communities.errorTitle')}
          message={lh('communities.errorMessage')}
          retryTitle={lh('communities.retry')}
          onRetry={retry}
        />
      ) : null}

      {state.status === 'ready' ? (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {state.community.description?.trim() ? (
            <View style={styles.articleCard}>
              <Text style={styles.articleSnippet}>{state.community.description.trim()}</Text>
              <Text style={styles.articleAuthor}>{communityCounts(state.community)}</Text>
            </View>
          ) : null}

          <Text style={styles.sectionHeaderTitle}>{lh('community.groupsHeader')}</Text>
          {state.community.groups.length === 0 ? (
            <EmptyState title={lh('community.noGroups')} iconName="groups" />
          ) : (
            state.community.groups.map((dto) => (
              <GroupCard
                key={dto.id}
                group={mapGroup(dto)}
                onOpen={onOpenGroup}
                onToggleJoin={(groupId) => void toggleJoin(groupId)}
              />
            ))
          )}
          <View style={styles.bottomSpacer} />
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}
