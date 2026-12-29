export type TabType = 'Videos' | 'Blog' | 'Communities' | 'Groups' | 'Trainings';

export interface VideoItem {
  id: string;
  title: string;
  author: string;
  date: string;
  duration: string;
  bgColor: string;
  isFeatured?: boolean;
  description?: string;
  /** The server's video link, or null when it sent none. Opened by the video screen's Play. */
  videoUrl: string | null;
}

export interface BlogArticle {
  id: string;
  title: string;
  readTime: string;
  author: string;
  date: string;
  snippet: string;
  tag: string;
  /** BR-269: the cover's signed URL, or null. */
  coverImageUrl: string | null;
  /** BR-269: the extra photos, already in display order. */
  images: BlogArticleImage[];
}

export interface BlogArticleImage {
  id: string;
  url: string;
}

export interface TrainingWorkshop {
  id: string;
  title: string;
  date: string;
  time: string;
  mode: 'In-Field' | 'Online Webinar';
  location: string;
  instructor: string;
  isRegistered?: boolean;
}

