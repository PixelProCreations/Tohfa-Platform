import React from 'react';
import { LearningHubScreen } from '../screens/learning/LearningHubScreen';
import { ContentDetailScreen } from '../screens/learning/ContentDetailScreen';
import { GroupsScreen } from '../screens/learning/GroupsScreen';
import { GroupDetailScreen } from '../screens/learning/GroupDetailScreen';
import { CommunityDetailScreen } from '../screens/learning/CommunityDetailScreen';
import type { CommunityRef } from '../screens/learning/learningHub/GroupCard';
import { asTabType } from '../screens/learning/learningHub/constants';
import { stringParam } from './routeParams';
import type { FarmerRouteRenderer } from './types';

/** The learning hub, its content detail, the farmer groups and communities (BR-270). */
export const renderLearningRoute: FarmerRouteRenderer = ({ screen, params, navigate, goBack, nav, selections }) => {
  const { selectedContentDetail, setSelectedContentDetail, selectedGroup, setSelectedGroup } = selections;
  // The community is a route param (id + name), not a selection, so Back from a
  // group re-renders the community it was opened from.
  const openCommunity = (community: CommunityRef) =>
    navigate('CommunityDetail', { communityId: community.id, communityName: community.name });
  switch (screen) {
    case 'LearningHub':
      return (
        <LearningHubScreen
          onBack={goBack}
          // The active tab lives in this route's params, so the history stack
          // restores it and Back from a community or group returns to that tab.
          initialTab={asTabType(params['tab'])}
          onTabChange={(tab) => nav.setParams({ ...params, tab })}
          onNavigateToContentDetail={(content) => {
            setSelectedContentDetail(content);
            navigate('ContentDetail');
          }}
          onNavigateToGroups={() => navigate('Groups')}
          onNavigateToGroupDetail={(group) => {
            setSelectedGroup(group);
            navigate('GroupDetail');
          }}
          onNavigateToCommunityDetail={openCommunity}
        />
      );
    case 'ContentDetail':
      return <ContentDetailScreen content={selectedContentDetail ?? undefined} onBack={goBack} />;
    case 'Groups':
      return (
        <GroupsScreen
          onBack={goBack}
          onNavigateToGroupDetail={(group) => {
            setSelectedGroup(group);
            navigate('GroupDetail');
          }}
        />
      );
    case 'GroupDetail':
      return (
        <GroupDetailScreen
          group={selectedGroup ?? undefined}
          onBack={goBack}
          onMembershipChange={(updated) => setSelectedGroup(updated)}
          onOpenCommunity={openCommunity}
        />
      );
    case 'CommunityDetail':
      return (
        <CommunityDetailScreen
          communityId={stringParam(params['communityId']) ?? ''}
          communityName={stringParam(params['communityName'])}
          onBack={goBack}
          onOpenGroup={(group) => {
            setSelectedGroup(group);
            navigate('GroupDetail');
          }}
        />
      );
    default:
      return undefined;
  }
};
