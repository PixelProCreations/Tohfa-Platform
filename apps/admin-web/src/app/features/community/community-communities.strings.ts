/**
 * The English literals the four Communities / Q&A screens of the Super Admin mobile flow hard-code
 * (origin/Dev: CommunitiesListScreen.tsx, CommunityDetailsScreen.tsx, CreateCommunityScreen.tsx,
 * QuestionAnswerChatScreen.tsx), copied verbatim so the web reads the same. Translated mobile
 * keys stay in COMMUNITY_STRINGS (community.strings.ts); only literals live here.
 *
 * The mobile details menu prefixes some rows with an emoji glyph ("🚫  Block Chat"); the web draws
 * a Material icon instead, so only the words are kept.
 */
export const COMMUNITIES_STRINGS = {
  // ── CommunitiesListScreen ───────────────────────────────────────────────
  LIST_CREATE_A11Y: 'Create community',
  LIST_SEARCH_PLACEHOLDER: 'Search...',
  LIST_FILTER_A11Y: 'Filter communities',
  LIST_ACTIONS_A11Y: 'Community actions',
  FILTER_TITLE: 'Filter Communities',
  FILTER_STATUS: 'Status',
  FILTER_MEMBERSHIP: 'Membership',
  FILTER_DISCOVERABILITY: 'Discoverability',
  FILTER_RESET: 'Reset',
  FILTER_APPLY: 'Apply Filters',
  MENU_VIEW_DETAILS: 'View Details',
  MENU_EDIT_COMMUNITY_LIST: 'Edit community',
  MENU_CREATE_POST: 'Create post',

  // ── CommunityDetailsScreen ──────────────────────────────────────────────
  TAB_OVERVIEW: 'Overview',
  TAB_MEMBERS: 'Members',
  TAB_GROUPS: 'Groups',
  TAB_KNOWLEDGE: 'Knowledge',
  TAB_DISCUSSIONS: 'Discussions',
  TAB_ANNOUNCEMENTS: 'Announcements',
  TAB_SETTINGS: 'Settings',
  SETTINGS_DISCOVERABILITY: 'Discoverability',
  SETTINGS_MEMBERSHIP: 'Membership',
  SETTINGS_STATUS: 'Status',
  ARCHIVE_COMMUNITY: 'Archive community',
  MENU_EDIT_COMMUNITY: 'Edit Community',
  MENU_BLOCK_CHAT: 'Block Chat',
  MENU_BLOCK_COMMUNITY: 'Block Community',
  MENU_DEACTIVATE_COMMUNITY: 'Deactivate Community',

  // ── CreateCommunityScreen ───────────────────────────────────────────────
  FORM_SECTION_DETAILS: 'Community details',
  FORM_NAME: 'Community name',
  FORM_DESCRIPTION: 'Short description',
  FORM_CATEGORY: 'Community category',
  FORM_COVER: 'Cover image',
  FORM_UPLOAD_IMAGES: 'Upload images',
  FORM_LANGUAGE: 'Language',
  FORM_SELECT: 'Select',
  FORM_RULES: 'Community rules',
  FORM_SECTION_SETTINGS: 'Community settings',
  FORM_VISIBILITY: 'Community visibility',
  FORM_MEMBERSHIP: 'Membership method',
  FORM_POSTING: 'Posting permissions',
  FORM_DISCUSSION: 'Discussion permissions',
  FORM_MODERATION: 'Content moderation',
  FORM_MODERATION_VALUE: 'Reported content is reviewed',
  FORM_MANAGERS: 'Community managers',
  FORM_MANAGERS_VALUE: 'Not supported',
  FORM_SUBMIT_CREATE: 'Create Community',
  FORM_SUBMIT_EDIT: 'Save Changes',
  FORM_CANCEL: 'Cancel',
  FORM_OK: 'OK',
  REQUIRED_MARK: '*',

  // ── QuestionAnswerChatScreen ────────────────────────────────────────────
  CHAT_REPLY_PLACEHOLDER: 'Type your reply...',
  CHAT_SEND_A11Y: 'Send reply',
} as const;
