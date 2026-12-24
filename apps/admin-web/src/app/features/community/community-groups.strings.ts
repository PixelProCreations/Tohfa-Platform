/**
 * The English the Super Admin mobile group screens hard-code (origin/Dev: GroupsListScreen.tsx,
 * CreateGroupScreen.tsx, AdminGroupFeedSection.tsx / adminGroupMedia.ts), copied verbatim so the
 * web reads the same. Catalogue keys mobile translates live in COMMUNITY_STRINGS
 * (community.strings.ts); only literals are here. `gt` fills `{{name}}` placeholders.
 */
export const COMMUNITY_GROUPS_STRINGS = {
  // ── GroupsListScreen ────────────────────────────────────────────────────
  'groups.searchPlaceholder': 'Search...',
  'groups.filterAria': 'Filter groups',
  'groups.createAria': 'Create group',
  'groups.menuAria': 'Group actions',
  'groups.filter.title': 'Filter Groups',
  'groups.filter.community': 'Community',
  'groups.filter.status': 'Status',
  'groups.filter.sortBy': 'Sort By',
  'groups.filter.all': 'All',
  'groups.filter.active': 'Active',
  'groups.filter.archived': 'Archived',
  'groups.sort.farmers': 'Most farmers',
  'groups.sort.alphabetical': 'Alphabetical',
  'groups.filter.reset': 'Reset',
  'groups.filter.apply': 'Apply Filters',
  'groups.menu.view': 'View Details',
  'groups.menu.edit': 'Edit group',
  'groups.menu.createPost': 'Create post',

  // ── CreateGroupScreen ───────────────────────────────────────────────────
  'createGroup.section.info': '1 · Group information',
  'createGroup.section.targeting': '2 · Group targeting',
  'createGroup.section.settings': '3 · Group settings',
  'createGroup.section.farmers': '4 · Add farmers',
  'createGroup.section.confirmation': '5 · Confirmation',
  'createGroup.name': 'Group name',
  'createGroup.description': 'Group description',
  'createGroup.parent': 'Parent community',
  'createGroup.category': 'Group category',
  'createGroup.cover': 'Cover image',
  'createGroup.coverButton': 'Upload images',
  'createGroup.language': 'Group language',
  'createGroup.farmingType': 'Farming type',
  'createGroup.cropInterest': 'Crop interest',
  'createGroup.region': 'Region or zone',
  'createGroup.visibility': 'Group visibility',
  'createGroup.membership': 'Membership method',
  'createGroup.whoCanPost': 'Who can post',
  'createGroup.whoCanComment': 'Who can comment',
  'createGroup.membersCanInvite': 'Members can invite other farmers',
  'createGroup.farmerSearch': 'Search by farmer ID or name',
  'createGroup.notify': 'Notify the added farmers in the app',
  'createGroup.draftUnsupported': 'Saving a group as a draft is not supported.',
  'createGroup.select': 'Select',
  'createGroup.all': 'All',
  'createGroup.submitCreate': 'Create Group',
  'createGroup.submitEdit': 'Save Changes',
  'createGroup.cancel': 'Cancel',

  // ── AdminGroupFeedSection / adminGroupMedia ─────────────────────────────
  'feed.tooLarge': 'Selected file exceeds 10 MB limit.',
} as const;

export type CommunityGroupsStringKey = keyof typeof COMMUNITY_GROUPS_STRINGS;

/** The string for `key` with each `{{name}}` replaced by `params[name]` (left as-is when absent). */
export function gt(key: CommunityGroupsStringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return COMMUNITY_GROUPS_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/**
 * The dropdown options CreateGroupScreen hard-codes (mobile option constants, verbatim). They are
 * drawn and selectable but never sent: a group has no such field (community.gap.group.*).
 * GROUP_CATEGORIES is the exception: the category IS sent (buildGroupBody).
 */
export const GROUP_CATEGORIES = [
  'Training',
  'Audit schedule',
  'Awareness campaign',
  'Seasonal information',
  'Market',
  'Practice update',
  'Community meeting',
] as const;
export const GROUP_LANGUAGES = ['English', 'Tamil', 'Malayalam', 'Hindi', 'Kannada'] as const;
export const FARMING_TYPES = ['All', 'Natural', 'Organic', 'Bio-dynamic'] as const;
export const CROP_INTERESTS = ['All', 'Tomato', 'Beans', 'Cabbage', 'Carrot', 'Potato', 'Garlic'] as const;
export const REGIONS_ZONES = ['All', 'Zone A', 'Zone B', 'Zone C', 'Zone D', 'Kotagiri', 'Ooty', 'Coonoor'] as const;
export const VISIBILITY_OPTIONS = ['All', 'Public', 'Private', 'Restricted'] as const;
export const MEMBERSHIP_METHODS = ['All', 'Open to all', 'Request to join', 'Invite only'] as const;
export const WHO_CAN_POST_OPTIONS = ['All', 'All members', 'Admins only', 'Moderators and Admins'] as const;
export const WHO_CAN_COMMENT_OPTIONS = ['All', 'All members', 'Admins only'] as const;
