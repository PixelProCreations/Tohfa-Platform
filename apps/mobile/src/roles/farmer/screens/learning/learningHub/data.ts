export type TabType = 'Videos' | 'Blog' | 'Groups' | 'Trainings';

export interface VideoItem {
  id: string;
  title: string;
  author: string;
  date: string;
  duration: string;
  bgColor: string;
  isFeatured?: boolean;
  description?: string;
}

export interface BlogArticle {
  id: string;
  title: string;
  readTime: string;
  author: string;
  date: string;
  snippet: string;
  tag: string;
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

