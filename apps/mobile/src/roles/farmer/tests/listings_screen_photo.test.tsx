/**
 * Farmer Listings home, RECENT LISTINGS rows: the photo box shows the listing's OWN
 * uploaded photo only. A listing with no photo shows the empty tinted box, never a
 * bundled stock photo of the crop type (owner 2026-12-15, BR-263 family).
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type * as ListingsApi from '../api/listings';

vi.mock('react-native', () => ({
  Image: 'Image',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path', Circle: 'Circle' }));

vi.mock('@tohfa/mobile-ui', () => ({
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  SafeAreaView: 'SafeAreaView',
  Skeleton: 'Skeleton',
}));

const listingsApi = vi.hoisted(() => ({ listAllMyListings: vi.fn() }));
vi.mock('../api/listings', async (importOriginal) => ({
  ...(await importOriginal<typeof ListingsApi>()),
  ...listingsApi,
}));

import { ListingsScreen } from '../screens/listings/ListingsScreen';
import type { Listing } from '../api/listings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHOTO = 'https://example.test/my-carrots.jpg';

function listing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'l1',
    listingNumber: 'L-1',
    farmerId: 'f1',
    farmId: null,
    cropId: 'c1',
    cropName: 'Carrot',
    grade: 'A',
    quantityKg: '100',
    askingPricePerKg: '40.00',
    ceilingPricePerKg: '50.00',
    finalPricePerKg: null,
    finalQuantityKg: null,
    status: 'PENDING_APPROVAL',
    availableFrom: null,
    photos: [],
    rejectionReason: null,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  } as Listing;
}

async function renderWith(item: Listing): Promise<renderer.ReactTestRenderer> {
  listingsApi.listAllMyListings.mockResolvedValue({ items: [item], complete: true });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ListingsScreen />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return tree;
}

const images = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'Image');

beforeEach(() => {
  listingsApi.listAllMyListings.mockReset();
});

describe('BR-263: Listings home photo box', () => {
  it('BR-263: a listing with an uploaded photo shows that photo', async () => {
    const tree = await renderWith(listing({ photos: [PHOTO] }));
    const shown = images(tree);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.source).toEqual({ uri: PHOTO });
  });

  it('BR-263: a listing without a photo shows the empty box, no <Image>, even for Carrot', async () => {
    const tree = await renderWith(listing({ photos: [] }));
    expect(images(tree)).toHaveLength(0);
  });
});
