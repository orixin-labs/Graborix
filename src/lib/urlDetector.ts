import { BatchQueueItem, SupportedPlatform } from '../types/media';

export interface ParsedUrlResult {
  isValid: boolean;
  platform: SupportedPlatform;
  normalizedUrl: string;
}

const PLATFORM_PATTERNS: Record<Exclude<SupportedPlatform, 'unknown'>, RegExp> = {
  facebook: /(?:https?:\/\/)?(?:www\.|m\.|web\.|l\.)?(?:facebook\.com|fb\.watch|fb\.com)\/.+/i,
  x: /(?:https?:\/\/)?(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/(?:#!\/)?(?:\w+|i\/web)\/status(?:es)?\/(\d+)/i,
  instagram: /(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:p|reel|reels|tv|share)\/([A-Za-z0-9_-]+)/i,
  threads: /(?:https?:\/\/)?(?:www\.)?threads\.(?:net|com)\/(?:@[\w.]+\/post\/|t\/|share\/|post\/)([A-Za-z0-9_-]+)/i,
  linkedin: /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/(?:posts\/|feed\/update\/|video\/live\/|embed\/feed\/update\/).+|lnkd\.in\/(?:p\/|e\/)?[A-Za-z0-9_-]+)/i,
  vimeo: /(?:https?:\/\/)?(?:www\.|player\.)?vimeo\.com\/(?:video\/|manage\/videos\/)?(\d+)/i,
  tiktok: /(?:https?:\/\/)?(?:www\.|vm\.|vt\.)?tiktok\.com\/(?:@[\w.]+\/video\/|v\/|t\/|embed\/)?(\d+)/i,
  youtube: /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i,
};

export function detectPlatform(rawInput: string): ParsedUrlResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { isValid: false, platform: 'unknown', normalizedUrl: '' };
  }

  let normalizedUrl = trimmed;
  if (!/^https?:\/\//i.test(normalizedUrl)) {
    normalizedUrl = `https://${normalizedUrl}`;
  }

  try {
    new URL(normalizedUrl);
  } catch {
    return { isValid: false, platform: 'unknown', normalizedUrl };
  }

  for (const [platform, regex] of Object.entries(PLATFORM_PATTERNS)) {
    if (regex.test(normalizedUrl)) {
      return {
        isValid: true,
        platform: platform as SupportedPlatform,
        normalizedUrl,
      };
    }
  }

  return { isValid: false, platform: 'unknown', normalizedUrl };
}

/**
 * Parses multi-line text into deduplicated batch queue items (up to 15 links per batch).
 */
export function parseBatchInput(multilineText: string): {
  items: BatchQueueItem[];
  invalidCount: number;
} {
  const lines = multilineText
    .split(/[\r\n\s]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const items: BatchQueueItem[] = [];
  let invalidCount = 0;

  for (const line of lines) {
    const parsed = detectPlatform(line);
    if (!parsed.isValid) {
      invalidCount += 1;
      continue;
    }

    if (seen.has(parsed.normalizedUrl)) {
      continue;
    }

    seen.add(parsed.normalizedUrl);
    items.push({
      id: crypto.randomUUID(),
      rawUrl: line,
      normalizedUrl: parsed.normalizedUrl,
      platform: parsed.platform,
      status: 'pending',
    });

    if (items.length >= 15) {
      break;
    }
  }

  return { items, invalidCount };
}

/**
 * Extracts a shared media URL when launched via Android/iOS PWA Web Share Target.
 */
export function extractSharedUrlFromParams(searchParams: URLSearchParams): string | null {
  const candidates = [
    searchParams.get('url'),
    searchParams.get('text'),
    searchParams.get('title'),
  ].filter((val): val is string => Boolean(val));

  for (const candidate of candidates) {
    const urlMatch = candidate.match(/https?:\/\/[^\s]+/i);
    if (urlMatch?.[0]) {
      const cleaned = urlMatch[0].replace(/[),.;]+$/, '');
      const parsed = detectPlatform(cleaned);
      if (parsed.isValid) {
        return parsed.normalizedUrl;
      }
    }
  }

  return null;
}