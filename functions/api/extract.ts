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

    let result: ExtractionResponse | null = null;

    // Attempt native edge extraction first. Any timeout or network error is swallowed
    // so the Hugging Face fallback below can take over.
    try {
      if (platform === 'linkedin') {
        result = await extractLinkedInPost(cleanTargetUrl);
      } else if (platform === 'vimeo') {
        result = await extractVimeo(cleanTargetUrl);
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

    // Fall back to the Hugging Face engine whenever native extraction failed, timed out,
    // returned a network error, or produced empty/login-walled HTML.
    if ((!result || result.options.length === 0) && context.env.COBALT_FALLBACK_URL) {
      result = await extractViaExternalFallback(fallbackUrl, context.env.COBALT_FALLBACK_URL);
    }

    if (!result || result.options.length === 0) {
      return jsonResponse(
        {
          error:
            'Could not extract a downloadable video stream. Confirm the post is public and contains a video.',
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
      result.thumbnail = `/api/stream?mode=thumb&url=${encodeURIComponent(result.thumbnail)}`;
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
  const normalizedInput = inputUrl.replace(/threads\.com/i, 'threads.net').split('?')[0];

  try {
    const res = await fetch(inputUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': THREADS_CRAWLER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    const resolved = (res.url || inputUrl)
      .replace(/threads\.com/i, 'threads.net')
      .split('?')[0]
      .replace(/\/$/, '');

    // Prefer a canonical .../post/... URL over the raw /share/ short link
    if (resolved && /threads\.net\/@[^/]+\/post\//i.test(resolved)) {
      return resolved;
    }
    if (resolved && !/\/share\//i.test(resolved)) {
      return resolved;
    }
  } catch {
    // Fall through to the normalized input
  }

  return normalizedInput.replace(/\/$/, '');
}

function canonicalVimeoUrl(url: string): string | null {
  const idMatch = url.match(
    /(?:player\.)?vimeo\.com\/(?:video\/|manage\/videos\/|channels\/[^/]+\/)?(\d+)/i
  );
  return idMatch ? `https://vimeo.com/${idMatch[1]}` : null;
}

async function extractVimeo(url: string): Promise<ExtractionResponse | null> {
  const idMatch = url.match(
    /(?:player\.)?vimeo\.com\/(?:video\/|manage\/videos\/|channels\/[^/]+\/)?(\d+)/i
  );
  if (!idMatch) return null;
  const videoId = idMatch[1];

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
      const progressive = data?.request?.files?.progressive || [];
      if (progressive.length === 0) continue;

      const options: MediaOption[] = progressive
        .sort((a: any, b: any) => (b.width || b.height || 0) - (a.width || a.height || 0))
        .map((file: any, idx: number) => ({
          id: `vimeo-${idx}`,
          quality: file.quality || `${file.height}p`,
          format: 'mp4' as const,
          kind: 'video' as const,
          url: file.url,
        }));

      const title = data?.video?.title || 'Vimeo Video';
      const author = data?.video?.owner?.name;

      return {
        platform: 'vimeo',
        title,
        author,
        caption: title,
        hashtags: extractHashtags(title),
        thumbnail: data?.video?.thumbs?.['640'] || data?.video?.thumbs?.base,
        options,
      };
    } catch {
      continue;
    }
  }

  return null;
}

async function extractThreads(url: string): Promise<ExtractionResponse | null> {
  try {
    let targetUrl = url;
    if (/threads\.(?:net|com)\/share\//i.test(targetUrl)) {
      targetUrl = await resolveRedirectUrl(targetUrl);
    }

    // Normalize threads.com -> threads.net for embed/fallback endpoints
    const normalized = targetUrl
      .replace(/threads\.com/i, 'threads.net')
      .split('?')[0]
      .replace(/\/$/, '');

    // Try the /embed URL first, then the raw post URL
    const endpoints = [`${normalized}/embed`, normalized];
    const userAgents = [THREADS_MOBILE_UA, THREADS_CRAWLER_UA];

    for (const endpoint of endpoints) {
      for (const ua of userAgents) {
        const res = await fetch(endpoint, {
          headers: {
            'User-Agent': ua,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });

        if (!res.ok) continue;
        const html = await res.text();

        const videoCandidates = [
          ...html.matchAll(
            /"video_versions":\[\{"type":\d+,"width":\d+,"height":\d+,"url":"([^"]+)"/g
          ),
          ...html.matchAll(/"video_versions":\[\{"type":\d+,"url":"([^"]+)"/g),
          ...html.matchAll(/"playable_url_quality_hd":"([^"]+)"/g),
          ...html.matchAll(/"playable_url":"([^"]+)"/g),
          ...html.matchAll(/"url":"(https:\\\/\\\/[^"]+\.mp4[^"]*)"/g),
        ];

        let primaryUrl = videoCandidates.length > 0 ? videoCandidates[0][1] : '';

        if (!primaryUrl) {
          const ogVideo =
            html.match(
              /<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i
            ) ||
            html.match(
              /<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i
            );
          if (ogVideo?.[1]) {
            primaryUrl = ogVideo[1];
          }
        }

        if (!primaryUrl) continue;

        const decodedPrimaryUrl = decodeHtmlAndUnicode(primaryUrl);
        const thumbMatch =
          html.match(/"image_versions2":\{"candidates":\[\{"url":"([^"]+)"/) ||
          html.match(
            /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
          );
        const captionMatch =
          html.match(/"caption":\{"text":"([^"]+)"/) ||
          html.match(
            /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
          );
        const authorMatch = normalized.match(/threads\.net\/@([\w.]+)/i);

        const caption = captionMatch?.[1] ? decodeHtmlAndUnicode(captionMatch[1]) : '';
        const hashtags = extractHashtags(caption);
        const cleanCaption = caption.replace(/\s+/g, ' ').trim();
        const title = cleanCaption
          ? cleanCaption.length > 85
            ? `${cleanCaption.slice(0, 82)}...`
            : cleanCaption
          : 'Threads Video';

        return {
          platform: 'threads',
          title,
          author: authorMatch?.[1] ? `@${authorMatch[1]}` : undefined,
          caption,
          hashtags,
          thumbnail: thumbMatch?.[1] ? decodeHtmlAndUnicode(thumbMatch[1]) : undefined,
          options: [
            {
              id: 'threads-hd',
              quality: 'HD Original',
              format: 'mp4',
              kind: 'video',
              url: decodedPrimaryUrl,
            },
          ],
        };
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