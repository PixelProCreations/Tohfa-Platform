/**
 * Community & Knowledge forms: create_content (Article / Farming Guide / Information /
 * Announcement), add_video, the article photos (BR-269) and the "Related crops" picker (BR-59r).
 * Ported from the Super Admin mobile screens (origin/Dev CreateContentScreen.tsx, AddVideoScreen.tsx,
 * ArticlePhotosField.tsx, CropPicker.tsx, useCropPicker.ts, EditItemGate.tsx). Run with
 * `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONTENT_TYPE_LABEL_KEY,
  NO_PHOTOS_CHANGE,
  articleInitialData,
  articlePhotosValue,
  contentPublishDisabled,
  contentSaveErrorKey,
  contentSubmission,
  contentSuccessKey,
  contentTypePick,
  cropChipsShown,
  cropIdsForCreate,
  cropIdsForUpdate,
  cropMasterRefs,
  cropNoteKey,
  cropShowsNoneChip,
  editGateState,
  editTargetFor,
  galleryNoticeKey,
  maxMebibytes,
  mayPublishContent,
  selectOptions,
  toggleCropId,
  uploadErrorKey,
  videoInitialData,
  videoSubmission,
  videoSuccessKey,
  type ContentFormState,
  type ContentPublishContext,
  type VideoFormState,
} from '../src/app/features/community/community-forms.logic';
import {
  ANNOUNCEMENT_CATEGORIES,
  COMMUNITY_FORMS_STRINGS,
  FARMING_CATEGORIES,
  VIDEO_LANGUAGES,
  ft,
} from '../src/app/features/community/community-forms.strings';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  IMAGE_ACCEPT,
  UPLOAD_MAX_BYTES,
  articleGalleryReducer,
  checkImageFile,
  cropImageReducer,
  initialArticleGalleryState,
  initialCropImageState,
  signUploadBody,
} from '../src/app/features/community/community-uploads.logic';
import { cropPickerState, mergeCropOptions } from '../src/app/features/community/community.logic';
import type { LearningArticleDto, LearningVideoDto } from '../src/app/features/community/community.types';

const NONE = (): boolean => false;
const only =
  (...codes: string[]) =>
  (code: string): boolean =>
    codes.includes(code);

function articleForm(over: Partial<ContentFormState> = {}): ContentFormState {
  return {
    contentType: 'Article',
    title: 'Mulching tomatoes',
    summary: 'Why mulch',
    category: 'Soil Health',
    readTime: '4 min read',
    instructions: 'Spread straw.',
    announcementTitle: '',
    shortSummary: '',
    fullDescription: '',
    announcementCategory: 'Select',
    audience: 'All',
    ...over,
  };
}

function ctx(over: Partial<ContentPublishContext> = {}): ContentPublishContext {
  return { edit: undefined, authorName: 'Asha Admin', selectedCropIds: [], cropsTouched: false, photos: NO_PHOTOS_CHANGE, ...over };
}

function file(name: string, type: string, size: number): File {
  return { name, type, size } as unknown as File;
}

const ARTICLE: LearningArticleDto = {
  id: 'a1',
  title: 'Old title',
  snippet: 'Old snippet',
  readTime: '3 min read',
  author: 'Original Author',
  tag: 'Composting',
  language: 'en',
  isPublished: true,
  crops: [{ id: 'c1', name: 'Tomato', nameTa: null }],
  coverImageUrl: 'https://cdn/cover.jpg',
  images: [
    { id: 'u2', url: 'https://cdn/2.jpg', sortOrder: 2 },
    { id: 'u1', url: 'https://cdn/1.jpg', sortOrder: 1 },
  ],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  content: 'Body text',
};

describe('create_content: content type', () => {
  it('labels every option from the catalogue; Video reads "Training Video"', () => {
    assert.equal(CONTENT_TYPE_LABEL_KEY.Video, 'community.type.video');
    assert.equal(ft(CONTENT_TYPE_LABEL_KEY.Video), 'Training Video');
    assert.equal(ft(CONTENT_TYPE_LABEL_KEY['Farming Guide']), 'Farming Guide');
  });

  it('Video leaves for the video form on create, and does nothing in an edit', () => {
    assert.equal(contentTypePick('Video', false), 'add_video');
    assert.equal(contentTypePick('Video', true), 'ignore');
    assert.equal(contentTypePick('Announcement', true), 'set');
    assert.equal(contentTypePick('Information', false), 'set');
  });

  it('builds the "{{type}} title" label per type', () => {
    assert.equal(ft('community.field.titleFor', { type: ft(CONTENT_TYPE_LABEL_KEY['Farming Guide']) }), 'Farming Guide title');
  });

  it('keeps mobile category lists verbatim', () => {
    assert.equal(FARMING_CATEGORIES.length, 8);
    assert.ok(FARMING_CATEGORIES.includes('Pest & Disease Management'));
    assert.equal(ANNOUNCEMENT_CATEGORIES[1], 'Weather Alert');
    assert.deepEqual([...VIDEO_LANGUAGES], ['Tamil', 'English']);
  });
});

describe('create_content: edit target and gate (EditItemGate)', () => {
  it('edits only an article on create_content and only a video on add_video', () => {
    assert.equal(editTargetFor('article', { edit: true, kind: 'article', id: 'a1' }), 'a1');
    assert.equal(editTargetFor('article', { edit: true, kind: 'video', id: 'v1' }), undefined);
    assert.equal(editTargetFor('video', { edit: true, kind: 'video', id: 'v1' }), 'v1');
    assert.equal(editTargetFor('article', { edit: false, kind: 'article', id: 'a1' }), undefined);
    assert.equal(editTargetFor('article', { edit: true, kind: 'article', id: undefined }), undefined);
  });

  it('never draws the form without its item: denied, loading, error, ready', () => {
    assert.equal(editGateState({ allowed: false, loaded: true, error: null }), 'denied');
    assert.equal(editGateState({ allowed: true, loaded: false, error: null }), 'loading');
    assert.equal(editGateState({ allowed: true, loaded: false, error: new Error('x') }), 'error');
    assert.equal(editGateState({ allowed: true, loaded: true, error: null }), 'ready');
  });

  it('prefills only the fields an article has', () => {
    assert.deepEqual(articleInitialData(ARTICLE), {
      title: 'Old title',
      summary: 'Old snippet',
      category: 'Composting',
      instructions: 'Body text',
      readTime: '3 min read',
    });
    assert.equal(articleInitialData({ ...ARTICLE, snippet: null, tag: '' }).summary, '');
    assert.equal(articleInitialData({ ...ARTICLE, tag: '' }).category, 'Select');
  });

  it('keeps a stored tag the list lacks as an extra option', () => {
    assert.deepEqual(selectOptions(['A', 'B'], 'Select'), ['A', 'B']);
    assert.deepEqual(selectOptions(['A', 'B'], 'B'), ['A', 'B']);
    assert.deepEqual(selectOptions(['A', 'B'], 'Legacy'), ['A', 'B', 'Legacy']);
  });
});

describe('create_content: publish gating', () => {
  it('an article needs learning.admin.manage, an announcement announcement.system_wide.create (fail closed)', () => {
    assert.equal(mayPublishContent(false, only('learning.admin.manage')), true);
    assert.equal(mayPublishContent(true, only('learning.admin.manage')), false);
    assert.equal(mayPublishContent(true, only('announcement.system_wide.create')), true);
    assert.equal(mayPublishContent(false, undefined), false);
    assert.equal(mayPublishContent(true, NONE), false);
  });

  it('blocks an article mid-upload but not an announcement', () => {
    const base = { mayPublish: true, isSaving: false, isAnnouncement: false, photosUploading: false };
    assert.equal(contentPublishDisabled(base), false);
    assert.equal(contentPublishDisabled({ ...base, photosUploading: true }), true);
    assert.equal(contentPublishDisabled({ ...base, isAnnouncement: true, photosUploading: true }), false);
    assert.equal(contentPublishDisabled({ ...base, isSaving: true }), true);
    assert.equal(contentPublishDisabled({ ...base, mayPublish: false }), true);
  });
});

describe('create_content: article validation and body (Article / Farming Guide / Information)', () => {
  for (const type of ['Article', 'Farming Guide', 'Information'] as const) {
    it(`${type}: POSTs one article body, published, author = signed-in admin`, () => {
      const out = contentSubmission(articleForm({ contentType: type }), ctx({ selectedCropIds: ['c1', 'c1'] }));
      assert.equal(out.kind, 'create');
      if (out.kind !== 'create') return;
      assert.deepEqual(out.body, {
        title: 'Mulching tomatoes',
        content: 'Spread straw.',
        snippet: 'Why mulch',
        readTime: '4 min read',
        author: 'Asha Admin',
        tag: 'Soil Health',
        isPublished: true,
        cropIds: ['c1'],
      });
    });
  }

  it('requires title, category, instructions, read time, then the author, in mobile order', () => {
    assert.deepEqual(contentSubmission(articleForm({ title: '  ' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.title' });
    assert.deepEqual(contentSubmission(articleForm({ category: 'Select' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.category' });
    assert.deepEqual(contentSubmission(articleForm({ instructions: '' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.body' });
    assert.deepEqual(contentSubmission(articleForm({ readTime: '' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.readTime' });
    assert.deepEqual(contentSubmission(articleForm(), ctx({ authorName: undefined })), { kind: 'invalid', errorKey: 'community.gap.author.unknown' });
  });

  it('a blank summary is a null snippet; no crops and no photos are left out', () => {
    const out = contentSubmission(articleForm({ summary: ' ' }), ctx());
    assert.equal(out.kind, 'create');
    if (out.kind !== 'create') return;
    assert.equal(out.body.snippet, null);
    assert.equal('cropIds' in out.body, false);
    assert.equal('coverImageUploadId' in out.body, false);
    assert.equal('imageUploadIds' in out.body, false);
  });

  it('a failed photo blocks Save until it is retried or removed', () => {
    const out = contentSubmission(articleForm(), ctx({ photos: { ...NO_PHOTOS_CHANGE, hasFailed: true } }));
    assert.deepEqual(out, { kind: 'invalid', errorKey: 'community.photos.error.resolveFailed' });
    assert.equal(ft('community.photos.error.resolveFailed'), 'A photo failed to upload. Retry it or remove it before saving.');
  });

  it('sends the photo save fields as given', () => {
    const out = contentSubmission(articleForm(), ctx({ photos: { uploading: false, hasFailed: false, coverImageUploadId: 'up-c', imageUploadIds: ['up-1'] } }));
    assert.equal(out.kind, 'create');
    if (out.kind !== 'create') return;
    assert.equal(out.body.coverImageUploadId, 'up-c');
    assert.deepEqual(out.body.imageUploadIds, ['up-1']);
  });

  it('an edit PATCHes without isPublished, keeps the STORED author, and sends crops only when touched', () => {
    const edit = { id: 'a1', author: 'Original Author' };
    const untouched = contentSubmission(articleForm(), ctx({ edit, authorName: 'Editor', selectedCropIds: ['c1'] }));
    assert.equal(untouched.kind, 'update');
    if (untouched.kind !== 'update') return;
    assert.equal(untouched.id, 'a1');
    assert.equal(untouched.body.author, 'Original Author');
    assert.equal('isPublished' in untouched.body, false);
    assert.equal('cropIds' in untouched.body, false);
    const cleared = contentSubmission(articleForm(), ctx({ edit, selectedCropIds: [], cropsTouched: true, photos: { ...NO_PHOTOS_CHANGE, coverImageUploadId: null, imageUploadIds: [] } }));
    assert.equal(cleared.kind, 'update');
    if (cleared.kind !== 'update') return;
    assert.deepEqual(cleared.body.cropIds, []);
    assert.equal(cleared.body.coverImageUploadId, null);
    assert.deepEqual(cleared.body.imageUploadIds, []);
  });

  it('reports the settled write with mobile messages', () => {
    assert.equal(ft(contentSuccessKey('create')), 'The article is now published to the Knowledge Library.');
    assert.equal(ft(contentSuccessKey('update')), 'The article has been updated.');
    assert.equal(ft(contentSuccessKey('announcement')), 'The announcement has been published to everyone.');
  });

  it('says "upload the photos again" when the server refuses a photo upload id', () => {
    const rejected = { problem: { code: 'VALIDATION_FAILED', errors: { 'body.imageUploadIds.0': ['unknown'] } } };
    assert.equal(contentSaveErrorKey(rejected), 'community.photos.error.rejected');
    assert.equal(contentSaveErrorKey({ problem: { code: 'VALIDATION_FAILED', errors: { 'body.title': ['x'] } } }), null);
    assert.equal(contentSaveErrorKey(new Error('net')), null);
  });
});

describe('create_content: announcement validation and body', () => {
  const ann = (over: Partial<ContentFormState> = {}): ContentFormState =>
    articleForm({
      contentType: 'Announcement',
      announcementTitle: 'Rain tomorrow',
      shortSummary: 'Heavy rain',
      fullDescription: 'Cover the seedlings.',
      announcementCategory: 'Weather Alert',
      audience: 'All',
      ...over,
    });

  it('POSTs SYSTEM_WIDE; a weather alert is ALERT; body = summary, blank line, description', () => {
    assert.deepEqual(contentSubmission(ann(), ctx({ authorName: undefined })), {
      kind: 'announcement',
      body: { target: 'SYSTEM_WIDE', type: 'ALERT', title: 'Rain tomorrow', body: 'Heavy rain\n\nCover the seedlings.' },
    });
    const general = contentSubmission(ann({ announcementCategory: 'Scheme & Policy', shortSummary: '' }), ctx());
    assert.equal(general.kind, 'announcement');
    if (general.kind !== 'announcement') return;
    assert.equal(general.body.type, 'GENERAL');
    assert.equal(general.body.body, 'Cover the seedlings.');
  });

  it('needs title, description, category and an authorable audience', () => {
    assert.deepEqual(contentSubmission(ann({ announcementTitle: '' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.announcementTitle' });
    assert.deepEqual(contentSubmission(ann({ fullDescription: '' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.announcementBody' });
    assert.deepEqual(contentSubmission(ann({ announcementCategory: 'Select' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.category' });
    assert.deepEqual(contentSubmission(ann({ audience: 'All Farmers' }), ctx()), { kind: 'invalid', errorKey: 'community.validation.announcementAudience' });
  });

  it('is not blocked by a failed photo (an announcement has no photos)', () => {
    assert.equal(contentSubmission(ann(), ctx({ photos: { ...NO_PHOTOS_CHANGE, hasFailed: true } })).kind, 'announcement');
  });
});

describe('add_video', () => {
  const video = (over: Partial<VideoFormState> = {}): VideoFormState => ({
    title: 'Drip setup',
    description: 'How to',
    language: 'Tamil',
    videoUrl: 'https://youtu.be/x',
    duration: '6:10',
    ...over,
  });

  it('POSTs a published video with the signed-in admin as author', () => {
    const out = videoSubmission(video(), { edit: undefined, authorName: 'Asha Admin', selectedCropIds: ['c2'], cropsTouched: true });
    assert.deepEqual(out, {
      kind: 'create',
      body: { title: 'Drip setup', description: 'How to', videoUrl: 'https://youtu.be/x', duration: '6:10', author: 'Asha Admin', language: 'ta', isPublished: true, cropIds: ['c2'] },
    });
  });

  it('validates title, language, https-only link, duration, author', () => {
    const c = { edit: undefined, authorName: 'A', selectedCropIds: [], cropsTouched: false };
    assert.deepEqual(videoSubmission(video({ title: '' }), c), { kind: 'invalid', errorKey: 'community.validation.title' });
    assert.deepEqual(videoSubmission(video({ language: 'Select' }), c), { kind: 'invalid', errorKey: 'community.validation.language' });
    assert.deepEqual(videoSubmission(video({ videoUrl: 'http://youtu.be/x' }), c), { kind: 'invalid', errorKey: 'community.validation.videoUrl' });
    assert.deepEqual(videoSubmission(video({ duration: '' }), c), { kind: 'invalid', errorKey: 'community.validation.duration' });
    assert.deepEqual(videoSubmission(video(), { ...c, authorName: undefined }), { kind: 'invalid', errorKey: 'community.gap.author.unknown' });
  });

  it('an edit PATCHes with the stored author and no isPublished', () => {
    const out = videoSubmission(video(), { edit: { id: 'v1', author: 'Stored' }, authorName: 'Editor', selectedCropIds: [], cropsTouched: false });
    assert.equal(out.kind, 'update');
    if (out.kind !== 'update') return;
    assert.equal(out.id, 'v1');
    assert.equal(out.body.author, 'Stored');
    assert.equal('isPublished' in out.body, false);
    assert.equal('cropIds' in out.body, false);
  });

  it('prefills from the stored video', () => {
    const dto = { title: 'T', description: null, language: 'en', videoUrl: 'https://v', duration: '1:00' } as unknown as LearningVideoDto;
    assert.deepEqual(videoInitialData(dto), { title: 'T', description: '', language: 'English', videoUrl: 'https://v', duration: '1:00' });
    assert.deepEqual(videoInitialData(undefined), { title: '', description: '', language: 'Select', videoUrl: '', duration: '' });
  });

  it('reports with mobile messages', () => {
    assert.equal(ft(videoSuccessKey('create')), 'The video is now published to the Knowledge Library.');
    assert.equal(ft(videoSuccessKey('update')), 'The video has been updated.');
  });
});

describe('article photos: upload purpose, limits and save fields', () => {
  it('signs every article photo as ARTICLE_IMAGE, JPEG / PNG / WebP only, up to the shared limit', () => {
    assert.equal(IMAGE_ACCEPT, 'image/jpeg,image/png,image/webp');
    assert.deepEqual(signUploadBody('ARTICLE_IMAGE', file('a.jpg', 'image/jpeg', 10)), { purpose: 'ARTICLE_IMAGE', contentType: 'image/jpeg', sizeBytes: 10, fileName: 'a.jpg' });
    assert.deepEqual(checkImageFile(file('a.heic', 'image/heic', 10)), { ok: false, error: 'wrongType' });
    assert.deepEqual(checkImageFile(file('a.png', 'image/png', UPLOAD_MAX_BYTES + 1)), { ok: false, error: 'tooLarge' });
    assert.equal(maxMebibytes(UPLOAD_MAX_BYTES), 25);
    assert.equal(
      ft('community.photos.hint', { maxMb: maxMebibytes(UPLOAD_MAX_BYTES), max: ARTICLE_EXTRA_IMAGES_MAX }),
      'JPG, PNG or WebP, up to 25 MB each. One cover and up to 6 more photos.',
    );
  });

  it('maps upload errors and gallery notices to the mobile messages', () => {
    assert.equal(uploadErrorKey('tooLarge'), 'community.photos.error.tooLarge');
    assert.equal(uploadErrorKey('failed'), 'community.photos.error.failed');
    assert.equal(galleryNoticeKey('limit'), 'community.photos.error.limit');
    assert.equal(galleryNoticeKey('wrongType'), 'community.photos.error.wrongType');
    assert.equal(galleryNoticeKey('tooLarge'), 'community.photos.error.tooLarge');
  });

  it('a create with no photos sends neither field', () => {
    assert.deepEqual(articlePhotosValue(initialCropImageState(null), initialArticleGalleryState(undefined), false, false), NO_PHOTOS_CHANGE);
  });

  it('an untouched edit sends neither field; removing everything clears both', () => {
    const cover = initialCropImageState(ARTICLE.coverImageUrl);
    const gallery = initialArticleGalleryState(ARTICLE.images);
    assert.deepEqual(articlePhotosValue(cover, gallery, true, true), NO_PHOTOS_CHANGE);
    const noCover = cropImageReducer(cover, { type: 'removed' });
    let g = articleGalleryReducer(gallery, { type: 'removed', key: 'existing-u1' });
    g = articleGalleryReducer(g, { type: 'removed', key: 'existing-u2' });
    const v = articlePhotosValue(noCover, g, true, true);
    assert.equal(v.coverImageUploadId, null);
    assert.deepEqual(v.imageUploadIds, []);
  });

  it('is uploading while either control uploads, and failed while a gallery photo failed', () => {
    const f = file('a.jpg', 'image/jpeg', 10);
    const coverUp = cropImageReducer(initialCropImageState(null), { type: 'uploadStarted', file: f, localUri: 'blob:1' });
    assert.equal(articlePhotosValue(coverUp, initialArticleGalleryState(undefined), false, false).uploading, true);
    let g = articleGalleryReducer(initialArticleGalleryState(undefined), { type: 'added', key: 'n1', file: f, localUri: 'blob:2' });
    assert.equal(articlePhotosValue(initialCropImageState(null), g, false, false).uploading, true);
    g = articleGalleryReducer(g, { type: 'failed', key: 'n1', error: 'failed' });
    const v = articlePhotosValue(initialCropImageState(null), g, false, false);
    assert.equal(v.uploading, false);
    assert.equal(v.hasFailed, true);
    assert.equal(v.imageUploadIds, undefined);
  });

  it('new uploads become the ordered set after the stored ones', () => {
    const f = file('a.jpg', 'image/jpeg', 10);
    let g = articleGalleryReducer(initialArticleGalleryState(ARTICLE.images), { type: 'added', key: 'n1', file: f, localUri: 'blob:3' });
    g = articleGalleryReducer(g, { type: 'succeeded', key: 'n1', uploadId: 'up-9' });
    const cover = cropImageReducer(
      cropImageReducer(initialCropImageState(ARTICLE.coverImageUrl), { type: 'uploadStarted', file: f, localUri: 'blob:4' }),
      { type: 'uploadSucceeded', uploadId: 'up-c' },
    );
    const v = articlePhotosValue(cover, g, true, true);
    assert.deepEqual(v.imageUploadIds, ['u1', 'u2', 'up-9']);
    assert.equal(v.coverImageUploadId, 'up-c');
  });

  it('has every mobile photo string', () => {
    for (const key of [
      'community.photos.cover.label',
      'community.photos.cover.choose',
      'community.photos.cover.replace',
      'community.photos.add',
      'community.photos.count',
      'community.photos.error.rejected',
    ] as const) {
      assert.ok(COMMUNITY_FORMS_STRINGS[key].length > 0);
    }
    assert.equal(ft('community.photos.count', { count: 2, max: 6 }), '2 of 6 photos');
  });
});

describe('related crops picker', () => {
  const tomato = { id: 'c1', name: 'Tomato', nameTa: 'தக்காளி' };
  const bean = { id: 'c2', name: 'Bean', nameTa: null };

  it('toggles a crop in and out', () => {
    assert.deepEqual(toggleCropId([], 'c1'), ['c1']);
    assert.deepEqual(toggleCropId(['c1', 'c2'], 'c1'), ['c2']);
  });

  it('create sends the selection or nothing; update only when touched', () => {
    assert.equal(cropIdsForCreate([]), undefined);
    assert.deepEqual(cropIdsForCreate(['c1']), ['c1']);
    assert.equal(cropIdsForUpdate(false, ['c1']), undefined);
    assert.deepEqual(cropIdsForUpdate(true, []), []);
  });

  it('is denied without admin.crop_taxonomy.manage, and never reports a failure as empty', () => {
    assert.equal(cropPickerState({ canBrowse: only('learning.admin.manage')('admin.crop_taxonomy.manage'), isPending: false, error: null, optionCount: 3 }), 'denied');
    assert.equal(cropPickerState({ canBrowse: true, isPending: true, error: null, optionCount: 0 }), 'loading');
    assert.equal(cropPickerState({ canBrowse: true, isPending: false, error: new Error('x'), optionCount: 0 }), 'error');
    assert.equal(cropPickerState({ canBrowse: true, isPending: false, error: null, optionCount: 0 }), 'empty');
  });

  it('shows the full list only when ready, else the tags read-only, else one dash chip', () => {
    const options = mergeCropOptions(cropMasterRefs([{ id: 'c2', name: 'Bean', nameTa: null, isActive: true }]), [tomato]);
    assert.deepEqual(cropChipsShown('ready', options, [tomato]), [bean, tomato]);
    assert.deepEqual(cropChipsShown('error', options, [tomato]), [tomato]);
    assert.equal(cropShowsNoneChip('denied', 0), true);
    assert.equal(cropShowsNoneChip('empty', 0), false);
    assert.equal(cropShowsNoneChip('error', 1), false);
    assert.equal(cropNoteKey('ready'), null);
    assert.equal(cropNoteKey('denied'), 'community.crops.denied');
  });
});
