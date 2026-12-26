/**
 * Learning videos must really play.
 *
 * Before: the Learning Hub's mapVideo dropped the server's `videoUrl`, and the
 * Play button on the video detail screen only flipped a local `isPlaying` flag,
 * so nothing ever played. Now:
 *  - mapVideo keeps `videoUrl`, and opening a video hands it to the detail screen;
 *  - Play opens it with React Native Linking, for https links only;
 *  - a missing or non-https link, or one the phone cannot open, shows a clear
 *    message instead of silently doing nothing.
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const rn = vi.hoisted(() => ({ openURL: vi.fn() }));
vi.mock('react-native', () => ({
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openURL: rn.openURL },
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));
const ui = vi.hoisted(() => ({ appAlert: vi.fn() }));
vi.mock('@tohfa/mobile-ui', () => ({
  appAlert: ui.appAlert,
  EmptyState: 'EmptyState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
}));

const learningApi = vi.hoisted(() => ({
  listArticles: vi.fn(),
  getArticle: vi.fn(),
  listVideos: vi.fn(),
  listTrainings: vi.fn(),
  listGroups: vi.fn(),
  enrollTraining: vi.fn(),
  unenrollTraining: vi.fn(),
  joinGroup: vi.fn(),
  leaveGroup: vi.fn(),
}));
vi.mock('../api/learning', () => learningApi);

import { ContentDetailScreen, type ContentDetailItem } from '../screens/learning/ContentDetailScreen';
import { mapVideo, useLearningHub } from '../screens/learning/learningHub/useLearningHub';
import type { LearningVideoDto } from '../api/learning';
import { t } from '../../../i18n/farmer';

const VIDEO_URL = 'https://videos.tohfa.example/neem-spray.mp4';

function dto(extra: Partial<LearningVideoDto> = {}): LearningVideoDto {
  return {
    id: 'vid-1',
    title: 'Neem spray',
    description: 'How to make neem spray',
    videoUrl: VIDEO_URL,
    duration: 125,
    author: 'TOHFA',
    language: 'en',
    isFeatured: false,
    isPublished: true,
    crops: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

function content(videoUrl: string | null | undefined): ContentDetailItem {
  return {
    id: 'vid-1',
    title: 'Neem spray',
    author: 'TOHFA',
    date: '01 Dec 2026',
    duration: '2:05',
    type: 'Video',
    paragraphs: ['How to make neem spray'],
    ...(videoUrl !== undefined ? { videoUrl } : {}),
  };
}

async function mount(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  return tree;
}

async function pressPlay(tree: renderer.ReactTestRenderer): Promise<void> {
  const play = tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props.accessibilityLabel === t('farmer.learning.content.playA11y'),
  );
  expect(play).toHaveLength(1);
  await act(async () => {
    play[0]!.props.onPress();
  });
}

beforeEach(() => {
  rn.openURL.mockReset();
  ui.appAlert.mockReset();
  for (const fn of Object.values(learningApi)) fn.mockReset();
});

describe('the Learning Hub keeps the video link', () => {
  it('mapVideo keeps the server videoUrl', () => {
    expect(mapVideo(dto(), 0).videoUrl).toBe(VIDEO_URL);
  });

  it('opening a video from the hub hands its link to the video screen', async () => {
    learningApi.listVideos.mockResolvedValue({ items: [dto()], total: 1 });
    learningApi.listGroups.mockResolvedValue({ items: [], total: 0 });
    learningApi.listTrainings.mockResolvedValue({ items: [], total: 0 });
    learningApi.listArticles.mockResolvedValue({ items: [], total: 0 });
    const onNavigateToContentDetail = vi.fn();
    let hub!: ReturnType<typeof useLearningHub>;
    function Probe(): null {
      hub = useLearningHub({ onNavigateToContentDetail });
      return null;
    }
    await mount(<Probe />);
    expect(hub.filteredVideos).toHaveLength(1);
    act(() => hub.handleOpenVideo(hub.filteredVideos[0]!));
    expect(onNavigateToContentDetail).toHaveBeenCalledWith(expect.objectContaining({ videoUrl: VIDEO_URL }));
  });
});

// Reviewer A5: a video with no description used to open with two invented sentences ("A step-by-step
// practical demonstration of … for hill and terraced farming plots." and a generic advice line).
describe('a video with no description shows no made-up text', () => {
  async function openFromHub(description: string | null): Promise<ContentDetailItem> {
    learningApi.listVideos.mockResolvedValue({ items: [dto({ description } as Partial<LearningVideoDto>)], total: 1 });
    learningApi.listGroups.mockResolvedValue({ items: [], total: 0 });
    learningApi.listTrainings.mockResolvedValue({ items: [], total: 0 });
    learningApi.listArticles.mockResolvedValue({ items: [], total: 0 });
    const onNavigateToContentDetail = vi.fn();
    let hub!: ReturnType<typeof useLearningHub>;
    function Probe(): null {
      hub = useLearningHub({ onNavigateToContentDetail });
      return null;
    }
    await mount(<Probe />);
    act(() => hub.handleOpenVideo(hub.filteredVideos[0]!));
    return onNavigateToContentDetail.mock.calls[0]![0] as ContentDetailItem;
  }

  it.each([
    ['null', null],
    ['blank', '   '],
  ])('a %s description opens with no paragraphs, and the screen shows none', async (_label, description) => {
    const item = await openFromHub(description);
    expect(item.paragraphs).toEqual([]);

    const tree = await mount(<ContentDetailScreen content={item} onBack={() => undefined} />);
    const text = tree.root
      .findAll((n) => (n.type as unknown) === 'Text')
      .map((n) => ([] as unknown[]).concat(n.props.children).join(''))
      .join('|');
    expect(text).not.toContain('step-by-step');
    expect(text).not.toContain('terraced');
    expect(text).not.toContain('bio-input');
  });

  it('a real description is shown as written', async () => {
    const item = await openFromHub('How to make neem spray');
    expect(item.paragraphs).toEqual(['How to make neem spray']);
  });
});

describe('Play on the video screen', () => {
  it('opens the https video link with Linking', async () => {
    rn.openURL.mockResolvedValue(undefined);
    const tree = await mount(<ContentDetailScreen content={content(VIDEO_URL)} onBack={vi.fn()} />);
    await pressPlay(tree);
    expect(rn.openURL).toHaveBeenCalledWith(VIDEO_URL);
    expect(ui.appAlert).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty', ''],
    ['http (not https)', 'http://videos.tohfa.example/neem-spray.mp4'],
    ['another scheme', 'javascript:alert(1)'],
  ])('a %s link is not opened; the farmer is told the video is not available', async (_label, url) => {
    const tree = await mount(<ContentDetailScreen content={content(url)} onBack={vi.fn()} />);
    await pressPlay(tree);
    expect(rn.openURL).not.toHaveBeenCalled();
    expect(ui.appAlert).toHaveBeenCalledTimes(1);
    expect(ui.appAlert.mock.calls[0]![1]).toBe(t('farmer.learning.content.videoUnavailable'));
  });

  it('a link the phone cannot open shows a clear message', async () => {
    rn.openURL.mockRejectedValue(new Error('No activity found'));
    const tree = await mount(<ContentDetailScreen content={content(VIDEO_URL)} onBack={vi.fn()} />);
    await pressPlay(tree);
    expect(rn.openURL).toHaveBeenCalledWith(VIDEO_URL);
    expect(ui.appAlert).toHaveBeenCalledTimes(1);
    expect(ui.appAlert.mock.calls[0]![1]).toBe(t('farmer.learning.content.videoOpenFailed'));
  });

  it('the new strings have Tamil translations', async () => {
    const { setLocale } = await import('../../../i18n/farmer');
    setLocale('ta');
    try {
      for (const key of [
        'farmer.learning.content.playA11y',
        'farmer.learning.content.videoUnavailable',
        'farmer.learning.content.videoOpenFailed',
      ] as const) {
        expect(t(key)).not.toBe(key);
        expect(t(key)).not.toMatch(/[A-Za-z]{4,}/);
      }
    } finally {
      setLocale('en');
    }
  });
});
