export type SupportedPlatform =
  | 'facebook'
  | 'x'
  | 'instagram'
  | 'threads'
  | 'linkedin'
  | 'vimeo'
  | 'tiktok'
  | 'youtube'
  | 'unknown';

export interface MediaOption {
  id: string;
  quality: string;
  format: 'mp4' | 'm4a' | 'mp3';
  kind: 'video' | 'audio';
  url: string;
  sizeHint?: string;
  width?: number;
  height?: number;
  resolution?: string;
  ext?: string;
  requiresMux?: boolean;
  audioUrl?: string;
}

export interface MediaItem {
  type: 'video' | 'image';
  thumbnail?: string;
  url: string;
  width?: number;
  height?: number;
  formats?: Array<{
    quality: string;
    resolution?: string;
    url: string;
    ext?: string;
    requiresMux?: boolean;
    audioUrl?: string;
  }>;
}

export interface ExtractionResponse {
  platform: SupportedPlatform;
  title: string;
  author?: string;
  caption?: string;
  hashtags: string[];
  thumbnail?: string;
  options: MediaOption[];
  cached?: boolean;
  mediaItems?: MediaItem[];
}

export interface BatchQueueItem {
  id: string;
  rawUrl: string;
  normalizedUrl: string;
  platform: SupportedPlatform;
  status: 'pending' | 'extracting' | 'ready' | 'error';
  result?: ExtractionResponse;
  error?: string;
}

export interface DownloadHistoryItem {
  id: string;
  url: string;
  platform: SupportedPlatform;
  title: string;
  format: 'mp4' | 'm4a' | 'mp3' | 'wav';
  downloadedAt: string;
}

export interface LocalUsageStats {
  totalDownloads: number;
  byPlatform: Record<string, number>;
  lastActiveAt: string | null;
}