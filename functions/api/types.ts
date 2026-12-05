export type SupportedPlatform =
  | 'facebook'
  | 'x'
  | 'instagram'
  | 'threads'
  | 'linkedin'
  | 'vimeo'
  | 'unknown';

export interface MediaOption {
  id: string;
  quality: string;
  format: 'mp4' | 'm4a' | 'mp3';
  kind: 'video' | 'audio';
  url: string;
  sizeHint?: string;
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
}