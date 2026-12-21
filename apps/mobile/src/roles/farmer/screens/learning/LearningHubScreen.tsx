import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { authPalette as P } from '../../theme';
import { ContentDetailScreen, type ContentDetailItem } from './ContentDetailScreen';
import { type GroupItem } from './GroupsScreen';
import { GroupDetailScreen } from './GroupDetailScreen';
import { CommunityDetailScreen } from './CommunityDetailScreen';
import { BlogReaderModal } from './learningHub/BlogReaderModal';
import { BlogTab } from './learningHub/BlogTab';
import { CommunitiesTab } from './learningHub/CommunitiesTab';
import type { TabType } from './learningHub/data';
import type { CommunityRef } from './learningHub/GroupCard';
import { GroupsTab } from './learningHub/GroupsTab';
import { LearningHubHeader } from './learningHub/LearningHubHeader';
import { SearchBar } from './learningHub/SearchBar';
import { styles } from './learningHub/styles';
import { TabBar } from './learningHub/TabBar';
import { TrainingsTab } from './learningHub/TrainingsTab';
import { useLearningHub } from './learningHub/useLearningHub';
import { VideosTab } from './learningHub/VideosTab';

interface LearningHubScreenProps {
  onBack: () => void;
  onNavigateToContentDetail?: (content: ContentDetailItem) => void;
  onNavigateToGroups?: () => void;
  onNavigateToGroupDetail?: (group: GroupItem) => void;
  /** BR-270: opens a community (from its card or a group's "Part of" line). */
  onNavigateToCommunityDetail?: (community: CommunityRef) => void;
  /** The tab to open on; the route restores it so Back returns to the same tab. */
  initialTab?: TabType | undefined;
  onTabChange?: ((tab: TabType) => void) | undefined;
}

export function LearningHubScreen({
  onBack,
  onNavigateToContentDetail,
  onNavigateToGroupDetail,
  onNavigateToCommunityDetail,
  initialTab,
  onTabChange,
}: LearningHubScreenProps): React.JSX.Element {
  const hub = useLearningHub({ onNavigateToContentDetail, onNavigateToGroupDetail, initialTab, onTabChange });
  // Used only when no route callback is given, like the hub's own group detail fallback.
  const [activeCommunity, setActiveCommunity] = useState<CommunityRef | null>(null);

  const openCommunity = (community: CommunityRef) => {
    if (onNavigateToCommunityDetail) {
      onNavigateToCommunityDetail(community);
    } else {
      hub.setActiveGroupDetail(null);
      setActiveCommunity(community);
    }
  };

  if (hub.activeGroupDetail) {
    return (
      <GroupDetailScreen
        group={hub.activeGroupDetail}
        onBack={() => hub.setActiveGroupDetail(null)}
        onMembershipChange={(updated) => {
          hub.setActiveGroupDetail(updated);
          hub.updateGroupSnapshot(updated);
        }}
        onOpenCommunity={openCommunity}
      />
    );
  }

  if (activeCommunity) {
    return (
      <CommunityDetailScreen
        communityId={activeCommunity.id}
        communityName={activeCommunity.name}
        onBack={() => setActiveCommunity(null)}
        onOpenGroup={hub.handleOpenGroupDetail}
      />
    );
  }

  if (hub.activeContentDetail) {
    return (
      <ContentDetailScreen
        content={hub.activeContentDetail}
        onBack={() => hub.setActiveContentDetail(null)}
      />
    );
  }

  if (hub.loading) {
    return (
      <SafeAreaView style={styles.screen}>
        <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />
        <LearningHubHeader onBack={onBack} />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={P.greenDeep1} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.weatherCloudWhite} />
      <LearningHubHeader onBack={onBack} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <SearchBar
          activeTab={hub.activeTab}
          value={hub.searchQuery}
          onChange={hub.setSearchQuery}
        />
        <TabBar activeTab={hub.activeTab} onChange={hub.setActiveTab} />

        {hub.activeTab === 'Videos' && (
          <VideosTab
            featuredVideo={hub.featuredVideo}
            videos={hub.filteredVideos}
            isFeaturedMatch={hub.isFeaturedMatch}
            onOpenVideo={hub.handleOpenVideo}
          />
        )}
        {hub.activeTab === 'Blog' && <BlogTab articles={hub.articles} onOpen={hub.setSelectedBlog} />}
        {hub.activeTab === 'Communities' && (
          <CommunitiesTab
            query={hub.searchQuery}
            onOpen={(community) => openCommunity({ id: community.id, name: community.name })}
          />
        )}
        {hub.activeTab === 'Groups' && (
          <GroupsTab
            groups={hub.groups}
            onOpen={hub.handleOpenGroupDetail}
            onToggleJoin={hub.toggleGroupJoin}
            onOpenCommunity={openCommunity}
          />
        )}
        {hub.activeTab === 'Trainings' && (
          <TrainingsTab
            trainings={hub.trainings}
            onToggleRegistration={hub.toggleTrainingRegistration}
          />
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <BlogReaderModal article={hub.selectedBlog} onClose={() => hub.setSelectedBlog(null)} />
    </SafeAreaView>
  );
}
