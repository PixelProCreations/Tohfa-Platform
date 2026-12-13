/**
 * BR-263: CropThumb, the crop type's picture on the farmer crop screens.
 *
 * The URL is a 15-minute signed URL, so it can expire on a screen left open,
 * and a crop type may have no picture at all. In both cases the farmer must see
 * the screen's existing icon, never an empty or broken image box.
 *
 * Plain Node + react-test-renderer, react-native mocked.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Image: 'Image',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  View: 'View',
}));

import { CropThumb } from '../screens/farm/crops/CropThumb';

const URL_A = 'http://api.test/storage/crop_image/carrot.png?expires=x&sig=abc';
const URL_B = 'http://api.test/storage/crop_image/carrot.png?expires=y&sig=def';
const FALLBACK = React.createElement('View', { testID: 'old-icon' });

function render(el: React.ReactElement): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(el);
  });
  return tree;
}

const images = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => (n.type as unknown) === 'Image');
const fallbacks = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'old-icon');

describe('BR-263 CropThumb', () => {
  it('BR-263: renders the picture (contain, labelled with the crop name) when a URL is given', () => {
    const tree = render(<CropThumb uri={URL_A} label="Carrot" fallback={FALLBACK} />);
    const [img] = images(tree);
    expect(img).toBeDefined();
    expect(img!.props.source).toEqual({ uri: URL_A });
    expect(img!.props.resizeMode).toBe('contain');
    expect(img!.props.accessibilityLabel).toBe('Carrot');
    expect(fallbacks(tree)).toHaveLength(0);
  });

  it.each([null, undefined, ''])('BR-263: renders the existing icon, not an image box, when the URL is %s', (uri) => {
    const tree = render(<CropThumb uri={uri} label="Leek" fallback={FALLBACK} />);
    expect(images(tree)).toHaveLength(0);
    expect(fallbacks(tree)).toHaveLength(1);
  });

  it('BR-263: renders nothing (no empty box) when there is no URL and no fallback', () => {
    const tree = render(<CropThumb uri={null} label="Leek" fallback={null} />);
    expect(tree.toJSON()).toBeNull();
  });

  it('BR-263: falls back to the existing icon when the image fails to load (expired URL), and retries a new URL', () => {
    const tree = render(<CropThumb uri={URL_A} label="Carrot" fallback={FALLBACK} />);
    act(() => {
      images(tree)[0]!.props.onError({ nativeEvent: { error: 'HTTP 403' } });
    });
    expect(images(tree)).toHaveLength(0);
    expect(fallbacks(tree)).toHaveLength(1);

    // A re-fetched crop brings a freshly signed URL: that one is tried again.
    act(() => {
      tree.update(<CropThumb uri={URL_B} label="Carrot" fallback={FALLBACK} />);
    });
    expect(images(tree)[0]?.props.source).toEqual({ uri: URL_B });
  });

  it('BR-263: CropThumb.tsx has no hex colour, no numeric layout literal and no inline English', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../screens/farm/crops/CropThumb.tsx'), 'utf8');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(
      /\b(width|height|padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|borderRadius|fontSize)\s*:\s*-?\d+/,
    );
    expect(src).not.toMatch(/accessibilityLabel="/);
  });
});
