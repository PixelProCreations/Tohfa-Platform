/**
 * The English literals the Super Admin mobile content screens hard-code (origin/Dev:
 * CommunityKnowledgeHomeScreen.tsx, KnowledgeLibraryScreen.tsx, ContentItemDetailScreen.tsx,
 * ContentPendingReviewScreen.tsx, ArticleDetailsScreen.tsx), copied verbatim so the web reads the
 * same as mobile. Catalogue keys mobile translates live in community.strings.ts, not here.
 */
export const COMMUNITY_CONTENT_STRINGS = {
  // ── CommunityKnowledgeHomeScreen ────────────────────────────────────────
  homeCreateContent: 'Create content',
  tileCommunities: 'Communities',
  tileGroups: 'Groups',
  tileAnnouncements: 'Announcements',
  tileDiscussions: 'Discussions',
  tileOpenReports: 'Open reports',
  tilePendingReview: 'Pending review',
  tileUnverifiedCrop: 'Unverified crop content',
  homeFootnote: 'Only supported metrics are shown: views, bookmarks and comments. Likes and shares are not tracked.',
  homeGrowth: 'Community growth (30 days)',
  homeNewMembers: 'New members',
  homeMostViewed: 'Most viewed',
  homeRecentActivity: 'Recent activity',
  homeQuickActions: 'Quick actions',
  quickKnowledgeLibrary: 'Knowledge Library',
  quickAllGroups: 'View All Groups',
  quickCommunity: 'Community',

  // ── KnowledgeLibraryScreen ──────────────────────────────────────────────
  librarySearch: 'Search...',
  libraryFilterButton: 'Filter knowledge items',
  libraryFilterTitle: 'Filter Knowledge Library',
  libraryFilterType: 'Content Type',
  libraryFilterStatus: 'Status',
  libraryReset: 'Reset',
  libraryApply: 'Apply Filters',
  tabArticles: 'Articles',
  tabVideos: 'Videos',
  tabTrainings: 'Trainings',
  tabGroups: 'Groups',
  tabCommunities: 'Communities',
  filterAll: 'All',
  // LibraryTypeBadge values, drawn verbatim on the row and the type chips.
  badgeArticle: 'Article',
  badgeVideo: 'Video',
  badgeTraining: 'Training',
  badgeGroupPost: 'Group Post',
  // CommunityStatus values offered by the status chips.
  statusPublished: 'Published',
  statusDraft: 'Draft',
  statusActive: 'Active',
  statusArchived: 'Archived',

  // ── ContentItemDetailScreen / ContentPendingReviewScreen ────────────────
  editContentDetails: 'Edit content details',
  description: 'Description',
  replies: 'Replies',
  cancel: 'Cancel',
  viewChat: 'View chat',
  versionHistory: 'Version history',

  // ── ArticleDetailsScreen ────────────────────────────────────────────────
  articleBadge: 'Article',
  recentMessages: 'Recent messages',
  openQaChat: 'Open Q&A Chat',
  editArticle: 'Edit article',
  editArticleTitle: 'Edit Article',
  articleTitleLabel: 'Article Title *',
  articleTitlePlaceholder: 'Article title',
  articleStatusLabel: 'Status',
  chipApproved: 'Approved',
  chipPendingReview: 'Pending Review',
  chipDraft: 'Draft',
  saveChanges: 'Save Changes',
  // Mobile draws a bare "✕"; this is its accessible name.
  close: 'Close',
} as const;

export type CommunityContentStringKey = keyof typeof COMMUNITY_CONTENT_STRINGS;
