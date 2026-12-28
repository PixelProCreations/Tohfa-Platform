/**
 * Centralized UI string catalogue for the Farm Rating module.
 *
 * Per root CLAUDE.md §2.7, user-facing English strings live here, not inline in the
 * component. The category labels below are the client catalogue for the server's category codes
 * (the API sends codes only); an unknown code falls back to a prettified code.
 */
export const FARM_RATING_STRINGS = {
  title: 'Farm Rating',
  subtitle: 'Score this farmer across the rating categories (0-10 each).',

  loading: 'Loading rating…',
  loadError: 'Could not load this farmer’s rating.',
  notFound: 'Farmer not found, or outside your assigned scope.',
  neverRated: 'This farmer has not been rated yet. Enter scores below to create the first rating cycle.',

  overallLabel: 'Overall Rating',
  tierLabel: 'Tier',
  tierUnset: 'Not yet rated',

  lastRatedLabel: 'Last rated',
  lastRatedNever: 'Never',

  notesLabel: 'Reason for change (optional)',
  notesPlaceholder: 'Observations for this rating cycle…',

  scoreHint: 'Whole number, 0–10',

  cancel: 'Cancel',
  save: 'Save Rating',
  saving: 'Saving…',

  saveError: 'Could not save this rating. Please check the scores and try again.',
  readOnlyNotice: 'You have view-only access to farm ratings.',

  backToFarmer: '← Back',

  /** The audit reason the Super Admin mobile app sends with every rating edit. */
  defaultReason: 'Admin rating update',

  /** Client catalogue for the server's category codes (mobile i18n farmerDetail.rating.category.*). */
  CATEGORY_LABEL: {
    CERTIFICATION: 'Certification & Compliance',
    SOIL_LAND: 'Soil & Land Management',
    FARMING_PRACTICES: 'Farming Practices',
    ENVIRONMENTAL: 'Environmental Sustainability',
    PRODUCE_QUALITY: 'Produce Quality & Yield',
    TRACEABILITY: 'Traceability & Transparency',
    SOCIAL_LABOR: 'Social & Labor Practices',
    FINANCIAL: 'Financial & Operational',
    MARKET_RELATIONS: 'Market & Buyer Relations',
    INNOVATION: 'Innovation & Improvement',
  },

  tiers: {
    POOR: 'Poor',
    MODERATE: 'Moderate',
    GOOD: 'Good',
    EXCELLENT: 'Excellent',
  },
} as const;
