/**
 * BR-269: a learning article carries photos, one cover plus up to six more, on
 * Create Content (article) and its Edit form. End to end on the screen:
 * pick -> upload as ARTICLE_IMAGE -> thumbnail -> Publish / Save sends
 * `coverImageUploadId` and `imageUploadIds`; an edit sends them only when the
 * photos changed. react-test-renderer against mocked learning hooks, picker and
 * signed upload, in plain Node. The pure parts are in articleImageUpload.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type { LearningArticleDto } from '../api/learning';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    Alert: { alert: alertMock },
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    Image: 'Image',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Pressable: 'Pressable',
    RefreshControl: 'RefreshControl',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  ClipPath: 'ClipPath',
  Defs: 'Defs',
  Ellipse: 'Ellipse',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
// EditItemGate's loading / error states import AsyncStates, which builds the admin theme at module load.
vi.mock('@tohfa/mobile-ui', async () => {
  const R = await import('react');
  return {
    ScreenStatusBar: 'ScreenStatusBar',
    SafeAreaView: 'SafeAreaView',
    ThemeProvider: ({ children }: { children?: React.ReactNode }) => R.createElement(R.Fragment, null, children),
    EmptyState: 'EmptyState',
    ErrorState: 'ErrorState',
    LoadingState: 'LoadingState',
    SkeletonScreen: 'SkeletonScreen',
    buildThemeForRole: () => ({}),
    RoleCode: { MAIN_WH_ADMIN: 'MAIN_WH_ADMIN' },
  };
});

const pickerMocks = vi.hoisted(() => ({
  pick: vi.fn(),
  keepLocalCopy: vi.fn(),
  isErrorWithCode: vi.fn((e: unknown) => typeof e === 'object' && e !== null && 'code' in e),
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  types: { images: 'public.image', pdf: 'com.adobe.pdf' },
}));
vi.mock('@react-native-documents/picker', () => pickerMocks);

const signedUploadMocks = vi.hoisted(() => ({ uploadSignedFile: vi.fn() }));
vi.mock('../../../shell/uploads/signedUpload', () => signedUploadMocks);

const hooks = vi.hoisted(() => ({
  useLearningArticle: vi.fn(),
  useLearningVideo: vi.fn(),
  useLearningTraining: vi.fn(),
  useLearningGroup: vi.fn(),
  useCreateLearningArticle: vi.fn(),
  useUpdateLearningArticle: vi.fn(),
}));
vi.mock('../api/learningHooks', () => hooks);
vi.mock('../api/announcementsHooks', () => ({
  useCreateAdminAnnouncement: () => ({ mutate: () => undefined, isPending: false, error: null }),
}));
const profile = vi.hoisted(() => ({ useMyAdminAccount: vi.fn() }));
vi.mock('../api/profileHooks', () => profile);
const produce = vi.hoisted(() => ({ useCropMasterList: vi.fn() }));
vi.mock('../api/produceHooks', () => produce);

import { CreateContentScreen } from '../screens/community/CreateContentScreen';
import { LEARNING_MANAGE } from '../screens/community/communityLogic';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';
// The community catalogue has no Tamil file; the photo strings live in the main admin pair so both languages carry them.
import communityEn from '../i18n/en.json';
import communityTa from '../i18n/ta.json';

const noop = () => undefined;
const can = makeCan([LEARNING_MANAGE]);
const createMutate = vi.fn();
const updateMutate = vi.fn();

const filled = {
  title: 'Mulching for water retention',
  shortDescription: 'Keep the soil covered.',
  farmingCategory: 'Soil Health',
  instructions: 'Lay straw two inches deep.',
  readTime: '4 min read',
};

function stored(overrides: Partial<LearningArticleDto> = {}): LearningArticleDto {
  return {
    id: 'art-1',
    title: 'Composting basics',
    snippet: 'Start with green and brown layers.',
    content: 'Alternate layers and turn weekly.',
    readTime: '5 min read',
    author: 'Original Author',
    tag: 'Composting',
    language: 'en',
    isPublished: true,
    crops: [],
    createdAt: '2026-10-10T03:30:00.000Z',
    updatedAt: '2026-10-10T03:30:00.000Z',
    coverImageUrl: 'https://storage.example/a/cover.jpg?sig=1',
    images: [
      { id: 'img-2', url: 'https://storage.example/a/2.jpg?sig=1', sortOrder: 2 },
      { id: 'img-1', url: 'https://storage.example/a/1.jpg?sig=1', sortOrder: 1 },
    ],
    ...overrides,
  };
}

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
function allText(tree: renderer.ReactTestRenderer): string {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))
    .join('\n');
}
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
    for (let i = 0; i < 12; i++) await Promise.resolve();
  });
}
async function mount(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}
const create = () => mount(<CreateContentScreen onBack={noop} can={can} initialData={filled} />);
const edit = (dto: LearningArticleDto = stored()) =>
  mount(<CreateContentScreen onBack={noop} can={can} editing={{ kind: 'article', id: dto.id, content: { kind: 'article', dto } }} />);

function pickerReturns(name: string, type: string | null = 'image/jpeg'): void {
  pickerMocks.pick.mockResolvedValueOnce([{ uri: `content://picked/${name}`, name, type, size: 3 }]);
}
function uploadsAnswer(...ids: string[]): void {
  for (const id of ids) signedUploadMocks.uploadSignedFile.mockResolvedValueOnce({ id });
}
function createdBody(): Record<string, unknown> {
  expect(createMutate).toHaveBeenCalledTimes(1);
  return createMutate.mock.calls[0]![0] as Record<string, unknown>;
}
function updatedBody(): Record<string, unknown> {
  expect(updateMutate).toHaveBeenCalledTimes(1);
  // An edit must PATCH, never POST a second copy.
  expect(createMutate).not.toHaveBeenCalled();
  const vars = updateMutate.mock.calls[0]![0] as { id: string; body: Record<string, unknown> };
  expect(vars.id).toBe('art-1');
  return vars.body;
}

beforeEach(() => {
  vi.clearAllMocks();
  pickerMocks.pick.mockReset();
  signedUploadMocks.uploadSignedFile.mockReset();
  setLocale('en');
  hooks.useCreateLearningArticle.mockReturnValue({ mutate: createMutate, isPending: false, error: null });
  hooks.useUpdateLearningArticle.mockReturnValue({ mutate: updateMutate, isPending: false, error: null });
  const idle = { data: undefined, error: null, isPending: false, refetch: vi.fn() };
  hooks.useLearningArticle.mockReturnValue(idle);
  hooks.useLearningVideo.mockReturnValue(idle);
  hooks.useLearningTraining.mockReturnValue(idle);
  hooks.useLearningGroup.mockReturnValue(idle);
  profile.useMyAdminAccount.mockReturnValue({ account: undefined, authorName: 'Asha Menon', isLoading: false, error: null });
  produce.useCropMasterList.mockReturnValue({ data: { items: [] }, error: null, isPending: false, refetch: vi.fn() });
  pickerMocks.keepLocalCopy.mockImplementation(async ({ files }: { files: { fileName: string }[] }) =>
    files.map((f) => ({ status: 'success', localUri: `file:///cache/${f.fileName}` })),
  );
  vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })));
});

describe('BR-269: Create Article with photos', () => {
  it('BR-269: the old disabled "Add images or PDF documents" button is replaced by a live cover picker and Add photos', async () => {
    const tree = await create();
    expect(byTestId(tree, 'community.createContent.attachments')).toHaveLength(0);
    expect(one(tree, 'community.photos.cover.pick').props.disabled).toBe(false);
    expect(one(tree, 'community.photos.add').props.disabled).toBe(false);
    const text = allText(tree);
    expect(text).toContain(t('community.photos.cover.label'));
    expect(text).toContain(t('community.photos.extra.label'));
    expect(text).toContain(t('community.photos.count', { count: 0, max: 6 }));
  });

  it('BR-269: a cover and two more photos are uploaded as ARTICLE_IMAGE and sent as coverImageUploadId / imageUploadIds', async () => {
    const tree = await create();
    pickerReturns('cover.jpg');
    uploadsAnswer('up-cover');
    await press(one(tree, 'community.photos.cover.pick'));
    expect(one(tree, 'community.photos.cover.preview').props.source).toEqual({ uri: 'file:///cache/cover.jpg' });

    pickerReturns('one.png', 'image/png');
    uploadsAnswer('up-1');
    await press(one(tree, 'community.photos.add'));
    pickerReturns('two.webp', 'image/webp');
    uploadsAnswer('up-2');
    await press(one(tree, 'community.photos.add'));
    expect(one(tree, 'community.photos.thumb.0').props.source).toEqual({ uri: 'file:///cache/one.png' });
    expect(one(tree, 'community.photos.thumb.1').props.source).toEqual({ uri: 'file:///cache/two.webp' });

    for (const call of signedUploadMocks.uploadSignedFile.mock.calls) expect(call[0].purpose).toBe('ARTICLE_IMAGE');

    await press(one(tree, 'community.createContent.publish'));
    const body = createdBody();
    expect(body['coverImageUploadId']).toBe('up-cover');
    expect(body['imageUploadIds']).toEqual(['up-1', 'up-2']);
  });

  it('BR-269: an article without photos sends neither field', async () => {
    const tree = await create();
    await press(one(tree, 'community.createContent.publish'));
    const body = createdBody();
    expect('coverImageUploadId' in body).toBe(false);
    expect('imageUploadIds' in body).toBe(false);
  });

  it('BR-269: at most six extra photos; at six, Add photos is disabled and never opens the picker', async () => {
    const tree = await create();
    for (let i = 0; i < 6; i++) {
      pickerReturns(`p${i}.jpg`);
      uploadsAnswer(`up-${i}`);
      await press(one(tree, 'community.photos.add'));
    }
    expect(pickerMocks.pick).toHaveBeenCalledTimes(6);
    const add = one(tree, 'community.photos.add');
    expect(add.props.disabled).toBe(true);
    await press(add);
    expect(pickerMocks.pick).toHaveBeenCalledTimes(6);
    expect(allText(tree)).toContain(t('community.photos.count', { count: 6, max: 6 }));
    await press(one(tree, 'community.createContent.publish'));
    expect(createdBody()['imageUploadIds']).toEqual(['up-0', 'up-1', 'up-2', 'up-3', 'up-4', 'up-5']);
  });

  it('BR-269: removing a photo (x) drops it from the body; removing the cover on a create sends no cover', async () => {
    const tree = await create();
    pickerReturns('cover.jpg');
    uploadsAnswer('up-cover');
    await press(one(tree, 'community.photos.cover.pick'));
    pickerReturns('a.jpg');
    uploadsAnswer('up-a');
    await press(one(tree, 'community.photos.add'));
    pickerReturns('b.jpg');
    uploadsAnswer('up-b');
    await press(one(tree, 'community.photos.add'));

    await press(one(tree, 'community.photos.remove.0'));
    await press(one(tree, 'community.photos.cover.remove'));
    expect(byTestId(tree, 'community.photos.cover.preview')).toHaveLength(0);
    expect(byTestId(tree, 'community.photos.thumb.1')).toHaveLength(0);

    await press(one(tree, 'community.createContent.publish'));
    const body = createdBody();
    expect(body['imageUploadIds']).toEqual(['up-b']);
    expect('coverImageUploadId' in body).toBe(false);
  });

  it('BR-269: a failed upload shows its message and Retry; Publish is refused until it is retried or removed', async () => {
    const tree = await create();
    pickerReturns('flaky.jpg');
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(new Error('socket hang up'));
    await press(one(tree, 'community.photos.add'));
    expect(one(tree, 'community.photos.error.0').props.children).toBe(t('community.photos.error.failed'));

    await press(one(tree, 'community.createContent.publish'));
    expect(createMutate).not.toHaveBeenCalled();
    expect(allText(tree)).toContain(t('community.photos.error.resolveFailed'));

    uploadsAnswer('up-retried');
    await press(one(tree, 'community.photos.retry.0'));
    // The same file is re-sent: the picker is not opened again.
    expect(pickerMocks.pick).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'community.photos.error.0')).toHaveLength(0);

    await press(one(tree, 'community.createContent.publish'));
    expect(createdBody()['imageUploadIds']).toEqual(['up-retried']);
  });

  it('BR-269: a failed cover upload shows its message and Retry re-sends the same file', async () => {
    const tree = await create();
    pickerReturns('cover.jpg');
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(new Error('offline'));
    await press(one(tree, 'community.photos.cover.pick'));
    expect(one(tree, 'community.photos.cover.error').props.children).toBe(t('community.photos.error.failed'));
    uploadsAnswer('up-cover');
    await press(one(tree, 'community.photos.cover.retry'));
    expect(pickerMocks.pick).toHaveBeenCalledTimes(1);
    await press(one(tree, 'community.createContent.publish'));
    expect(createdBody()['coverImageUploadId']).toBe('up-cover');
  });

  it('BR-269: a file that is not JPG / PNG / WebP is refused before any upload', async () => {
    const tree = await create();
    pickerReturns('scan.heic', 'image/heic');
    await press(one(tree, 'community.photos.add'));
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
    expect(one(tree, 'community.photos.notice').props.children).toBe(t('community.photos.error.wrongType'));
    expect(byTestId(tree, 'community.photos.thumb.0')).toHaveLength(0);
  });

  it('BR-269: Publish is disabled while a photo is still uploading', async () => {
    const tree = await create();
    pickerReturns('slow.jpg');
    signedUploadMocks.uploadSignedFile.mockReturnValueOnce(new Promise(() => undefined));
    await press(one(tree, 'community.photos.add'));
    expect(one(tree, 'community.createContent.publish').props.disabled).toBe(true);
  });
});

describe('BR-269: Edit Article photos', () => {
  it('BR-269: the stored cover and photos show as thumbnails, extras in sortOrder', async () => {
    const tree = await edit();
    expect(one(tree, 'community.photos.cover.preview').props.source).toEqual({ uri: 'https://storage.example/a/cover.jpg?sig=1' });
    expect(one(tree, 'community.photos.thumb.0').props.source).toEqual({ uri: 'https://storage.example/a/1.jpg?sig=1' });
    expect(one(tree, 'community.photos.thumb.1').props.source).toEqual({ uri: 'https://storage.example/a/2.jpg?sig=1' });
  });

  it('BR-269: saving an edit that did not touch the photos sends no photo fields', async () => {
    const tree = await edit();
    await press(one(tree, 'community.createContent.publish'));
    const body = updatedBody();
    expect('coverImageUploadId' in body).toBe(false);
    expect('imageUploadIds' in body).toBe(false);
  });

  it('BR-269: removing the stored cover sends coverImageUploadId: null; replacing it sends the new id', async () => {
    let tree = await edit();
    await press(one(tree, 'community.photos.cover.remove'));
    await press(one(tree, 'community.createContent.publish'));
    expect(updatedBody()['coverImageUploadId']).toBeNull();
    expect('imageUploadIds' in updatedBody()).toBe(false);

    updateMutate.mockClear();
    tree.unmount();
    tree = await edit();
    pickerReturns('new-cover.jpg');
    uploadsAnswer('up-new-cover');
    await press(one(tree, 'community.photos.cover.replace'));
    await press(one(tree, 'community.createContent.publish'));
    expect(updatedBody()['coverImageUploadId']).toBe('up-new-cover');
  });

  it('BR-269: removing one stored photo sends the remaining set; removing all sends []; adding appends', async () => {
    let tree = await edit();
    await press(one(tree, 'community.photos.remove.0'));
    await press(one(tree, 'community.createContent.publish'));
    expect(updatedBody()['imageUploadIds']).toEqual(['img-2']);

    updateMutate.mockClear();
    tree.unmount();
    tree = await edit();
    await press(one(tree, 'community.photos.remove.1'));
    await press(one(tree, 'community.photos.remove.0'));
    await press(one(tree, 'community.createContent.publish'));
    expect(updatedBody()['imageUploadIds']).toEqual([]);

    updateMutate.mockClear();
    tree.unmount();
    tree = await edit();
    pickerReturns('extra.jpg');
    uploadsAnswer('up-extra');
    await press(one(tree, 'community.photos.add'));
    await press(one(tree, 'community.createContent.publish'));
    expect(updatedBody()['imageUploadIds']).toEqual(['img-1', 'img-2', 'up-extra']);
  });

  it('BR-269: an article from a server that does not send photo fields edits as "no photos" and sends none', async () => {
    const legacy = stored();
    delete legacy.coverImageUrl;
    delete legacy.images;
    const tree = await edit(legacy);
    expect(byTestId(tree, 'community.photos.cover.preview')).toHaveLength(0);
    await press(one(tree, 'community.createContent.publish'));
    const body = updatedBody();
    expect('coverImageUploadId' in body).toBe(false);
    expect('imageUploadIds' in body).toBe(false);
  });
});

describe('BR-269: photo strings', () => {
  it('BR-269: every community.photos.* string exists, non-empty, in both English and Tamil', () => {
    const enKeys = Object.keys(communityEn).filter((k) => k.startsWith('community.photos.'));
    const taKeys = Object.keys(communityTa).filter((k) => k.startsWith('community.photos.'));
    expect(enKeys.length).toBeGreaterThan(0);
    expect(taKeys.sort()).toEqual(enKeys.sort());
    for (const k of enKeys) {
      expect((communityEn as Record<string, string>)[k]?.trim(), k).not.toBe('');
      expect((communityTa as Record<string, string>)[k]?.trim(), k).not.toBe('');
      expect(en[k as keyof typeof en], k).toBeDefined();
    }
  });
});
