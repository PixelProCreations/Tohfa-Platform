/**
 * The farmer's article reader shows the article's real text. The list endpoint returns
 * summaries without `content`; the reader fetches the detail (getArticle) when it opens
 * and renders `content` as paragraphs (split on blank lines). While the fetch is in
 * flight, or if it fails, the reader shows the snippet; there is no filler text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import type * as LearningApi from '../api/learning';

const getArticle = vi.hoisted(() => vi.fn());
vi.mock('../api/learning', async (importOriginal) => ({
  ...(await importOriginal<typeof LearningApi>()),
  getArticle,
}));
vi.mock('react-native', async () => {
  const R = await import('react');
  return {
    ActivityIndicator: 'ActivityIndicator',
    Image: 'Image',
    Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
      visible ? R.createElement('Modal', null, children) : null,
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
import type { BlogArticle } from '../screens/learning/learningHub/data';
import { styles } from '../screens/learning/learningHub/styles';
import { splitArticleParagraphs } from '../screens/learning/learningHub/useLearningHub';
import type { LearningArticleDto } from '../api/learning';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const SNIPPET = 'Keep the soil covered.';
const LIST_COVER = 'https://s/list-cover.jpg';

function listArticle(overrides: Partial<BlogArticle> = {}): BlogArticle {
  return {
    id: 'art-1',
    title: 'Mulching for water retention',
    readTime: '4 min read',
    author: 'Asha Menon',
    date: '01 Dec 2026',
    snippet: SNIPPET,
    tag: 'Soil Health',
    coverImageUrl: null,
    images: [],
    ...overrides,
  };
}
function detail(overrides: Partial<LearningArticleDto> = {}): LearningArticleDto {
  return {
    id: 'art-1',
    title: 'Mulching for water retention',
    snippet: SNIPPET,
    readTime: '4 min read',
    author: 'Asha Menon',
    tag: 'Soil Health',
    language: 'en',
    isPublished: true,
    crops: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

async function render(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree;
}
function textOf(node: ReactTestInstance): string {
  return node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
}
function paragraphs(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => (n.type as unknown) === 'Text' && n.props.style === styles.blogParagraph)
    .map(textOf);
}
function byType(tree: renderer.ReactTestRenderer, type: string): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === type);
}
function byTestId(tree: renderer.ReactTestRenderer, id: string): ReactTestInstance[] {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
}
function allText(tree: renderer.ReactTestRenderer): string {
  return byType(tree, 'Text').map(textOf).join('\n');
}

beforeEach(() => {
  getArticle.mockReset();
});

describe('farmer article reader: real content', () => {
  it('fetches the detail for the opened article and shows its real multi-paragraph content', async () => {
    getArticle.mockResolvedValue(detail({ content: 'First real paragraph.\n\nSecond real paragraph.\n\nThird real paragraph.' }));
    const tree = await render(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    expect(getArticle).toHaveBeenCalledTimes(1);
    expect(getArticle.mock.calls[0]![0]).toBe('art-1');
    expect(getArticle.mock.calls[0]![1]).toBeInstanceOf(AbortSignal);
    expect(paragraphs(tree)).toEqual(['First real paragraph.', 'Second real paragraph.', 'Third real paragraph.']);
    expect(byType(tree, 'ActivityIndicator')).toHaveLength(0);
  });

  it('shows no filler text: the old canned paragraphs are gone from the reader and the catalogue', async () => {
    getArticle.mockResolvedValue(detail({ content: 'Only the real text.' }));
    const tree = await render(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    expect(paragraphs(tree)).toEqual(['Only the real text.']);
    expect(allText(tree)).not.toMatch(/Sustainable farming begins/);
    expect(allText(tree)).not.toMatch(/TOHFA Farm Diary/);
    for (const cat of [farmerEn, farmerTa] as Record<string, string>[]) {
      expect(cat['farmer.learningHub.blog.paragraph1']).toBeUndefined();
      expect(cat['farmer.learningHub.blog.paragraph2']).toBeUndefined();
    }
  });

  it('while the detail loads: shows the snippet and a loading indicator, no filler', async () => {
    getArticle.mockReturnValue(new Promise(() => undefined));
    const tree = await render(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    expect(paragraphs(tree)).toEqual([SNIPPET]);
    expect(byType(tree, 'ActivityIndicator')).toHaveLength(1);
  });

  it('on error: shows the snippet and a retry control; retry refetches and then shows the content', async () => {
    getArticle.mockRejectedValueOnce(new Error('network'));
    const tree = await render(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    expect(paragraphs(tree)).toEqual([SNIPPET]);
    expect(byType(tree, 'ActivityIndicator')).toHaveLength(0);
    const retry = byTestId(tree, 'blogReader.retry');
    expect(retry).toHaveLength(1);
    expect(textOf(retry[0]!)).toBe(farmerEn['farmer.common.retry' as keyof typeof farmerEn]);

    getArticle.mockResolvedValueOnce(detail({ content: 'Recovered body.' }));
    await act(async () => {
      retry[0]!.props.onPress();
    });
    expect(getArticle).toHaveBeenCalledTimes(2);
    expect(paragraphs(tree)).toEqual(['Recovered body.']);
    expect(byTestId(tree, 'blogReader.retry')).toHaveLength(0);
  });

  it('a detail with no content shows the snippet only', async () => {
    getArticle.mockResolvedValue(detail());
    const tree = await render(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    expect(paragraphs(tree)).toEqual([SNIPPET]);
    expect(byType(tree, 'ActivityIndicator')).toHaveLength(0);
    expect(byTestId(tree, 'blogReader.retry')).toHaveLength(0);
  });

  it('BR-269: the detail response cover and photos are used when present, else the list item ones', async () => {
    getArticle.mockResolvedValue(
      detail({
        content: 'Body.',
        coverImageUrl: 'https://s/detail-cover.jpg',
        images: [
          { id: 'd2', url: 'https://s/d2.jpg', sortOrder: 2 },
          { id: 'd1', url: 'https://s/d1.jpg', sortOrder: 1 },
        ],
      }),
    );
    const tree = await render(
      <BlogReaderModal article={listArticle({ coverImageUrl: LIST_COVER, images: [{ id: 'l1', url: 'https://s/l1.jpg' }] })} onClose={() => undefined} />,
    );
    expect(byTestId(tree, 'blogReader.cover')[0]!.props.source).toEqual({ uri: 'https://s/detail-cover.jpg' });
    expect(byTestId(tree, 'blogReader.photoImage.0')[0]!.props.source).toEqual({ uri: 'https://s/d1.jpg' });
    expect(byTestId(tree, 'blogReader.photoImage.1')[0]!.props.source).toEqual({ uri: 'https://s/d2.jpg' });

    getArticle.mockResolvedValue(detail({ content: 'Body.' }));
    const fallback = await render(
      <BlogReaderModal article={listArticle({ coverImageUrl: LIST_COVER, images: [{ id: 'l1', url: 'https://s/l1.jpg' }] })} onClose={() => undefined} />,
    );
    expect(byTestId(fallback, 'blogReader.cover')[0]!.props.source).toEqual({ uri: LIST_COVER });
    expect(byTestId(fallback, 'blogReader.photoImage.0')[0]!.props.source).toEqual({ uri: 'https://s/l1.jpg' });
  });

  it('does not fetch while the reader is closed, and aborts the request when it closes', async () => {
    getArticle.mockReturnValue(new Promise(() => undefined));
    const tree = await render(<BlogReaderModal article={null} onClose={() => undefined} />);
    expect(getArticle).not.toHaveBeenCalled();
    await act(async () => {
      tree.update(<BlogReaderModal article={listArticle()} onClose={() => undefined} />);
    });
    const signal = getArticle.mock.calls[0]![1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await act(async () => {
      tree.update(<BlogReaderModal article={null} onClose={() => undefined} />);
    });
    expect(signal.aborted).toBe(true);
  });
});

describe('splitArticleParagraphs', () => {
  it('splits on blank lines, trims, drops empties, keeps single newlines inside a paragraph', () => {
    expect(splitArticleParagraphs('  One line\nstill one  \n\n\n\nTwo\r\n\r\n   \r\nThree  ')).toEqual([
      'One line\nstill one',
      'Two',
      'Three',
    ]);
  });
  it('returns nothing for absent or blank content', () => {
    expect(splitArticleParagraphs(undefined)).toEqual([]);
    expect(splitArticleParagraphs(null)).toEqual([]);
    expect(splitArticleParagraphs('  \n\n \n')).toEqual([]);
  });
});
