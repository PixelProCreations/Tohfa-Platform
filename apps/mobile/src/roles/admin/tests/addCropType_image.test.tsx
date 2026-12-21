/**
 * BR-263: the crop image on Add / Edit Crop Type, end to end on the screen:
 * pick -> upload (CROP_IMAGE) -> thumbnail -> Save sends `imageUploadId`.
 * react-test-renderer against mocked produce hooks, picker and signed upload,
 * in plain Node. The pure parts are in cropImageUpload.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { ApiError, NetworkError } from '../../../shell/api/client';

const alertMock = vi.hoisted(() => vi.fn());
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    Alert: { alert: alertMock },
    Image: 'Image',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', { visible }, children) : null,
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    ScrollView: 'ScrollView',
    StatusBar: 'StatusBar',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
    Dimensions: { get: () => ({ width: 360, height: 800 }) },
    Text: 'Text',
    TextInput: 'TextInput',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Ellipse: 'Ellipse', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
vi.mock('@tohfa/mobile-ui', () => ({ ScreenStatusBar: 'ScreenStatusBar', SafeAreaView: 'SafeAreaView' }));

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
  useCatalogCategories: vi.fn(),
  useCreateCropMaster: vi.fn(),
  useUpdateCropMaster: vi.fn(),
  useCropGrowthPatterns: vi.fn(),
  useCropAttributeOptions: vi.fn(),
  // BR-307: Edit mounts the Reference values card; it stays in its loading state here (own tests: cropReference_section).
  useCropReferenceValues: vi.fn(() => ({ data: undefined, isError: false, refetch: vi.fn() })),
  usePutCropReferenceValues: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock('../api/produceHooks', () => hooks);

import { AddCropTypeScreen } from '../screens/produce/AddCropTypeScreen';
import type { CropTypeItem } from '../screens/produce/CropDataScreen';
import { makeCan } from '../permissions/can';
import { en, setLocale, t } from '../i18n';
import taCatalogue from '../i18n/ta.json';

const CATALOG = [{ id: 'cat-veg', slug: 'vegetables', name: 'Vegetables' }];
const createMutate = vi.fn();
const updateMutate = vi.fn();
const onBack = vi.fn();
const MANAGE = makeCan(['admin.crop_taxonomy.manage']);
const REMOTE = 'https://storage.example/crop/c1.jpg?sig=abc';

function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
function textOf(node: ReactTestInstance): string {
  const own = node.children.filter((c): c is string => typeof c === 'string');
  return [...own, ...node.findAll((n) => (n.type as unknown) === 'Text' && n !== node).flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))].join('');
}
/** Press and let every pending promise (picker, fetch, upload) settle. */
async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    (node.props.onPress as () => void)();
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}
async function type(tree: renderer.ReactTestRenderer, id: string, value: string): Promise<void> {
  const input = one(tree, id);
  await act(async () => {
    (input.props.onChangeText as (v: string) => void)(value);
  });
}
async function choose(tree: renderer.ReactTestRenderer, key: string, option: string): Promise<void> {
  await press(one(tree, `addCrop.select.${key}`));
  await press(one(tree, `addCrop.option.${option}`));
}
async function mount(crop?: CropTypeItem): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AddCropTypeScreen can={MANAGE} crop={crop} onBack={onBack} />);
  });
  return tree;
}
/** Only the required fields, so Save sends a create. */
async function fillRequired(tree: renderer.ReactTestRenderer): Promise<void> {
  await type(tree, 'addCrop.input.name', 'Carrot');
  await choose(tree, 'category', 'cat-veg');
  await choose(tree, 'scientificName', 'Daucus carota');
  await choose(tree, 'family', 'Apiaceae');
  await choose(tree, 'classification', 'Root Crop');
  await choose(tree, 'variety', 'Nantes');
  await choose(tree, 'season', 'Rabi');
}

function pickerReturns(name: string, type: string | null): void {
  pickerMocks.pick.mockResolvedValue([{ uri: `content://picked/${name}`, name, type, size: 3 }]);
}
function problem(status: number, code: string, errors?: Record<string, string[]>): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code: code as never, ...(errors === undefined ? {} : { errors }) });
}

function editCrop(imageUrl: string | null): CropTypeItem {
  return {
    id: 'c1',
    code: 'tomato',
    name: 'Tomato',
    tamilName: null,
    categoryId: 'cat-veg',
    categoryName: 'Vegetables',
    category: 'Vegetable',
    status: 'ACTIVE',
    imageUrl,
    master: {
      id: 'c1',
      slug: 'tomato',
      name: 'Tomato',
      nameTa: null,
      categoryId: 'cat-veg',
      botanicalName: 'Solanum lycopersicum',
      defaultUnit: 'kg',
      seasonMonths: [11, 12, 1, 2, 3],
      shelfLifeDays: null,
      iconKey: null,
      isActive: true,
      family: 'Solanaceae',
      classification: 'Fruiting Vegetable',
      variety: 'Roma',
      imageUrl,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  hooks.useCatalogCategories.mockReturnValue({ data: { items: CATALOG }, isLoading: false, isError: false });
  hooks.useCreateCropMaster.mockReturnValue({ mutate: createMutate, isPending: false });
  hooks.useUpdateCropMaster.mockReturnValue({ mutate: updateMutate, isPending: false });
  hooks.useCropGrowthPatterns.mockReturnValue({ data: { items: [] }, isLoading: false, isError: false });
  hooks.useCropAttributeOptions.mockReturnValue({
    data: { botanicalNames: ['Daucus carota'], families: ['Apiaceae'], classifications: ['Root Crop'], varieties: ['Nantes'] },
    isLoading: false,
    isError: false,
  });
  pickerMocks.keepLocalCopy.mockImplementation(async ({ files }: { files: { fileName: string }[] }) =>
    files.map((f) => ({ status: 'success', localUri: `file:///cache/${f.fileName}` })),
  );
  vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })));
  signedUploadMocks.uploadSignedFile.mockResolvedValue({ id: 'up-new' });
});

describe('BR-263e: create with an image', () => {
  it('BR-263e: the main upload control is live and the only upload; the notes-row image and document buttons are gone', async () => {
    const tree = await mount();
    expect(one(tree, 'addCrop.upload.box').props.disabled).toBe(false);
    expect(byTestId(tree, 'addCrop.upload.image')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.upload.document')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.image.preview')).toHaveLength(0);
  });

  it('BR-263e: the hint names the image types and the size limit the server enforces (shared UPLOAD_MAX_MEBIBYTES)', async () => {
    const tree = await mount();
    const hint = t('produce.addCrop.image.hint', { maxMb: UPLOAD_MAX_MEBIBYTES });
    expect(hint).toBe(`JPG, PNG or WebP, up to ${UPLOAD_MAX_MEBIBYTES} MB`);
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Text' && textOf(n) === hint)).toHaveLength(1);
    // Both catalogues carry the placeholder, so neither can show a stale number.
    expect(en['produce.addCrop.image.hint']).toContain('{{maxMb}}');
    expect((taCatalogue as Record<string, string>)['produce.addCrop.image.hint']).toContain('{{maxMb}}');
    setLocale('ta');
    expect(t('produce.addCrop.image.hint', { maxMb: UPLOAD_MAX_MEBIBYTES })).toContain(String(UPLOAD_MAX_MEBIBYTES));
    setLocale('en');
  });

  it('BR-263e: a picked file over UPLOAD_MAX_BYTES is "too large" before it is read or signed', async () => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://picked/huge.jpg', name: 'huge.jpg', type: 'image/jpeg', size: UPLOAD_MAX_BYTES + 1 }]);
    const tree = await mount();
    await press(one(tree, 'addCrop.upload.box'));
    expect(fetch).not.toHaveBeenCalled();
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
    expect(textOf(one(tree, 'addCrop.image.error'))).toBe(t('produce.addCrop.image.error.tooLarge'));
  });

  it('BR-263e: pick -> upload as CROP_IMAGE -> local thumbnail -> Save sends imageUploadId', async () => {
    pickerReturns('carrot.png', 'image/png');
    const tree = await mount();
    await press(one(tree, 'addCrop.upload.box'));
    const [input] = signedUploadMocks.uploadSignedFile.mock.calls[0]!;
    expect(input).toMatchObject({ purpose: 'CROP_IMAGE', contentType: 'image/png', sizeBytes: 3 });
    expect(one(tree, 'addCrop.image.preview').props.source).toEqual({ uri: 'file:///cache/carrot.png' });
    expect(byTestId(tree, 'addCrop.image.replace')).toHaveLength(1);
    expect(byTestId(tree, 'addCrop.image.remove')).toHaveLength(1);

    await fillRequired(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0].imageUploadId).toBe('up-new');
  });

  it('BR-263e: create without an image sends no imageUploadId; removing a fresh upload sends none either', async () => {
    pickerReturns('carrot.jpg', 'image/jpeg');
    const tree = await mount();
    await press(one(tree, 'addCrop.upload.box'));
    await press(one(tree, 'addCrop.image.remove'));
    expect(byTestId(tree, 'addCrop.image.preview')).toHaveLength(0);
    await fillRequired(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate.mock.calls[0]![0]).not.toHaveProperty('imageUploadId');
  });
});

describe('BR-263f: edit', () => {
  it('BR-263f: prefills the thumbnail from the crop\'s signed imageUrl', async () => {
    const tree = await mount(editCrop(REMOTE));
    expect(one(tree, 'addCrop.image.preview').props.source).toEqual({ uri: REMOTE });
    expect(byTestId(tree, 'addCrop.upload.box')).toHaveLength(0);
  });

  it('BR-263f: an existing image left alone sends no imageUploadId', async () => {
    const tree = await mount(editCrop(REMOTE));
    await type(tree, 'addCrop.input.name', 'Cherry Tomato');
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { name: 'Cherry Tomato' } });
  });

  it('BR-263f: no change at all still sends no PATCH', async () => {
    const tree = await mount(editCrop(REMOTE));
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('BR-263f: Replace uploads a new image and an image-only change still saves', async () => {
    pickerReturns('new.webp', 'image/webp');
    const tree = await mount(editCrop(REMOTE));
    await press(one(tree, 'addCrop.image.replace'));
    expect(one(tree, 'addCrop.image.preview').props.source).toEqual({ uri: 'file:///cache/new.webp' });
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { imageUploadId: 'up-new' } });
  });

  it('BR-263f: adding an image to a crop that had none sends the new id', async () => {
    pickerReturns('a.jpg', 'image/jpeg');
    const tree = await mount(editCrop(null));
    await press(one(tree, 'addCrop.upload.box'));
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { imageUploadId: 'up-new' } });
  });
});

describe('BR-263g: remove', () => {
  it('BR-263g: Remove on an existing image sends imageUploadId: null', async () => {
    const tree = await mount(editCrop(REMOTE));
    await press(one(tree, 'addCrop.image.remove'));
    expect(byTestId(tree, 'addCrop.image.preview')).toHaveLength(0);
    expect(byTestId(tree, 'addCrop.upload.box')).toHaveLength(1);
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { imageUploadId: null } });
  });
});

describe('BR-263h: errors', () => {
  it('BR-263h: a 422 on body.sizeBytes from sign shows "too large"; Retry opens the picker again', async () => {
    pickerReturns('huge.jpg', 'image/jpeg');
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(problem(422, 'VALIDATION_FAILED', { 'body.sizeBytes': ['max'] }));
    const tree = await mount();
    await press(one(tree, 'addCrop.upload.box'));
    expect(textOf(one(tree, 'addCrop.image.error'))).toBe(t('produce.addCrop.image.error.tooLarge'));
    expect(byTestId(tree, 'addCrop.image.preview')).toHaveLength(0);

    pickerReturns('small.jpg', 'image/jpeg');
    await press(one(tree, 'addCrop.image.retry'));
    expect(pickerMocks.pick).toHaveBeenCalledTimes(2);
    expect(byTestId(tree, 'addCrop.image.error')).toHaveLength(0);
    expect(one(tree, 'addCrop.image.preview').props.source).toEqual({ uri: 'file:///cache/small.jpg' });
  });

  it('BR-263h: a HEIC / GIF from the picker shows "wrong type" and uploads nothing', async () => {
    pickerReturns('photo.heic', 'image/heic');
    const tree = await mount();
    await press(one(tree, 'addCrop.upload.box'));
    expect(textOf(one(tree, 'addCrop.image.error'))).toBe(t('produce.addCrop.image.error.wrongType'));
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
    // The save is not blocked: a create without an image.
    await fillRequired(tree);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate.mock.calls[0]![0]).not.toHaveProperty('imageUploadId');
  });

  it('BR-263h: a failed upload shows "upload failed" and keeps the old image; Retry re-sends the same file', async () => {
    pickerReturns('new.png', 'image/png');
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(new NetworkError(new Error('offline')));
    const tree = await mount(editCrop(REMOTE));
    await press(one(tree, 'addCrop.image.replace'));
    expect(textOf(one(tree, 'addCrop.image.error'))).toBe(t('produce.addCrop.image.error.failed'));
    expect(one(tree, 'addCrop.image.preview').props.source).toEqual({ uri: REMOTE });

    await press(one(tree, 'addCrop.image.retry'));
    expect(pickerMocks.pick).toHaveBeenCalledTimes(1);
    expect(signedUploadMocks.uploadSignedFile).toHaveBeenCalledTimes(2);
    expect(signedUploadMocks.uploadSignedFile.mock.calls[1]![0]).toMatchObject({ purpose: 'CROP_IMAGE', fileName: 'new.png' });
    expect(byTestId(tree, 'addCrop.image.error')).toHaveLength(0);
    await press(one(tree, 'addCrop.save'));
    expect(updateMutate.mock.calls[0]![0]).toEqual({ id: 'c1', body: { imageUploadId: 'up-new' } });
  });

  it('BR-263h: the server refusing the upload id on save (422 body.imageUploadId) gets the image message', async () => {
    pickerReturns('a.jpg', 'image/jpeg');
    const tree = await mount(editCrop(null));
    await press(one(tree, 'addCrop.upload.box'));
    await press(one(tree, 'addCrop.save'));
    await act(async () => {
      updateMutate.mock.calls[0]![1].onError(problem(422, 'VALIDATION_FAILED', { 'body.imageUploadId': ['unknown upload'] }));
    });
    expect(alertMock).toHaveBeenCalledWith(t('produce.error.title'), t('produce.addCrop.image.error.rejected'));
  });
});

describe('BR-263i: while uploading', () => {
  it('BR-263i: the control and Save are disabled and the progress shows; both come back when it settles', async () => {
    pickerReturns('a.jpg', 'image/jpeg');
    let finish!: (v: { id: string }) => void;
    let report!: (pct: number) => void;
    signedUploadMocks.uploadSignedFile.mockImplementation(
      (_input: unknown, opts: { onProgress?: (p: number) => void }) =>
        new Promise((resolve) => {
          report = (p) => opts.onProgress?.(p);
          finish = resolve;
        }),
    );
    const tree = await mount();
    await fillRequired(tree);
    await press(one(tree, 'addCrop.upload.box'));
    await act(async () => report(42));
    expect(one(tree, 'addCrop.upload.box').props.disabled).toBe(true);
    expect(textOf(one(tree, 'addCrop.upload.box'))).toBe(t('produce.addCrop.image.uploading', { pct: 42 }));
    expect(one(tree, 'addCrop.save').props.disabled).toBe(true);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate).not.toHaveBeenCalled();

    await act(async () => finish({ id: 'up-late' }));
    expect(one(tree, 'addCrop.save').props.disabled).toBe(false);
    await press(one(tree, 'addCrop.save'));
    expect(createMutate.mock.calls[0]![0].imageUploadId).toBe('up-late');
  });
});
