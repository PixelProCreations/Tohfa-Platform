/**
 * Create Listing step 1 -- the crop picker (BR-253: a farmer may list only a crop they grow).
 *
 * The server is the gate (POST /listings refuses a crop the farmer does not grow with
 * LISTING_CROP_NOT_GROWN). What this screen owes the rule is to OFFER only those crops: it loads
 * them from GET /listings/growable-crops, never from /farmers/me/crop-master (every active crop,
 * which the new-crop picker still uses), and when the farmer grows nothing it says so with the
 * "Add a crop to your farm first" empty state instead of an empty list.
 *
 * Plain Node + react-test-renderer, native modules mocked (same approach as
 * fmb_sketch_farm_selection_edit.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('EmptyState', { testID }, title),
  ErrorState: ({ message, onRetry }: { message: string; onRetry: () => void }) =>
    React.createElement('ErrorState', { onRetry }, message),
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const listingsApi = vi.hoisted(() => ({ listGrowableCrops: vi.fn() }));
vi.mock('../api/listings', () => listingsApi);

const cropsApi = vi.hoisted(() => ({ listCropMaster: vi.fn() }));
vi.mock('../api/crops', () => cropsApi);

import { CreateListingScreen } from '../screens/listings/CreateListingScreen';
import { en, t } from '../../../i18n/farmer';
import ta from '../../../i18n/farmer.ta.json';

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  // Let the load promise settle and the state update flush.
  await act(async () => {
    await Promise.resolve();
  });
  return tree;
}

const host = (tree: renderer.ReactTestRenderer, type: string) =>
  tree.root.findAll((n) => (n.type as unknown) === type);

beforeEach(() => {
  listingsApi.listGrowableCrops.mockReset();
  cropsApi.listCropMaster.mockReset();
  cropsApi.listCropMaster.mockResolvedValue([
    { id: 'crop-radish', slug: 'radish', name: 'Radish', nameTa: null },
  ]);
});

describe('BR-253: Create Listing step 1 offers only the crops the farmer grows', () => {
  it('BR-253: loads its crops from GET /listings/growable-crops (listGrowableCrops), never from the full crop-master', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'crop-carrot', slug: 'carrot', name: 'Carrot', nameTa: 'கேரட்' },
      { id: 'crop-tea', slug: 'tea', name: 'Tea', nameTa: null },
    ]);

    const tree = await render(<CreateListingScreen />);

    expect(listingsApi.listGrowableCrops).toHaveBeenCalledTimes(1);
    expect(listingsApi.listGrowableCrops.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
    expect(cropsApi.listCropMaster).not.toHaveBeenCalled();

    const cards = host(tree, 'TouchableOpacity').filter((n) => n.props.accessibilityRole === 'radio');
    expect(cards.map((c) => textOf(c))).toEqual(['Carrot', 'Tea']);
    expect(host(tree, 'EmptyState')).toHaveLength(0);
  });

  it('BR-253: a farmer who grows nothing sees "Add a crop to your farm first" and no crop cards', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([]);

    const tree = await render(<CreateListingScreen />);

    const empty = host(tree, 'EmptyState');
    expect(empty).toHaveLength(1);
    expect(textOf(empty[0]!)).toBe(t('farmer.listings.create.step1.noGrownCrops'));
    expect(en['farmer.listings.create.step1.noGrownCrops']).toBe('Add a crop to your farm first');
    const taKeys = ta as Record<string, string>;
    expect(taKeys['farmer.listings.create.step1.noGrownCrops']).toBeTruthy();
    expect(taKeys['farmer.listings.create.step1.noGrownCrops']).not.toBe(en['farmer.listings.create.step1.noGrownCrops']);

    expect(host(tree, 'TouchableOpacity').filter((n) => n.props.accessibilityRole === 'radio')).toHaveLength(0);
    // Nothing selectable, so Next stays disabled.
    const next = host(tree, 'TouchableOpacity').find(
      (n) => n.props.accessibilityLabel === t('farmer.listings.create.step1.next'),
    );
    expect(next?.props.disabled).toBe(true);
  });

  it('keeps the existing error state with a retry that loads the grown crops again', async () => {
    listingsApi.listGrowableCrops.mockRejectedValueOnce(new Error('offline'));
    listingsApi.listGrowableCrops.mockResolvedValueOnce([{ id: 'crop-carrot', slug: 'carrot', name: 'Carrot', nameTa: null }]);

    const tree = await render(<CreateListingScreen />);
    const error = host(tree, 'ErrorState');
    expect(error).toHaveLength(1);
    expect(textOf(error[0]!)).toBe(t('farmer.listings.create.step1.loadError'));

    await act(async () => {
      (error[0]!.props.onRetry as () => void)();
      await Promise.resolve();
    });

    expect(listingsApi.listGrowableCrops).toHaveBeenCalledTimes(2);
    expect(host(tree, 'ErrorState')).toHaveLength(0);
    expect(host(tree, 'TouchableOpacity').filter((n) => n.props.accessibilityRole === 'radio')).toHaveLength(1);
  });
});

describe('BR-263: Create Listing step 1 crop pictures are the crop type\'s own, never a bundled stock photo', () => {
  const SIGNED = 'https://example.test/carrot.png';
  const images = (tree: renderer.ReactTestRenderer) => host(tree, 'Image');

  it('BR-263: a crop with an imageUrl shows that picture', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'crop-carrot', slug: 'carrot', name: 'Carrot', nameTa: null, imageUrl: SIGNED },
    ]);
    const tree = await render(<CreateListingScreen />);
    const shown = images(tree);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.source).toEqual({ uri: SIGNED });
    expect(shown[0]!.props.accessibilityLabel).toBe('Carrot');
  });

  it('BR-263: a crop without an imageUrl renders the empty tile, no <Image>, even for Carrot', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'crop-carrot', slug: 'carrot', name: 'Carrot', nameTa: null, imageUrl: null },
    ]);
    const tree = await render(<CreateListingScreen />);
    expect(images(tree)).toHaveLength(0);
  });

  it('BR-263: an imageUrl that fails to load leaves the empty tile', async () => {
    listingsApi.listGrowableCrops.mockResolvedValue([
      { id: 'crop-carrot', slug: 'carrot', name: 'Carrot', nameTa: null, imageUrl: SIGNED },
    ]);
    const tree = await render(<CreateListingScreen />);
    act(() => {
      images(tree)[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(images(tree)).toHaveLength(0);
  });
});
