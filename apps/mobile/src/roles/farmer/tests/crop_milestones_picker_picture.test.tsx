/**
 * Home "Crop Milestones" picker rows: each row shows the crop type's OWN picture
 * (BR-263 imageUrl) through CropThumb. No picture, or one that fails to load, leaves the
 * neutral tile empty; there is no bundled stock-photo fallback (owner 2026-12-15).
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Image: 'Image',
  Modal: 'Modal',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({ Icon: 'Icon' }));

import { CropMilestonesPickerModal, type CropMilestonesPickerRow } from '../screens/dashboard/CropMilestonesPickerModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SIGNED = 'https://example.test/carrot.png';

function row(imageUrl: string | null): CropMilestonesPickerRow {
  return {
    id: 'c1',
    name: 'Carrot',
    plotLine: 'Zone A',
    statusLabel: null,
    statusText: 'Harvest in 16d',
    statusColor: 'green',
    imageUrl,
  };
}

function mount(imageUrl: string | null): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <CropMilestonesPickerModal visible rows={[row(imageUrl)]} onSelect={() => undefined} onClose={() => undefined} />,
    );
  });
  return tree;
}
const images = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'Image');

describe('BR-263: Crop Milestones picker row picture', () => {
  it('BR-263: a crop with an imageUrl shows that picture', () => {
    const shown = images(mount(SIGNED));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.source).toEqual({ uri: SIGNED });
    expect(shown[0]!.props.accessibilityLabel).toBe('Carrot');
  });

  it('BR-263: a crop without an imageUrl shows the empty tile, no <Image>, even for Carrot', () => {
    expect(images(mount(null))).toHaveLength(0);
  });

  it('BR-263: a picture that fails to load leaves the empty tile', () => {
    const tree = mount(SIGNED);
    act(() => {
      images(tree)[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(images(tree)).toHaveLength(0);
  });
});
