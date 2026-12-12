import {
  extractMetaMedia,
  extractHashtags,
  extractLinkedInPost,
  resolveRedirectUrl,
  decodeHtmlAndUnicode,
} from './metaParser';
import { ExtractionResponse, MediaOption, MediaItem, SupportedPlatform } from './types';

interface Env {
  COBALT_FALLBACK_URL?: string;
  VPS_ENGINE_URL?: string;
  VPS_ENGINE_SECRET?: string;
  GRABORIX_TELEMETRY?: KVNamespace;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const THREADS_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const THREADS_IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const THREADS_CRAWLER_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

function generateRequestId(): string {
  return `gx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

async function recordTelemetry(
  telemetry: KVNamespace | undefined,
  data: {
    dateKey: string;
    platform: SupportedPlatform;
    tier: 'edge' | 'hf' | 'vps' | 'cache';
    status: 'success' | 'failure';
    latencyMs: number;
    requestId: string;
    errorReason?: string;
  }
): Promise<void> {
  if (!telemetry) return;

  try {
    const dailyKey = `telemetry:daily:${data.dateKey}`;
    const allTimeKey = 'telemetry:alltime';
    const recentKey = 'telemetry:recent';
    const historyKey = 'telemetry:history';

    const [dailyRaw, allTimeRaw, recentRaw, historyRaw] = await Promise.all([
      telemetry.get(dailyKey, 'json'),
      telemetry.get(allTimeKey, 'json'),
      telemetry.get(recentKey, 'json'),
      telemetry.get(historyKey, 'json'),
    ]);

    const daily = (dailyRaw as any) || { requests: 0, successes: 0, failures: 0, byPlatform: {}, byTier: {} };
    const allTime = (allTimeRaw as any) || { requests: 0, successes: 0, failures: 0, byPlatform: {}, byTier: {} };
    const recent = (recentRaw as any) || [];
    const history = (historyRaw as any) || [];

    const platform = data.platform;
    const tier = data.tier;

    const inc = (obj: any, key: string) => {
      obj[key] = (obj[key] || 0) + 1;
    };

    daily.requests += 1;
    allTime.requests += 1;
    if (data.status === 'success') {
      daily.successes += 1;
      allTime.successes += 1;
    } else {
      daily.failures += 1;
      allTime.failures += 1;
    }
    inc(daily.byPlatform, platform);
    inc(allTime.byPlatform, platform);
    inc(daily.byTier, tier);
    inc(allTime.byTier, tier);

    const logEntry = {
      timestamp: Date.now(),
      requestId: data.requestId,
      platform,
      tier,
      status: data.status,
      latencyMs: data.latencyMs,
      errorReason: data.errorReason,
    };

    recent.unshift(logEntry);
    if (recent.length > 20) recent.pop();

    history.unshift(logEntry);
    if (history.length > 1000) history.pop();

    await Promise.all([
      telemetry.put(dailyKey, JSON.stringify(daily), { expirationTtl: 86400 * 7 }),
      telemetry.put(allTimeKey, JSON.stringify(allTime)),
      telemetry.put(recentKey, JSON.stringify(recent)),
      telemetry.put(historyKey, JSON.stringify(history)),
    ]);
  } catch {
    // Telemetry failures should never affect the main request
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const startTime = Date.now();
  const requestId = generateRequestId();
  const dateKey = new Date().toISOString().split('T')[0];

  try {
    const body = (await context.request.json()) as {
      url?: string;
      platform?: SupportedPlatform;
    };
    const targetUrl = body.url?.trim();
    const platform = body.platform || 'unknown';

    if (!targetUrl) {
      return jsonResponse({ error: 'Please provide a valid media URL.', requestId }, 400);
    }

    // 1. Check Cloudflare Edge Cache (1-hour TTL) to prevent upstream rate limits
    const cache = caches.default;
    const cacheKey = new Request(
      `https://graborix.internal/v6/extract?url=${encodeURIComponent(targetUrl)}`
    );
    const cachedMatch = await cache.match(cacheKey);
    if (cachedMatch) {
      const cachedPayload = (await cachedMatch.json()) as ExtractionResponse;
      const response = jsonResponse({ ...cachedPayload, cached: true, requestId }, 200);
      context.waitUntil(recordTelemetry(context.env.GRABORIX_TELEMETRY, {
        dateKey,
        platform,
        tier: 'cache',
        status: 'success',
        latencyMs: Date.now() - startTime,
        requestId,
      }));
      return response;
    }

    // Normalize the target URL: resolve share links and strip tracking parameters
    let cleanTargetUrl = targetUrl;
    if (platform === 'threads') {
      cleanTargetUrl = await resolveThreadsUrl(targetUrl);
    } else if (platform === 'instagram') {
      if (/\/share\//i.test(cleanTargetUrl)) {
        cleanTargetUrl = await resolveRedirectUrl(cleanTargetUrl);
      }
      cleanTargetUrl = cleanTargetUrl.split('?')[0];
    } else if (platform === 'linkedin') {
      if (/lnkd\.in/i.test(cleanTargetUrl)) {
        cleanTargetUrl = await resolveRedirectUrl(cleanTargetUrl);
      }
      cleanTargetUrl = cleanTargetUrl.split('?')[0];
    } else if (platform === 'vimeo') {
      cleanTargetUrl = cleanTargetUrl.split('?')[0];
    } else if (platform === 'tiktok') {
      cleanTargetUrl = cleanTargetUrl.split('?')[0];
    } else if (platform === 'youtube') {
      cleanTargetUrl = cleanTargetUrl.split('?')[0];
    }

    // Canonical URL handed to the external fallback: always resolved, never a /share/ link
    let fallbackUrl = cleanTargetUrl;
    if (platform === 'vimeo') {
      fallbackUrl = canonicalVimeoUrl(cleanTargetUrl) || cleanTargetUrl;
    }

    const debug: Record<string, unknown> = {
      platform,
      resolvedUrl: cleanTargetUrl,
      fallbackUrl,
      edgeStatus: 'idle',
      cobaltStatus: context.env.COBALT_FALLBACK_URL ? 'skipped' : 'not-configured',
      vpsStatus: context.env.VPS_ENGINE_URL ? 'skipped' : 'not-configured',
    };

    const edgeDebug: EdgeDebug = {};

    let result: ExtractionResponse | null = null;
    let resolvedTier: 'edge' | 'hf' | 'vps' = 'edge';

    // Route YouTube and Threads URLs directly to VPS_ENGINE_URL first if configured
    if ((platform === 'threads' || platform === 'youtube') && context.env.VPS_ENGINE_URL) {
      debug.vpsStatus = 'running';
      resolvedTier = 'vps';
      result = await extractViaVpsEngine(cleanTargetUrl, context.env.VPS_ENGINE_URL, context.env.VPS_ENGINE_SECRET);
      debug.vpsStatus = result && result.options.length > 0 ? 'ok' : 'empty';
    }

    // Route TikTok URLs to Hugging Face (Cobalt) first if configured
    if ((!result || result.options.length === 0) && platform === 'tiktok' && context.env.COBALT_FALLBACK_URL) {
      debug.cobaltStatus = 'running';
      resolvedTier = 'hf';
      result = await extractViaExternalFallback(cleanTargetUrl, context.env.COBALT_FALLBACK_URL);
      debug.cobaltStatus = result && result.options.length > 0 ? 'ok' : 'empty';
    }

    // =====================================================================
    // TIER 1: Edge Extraction
    // =====================================================================
    if (!result || result.options.length === 0) {
      resolvedTier = 'edge';
      try {
        if (platform === 'linkedin') {
          result = await extractLinkedInPost(cleanTargetUrl);
        } else if (platform === 'vimeo') {
          result = await extractVimeo(cleanTargetUrl, edgeDebug);
        } else if (platform === 'x') {
          result = await extractX(cleanTargetUrl);
        } else if (platform === 'threads') {
          result = await extractThreads(cleanTargetUrl);
        } else if (platform === 'facebook' || platform === 'instagram') {
          result = await extractMetaMedia(cleanTargetUrl, platform);
        } else if (platform === 'tiktok') {
          result = await extractTikTok(cleanTargetUrl);
        } else if (platform === 'youtube') {
          // YouTube is handled by fallbacks (no edge extractor)
          result = null;
        }
      } catch {
        result = null;
      }
    }

    debug.edgeStatus = edgeDebug.vimeo
      ? edgeDebug.vimeo
      : result && result.options.length > 0
        ? 'ok'
        : 'empty';

    // =====================================================================
    // TIER 2: Hugging Face (Cobalt) Fallback (Cobalt as fallback only if VPS/Edge fails)
    // =====================================================================
    if ((!result || result.options.length === 0) && context.env.COBALT_FALLBACK_URL) {
      debug.cobaltStatus = 'running';
      resolvedTier = 'hf';

      // For threads, ONLY pass the canonical threads.net post URL (never /share/ links)
      // yt-dlp's generic extractor triggers 429 on Threads; we surface a clean error.
      let fallbackTarget = fallbackUrl;
      if (platform === 'threads') {
        const canonicalMatch = fallbackUrl.match(/threads\.(?:net|com)\/@([^/]+)\/post\/([\w-]+)/i);
        if (canonicalMatch) {
          fallbackTarget = `https://www.threads.net/@${canonicalMatch[1]}/post/${canonicalMatch[2]}`;
        }
      }

      result = await extractViaExternalFallback(fallbackTarget, context.env.COBALT_FALLBACK_URL);

      // If the external fallback returns a 429 or "Unsupported URL" error for threads,
      // return a clean 422 instead of propagating the raw error.
      if (platform === 'threads' && (!result || result.options.length === 0)) {
        debug.cobaltStatus = 'empty';
      } else {
        debug.cobaltStatus = result && result.options.length > 0 ? 'ok' : 'empty';
      }
    }

    // =====================================================================
    // TIER 3: VPS Engine Fallback (for non-threads/youtube/tiktok or if primary wasn't tried)
    // =====================================================================
    if ((!result || result.options.length === 0) && context.env.VPS_ENGINE_URL && platform !== 'threads' && platform !== 'youtube') {
      debug.vpsStatus = 'running';
      resolvedTier = 'vps';

      result = await extractViaVpsEngine(cleanTargetUrl, context.env.VPS_ENGINE_URL, context.env.VPS_ENGINE_SECRET);

      debug.vpsStatus = result && result.options.length > 0 ? 'ok' : 'empty';
    }

    if (!result || result.options.length === 0) {
      const errorResponse = jsonResponse(
        {
          error:
            'Could not extract a downloadable video stream. Confirm the post is public and contains a video.',
          debug,
          requestId,
        },
        422
      );
      context.waitUntil(recordTelemetry(context.env.GRABORIX_TELEMETRY, {
        dateKey,
        platform,
        tier: resolvedTier,
        status: 'failure',
        latencyMs: Date.now() - startTime,
        requestId,
        errorReason: 'All extraction tiers exhausted: no downloadable stream found',
      }));
      return errorResponse;
    }

    // Deduplicate options by URL so identical streams never produce duplicate buttons
    const seenUrls = new Set<string>();
    result.options = result.options.filter((opt) => {
      if (seenUrls.has(opt.url)) return false;
      seenUrls.add(opt.url);
      return true;
    });

    // Enrich mediaItems with dimensions if not already present
    if (result.mediaItems && result.mediaItems.length > 0) {
      result.mediaItems = result.mediaItems.map((item) => enrichMediaItem(item, result!.options));
    } else if (result.options.length > 0) {
      // Create mediaItems from options if not present (backward compatibility)
      result.mediaItems = result.options.map((opt, idx) => ({
        type: opt.kind === 'video' ? 'video' : 'image' as 'video' | 'image',
        url: opt.url,
        thumbnail: result.thumbnail,
        width: opt.width,
        height: opt.height,
        formats: [{
          quality: opt.quality,
          resolution: opt.resolution,
          url: opt.url,
          ext: opt.format,
        }],
      }));
    }

    // Route thumbnails through our proxy if hosted on Meta CDNs to avoid CORP blocking
    if (result.thumbnail && shouldProxyThumbnail(result.thumbnail)) {
      result.thumbnail = `/api/stream?url=${encodeURIComponent(result.thumbnail)}&inline=1`;
    }

    // Proxy mediaItems thumbnails too
    if (result.mediaItems) {
      result.mediaItems = result.mediaItems.map((item) => ({
        ...item,
        thumbnail: item.thumbnail && shouldProxyThumbnail(item.thumbnail)
          ? `/api/stream?url=${encodeURIComponent(item.thumbnail)}&inline=1`
          : item.thumbnail,
      }));
    }

    const finalResponse = jsonResponse({ ...result, requestId }, 200, {
      'Cache-Control': 'public, max-age=3600',
    });

    context.waitUntil(cache.put(cacheKey, finalResponse.clone()));
    context.waitUntil(recordTelemetry(context.env.GRABORIX_TELEMETRY, {
      dateKey,
      platform,
      tier: resolvedTier,
      status: 'success',
      latencyMs: Date.now() - startTime,
      requestId,
    }));

    return finalResponse;
  } catch {
    const errorResponse = jsonResponse(
      { error: 'Upstream platform did not respond in time. Try again shortly.', requestId },
      500
    );
    context.waitUntil(recordTelemetry(context.env.GRABORIX_TELEMETRY, {
      dateKey,
      platform: 'unknown',
      tier: 'edge',
      status: 'failure',
      latencyMs: Date.now() - startTime,
      requestId,
      errorReason: 'Upstream timeout or network error',
    }));
    return errorResponse;
  }
};

function enrichMediaItem(item: MediaItem, options: MediaOption[]): MediaItem {
  const matchingOption = options.find((o) => o.url === item.url);
  if (matchingOption) {
    return {
      ...item,
      width: item.width || matchingOption.width,
      height: item.height || matchingOption.height,
      formats: item.formats?.map((fmt) => ({
        ...fmt,
        resolution: fmt.resolution || matchingOption.resolution,
      })) || (matchingOption.width && matchingOption.height ? [{
        quality: matchingOption.quality,
        resolution: matchingOption.resolution || `${matchingOption.width}x${matchingOption.height}`,
        url: matchingOption.url,
        ext: matchingOption.format,
      }] : undefined),
    };
  }
  return item;
}

// =====================================================================
// TikTok Extraction (Tier 1 - Edge)
// =====================================================================
async function extractTikTok(url: string): Promise<ExtractionResponse | null> {
  try {
    // Extract video ID from various TikTok URL formats
    const videoIdMatch = url.match(/(?:tiktok\.com\/(?:@[\w.]+\/video\/|v\/|t\/|embed\/)?|vm\.tiktok\.com\/|vt\.tiktok\.com\/)(\d+)/i);
    if (!videoIdMatch) return null;

    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
    const res = await fetch(apiUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as any;

    if (!data.data || data.code !== 0) return null;

    const videoData = data.data;
    const options: MediaOption[] = [];
    const mediaItems: MediaItem[] = [];

    // HD video (watermark-free)
    if (videoData.hdplay) {
      options.push({
        id: 'tiktok-hd',
        quality: 'HD (No Watermark)',
        format: 'mp4',
        kind: 'video',
        url: videoData.hdplay,
        width: videoData.width,
        height: videoData.height,
        resolution: videoData.width && videoData.height ? `${videoData.width}x${videoData.height}` : undefined,
      });
      mediaItems.push({
        type: 'video',
        url: videoData.hdplay,
        thumbnail: videoData.cover,
        width: videoData.width,
        height: videoData.height,
        formats: [{
          quality: 'HD (No Watermark)',
          resolution: videoData.width && videoData.height ? `${videoData.width}x${videoData.height}` : undefined,
          url: videoData.hdplay,
          ext: 'mp4',
        }],
      });
    }

    // Standard video (with watermark)
    if (videoData.play && videoData.play !== videoData.hdplay) {
      options.push({
        id: 'tiktok-sd',
        quality: 'SD (With Watermark)',
        format: 'mp4',
        kind: 'video',
        url: videoData.play,
        width: videoData.width,
        height: videoData.height,
        resolution: videoData.width && videoData.height ? `${videoData.width}x${videoData.height}` : undefined,
      });
    }

    // Audio
    if (videoData.music) {
      options.push({
        id: 'tiktok-audio',
        quality: 'Original Audio',
        format: 'm4a',
        kind: 'audio',
        url: videoData.music,
      });
    }

    // Carousel images
    if (videoData.images && Array.isArray(videoData.images) && videoData.images.length > 0) {
      videoData.images.forEach((imgUrl: string, idx: number) => {
        options.push({
          id: `tiktok-img-${idx}`,
          quality: `Image ${idx + 1}`,
          format: 'mp4', // using mp4 as placeholder for image download
          kind: 'image' as any,
          url: imgUrl,
        });
        mediaItems.push({
          type: 'image',
          url: imgUrl,
          thumbnail: imgUrl,
          formats: [{
            quality: `Image ${idx + 1}`,
            url: imgUrl,
            ext: 'jpg',
          }],
        });
      });
    }

    if (options.length === 0) return null;

    const title = videoData.title || 'TikTok Video';
    const author = videoData.author?.unique_id ? `@${videoData.author.unique_id}` : undefined;

    return {
      platform: 'tiktok',
      title,
      author,
      caption: title,
      hashtags: extractHashtags(title),
      thumbnail: videoData.cover,
      options,
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    };
  } catch {
    return null;
  }
}

// =====================================================================
// VPS Engine Fallback (Tier 3)
// =====================================================================
async function extractViaVpsEngine(
  url: string,
  engineUrl: string,
  secret?: string
): Promise<ExtractionResponse | null> {
  const baseUrl = engineUrl.replace(/\/$/, '');

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (secret) {
      headers['X-Engine-Secret'] = secret;
    }

    const callRes = await fetch(`${baseUrl}/extract`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(60000),
    });

    if (!callRes.ok) return null;
    const resultObj = (await callRes.json()) as any;

    if (!resultObj || resultObj.error) return null;

    const options: MediaOption[] = [];
    const mediaItems: MediaItem[] = [];

    // Handle formats array (yt-dlp style)
    if (Array.isArray(resultObj.formats) && resultObj.formats.length > 0) {
      const audioFormats = resultObj.formats.filter((f: any) => (f.vcodec === 'none' || !f.vcodec) && f.url);
      const bestAudio = audioFormats.sort((a: any, b: any) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];
      const defaultAudioUrl = bestAudio?.url || audioFormats[0]?.url;

      for (const fmt of resultObj.formats) {
        if (!fmt.url) continue;
        const isAudio = fmt.vcodec === 'none' || (fmt.acodec !== 'none' && fmt.vcodec === 'none');
        const heightNum = fmt.height || (typeof fmt.resolution === 'string' ? parseInt(fmt.resolution.split('x')[1] || '0') : 0);
        const widthNum = fmt.width || (typeof fmt.resolution === 'string' ? parseInt(fmt.resolution.split('x')[0] || '0') : 0);

        const isVideoOnly = !isAudio && (fmt.acodec === 'none' || !fmt.acodec);
        const requiresMux = isVideoOnly && Boolean(defaultAudioUrl) && (heightNum >= 1080 || /1080|4k|2160/i.test(fmt.quality || fmt.format_note || fmt.resolution || ''));

        options.push({
          id: `vps-${fmt.format_id || options.length}`,
          quality: fmt.quality || fmt.format_note || (isAudio ? 'Audio' : `${heightNum || '?'}p`),
          format: isAudio ? 'm4a' : 'mp4',
          kind: isAudio ? 'audio' : 'video',
          url: fmt.url,
          width: widthNum ? parseInt(widthNum.toString()) : undefined,
          height: heightNum ? parseInt(heightNum.toString()) : undefined,
          resolution: heightNum && widthNum ? `${widthNum}x${heightNum}` : fmt.resolution,
          ext: isAudio ? 'm4a' : 'mp4',
          requiresMux: requiresMux ? true : undefined,
          audioUrl: requiresMux ? defaultAudioUrl : undefined,
        });

        if (!isAudio) {
          mediaItems.push({
            type: 'video',
            url: fmt.url,
            thumbnail: resultObj.thumbnail,
            width: widthNum ? parseInt(widthNum.toString()) : undefined,
            height: heightNum ? parseInt(heightNum.toString()) : undefined,
            formats: [{
              quality: fmt.quality || fmt.format_note || `${heightNum || '?'}p`,
              resolution: heightNum && widthNum ? `${widthNum}x${heightNum}` : fmt.resolution,
              url: fmt.url,
              ext: 'mp4',
              requiresMux: requiresMux ? true : undefined,
              audioUrl: requiresMux ? defaultAudioUrl : undefined,
            }],
          });
        }
      }
    }

    // Handle single URL responses
    if (options.length === 0 && resultObj.url) {
      const isAudio = resultObj.ext === 'm4a' || resultObj.ext === 'mp3';
      options.push({
        id: 'vps-best',
        quality: isAudio ? 'Audio Track' : 'HD Original',
        format: isAudio ? (resultObj.ext || 'm4a') : 'mp4',
        kind: isAudio ? 'audio' : 'video',
        url: resultObj.url,
        ext: isAudio ? 'm4a' : 'mp4',
      });
    }

    if (options.length === 0) return null;

    return {
      platform: resultObj.platform || detectPlatformFromUrl(url),
      title: resultObj.title || 'Extracted Video',
      author: resultObj.author,
      caption: resultObj.title || '',
      hashtags: extractHashtags(resultObj.title || ''),
      thumbnail: resultObj.thumbnail,
      options,
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    };
  } catch {
    return null;
  }
}

function detectPlatformFromUrl(url: string): SupportedPlatform {
  if (/tiktok\.com/i.test(url)) return 'tiktok';
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
  if (/instagram\.com/i.test(url)) return 'instagram';
  if (/threads\.(?:net|com)/i.test(url)) return 'threads';
  if (/facebook\.com|fb\.watch/i.test(url)) return 'facebook';
  if (/x\.com|twitter\.com/i.test(url)) return 'x';
  if (/linkedin\.com/i.test(url)) return 'linkedin';
  if (/vimeo\.com/i.test(url)) return 'vimeo';
  return 'unknown';
}

// =====================================================================
// Threads URL Resolution
// =====================================================================
async function resolveThreadsUrl(inputUrl: string): Promise<string> {
  const normalize = (u: string) =>
    u
      .replace(/threads\.com/i, 'threads.net')
      .replace(/[?&](xmt|slof)=[^&]*/gi, '')
      .replace(/[?&]$/, '')
      .split('?')[0]
      .replace(/\/$/, '');

  const normalizedInput = normalize(inputUrl);

  if (/threads\.(?:net|com)\/@[^/]+\/post\//i.test(normalizedInput)) {
    return normalizedInput;
  }

  const shareMatch = normalizedInput.match(/threads\.(?:net|com)\/share\/([\w-]+)/i);
  if (shareMatch) {
    const code = shareMatch[1];

    for (const baseDomain of ['www.threads.com', 'www.threads.net']) {
      for (const ua of [THREADS_CRAWLER_UA, THREADS_MOBILE_UA, THREADS_IPHONE_UA]) {
        try {
          const res = await fetch(`https://${baseDomain}/share/${code}`, {
            method: 'GET',
            redirect: 'follow',
            headers: {
              'User-Agent': ua,
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          });

          const candidates: string[] = [];
          if (res.url) candidates.push(res.url);

          try {
            const html = await res.text();

            const refreshTag = html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]*>/i);
            if (refreshTag?.[0]) {
              const urlInTag = refreshTag[0].match(/url=([^"'\s>]+)/i);
              if (urlInTag?.[1]) candidates.push(urlInTag[1]);
            }

            const canonical =
              html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i) ||
              html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
            if (canonical?.[1]) candidates.push(canonical[1]);
          } catch {
          }

          for (const candidate of candidates) {
            const normalized = normalize(decodeHtmlAndUnicode(candidate));
            if (normalized && /threads\.net\/@[^/]+\/post\//i.test(normalized)) {
              return normalized;
            }
          }
          for (const candidate of candidates) {
            const normalized = normalize(decodeHtmlAndUnicode(candidate));
            if (normalized && !/\/share\//i.test(normalized)) {
              return normalized;
            }
          }
        } catch {
        }
      }
    }
  }

  try {
    const res = await fetch(inputUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': THREADS_CRAWLER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    const candidates: string[] = [];
    if (res.url) candidates.push(res.url);

    try {
      const html = await res.text();

      const refreshTag = html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]*>/i);
      if (refreshTag?.[0]) {
        const urlInTag = refreshTag[0].match(/url=([^"'\s>]+)/i);
        if (urlInTag?.[1]) candidates.push(urlInTag[1]);
      }

      const canonical =
        html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
      if (canonical?.[1]) candidates.push(canonical[1]);
    } catch {
    }

    for (const candidate of candidates) {
      const normalized = normalize(decodeHtmlAndUnicode(candidate));
      if (normalized && /threads\.net\/@[^/]+\/post\//i.test(normalized)) {
        return normalized;
      }
    }
    for (const candidate of candidates) {
      const normalized = normalize(decodeHtmlAndUnicode(candidate));
      if (normalized && !/\/share\//i.test(normalized)) {
        return normalized;
      }
    }
  } catch {
  }

  return normalizedInput;
}

function canonicalVimeoUrl(url: string): string | null {
  const idMatch = url.match(
    /(?:player\.)?vimeo\.com\/(?:video\/|manage\/videos\/|channels\/[^/]+\/)?(\d+)/i
  );
  return idMatch ? `https://vimeo.com/${idMatch[1]}` : null;
}

interface VimeoMeta {
  iframeSrc?: string;
  title?: string;
  thumbnail?: string;
}

interface EdgeDebug {
  oembedStatus?: number;
  playerStatus?: number;
  vimeo?: string;
}

async function extractVimeo(
  url: string,
  edgeDebug?: EdgeDebug
): Promise<ExtractionResponse | null> {
  const idMatch = url.match(
    /(?:player\.)?vimeo\.com\/(?:video\/|manage\/videos\/|channels\/[^/]+\/)?(\d+)/i
  );
  if (!idMatch) return null;
  const videoId = idMatch[1];

  const oembed = await fetchVimeoOembed(videoId, edgeDebug);

  const fromPlayer = await extractVimeoFromPlayerPage(videoId, oembed, edgeDebug);
  if (fromPlayer) return fromPlayer;

  const fromConfig = await extractVimeoFromConfig(videoId, oembed);
  if (fromConfig) return fromConfig;

  if (edgeDebug) {
    edgeDebug.vimeo = `oembed:${edgeDebug.oembedStatus ?? 'n/a'},player:${edgeDebug.playerStatus ?? 'n/a'}`;
  }

  return null;
}

async function fetchVimeoOembed(
  videoId: string,
  edgeDebug?: EdgeDebug
): Promise<VimeoMeta | null> {
  try {
    const res = await fetch(
      `https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F${videoId}`,
      {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      }
    );
    if (edgeDebug) edgeDebug.oembedStatus = res.status;
    if (!res.ok) return null;

    const data = (await res.json()) as any;
    return {
      iframeSrc: data?.iframe_url || undefined,
      title: data?.title || undefined,
      thumbnail: data?.thumbnail_url || undefined,
    };
  } catch {
    return null;
  }
}

async function extractVimeoFromPlayerPage(
  videoId: string,
  oembed?: VimeoMeta | null,
  edgeDebug?: EdgeDebug
): Promise<ExtractionResponse | null> {
  const playerUrl = oembed?.iframeSrc || `https://player.vimeo.com/video/${videoId}`;

  try {
    const res = await fetch(playerUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        Referer: 'https://vimeo.com/',
      },
    });
    if (edgeDebug) edgeDebug.playerStatus = res.status;
    if (!res.ok) return null;

    const html = await res.text();

    const configJson = extractPlayerConfigJson(html);
    if (configJson) {
      const built = buildVimeoResult(configJson, oembed);
      if (built) return built;
    }

    const signedConfigUrl = extractVimeoConfigUrl(html);
    if (signedConfigUrl) {
      const built = await fetchVimeoSignedConfig(signedConfigUrl, oembed);
      if (built) return built;
    }

    const built = buildVimeoResultFromProgressiveJson(html, oembed);
    if (built) return built;

    return null;
  } catch {
    return null;
  }
}

function extractVimeoConfigUrl(html: string): string | null {
  const match = html.match(/"config_url":"(https:\\\/\\\/[^"]+)"/);
  if (!match?.[1]) return null;
  return match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
}

async function fetchVimeoSignedConfig(
  configUrl: string,
  oembed?: VimeoMeta | null
): Promise<ExtractionResponse | null> {
  try {
    const res = await fetch(configUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Referer: 'https://vimeo.com/',
      },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as any;
    return buildVimeoResult(data, oembed);
  } catch {
    return null;
  }
}

function buildVimeoResultFromProgressiveJson(
  html: string,
  oembed?: VimeoMeta | null
): ExtractionResponse | null {
  const match = html.match(/"progressive":(\[[\s\S]*?\])/);
  if (!match?.[1]) return null;

  try {
    const cleaned = match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    const progressive = JSON.parse(cleaned);
    if (!Array.isArray(progressive) || progressive.length === 0) return null;

    return buildVimeoResult({ request: { files: { progressive } }, video: {} }, oembed);
  } catch {
    return null;
  }
}

async function extractVimeoFromConfig(
  videoId: string,
  oembed?: VimeoMeta | null
): Promise<ExtractionResponse | null> {
  const candidateConfigUrls = [`https://player.vimeo.com/video/${videoId}/config`];

  try {
    const pageRes = await fetch(`https://vimeo.com/${videoId}`, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (pageRes.ok) {
      const pageHtml = await pageRes.text();
      const signedConfigMatch = pageHtml.match(
        /"config_url":"(https:\\\/\\\/player\.vimeo\.com\\\/video\\\/\d+\\\/config[^"]+)"/
      );
      if (signedConfigMatch?.[1]) {
        candidateConfigUrls.unshift(
          signedConfigMatch[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&')
        );
      }
    }
  } catch {
  }

  for (const configUrl of candidateConfigUrls) {
    try {
      const configRes = await fetch(configUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          Referer: 'https://vimeo.com/',
        },
      });
      if (!configRes.ok) continue;

      const data = (await configRes.json()) as any;
      const built = buildVimeoResult(data, oembed);
      if (built) return built;
    } catch {
      continue;
    }
  }

  return null;
}

function extractPlayerConfigJson(html: string): any | null {
  const patterns = [
    /window\.playerConfig\s*=\s*(\{[\s\S]*?\});/,
    /var\s+config\s*=\s*(\{[\s\S]*?\});/,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match?.[1]) continue;
    try {
      return JSON.parse(match[1]);
    } catch {
      continue;
    }
  }
  return null;
}

function buildVimeoResult(data: any, meta?: VimeoMeta | null): ExtractionResponse | null {
  const files = data?.request?.files || {};
  const progressive: any[] = Array.isArray(files.progressive) ? files.progressive : [];
  const options: MediaOption[] = [];

  progressive
    .slice()
    .sort((a: any, b: any) => (b.width || b.height || 0) - (a.width || a.height || 0))
    .forEach((file: any, idx: number) => {
      if (file?.url) {
        options.push({
          id: `vimeo-${idx}`,
          quality: file.quality || `${file.height}p`,
          format: 'mp4',
          kind: 'video',
          url: file.url,
          width: file.width,
          height: file.height,
          resolution: file.width && file.height ? `${file.width}x${file.height}` : undefined,
        });
      }
    });

  if (
    options.length === 0 &&
    typeof files.progressive_redirect === 'string' &&
    files.progressive_redirect
  ) {
    options.push({
      id: 'vimeo-redirect',
      quality: 'HD Original',
      format: 'mp4',
      kind: 'video',
      url: files.progressive_redirect,
    });
  }

  if (options.length === 0) {
    const serialized = JSON.stringify(data);
    const seen = new Set<string>();
    const redirectRegex = /https?:\/\/[^"'\\\s]*progressive_redirect\/playback\/[^"'\\\s]+/g;
    let redirectMatch: RegExpExecArray | null;
    while ((redirectMatch = redirectRegex.exec(serialized)) !== null) {
      const redirectUrl = redirectMatch[0];
      if (!seen.has(redirectUrl)) {
        seen.add(redirectUrl);
        options.push({
          id: `vimeo-rendition-${options.length}`,
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: redirectUrl,
        });
      }
    }
  }

  if (options.length === 0) return null;

  const title = data?.video?.title || meta?.title || 'Vimeo Video';
  const author = data?.video?.owner?.name;
  const thumbnail =
    data?.video?.thumbs?.['640'] || data?.video?.thumbs?.base || meta?.thumbnail;

  return {
    platform: 'vimeo',
    title,
    author,
    caption: title,
    hashtags: extractHashtags(title),
    thumbnail,
    options,
  };
}

// =====================================================================
// Threads Extraction
// =====================================================================
async function extractThreads(url: string): Promise<ExtractionResponse | null> {
  try {
    const normalized = url
      .replace(/threads\.com/i, 'threads.net')
      .replace(/[?&](xmt|slof)=[^&]*/gi, '')
      .replace(/[?&]$/, '')
      .split('?')[0]
      .replace(/\/$/, '');

    const postMatch = normalized.match(/threads\.net\/@([^/]+)\/post\/([\w-]+)/i);
    const user = postMatch?.[1];
    const shortcode = postMatch?.[2];

    if (!user || !shortcode) {
      return null;
    }

    // VECTOR A: Direct /embed endpoint
    const embedHeaders = {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Dest': 'iframe',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'Upgrade-Insecure-Requests': '1',
    };

    const embedEndpoints = [
      `https://www.threads.com/@${user}/post/${shortcode}/embed`,
      `https://www.threads.net/@${user}/post/${shortcode}/embed`,
    ];

    for (const embedUrl of embedEndpoints) {
      try {
        const res = await fetch(embedUrl, { headers: embedHeaders });
        if (!res.ok) continue;

        const html = await res.text();
        if (!html) continue;

        const built = buildThreadsResult(html, normalized);
        if (built) return built;
      } catch {
        continue;
      }
    }

    // VECTOR B: Threads GraphQL
    const postId = threadsShortcodeToMediaId(shortcode);
    if (postId) {
      const gqlResult = await queryThreadsGraphQL(postId, user, shortcode, normalized);
      if (gqlResult) return gqlResult;
    }

    // VECTOR C: Canonical post HTML
    for (const baseDomain of ['www.threads.com', 'www.threads.net']) {
      try {
        const postUrl = `https://${baseDomain}/@${user}/post/${shortcode}`;
        const res = await fetch(postUrl, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!res.ok) continue;

        const html = await res.text();
        if (!html) continue;

        const built = buildThreadsResult(html, normalized);
        if (built) return built;
      } catch {
        continue;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function threadsShortcodeToMediaId(shortcode: string): string | null {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  if (!shortcode) return null;

  let mediaId = 0n;
  for (const char of shortcode) {
    const value = alphabet.indexOf(char);
    if (value === -1) return null;
    mediaId = mediaId * 64n + BigInt(value);
  }
  return mediaId.toString();
}

function buildThreadsResult(
  html: string,
  normalized: string,
  thumbnailOverride?: string | null
): ExtractionResponse | null {
  const videoUrls = extractThreadsVideoUrls(html);
  if (videoUrls.length === 0) return null;

  const thumbMatch = thumbnailOverride || extractThreadsThumbnail(html);
  const captionMatch =
    html.match(/"caption":\{"text":"([^"]+)"/) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const authorMatch = normalized.match(/threads\.net\/@([\w.]+)/i);

  const caption = captionMatch?.[1] ? decodeHtmlAndUnicode(captionMatch[1]) : '';
  const hashtags = extractHashtags(caption);
  const cleanCaption = caption.replace(/\s+/g, ' ').trim();
  const title = cleanCaption
    ? cleanCaption.length > 85
      ? `${cleanCaption.slice(0, 82)}...`
      : cleanCaption
    : 'Threads Video';

  const options: MediaOption[] = videoUrls.map((videoUrl, idx) => ({
    id: `threads-${idx}`,
    quality: idx === 0 ? 'HD Original' : `Video ${idx + 1}`,
    format: 'mp4',
    kind: 'video',
    url: videoUrl,
  }));

  const mediaItems: MediaItem[] = videoUrls.map((videoUrl, idx) => ({
    type: 'video' as const,
    url: videoUrl,
    thumbnail: thumbMatch || undefined,
    formats: [{
      quality: idx === 0 ? 'HD Original' : `Video ${idx + 1}`,
      url: videoUrl,
      ext: 'mp4',
    }],
  }));

  return {
    platform: 'threads',
    title,
    author: authorMatch?.[1] ? `@${authorMatch[1]}` : undefined,
    caption,
    hashtags,
    thumbnail: thumbMatch || undefined,
    options,
    mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
  };
}

function findThreadsMediaNode(node: any): any | null {
  if (!node || typeof node !== 'object') return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findThreadsMediaNode(item);
      if (found) return found;
    }
    return null;
  }

  if (node.video_versions || node.image_versions2 || node.carousel_media) {
    return node;
  }

  for (const key of Object.keys(node)) {
    const found = findThreadsMediaNode(node[key]);
    if (found) return found;
  }
  return null;
}

function extractThreadsThumbnailFromMedia(media: any): string | null {
  const url =
    media?.image_versions2?.candidates?.[0]?.url ||
    media?.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url ||
    null;
  return url ? decodeHtmlAndUnicode(url) : null;
}

function extractThreadsThumbnail(html: string): string | null {
  const topLevel = html.match(/"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/);
  if (topLevel?.[1]) return decodeHtmlAndUnicode(topLevel[1]);

  const carousel = html.match(
    /"carousel_media":\[\{"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/
  );
  if (carousel?.[1]) return decodeHtmlAndUnicode(carousel[1]);

  const og = html.match(
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
  );
  if (og?.[1]) return decodeHtmlAndUnicode(og[1]);

  return null;
}

function extractThreadsVideoUrls(html: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  const push = (raw?: string) => {
    if (!raw) return;
    const decoded = decodeHtmlAndUnicode(raw);
    if (decoded && !seen.has(decoded)) {
      seen.add(decoded);
      urls.push(decoded);
    }
  };

  const decodedHtml = decodeHtmlAndUnicode(html);

  const collect = (source: string) => {
    const arrayRegex = /"video_versions":\[(.*?)\]/g;
    let arrayMatch: RegExpExecArray | null;
    while ((arrayMatch = arrayRegex.exec(source)) !== null) {
      const urlRegex = /"url":"([^"]+)"/g;
      let urlMatch: RegExpExecArray | null;
      while ((urlMatch = urlRegex.exec(arrayMatch[1])) !== null) {
        push(urlMatch[1]);
      }
    }

    for (const m of source.matchAll(/"video_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"playable_url_quality_hd":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"playable_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"video_dash_manifest":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"browser_native_hd_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"browser_native_sd_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"url":"(https:\\\/\\\/[^"]+\.mp4[^"]*)"/g)) push(m[1]);

    for (const m of source.matchAll(/<video[^>]+src=["']([^"']+)["']/gi)) push(m[1]);
  };

  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(decodedHtml)) !== null) {
    const attrs = scriptMatch[1] || '';
    if (/type=["']application\/json["']/i.test(attrs) && /data-sjs/i.test(attrs)) {
      collect(scriptMatch[2] || '');
    }
  }

  collect(html);
  collect(decodedHtml);

  const ogVideo =
    decodedHtml.match(
      /<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i
    ) ||
    decodedHtml.match(
      /<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i
    ) ||
    decodedHtml.match(
      /<meta[^>]+name=["']twitter:player:stream["'][^>]+content=["']([^"']+)["']/i
    );
  if (ogVideo?.[1]) push(ogVideo[1]);

  return urls;
}

async function queryThreadsGraphQL(
  postId: string,
  username: string,
  shortcode: string,
  normalized: string
): Promise<ExtractionResponse | null> {
  try {
    const pageRes = await fetch(`https://www.threads.com/@${username}/post/${shortcode}`, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!pageRes.ok) return null;
    const pageHtml = await pageRes.text();
    const lsdMatch =
      pageHtml.match(/"LSD",\[\],\{"token":"([^"]+)"/) ||
      pageHtml.match(/name="lsd"\s+content="([^"]+)"/);
    const lsd = lsdMatch?.[1];
    if (!lsd) return null;

    const variables = JSON.stringify({ postID: postId });

    const docIds = [
      '25460088156920903',
      '7448594591874178',
      '8810105395709846',
      '26856756540638428',
    ];
    const endpoints = [
      'https://www.threads.com/api/graphql',
      'https://www.threads.net/api/graphql',
    ];

    for (const docId of docIds) {
      const body = new URLSearchParams({
        lsd,
        server_timestamps: 'true',
        doc_id: docId,
        variables,
      }).toString();

      for (const endpoint of endpoints) {
        try {
          const gqlRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'User-Agent': USER_AGENT,
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: '*/*',
              'X-FB-LSD': lsd,
              'X-IG-App-ID': '238260118697367',
              'X-ASBD-ID': '129477',
              'X-FB-Friendly-Name': 'BarcelonaPostPageContentQuery',
              Origin: 'https://www.threads.com',
              Referer: `https://www.threads.com/@${username}/post/${shortcode}`,
            },
            body,
          });
          if (!gqlRes.ok) continue;

          const gqlJson = (await gqlRes.json()) as any;
          const mediaNode = findThreadsMediaNode(gqlJson);
          const structuredThumb = extractThreadsThumbnailFromMedia(mediaNode);
          const built = buildThreadsResult(
            JSON.stringify(gqlJson),
            normalized,
            structuredThumb
          );
          if (built) return built;
        } catch {
          continue;
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}

// =====================================================================
// X (Twitter) Extraction
// =====================================================================
async function extractX(url: string): Promise<ExtractionResponse | null> {
  const idMatch = url.match(/status(?:es)?\/(\d+)/i);
  if (!idMatch) return null;

  const tweetId = idMatch[1];
  const token = ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const syndicationUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&lang=en&token=${token}`;

  const res = await fetch(syndicationUrl, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as any;
  const variants = data?.mediaDetails?.[0]?.video_info?.variants || [];

  const mp4Variants = variants
    .filter((v: any) => v.content_type === 'video/mp4')
    .sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));

  const options: MediaOption[] = mp4Variants.map((v: any, idx: number) => {
    const kbps = Math.round((v.bitrate || 0) / 1000);
    let qualityLabel = `SD (${kbps} kbps)`;
    if (idx === 0) qualityLabel = 'HD (Highest)';
    else if (idx === 1 && mp4Variants.length > 2) qualityLabel = 'Medium (720p)';

    return {
      id: `x-${idx}`,
      quality: qualityLabel,
      format: 'mp4' as const,
      kind: 'video' as const,
      url: v.url,
    };
  });

  if (mp4Variants.length > 0) {
    const lightestStream = mp4Variants[mp4Variants.length - 1];
    options.push({
      id: 'x-audio',
      quality: 'Audio Track',
      format: 'm4a',
      kind: 'audio',
      url: lightestStream.url,
    });
  }

  const caption = data?.text || '';
  const author = data?.user?.screen_name ? `@${data.user.screen_name}` : undefined;

  const mediaItems: MediaItem[] = mp4Variants.map((v: any, idx: number) => ({
    type: 'video' as const,
    url: v.url,
    thumbnail: data?.mediaDetails?.[0]?.media_url_https,
    formats: [{
      quality: idx === 0 ? 'HD (Highest)' : `SD (${Math.round((v.bitrate || 0) / 1000)} kbps)`,
      url: v.url,
      ext: 'mp4',
    }],
  }));

  return {
    platform: 'x',
    title: caption ? caption.slice(0, 75) : 'X Video Post',
    author,
    caption,
    hashtags: extractHashtags(caption),
    thumbnail: data?.mediaDetails?.[0]?.media_url_https,
    options,
    mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
  };
}

// =====================================================================
// Hugging Face / Cobalt Fallback
// =====================================================================
async function extractViaExternalFallback(
  url: string,
  fallbackBaseUrl?: string
): Promise<ExtractionResponse | null> {
  const baseUrl = (
    fallbackBaseUrl || 'https://orixinlabs-graborix-engine.hf.space'
  ).replace(/\/$/, '');

  try {
    const callRes = await fetch(`${baseUrl}/gradio_api/call/extract`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ data: [url] }),
      signal: AbortSignal.timeout(25000),
    });

    if (!callRes.ok) return null;
    const callJson = (await callRes.json()) as { event_id?: string };
    if (!callJson.event_id) return null;

    const resultRes = await fetch(
      `${baseUrl}/gradio_api/call/extract/${callJson.event_id}`,
      {
        headers: { Accept: 'text/event-stream' },
        signal: AbortSignal.timeout(25000),
      }
    );

    if (!resultRes.ok) return null;
    const sseText = await resultRes.text();

    let payloadLine = '';
    const lines = sseText.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (line.startsWith('data: ')) {
        const candidate = line.slice(6).trim();
        if (candidate && candidate !== 'null') {
          payloadLine = candidate;
        }
      }
    }

    if (!payloadLine) return null;
    const parsedPayload = JSON.parse(payloadLine);
    const resultObj = Array.isArray(parsedPayload) ? parsedPayload[0] : parsedPayload;

    if (!resultObj || resultObj.error || resultObj.status === 'error') {
      return null;
    }

    const options: MediaOption[] = [];

    if (resultObj.status === 'tunnel' || resultObj.status === 'redirect') {
      if (resultObj.url) {
        options.push({
          id: 'hf-best',
          quality: 'HD Original',
          format: 'mp4',
          kind: 'video',
          url: resultObj.url,
        });
      }
    }

    if (resultObj.status === 'picker' && Array.isArray(resultObj.picker)) {
      resultObj.picker.forEach((item: any, idx: number) => {
        if (item?.url) {
          const isAudio = item.type === 'audio';
          options.push({
            id: `hf-pick-${idx}`,
            quality: isAudio ? 'Audio Track' : `MP4 Video ${idx + 1}`,
            format: isAudio ? 'm4a' : 'mp4',
            kind: isAudio ? 'audio' : 'video',
            url: item.url,
          });
        }
      });
    }

    if (options.length === 0 && Array.isArray(resultObj.formats) && resultObj.formats.length > 0) {
      resultObj.formats.slice(0, 3).forEach((fmt: any, idx: number) => {
        if (fmt.url) {
          options.push({
            id: `hf-fmt-${idx}`,
            quality: fmt.quality || 'MP4 Video',
            format: 'mp4',
            kind: 'video',
            url: fmt.url,
          });
        }
      });
    }

    if (options.length === 0 && resultObj.url) {
      options.push({
        id: 'hf-best',
        quality: 'HD Original',
        format: 'mp4',
        kind: 'video',
        url: resultObj.url,
      });
    }

    if (options.length === 0) {
      return null;
    }

    const detected: SupportedPlatform = /linkedin\.com/i.test(url)
      ? 'linkedin'
      : /instagram\.com/i.test(url)
        ? 'instagram'
        : /threads\.(?:net|com)/i.test(url)
          ? 'threads'
          : /vimeo\.com/i.test(url)
            ? 'vimeo'
            : /x\.com|twitter\.com/i.test(url)
              ? 'x'
              : /tiktok\.com/i.test(url)
                ? 'tiktok'
                : /youtube\.com|youtu\.be/i.test(url)
                  ? 'youtube'
                  : 'facebook';

    const title = resultObj.title || 'Extracted Video';

    return {
      platform: detected,
      title,
      author: resultObj.author || undefined,
      caption: title,
      hashtags: extractHashtags(title),
      thumbnail: resultObj.thumbnail || undefined,
      options,
    };
  } catch {
    return null;
  }
}

function shouldProxyThumbnail(thumbUrl: string): boolean {
  return /fbcdn\.net|cdninstagram\.com/i.test(thumbUrl);
}

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}