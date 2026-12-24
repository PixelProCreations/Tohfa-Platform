/**
 * Pure decisions of the Community & Knowledge forms: create_content (mobile CreateContentScreen.tsx),
 * add_video (AddVideoScreen.tsx), the article photos (ArticlePhotosField.tsx) and the "Related crops"
 * picker (CropPicker.tsx + useCropPicker.ts), origin/Dev. No Angular, so `npm run test:unit`
 * covers it (test/community-forms.test.ts).
 *
 * The request bodies themselves are built by the foundation's buildArticleBody /
 * buildArticleUpdateBody / buildVideoBody / buildVideoUpdateBody (community.logic.ts) and
 * buildAnnouncementBody (communities.logic.ts); this file decides WHICH write a Publish makes and
 * with what, exactly as the mobile handlers do.
 */
import {
  buildArticleBody,
  buildArticleUpdateBody,
  buildVideoBody,
  buildVideoUpdateBody,
  canManageLearning,
  canPublishAnnouncement,
  type Can,
  type ContentKind,
  type CreateContentType,
  type CropPickerState,
  languageFormLabel,
} from './community.logic';
import { buildAnnouncementBody } from './communities.logic';
import {
  cropImageSaveField,
  galleryHasFailed,
  galleryIsBusy,
  gallerySaveField,
  isArticleImageUploadIdRejected,
  isCropImageUploading,
  type ArticleGalleryNotice,
  type ArticleGalleryState,
  type SingleImageState,
  type UploadErrorKind,
} from './community-uploads.logic';
import { SELECT_PLACEHOLDER, type FormsTextKey } from './community-forms.strings';
import type { CommunityStringKey } from './community.strings';
import type {
  CommunityCropMasterRow,
  CreateAnnouncementBody,
  CreateLearningArticleBody,
  CreateLearningVideoBody,
  LearningArticleSummaryDto,
  LearningCropRef,
  LearningVideoDto,
  UpdateLearningArticleBody,
  UpdateLearningVideoBody,
} from './community.types';

// ═══ Content type ═══════════════════════════════════════════════════════════

/** Mobile CONTENT_TYPE_LABEL: what the admin reads for each internal option ("Video" = "Training Video"). */
export const CONTENT_TYPE_LABEL_KEY: Readonly<Record<CreateContentType, CommunityStringKey>> = {
  Article: 'community.type.article',
  'Farming Guide': 'community.type.farmingGuide',
  Information: 'community.type.information',
  Announcement: 'community.type.announcement',
  Video: 'community.type.video',
};

/**
 * What choosing `item` in the Content type dropdown does (mobile onPress): Video leaves for the
 * video form, except in an edit (an edit must not wander into the create-video form); any other
 * option becomes the form's type.
 */
export function contentTypePick(item: CreateContentType, isEdit: boolean): 'set' | 'add_video' | 'ignore' {
  if (item !== 'Video') return 'set';
  return isEdit ? 'ignore' : 'add_video';
}

// ═══ Edit targets (CommunityKnowledgeFlow + EditItemGate) ═══════════════════

/**
 * The item a form edits, or undefined for a create. Mobile passes `editing` only when the edit
 * target is of the form's own kind (`editTarget?.kind === 'article'` on create_content,
 * `'video'` on add_video); anything else opens the create form.
 */
export function editTargetFor(form: 'article' | 'video', nav: { edit: boolean; kind: ContentKind | undefined; id: string | undefined }): string | undefined {
  if (!nav.edit || nav.kind !== form || nav.id === undefined || nav.id === '') return undefined;
  return nav.id;
}

export type EditGateState = 'denied' | 'loading' | 'error' | 'ready';

/**
 * EditItemGate: the edit form is drawn ONLY with its item in hand. Without the learning permission
 * nothing is requested (denied); a failure is an error with Retry, never a blank create form.
 */
export function editGateState(input: { allowed: boolean; loaded: boolean; error: unknown }): EditGateState {
  if (!input.allowed) return 'denied';
  if (input.loaded) return 'ready';
  if (input.error !== null && input.error !== undefined) return 'error';
  return 'loading';
}

// ═══ Prefill ════════════════════════════════════════════════════════════════

export interface ArticleFormFields {
  title: string;
  summary: string;
  category: string;
  instructions: string;
  readTime: string;
}

/**
 * Mobile articleInitialData: only the fields an article actually has. Farming type, conditions,
 * precautions and references have no stored value and stay at the form's defaults.
 */
export function articleInitialData(dto: LearningArticleSummaryDto & { content?: string }): ArticleFormFields {
  return {
    title: dto.title,
    summary: dto.snippet ?? '',
    category: dto.tag !== '' ? dto.tag : SELECT_PLACEHOLDER,
    instructions: dto.content ?? '',
    readTime: dto.readTime,
  };
}

export interface VideoFormFields {
  title: string;
  description: string;
  language: string;
  videoUrl: string;
  duration: string;
}

/** AddVideoForm's initial state from a stored video. Category stays 'Select': a video has none. */
export function videoInitialData(dto: LearningVideoDto | undefined): VideoFormFields {
  return {
    title: dto?.title ?? '',
    description: dto?.description ?? '',
    language: languageFormLabel(dto?.language),
    videoUrl: dto?.videoUrl ?? '',
    duration: dto?.duration ?? '',
  };
}

/**
 * The options of a designed dropdown. A stored value the list does not have (an article tag typed
 * elsewhere) is kept as an extra option, so an edit shows it rather than silently blanking it, as
 * mobile's dropdown draws whatever text it holds.
 */
export function selectOptions(list: readonly string[], current: string): string[] {
  if (current === SELECT_PLACEHOLDER || current === '' || list.includes(current)) return [...list];
  return [...list, current];
}

// ═══ Publish gating ═════════════════════════════════════════════════════════

/** An announcement needs its own permission; an article waits for the learning one. */
export function mayPublishContent(isAnnouncement: boolean, can: Can): boolean {
  return isAnnouncement ? canPublishAnnouncement(can) : canManageLearning(can);
}

/** Mobile publishDisabled: an article cannot be saved mid-upload (the photo's id is not known yet). */
export function contentPublishDisabled(input: {
  mayPublish: boolean;
  isSaving: boolean;
  isAnnouncement: boolean;
  photosUploading: boolean;
}): boolean {
  return !input.mayPublish || input.isSaving || (!input.isAnnouncement && input.photosUploading);
}

// ═══ Article photos (ArticleCoverField + ArticleGalleryField) ═══════════════

/** What the photos control hands the form: whether Save must wait, and the two save fields. */
export interface ArticlePhotosValue {
  uploading: boolean;
  hasFailed: boolean;
  /** cropImageSaveField: undefined = unchanged / none, null = clear (edit), id = set. */
  coverImageUploadId: string | null | undefined;
  /** gallerySaveField: undefined = unchanged / none, array = the complete ordered set. */
  imageUploadIds: string[] | undefined;
}

export const NO_PHOTOS_CHANGE: ArticlePhotosValue = {
  uploading: false,
  hasFailed: false,
  coverImageUploadId: undefined,
  imageUploadIds: undefined,
};

export function articlePhotosValue(cover: SingleImageState, gallery: ArticleGalleryState, hadCoverOnOpen: boolean, isEdit: boolean): ArticlePhotosValue {
  return {
    uploading: isCropImageUploading(cover) || galleryIsBusy(gallery),
    hasFailed: galleryHasFailed(gallery),
    coverImageUploadId: cropImageSaveField(cover, hadCoverOnOpen),
    imageUploadIds: gallerySaveField(gallery, isEdit),
  };
}

const UPLOAD_ERROR_KEY: Readonly<Record<UploadErrorKind, FormsTextKey>> = {
  tooLarge: 'community.photos.error.tooLarge',
  wrongType: 'community.photos.error.wrongType',
  failed: 'community.photos.error.failed',
};

/** Mobile ERROR_TEXT. */
export function uploadErrorKey(kind: UploadErrorKind): FormsTextKey {
  return UPLOAD_ERROR_KEY[kind];
}

/** Mobile NOTICE_TEXT (plus tooLarge, which a browser pick can hit before signing). */
export function galleryNoticeKey(notice: ArticleGalleryNotice): FormsTextKey {
  return notice === 'limit' ? 'community.photos.error.limit' : UPLOAD_ERROR_KEY[notice];
}

/** The `{{maxMb}}` of community.photos.hint: the sign limit in whole MiB (mobile UPLOAD_MAX_MEBIBYTES). */
export function maxMebibytes(bytes: number): number {
  return Math.floor(bytes / (1024 * 1024));
}

// ═══ Related crops (useCropPicker) ══════════════════════════════════════════

/** Tap a chip: add it, or take it out. */
export function toggleCropId(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** Create: the selection, or nothing to send when none is chosen (omitted and [] store the same). */
export function cropIdsForCreate(selected: readonly string[]): string[] | undefined {
  return selected.length > 0 ? [...selected] : undefined;
}

/**
 * Update: the whole new set, but ONLY when the admin changed it through a usable picker (chips are
 * only tappable in `ready`). Otherwise undefined, which leaves the tags as they are: sending [] by
 * accident would wipe them.
 */
export function cropIdsForUpdate(touched: boolean, selected: readonly string[]): string[] | undefined {
  return touched ? [...selected] : undefined;
}

/** GET /admin/crop-master rows as crop refs (mobile passes the list through unfiltered). */
export function cropMasterRefs(rows: readonly CommunityCropMasterRow[] | undefined): LearningCropRef[] {
  return (rows ?? []).map((r) => ({ id: r.id, name: r.name, nameTa: r.nameTa }));
}

/** CropPicker: the chips drawn. The full list only in `ready`; otherwise the item's own tags, inert. */
export function cropChipsShown(state: CropPickerState, options: readonly LearningCropRef[], tagged: readonly LearningCropRef[]): readonly LearningCropRef[] {
  return state === 'ready' ? options : tagged;
}

/** CropPicker: one disabled dash chip stands in when nothing is shown and the list is not genuinely empty. */
export function cropShowsNoneChip(state: CropPickerState, shownCount: number): boolean {
  return shownCount === 0 && state !== 'empty' && state !== 'ready';
}

const CROP_NOTE: Readonly<Record<Exclude<CropPickerState, 'ready'>, CommunityStringKey>> = {
  loading: 'community.crops.loading',
  error: 'community.crops.error',
  empty: 'community.crops.empty',
  denied: 'community.crops.denied',
};

/** CropPicker's note under the chips; none in `ready`. */
export function cropNoteKey(state: CropPickerState): CommunityStringKey | null {
  return state === 'ready' ? null : CROP_NOTE[state];
}

// ═══ Publish: which write, with what (handlePublish) ════════════════════════

export interface ContentFormState {
  contentType: CreateContentType;
  // article / guide / information
  title: string;
  summary: string;
  category: string;
  readTime: string;
  instructions: string;
  // announcement
  announcementTitle: string;
  shortSummary: string;
  fullDescription: string;
  announcementCategory: string;
  audience: string;
}

export interface ContentPublishContext {
  /** The article being edited; undefined on create. */
  edit: { id: string; author: string } | undefined;
  /** The signed-in admin's name (create); undefined until loaded. */
  authorName: string | undefined;
  selectedCropIds: readonly string[];
  cropsTouched: boolean;
  photos: ArticlePhotosValue;
}

export type ContentSubmission =
  | { kind: 'invalid'; errorKey: FormsTextKey }
  | { kind: 'announcement'; body: CreateAnnouncementBody }
  | { kind: 'create'; body: CreateLearningArticleBody }
  | { kind: 'update'; id: string; body: UpdateLearningArticleBody };

/**
 * Mobile handlePublish, without the sending: an Announcement is POST /admin/announcements; an
 * article with a failed photo is refused (retry or remove it, never dropped silently); an edit is
 * PATCH keeping the STORED author (the editor is not the author); a create is POST with the
 * signed-in admin as author. Article / Farming Guide / Information are one resource.
 */
export function contentSubmission(form: ContentFormState, ctx: ContentPublishContext): ContentSubmission {
  if (form.contentType === 'Announcement') {
    const built = buildAnnouncementBody({
      title: form.announcementTitle,
      summary: form.shortSummary,
      description: form.fullDescription,
      category: form.announcementCategory,
      audience: form.audience,
    });
    return built.ok ? { kind: 'announcement', body: built.body } : { kind: 'invalid', errorKey: built.errorKey };
  }
  if (ctx.photos.hasFailed) return { kind: 'invalid', errorKey: 'community.photos.error.resolveFailed' };
  const common = {
    title: form.title,
    summary: form.summary,
    body: form.instructions,
    category: form.category,
    readTime: form.readTime,
    coverImageUploadId: ctx.photos.coverImageUploadId,
    imageUploadIds: ctx.photos.imageUploadIds,
  };
  if (ctx.edit !== undefined) {
    const built = buildArticleUpdateBody({ ...common, author: ctx.edit.author, cropIds: cropIdsForUpdate(ctx.cropsTouched, ctx.selectedCropIds) });
    return built.ok ? { kind: 'update', id: ctx.edit.id, body: built.body } : { kind: 'invalid', errorKey: built.errorKey };
  }
  const built = buildArticleBody({ ...common, author: ctx.authorName, cropIds: cropIdsForCreate(ctx.selectedCropIds) });
  return built.ok ? { kind: 'create', body: built.body } : { kind: 'invalid', errorKey: built.errorKey };
}

/** The success message of a settled write (mobile Alert body). */
export function contentSuccessKey(kind: 'announcement' | 'create' | 'update'): CommunityStringKey {
  if (kind === 'announcement') return 'community.announcement.published';
  return kind === 'update' ? 'community.content.updated' : 'community.content.created';
}

/** A save failure that is a refused photo upload id gets its own message; anything else is generic (null). */
export function contentSaveErrorKey(err: unknown): FormsTextKey | null {
  return isArticleImageUploadIdRejected(err) ? 'community.photos.error.rejected' : null;
}

export type VideoFormState = VideoFormFields;

export interface VideoPublishContext {
  edit: { id: string; author: string } | undefined;
  authorName: string | undefined;
  selectedCropIds: readonly string[];
  cropsTouched: boolean;
}

export type VideoSubmission =
  | { kind: 'invalid'; errorKey: CommunityStringKey }
  | { kind: 'create'; body: CreateLearningVideoBody }
  | { kind: 'update'; id: string; body: UpdateLearningVideoBody };

/** AddVideoScreen handlePublish without the sending: PATCH keeps the stored author, POST uses the signed-in admin. */
export function videoSubmission(form: VideoFormState, ctx: VideoPublishContext): VideoSubmission {
  const common = {
    title: form.title,
    description: form.description,
    videoUrl: form.videoUrl,
    duration: form.duration,
    language: form.language,
  };
  if (ctx.edit !== undefined) {
    const built = buildVideoUpdateBody({ ...common, author: ctx.edit.author, cropIds: cropIdsForUpdate(ctx.cropsTouched, ctx.selectedCropIds) });
    return built.ok ? { kind: 'update', id: ctx.edit.id, body: built.body } : { kind: 'invalid', errorKey: built.errorKey };
  }
  const built = buildVideoBody({ ...common, author: ctx.authorName, cropIds: cropIdsForCreate(ctx.selectedCropIds) });
  return built.ok ? { kind: 'create', body: built.body } : { kind: 'invalid', errorKey: built.errorKey };
}

export function videoSuccessKey(kind: 'create' | 'update'): CommunityStringKey {
  return kind === 'update' ? 'community.video.updated' : 'community.video.created';
}
