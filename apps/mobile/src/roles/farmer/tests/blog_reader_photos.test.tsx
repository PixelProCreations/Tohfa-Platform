/**
 * BR-269: the farmer's article reader shows the article's photos.
 *   - a cover (coverImageUrl) sits full width at the top of the article, below
 *     the reader header and above the tag / title, on a neutral placeholder;
 *   - the extra photos (images, already ordered) are a horizontal gallery under
 *     the body text;
 *   - tapping a photo opens it larger, with a close button;
 *   - an article with no photos reads exactly as before.
 * The list cards (BlogTab) are not touched.
 */
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type * as LearningApi from '../api/learning';

// The reader fetches the article detail on open; these tests are about photos, so the
// detail carries no content and no photos of its own (list data supplies them).
vi.mock('../api/learning', async (importOriginal) => ({
  ...(await importOriginal<typeof LearningApi>()),
  getArticle: vi.fn(async (id: string) => ({
    id,
    title: 'T',
    snippet: 'S',
    readTime: '4 min read',
    author: 'A',
    tag: 'Soil',
    language: 'en',
    isPublished: true,
    crops: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  })),
}));
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    Image: 'Image',
    Modal: ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
      visible ? R.createElement('Modal', { testID }, children) : null,
    Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
    ScrollView: 'ScrollView',
    StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, absoluteFill: {} },
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    View: 'View',
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path', Rect: 'Rect' }));

import { BlogReaderModal } from '../screens/learning/learningHub/BlogReaderModal';
import { BlogTab } from '../screens/learning/learningHub/BlogTab';
import type { BlogArticle } from '../screens/learning/learningHub/data';
import { styles } from '../screens/learning/learningHub/styles';
import { mapArticle } from '../screens/learning/learningHub/useLearningHub';
import type { LearningArticleDto } from '../api/learning';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const COVER = 'https://storage.example/a/cover.jpg?sig=1';

function article(overrides: Partial<BlogArticle> = {}): BlogArticle {
  return {
    id: 'art-1',
    title: 'Mulching for water retention',
    readTime: '4 min read',
    author: 'Asha Menon',
    date: '01 Dec 2026',
    snippet: 'Keep the soil covered.',
    tag: 'Soil Health',
    coverImageUrl: null,
    images: [],
    ...overrides,
  };
}

function render(element: React.ReactElement): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree;
}
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function one(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance {
  const found = byTestId(tree, id);
  expect(found.length, `testID ${id}`).toBe(1);
  return found[0]!;
}
function images(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Image');
}
/** The reader's article scroll: the ScrollView carrying the blogReaderScroll style. */
function readerScroll(tree: renderer.ReactTestRenderer): ReactTestInstance {
  return tree.root.find((n) => (n.type as unknown) === 'ScrollView' && n.props.style === styles.blogReaderScroll);
}

describe('BR-269: article photos in the farmer reader', () => {
  it('BR-269: no photos -> the reader is exactly as before: tag first, no image, no gallery', () => {
    const tree = render(<BlogReaderModal article={article()} onClose={() => undefined} />);
    expect(images(tree)).toHaveLength(0);
    expect(byTestId(tree, 'blogReader.cover')).toHaveLength(0);
    expect(byTestId(tree, 'blogReader.gallery')).toHaveLength(0);
    const first = readerScroll(tree).children[0] as ReactTestInstance;
    expect(first.props.style).toBe(styles.articleTagPill);
  });

  it('BR-269: the cover shows full width at the top (before the tag), 16:9, cover-cropped, on a placeholder', () => {
    const tree = render(<BlogReaderModal article={article({ coverImageUrl: COVER })} onClose={() => undefined} />);
    const cover = one(tree, 'blogReader.cover');
    expect(cover.props.source).toEqual({ uri: COVER });
    expect(cover.props.resizeMode).toBe('cover');
    expect(cover.props.style).toBe(styles.blogCoverImage);
    expect(styles.blogCoverImage).toMatchObject({ width: '100%', aspectRatio: 16 / 9 });
    expect(styles.blogCoverImage.backgroundColor).toBeTruthy();
    // Before the tag pill: the first thing in the article scroll is the cover's pressable.
    const first = readerScroll(tree).children[0] as ReactTestInstance;
    expect(first.findAll((n) => n.props.testID === 'blogReader.cover')).toHaveLength(1);
  });

  it('BR-269: the extra photos are a horizontal gallery under the body text, in the order given', () => {
    const tree = render(
      <BlogReaderModal
        article={article({ images: [{ id: 'i1', url: 'https://s/1.jpg' }, { id: 'i2', url: 'https://s/2.jpg' }] })}
        onClose={() => undefined}
      />,
    );
    const gallery = one(tree, 'blogReader.gallery');
    expect(gallery.props.horizontal).toBe(true);
    expect(one(tree, 'blogReader.photoImage.0').props.source).toEqual({ uri: 'https://s/1.jpg' });
    expect(one(tree, 'blogReader.photoImage.1').props.source).toEqual({ uri: 'https://s/2.jpg' });
    // Under the body: after the last paragraph in the article scroll.
    const kids = readerScroll(tree).children as ReactTestInstance[];
    const galleryIndex = kids.findIndex((k) => k.findAll((n) => n.props.testID === 'blogReader.gallery').length > 0);
    const lastParagraph = kids.map((k) => k.props.style).lastIndexOf(styles.blogParagraph);
    expect(galleryIndex).toBeGreaterThan(lastParagraph);
    expect(byTestId(tree, 'blogReader.cover')).toHaveLength(0);
  });

  it('BR-269: tapping a photo opens it larger; close returns to the article', () => {
    const tree = render(
      <BlogReaderModal
        article={article({ coverImageUrl: COVER, images: [{ id: 'i1', url: 'https://s/1.jpg' }] })}
        onClose={() => undefined}
      />,
    );
    expect(byTestId(tree, 'blogReader.viewer.image')).toHaveLength(0);
    act(() => {
      one(tree, 'blogReader.photo.0').props.onPress();
    });
    const big = one(tree, 'blogReader.viewer.image');
    expect(big.props.source).toEqual({ uri: 'https://s/1.jpg' });
    expect(big.props.resizeMode).toBe('contain');
    act(() => {
      one(tree, 'blogReader.viewer.close').props.onPress();
    });
    expect(byTestId(tree, 'blogReader.viewer.image')).toHaveLength(0);

    act(() => {
      one(tree, 'blogReader.coverPress').props.onPress();
    });
    expect(one(tree, 'blogReader.viewer.image').props.source).toEqual({ uri: COVER });
  });

  it('BR-269: the list cards are unchanged: no image on a card even when the article has photos', () => {
    const tree = render(
      <BlogTab articles={[article({ coverImageUrl: COVER, images: [{ id: 'i1', url: 'https://s/1.jpg' }] })]} onOpen={() => undefined} />,
    );
    expect(images(tree)).toHaveLength(0);
  });

  it('BR-269: mapArticle carries the cover and the extra photos sorted by sortOrder; absent fields mean no photos', () => {
    const base: LearningArticleDto = {
      id: 'a',
      title: 'T',
      snippet: 'S',
      readTime: '4 min read',
      author: 'A',
      tag: 'Soil',
      language: 'en',
      isPublished: true,
      crops: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const legacy = mapArticle(base);
    expect(legacy.coverImageUrl).toBeNull();
    expect(legacy.images).toEqual([]);
    const withPhotos = mapArticle({
      ...base,
      coverImageUrl: COVER,
      images: [
        { id: 'i2', url: 'https://s/2.jpg', sortOrder: 2 },
        { id: 'i1', url: 'https://s/1.jpg', sortOrder: 1 },
      ],
    });
    expect(withPhotos.coverImageUrl).toBe(COVER);
    expect(withPhotos.images).toEqual([
      { id: 'i1', url: 'https://s/1.jpg' },
      { id: 'i2', url: 'https://s/2.jpg' },
    ]);
  });

  it('BR-269: the reader photo strings exist, non-empty, in English and Tamil', () => {
    const keys = [
      'farmer.learningHub.blog.coverLabel',
      'farmer.learningHub.blog.photoLabel',
      'farmer.learningHub.blog.viewerClose',
    ];
    for (const k of keys) {
      expect((farmerEn as Record<string, string>)[k]?.trim(), k).toBeTruthy();
      expect((farmerTa as Record<string, string>)[k]?.trim(), k).toBeTruthy();
    }
  });
});
