import { useState, useEffect, useCallback } from 'react';
import { type ContentDetailItem } from '../ContentDetailScreen';
import { type GroupItem } from '../GroupsScreen';
import {
  type BlogArticle,
  type TabType,
  type TrainingWorkshop,
  type VideoItem,
} from './data';
import {
  listArticles,
  getArticle,
  listVideos,
  listTrainings,
  listGroups,
  enrollTraining,
  unenrollTraining,
  joinGroup,
  leaveGroup,
  type LearningGroupDto,
  type LearningVideoDto,
  type LearningArticleDto,
  type LearningTrainingDto,
} from '../../../api/learning';

interface Options {
  onNavigateToContentDetail?: ((content: ContentDetailItem) => void) | undefined;
  onNavigateToGroupDetail?: ((group: GroupItem) => void) | undefined;
  /** The tab to open on (restored from the route when coming back). Default Videos. */
  initialTab?: TabType | undefined;
  /** Told about every tab change, so the route can remember it for Back. */
  onTabChange?: ((tab: TabType) => void) | undefined;
}

// ── DTO → UI mappers ────────────────────────────────────────────────────────

const GROUP_ICON_MAP: Record<string, { iconType: GroupItem['iconType']; iconBg: string; iconColor: string }> = {
  organic: { iconType: 'medal', iconBg: '#E3F2FD', iconColor: '#1565C0' },
  pest: { iconType: 'pest', iconBg: '#FFF3E0', iconColor: '#E65100' },
  marketing: { iconType: 'cash', iconBg: '#F3E5F5', iconColor: '#7B1FA2' },
  terrace: { iconType: 'terrace', iconBg: '#EFEBE9', iconColor: '#4E342E' },
  general: { iconType: 'users', iconBg: '#E8F5E9', iconColor: '#2E7D32' },
};
const DEFAULT_GROUP_ICON = { iconType: 'users' as const, iconBg: '#E8F5E9', iconColor: '#2E7D32' };

const VIDEO_COLORS = ['#1B5E20', '#2E7D32', '#388E3C', '#4E342E', '#1565C0'];

/** A group DTO as a group card item. Also used by the community detail (BR-270). */
export function mapGroup(dto: LearningGroupDto): GroupItem {
  const icons = GROUP_ICON_MAP[dto.category] ?? DEFAULT_GROUP_ICON;
  return {
    id: dto.id,
    name: dto.name,
    membersCount: dto.memberCount,
    iconType: icons.iconType,
    iconBg: icons.iconBg,
    iconColor: icons.iconColor,
    isJoined: dto.isJoined,
    communityId: dto.communityId,
    communityName: dto.communityName,
  };
}

export function formatVideoDuration(raw: string | number | null | undefined): string {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return '—';
    const minutes = Math.floor(raw / 60);
    const seconds = Math.floor(raw % 60);
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return '—';
    if (/^\d+$/.test(trimmed)) {
      const total = Number(trimmed);
      const minutes = Math.floor(total / 60);
      const seconds = total % 60;
      return `${minutes}:${String(seconds).padStart(2, '0')}`;
    }
    return trimmed;
  }
  return '—';
}

export function formatArticleReadTime(raw: string | number | null | undefined): string {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return '—';
    return `${raw} min read`;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return '—';
    return /min/i.test(trimmed) ? trimmed : `${trimmed} min read`;
  }
  return '—';
}

export function mapVideo(dto: LearningVideoDto, index: number): VideoItem {
  return {
    id: dto.id,
    title: dto.title,
    author: dto.author,
    date: new Date(dto.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    duration: formatVideoDuration(dto.duration),
    bgColor: VIDEO_COLORS[index % VIDEO_COLORS.length] ?? '#1B5E20',
    isFeatured: dto.isFeatured,
    description: dto.description,
    // Kept so Play can open it (it used to be dropped here, so no video ever played).
    videoUrl: typeof dto.videoUrl === 'string' && dto.videoUrl.trim() !== '' ? dto.videoUrl.trim() : null,
  };
}

export function mapArticle(dto: LearningArticleDto): BlogArticle {
  return {
    id: dto.id,
    title: dto.title,
    readTime: formatArticleReadTime(dto.readTime),
    author: dto.author,
    date: new Date(dto.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    snippet: dto.snippet,
    tag: dto.tag,
    // BR-269: an older server sends neither field; that is "no photos", not an error.
    coverImageUrl: typeof dto.coverImageUrl === 'string' && dto.coverImageUrl !== '' ? dto.coverImageUrl : null,
    images: [...(dto.images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((img) => ({ id: img.id, url: img.url })),
  };
}

/**
 * The article body as paragraphs: split on blank lines, trimmed, empties dropped.
 * Single newlines stay inside their paragraph.
 */
export function splitArticleParagraphs(content: string | null | undefined): string[] {
  if (typeof content !== 'string') return [];
  return content
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== '');
}

export type ArticleDetailState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; article: BlogArticle; paragraphs: string[] };

/**
 * The list endpoint returns summaries without `content`; the reader fetches the
 * detail for the article it opens. Aborted when the reader closes or switches article.
 */
export function useArticleDetail(articleId: string | null): { state: ArticleDetailState; retry: () => void } {
  const [state, setState] = useState<ArticleDetailState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (articleId === null) return undefined;
    const controller = new AbortController();
    setState({ status: 'loading' });
    getArticle(articleId, controller.signal)
      .then((dto) => {
        if (controller.signal.aborted) return;
        setState({ status: 'ready', article: mapArticle(dto), paragraphs: splitArticleParagraphs(dto.content) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' });
      });
    return () => controller.abort();
  }, [articleId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}

function mapTraining(dto: LearningTrainingDto): TrainingWorkshop {
  const d = new Date(dto.trainingDate);
  const dateStr = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const mode = dto.mode === 'IN_FIELD' ? 'In-Field' : 'Online Webinar';
  return {
    id: dto.id,
    title: dto.title,
    date: dateStr,
    time: `${dto.startTime} - ${dto.endTime}`,
    mode,
    location: dto.location ?? (mode === 'Online Webinar' ? 'Interactive Live Session' : ''),
    instructor: dto.instructor,
    isRegistered: dto.isEnrolled,
  };
}

/** All state and handlers for the Learning Hub screen. */
export function useLearningHub({
  onNavigateToContentDetail,
  onNavigateToGroupDetail,
  initialTab,
  onTabChange,
}: Options) {
  const [activeTab, setActiveTabState] = useState<TabType>(initialTab ?? 'Videos');
  const setActiveTab = useCallback(
    (tab: TabType) => {
      setActiveTabState(tab);
      onTabChange?.(tab);
    },
    [onTabChange],
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeContentDetail, setActiveContentDetail] = useState<ContentDetailItem | null>(null);
  const [activeGroupDetail, setActiveGroupDetail] = useState<GroupItem | null>(null);
  const [selectedBlog, setSelectedBlog] = useState<BlogArticle | null>(null);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [trainings, setTrainings] = useState<TrainingWorkshop[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [featuredVideo, setFeaturedVideo] = useState<VideoItem | null>(null);
  const [articles, setArticles] = useState<BlogArticle[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [groupsRes, videosRes, trainingsRes, articlesRes] = await Promise.all([
        listGroups().catch(() => ({ items: [] as LearningGroupDto[], total: 0 })),
        listVideos().catch(() => ({ items: [] as LearningVideoDto[], total: 0 })),
        listTrainings().catch(() => ({ items: [] as LearningTrainingDto[], total: 0 })),
        listArticles().catch(() => ({ items: [] as LearningArticleDto[], total: 0 })),
      ]);
      setGroups(groupsRes.items.map(mapGroup));

      const allVideos = videosRes.items.map(mapVideo);
      const feat = allVideos.find((v) => v.isFeatured) ?? null;
      setFeaturedVideo(feat);
      setVideos(feat ? allVideos.filter((v) => !v.isFeatured) : allVideos);

      setTrainings(trainingsRes.items.map(mapTraining));
      setArticles(articlesRes.items.map(mapArticle));
    } catch {
      // Fall back to empty arrays — already the initial state.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleOpenGroupDetail = (group: GroupItem) => {
    if (onNavigateToGroupDetail) {
      onNavigateToGroupDetail(group);
    } else {
      setActiveGroupDetail(group);
    }
  };

  const handleOpenVideo = (video: VideoItem) => {
    // No description means no text: the old fallback invented two generic sentences about the video.
    const description = video.description?.trim() ?? '';
    const detailItem: ContentDetailItem = {
      id: video.id,
      title: video.title,
      author: video.author,
      date: video.date,
      duration: video.duration,
      type: 'Video',
      bgColor: video.bgColor,
      paragraphs: description !== '' ? [description] : [],
      likesCount: 0,
      commentsCount: 0,
      videoUrl: video.videoUrl,
    };

    if (onNavigateToContentDetail) {
      onNavigateToContentDetail(detailItem);
    } else {
      setActiveContentDetail(detailItem);
    }
  };

  const updateGroupSnapshot = useCallback((updated: GroupItem) => {
    setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }, []);

  const toggleGroupJoin = useCallback(async (groupId: string) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group) return;
    try {
      if (group.isJoined) {
        await leaveGroup(groupId);
      } else {
        await joinGroup(groupId);
      }
      const res = await listGroups();
      setGroups(res.items.map(mapGroup));
    } catch {
      // Silently fail — the UI stays at the previous state.
    }
  }, [groups]);

  const toggleTrainingRegistration = useCallback(async (trainingId: string) => {
    const training = trainings.find((t) => t.id === trainingId);
    if (!training) return;
    try {
      if (training.isRegistered) {
        await unenrollTraining(trainingId);
      } else {
        await enrollTraining(trainingId);
      }
      const res = await listTrainings();
      setTrainings(res.items.map(mapTraining));
    } catch {
      // Silently fail.
    }
  }, [trainings]);

  const query = searchQuery.toLowerCase();
  const filteredVideos = videos.filter(
    (v) => v.title.toLowerCase().includes(query) || v.author.toLowerCase().includes(query),
  );
  const isFeaturedMatch = featuredVideo
    ? featuredVideo.title.toLowerCase().includes(query) ||
      featuredVideo.author.toLowerCase().includes(query)
    : false;

  return {
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    activeContentDetail,
    setActiveContentDetail,
    activeGroupDetail,
    setActiveGroupDetail,
    selectedBlog,
    setSelectedBlog,
    groups,
    trainings,
    filteredVideos,
    isFeaturedMatch,
    featuredVideo,
    articles,
    loading,
    handleOpenGroupDetail,
    handleOpenVideo,
    updateGroupSnapshot,
    toggleGroupJoin,
    toggleTrainingRegistration,
  };
}
