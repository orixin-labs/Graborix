import {
  extractMetaMedia,
  extractHashtags,
  extractLinkedInPost,
  resolveRedirectUrl,
  decodeHtmlAndUnicode,
} from './metaParser';
import { ExtractionResponse, MediaOption, SupportedPlatform } from './types';

interface Env {
  COBALT_FALLBACK_URL?: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const THREADS_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const THREADS_IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const THREADS_CRAWLER_UA =
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const body = (await context.request.json()) as {
      url?: string;
      platform?: SupportedPlatform;
    };
    const targetUrl = body.url?.trim();
    const platform = body.platform || 'unknown';

    if (!targetUrl) {
      return jsonResponse({ error: 'Please provide a valid media URL.' }, 400);
    }

    // 1. Check Cloudflare Edge Cache (1-hour TTL) to prevent upstream rate limits
    const cache = caches.default;
    const cacheKey = new Request(
      `https://graborix.internal/v6/extract?url=${encodeURIComponent(targetUrl)}`
    );
    const cachedMatch = await cache.match(cacheKey);
    if (cachedMatch) {
      const cachedPayload = (await cachedMatch.json()) as ExtractionResponse;
      return jsonResponse({ ...cachedPayload, cached: true }, 200);
    }

    // Normalize the target URL: resolve share links and strip tracking parameters
    let cleanTargetUrl = targetUrl;
    if (platform === 'threads') {
      // Always resolve the canonical post URL first (handles /share/ short links)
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
    }

    // Canonical URL handed to the external fallback: always resolved, never a /share/ link
    let fallbackUrl = cleanTargetUrl;
    if (platform === 'vimeo') {
      fallbackUrl = canonicalVimeoUrl(cleanTargetUrl) || cleanTargetUrl;
    }
    // For threads, cleanTargetUrl is already the resolved clean threads.net post URL from resolveThreadsUrl()

    const debug: Record<string, unknown> = {
      platform,
      resolvedUrl: cleanTargetUrl,
      fallbackUrl,
      edgeStatus: 'idle',
      cobaltStatus: context.env.COBALT_FALLBACK_URL ? 'skipped' : 'not-configured',
    };

    const edgeDebug: EdgeDebug = {};

    let result: ExtractionResponse | null = null;

    // Attempt native edge extraction first. Any timeout or network error is swallowed
    // so the Hugging Face fallback below can take over.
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
      }
    } catch {
      result = null;
    }

    debug.edgeStatus = edgeDebug.vimeo
      ? edgeDebug.vimeo
      : result && result.options.length > 0
        ? 'ok'
        : 'empty';

    // Fall back to the Hugging Face engine whenever native extraction failed, timed out,
    // returned a network error, or produced empty/login-walled HTML.
    if ((!result || result.options.length === 0) && context.env.COBALT_FALLBACK_URL) {
      debug.cobaltStatus = 'running';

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
        return jsonResponse(
          {
            error:
              'Could not extract video from this Threads post right now. Confirm the post is public and contains a video.',
            debug,
          },
          422
        );
      }

      debug.cobaltStatus = result && result.options.length > 0 ? 'ok' : 'empty';
    }

    if (!result || result.options.length === 0) {
      return jsonResponse(
        {
          error:
            'Could not extract a downloadable video stream. Confirm the post is public and contains a video.',
          debug,
        },
        422
      );
    }

    // Deduplicate options by URL so identical streams never produce duplicate buttons
    const seenUrls = new Set<string>();
    result.options = result.options.filter((opt) => {
      if (seenUrls.has(opt.url)) return false;
      seenUrls.add(opt.url);
      return true;
    });

    // Route thumbnails through our proxy if hosted on Meta CDNs to avoid CORP blocking
    if (result.thumbnail && shouldProxyThumbnail(result.thumbnail)) {
      result.thumbnail = `/api/stream?url=${encodeURIComponent(result.thumbnail)}&inline=1`;
    }

    const response = jsonResponse(result, 200, {
      'Cache-Control': 'public, max-age=3600',
    });

    context.waitUntil(cache.put(cacheKey, response.clone()));

    return response;
  } catch {
    return jsonResponse(
      { error: 'Upstream platform did not respond in time. Try again shortly.' },
      500
    );
  }
};

async function resolveThreadsUrl(inputUrl: string): Promise<string> {
  const normalize = (u: string) =>
    u
      .replace(/threads\.com/i, 'threads.net')
      .replace(/[?&](xmt|slof)=[^&]*/gi, '')
      .replace(/[?&]$/, '')
      .split('?')[0]
      .replace(/\/$/, '');

  const normalizedInput = normalize(inputUrl);

  // If it's already a canonical post URL, return normalized
  if (/threads\.(?:net|com)\/@[^/]+\/post\//i.test(normalizedInput)) {
    return normalizedInput;
  }

  // If it's a /share/{code} link, try resolving via threads.com/share first
  const shareMatch = normalizedInput.match(/threads\.(?:net|com)\/share\/([\w-]+)/i);
  if (shareMatch) {
    const code = shareMatch[1];

    // Try threads.com/share/{code} first (Meta now redirects threads.net/share -> threads.com/share -> canonical post)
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

          // Some /share/ links answer with HTML meta-refresh or og:url instead of an HTTP redirect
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
            // Ignore body-read failures and fall back to res.url
          }

          // Prefer a canonical .../post/... URL over the raw /share/ short link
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
          // Try next UA or domain
        }
      }
    }
  }

  // Fallback: try the original input URL with crawler UA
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
      // Ignore body-read failures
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
    // Fall through to the normalized input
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

  // 0. oEmbed yields the exact player iframe src (preserves any ?h= privacy hash) + metadata
  const oembed = await fetchVimeoOembed(videoId, edgeDebug);

  // 1. Richest source: the player page embeds window.playerConfig / var config
  const fromPlayer = await extractVimeoFromPlayerPage(videoId, oembed, edgeDebug);
  if (fromPlayer) return fromPlayer;

  // 2. Fallback: the /config JSON endpoint (a signed config_url is preferred)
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

    // (a) window.playerConfig / var config
    const configJson = extractPlayerConfigJson(html);
    if (configJson) {
      const built = buildVimeoResult(configJson, oembed);
      if (built) return built;
    }

    // (b) signed "config_url" embedded in the player HTML (bypasses /config IP blocks)
    const signedConfigUrl = extractVimeoConfigUrl(html);
    if (signedConfigUrl) {
      const built = await fetchVimeoSignedConfig(signedConfigUrl, oembed);
      if (built) return built;
    }

    // (c) raw "progressive":[ ... ] JSON array via regex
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
  // Direct player config is always attempted; a signed config_url from the page is preferred.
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
    // Fall back to the direct player config URL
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
        });
      }
    });

  // Some newer uploads only expose a progressive_redirect rendition URL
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

  // Scan the serialized config for progressive_redirect/playback/.../rendition/... URLs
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

async function extractThreads(url: string): Promise<ExtractionResponse | null> {
  try {
    // Normalize threads.com -> threads.net for embed/fallback endpoints and strip tracking params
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

    // =====================================================================
    // VECTOR A: Direct /embed endpoint — Most reliable on Edge
    // =====================================================================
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

    // =====================================================================
    // VECTOR B: Threads GraphQL with multi-doc_id rotation
    // =====================================================================
    // Convert shortcode to numeric postID via base64 alphabet decoding
    const postId = threadsShortcodeToMediaId(shortcode);
    if (postId) {
      const gqlResult = await queryThreadsGraphQL(postId, user, shortcode, normalized);
      if (gqlResult) return gqlResult;
    }

    // =====================================================================
    // VECTOR C: Canonical post HTML JSON blobs (script type="application/json" data-sjs)
    // =====================================================================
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

/**
 * Converts a Threads/Instagram shortcode (e.g. "DgiWnmwDcOo") into the numeric
 * media id using the standard base64 alphabet. Avoids scraping post_id from blocked HTML.
 */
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

  return {
    platform: 'threads',
    title,
    author: authorMatch?.[1] ? `@${authorMatch[1]}` : undefined,
    caption,
    hashtags,
    thumbnail: thumbMatch || undefined,
    options,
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
  // Top-level media cover
  const topLevel = html.match(/"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/);
  if (topLevel?.[1]) return decodeHtmlAndUnicode(topLevel[1]);

  // Carousel: first item's cover
  const carousel = html.match(
    /"carousel_media":\[\{"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/
  );
  if (carousel?.[1]) return decodeHtmlAndUnicode(carousel[1]);

  // Open Graph fallback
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

  // Pre-decode the HTML once to catch escaped JSON payloads
  const decodedHtml = decodeHtmlAndUnicode(html);

  const collect = (source: string) => {
    // Collect every "video_versions":[ ... ] group so multi-video carousels are preserved
    const arrayRegex = /"video_versions":\[(.*?)\]/g;
    let arrayMatch: RegExpExecArray | null;
    while ((arrayMatch = arrayRegex.exec(source)) !== null) {
      const urlRegex = /"url":"([^"]+)"/g;
      let urlMatch: RegExpExecArray | null;
      while ((urlMatch = urlRegex.exec(arrayMatch[1])) !== null) {
        push(urlMatch[1]);
      }
    }

    // Direct keys used by Threads payloads
    for (const m of source.matchAll(/"video_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"playable_url_quality_hd":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"playable_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"video_dash_manifest":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"browser_native_hd_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"browser_native_sd_url":"([^"]+)"/g)) push(m[1]);
    for (const m of source.matchAll(/"url":"(https:\\\/\\\/[^"]+\.mp4[^"]*)"/g)) push(m[1]);

    // <video src="..."> tags
    for (const m of source.matchAll(/<video[^>]+src=["']([^"']+)["']/gi)) push(m[1]);
  };

  // Explicitly parse <script type="application/json" data-sjs> blocks first
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(decodedHtml)) !== null) {
    const attrs = scriptMatch[1] || '';
    if (/type=["']application\/json["']/i.test(attrs) && /data-sjs/i.test(attrs)) {
      collect(scriptMatch[2] || '');
    }
  }

  // Scan both raw and decoded HTML for maximum coverage
  collect(html);
  collect(decodedHtml);

  // og:video / twitter:player:stream last resort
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

function extractThreadsPostId(html: string): string | null {
  const match =
    html.match(/"post_id":"(\d+)"/) ||
    html.match(/"media_id":"(\d+)"/) ||
    html.match(/"postId":"(\d+)"/);
  return match?.[1] || null;
}

async function queryThreadsGraphQL(
  postId: string,
  username: string,
  shortcode: string,
  normalized: string
): Promise<ExtractionResponse | null> {
  try {
    // Obtain a fresh `lsd` token from the specific post page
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

    // Rotate through known active doc_id values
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

  // Add audio-only option from lowest-bitrate MP4 stream for fast audio saving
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

  return {
    platform: 'x',
    title: caption ? caption.slice(0, 75) : 'X Video Post',
    author,
    caption,
    hashtags: extractHashtags(caption),
    thumbnail: data?.mediaDetails?.[0]?.media_url_https,
    options,
  };
}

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

    // Cobalt-style response: status "tunnel" / "redirect" carries a single direct URL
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

    // Cobalt-style response: status "picker" carries multiple selectable items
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

    // Gradio-style response: explicit formats array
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

    // Last resort: a single top-level URL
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