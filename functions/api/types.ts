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