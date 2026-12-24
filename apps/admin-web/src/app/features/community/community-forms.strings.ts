/**
 * Strings of the Community & Knowledge FORMS (create_content, add_video, the article photos and the
 * "Related crops" picker).
 *
 * Two sources, both mobile (origin/Dev, the source of truth):
 *   - `community.photos.*` and `async.retry`: verbatim from the mobile i18n catalogue (en.json).
 *     They are missing from the foundation's COMMUNITY_STRINGS, so they live here.
 *   - `forms.*`: the English literals CreateContentScreen.tsx / AddVideoScreen.tsx hard-code,
 *     copied verbatim so the two apps read the same.
 *
 * The option lists are mobile's literal dropdown values. They are data as well as text: the farming
 * category is sent as the article's `tag` and the announcement category picks its `type`, so they
 * must match mobile character for character.
 */
import { COMMUNITY_STRINGS, type CommunityStringKey } from './community.strings';

export const COMMUNITY_FORMS_STRINGS = {
  // ── mobile en.json (verbatim) ───────────────────────────────────────────
  'async.retry': 'Retry',
  'community.photos.cover.label': 'Cover photo',
  'community.photos.cover.choose': 'Choose cover photo',
  'community.photos.cover.replace': 'Replace',
  'community.photos.extra.label': 'Photos',
  'community.photos.add': 'Add photos',
  'community.photos.remove': 'Remove',
  'community.photos.removeLabel': 'Remove photo {{n}}',
  'community.photos.thumbLabel': 'Photo {{n}}',
  'community.photos.retry': 'Retry',
  'community.photos.uploading': 'Uploading {{pct}}%',
  'community.photos.count': '{{count}} of {{max}} photos',
  'community.photos.hint': 'JPG, PNG or WebP, up to {{maxMb}} MB each. One cover and up to {{max}} more photos.',
  'community.photos.error.tooLarge': 'This photo is too large. Choose a smaller one.',
  'community.photos.error.wrongType': 'Choose a JPG, PNG or WebP photo.',
  'community.photos.error.failed': 'The photo could not be uploaded. Try again.',
  'community.photos.error.limit': 'An article can have up to 6 more photos. Remove one to add another.',
  'community.photos.error.resolveFailed': 'A photo failed to upload. Retry it or remove it before saving.',
  'community.photos.error.rejected': 'A photo could not be attached. Upload it again.',

  // ── CreateContentScreen.tsx literals ────────────────────────────────────
  'forms.section.basic': '1 · Basic information',
  'forms.section.farming': '2 · Farming information',
  'forms.section.attachments': '3 · Attachments',
  'forms.section.publishing': '4 · Publishing settings',
  'forms.section.audience': 'Audience selection',
  'forms.section.scheduling': 'Scheduling',
  'forms.contentType': 'Content type',
  'forms.contentType.header': 'Content Type',
  'forms.announcementTitle': 'Announcement title',
  'forms.shortSummary': 'Short summary',
  'forms.fullDescription': 'Full description',
  'forms.category': 'Category',
  'forms.sendTo': 'Send to',
  'forms.publication': 'Publication',
  'forms.publishImmediately': 'Publish immediately',
  'forms.shortDescription': 'Short description',
  'forms.farmingCategory': 'Farming category',
  'forms.relatedCrops': 'Related crops',
  'forms.farmingTypes': 'Farming types',
  'forms.suitableConditions': 'Suitable conditions',
  'forms.instructions': 'Instructions',
  'forms.instructions.warning': 'Do not enter an unverified dose, water or nutrient amount.',
  'forms.precautions': 'Precautions (verified)',
  'forms.referenceSources.perLine': 'Reference sources (one link or document reference per line)',
  'forms.referenceSources.helper': 'Required for crop-specific and pest and disease content.',
  'forms.visibility': 'Visibility',
  'forms.publishDate': 'Publish date',
  'forms.publishDate.immediate': 'Immediate (scheduling is not supported)',
  'forms.submitForReview': 'Submit for Review',
  'forms.publish': 'Publish',
  'forms.cancel': 'Cancel',
  'forms.select': 'Select',
  'forms.required': '*',

  // ── AddVideoScreen.tsx literals ─────────────────────────────────────────
  'forms.video.contentTypeValue': 'Video',
  'forms.video.title': 'Video title',
  'forms.video.categoryCaption': 'The category list is suggested; TOHFA confirms it.',
  'forms.video.language': 'Language',
  'forms.video.referenceSources': 'Reference sources',
  'forms.video.section.media': 'Video source and media',
  'forms.video.source': 'Video source',
  'forms.video.thumbnail': 'Thumbnail image',
  'forms.video.link': 'Video link or Upload',
  'forms.video.attachments': 'Add images or PDF documents',
  // Web-only accessible name for mobile's icon-only upload squares (drawn disabled, as on mobile).
  'forms.video.upload': 'Upload',
} as const;

export type FormsStringKey = keyof typeof COMMUNITY_FORMS_STRINGS;
/** A key of either catalogue: the forms' own, or the shared community one. */
export type FormsTextKey = FormsStringKey | CommunityStringKey;

/** The text for `key` with each `{{name}}` filled from `params` (left as-is when absent), like mobile t(). */
export function ft(key: FormsTextKey, params: Readonly<Record<string, string | number>> = {}): string {
  const raw: string =
    key in COMMUNITY_FORMS_STRINGS ? COMMUNITY_FORMS_STRINGS[key as FormsStringKey] : COMMUNITY_STRINGS[key as CommunityStringKey];
  return raw.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

// ── Mobile's dropdown values (verbatim; 'Select' is the unchosen placeholder) ──

/** CreateContentScreen / AddVideoScreen FARMING_CATEGORIES (without the 'Select' placeholder). */
export const FARMING_CATEGORIES = [
  'Organic Farming',
  'Soil Health',
  'Crop Cultivation',
  'Pest & Disease Management',
  'Irrigation & Water Management',
  'Composting',
  'Harvesting & Post-Harvest Handling',
  'Government Schemes and Farming Updates',
] as const;

export const FARMING_TYPES = ['Natural', 'Organic', 'Bio-dynamic'] as const;

export const VISIBILITY_OPTIONS = ['Everyone', 'Members Only', 'Admins Only'] as const;

export const ANNOUNCEMENT_CATEGORIES = [
  'General Announcement',
  'Weather Alert',
  'Price & Market Update',
  'Scheme & Policy',
  'Operations & Logistics',
  'Training & Workshop',
] as const;

/** AddVideoScreen VIDEO_LANGUAGES (without 'Select'); languageCode() maps them to en / ta. */
export const VIDEO_LANGUAGES = ['Tamil', 'English'] as const;

export const VIDEO_SOURCES = ['Direct', 'YouTube', 'Vimeo', 'External Link'] as const;

/** AddVideoScreen SEND_TO_OPTIONS: 'All' is the default and the dropdown header, not a choosable row. */
export const VIDEO_SEND_TO_DEFAULT = 'All';
export const VIDEO_SEND_TO_OPTIONS = ['Communities', 'Groups', 'All Farmers'] as const;

/** The placeholder value of every unchosen dropdown (mobile 'Select'). */
export const SELECT_PLACEHOLDER = 'Select';
